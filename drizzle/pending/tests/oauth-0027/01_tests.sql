-- Scenario tests for 0027, run as service_role after the migration. Each check raises on failure.
\set ON_ERROR_STOP 1
SET client_min_messages = notice;
CREATE SCHEMA IF NOT EXISTS t;
CREATE OR REPLACE FUNCTION t.ok(_cond boolean, _label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF _cond IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', _label; END IF;
  RAISE NOTICE 'ok: %', _label;
END $$;
CREATE OR REPLACE FUNCTION t.h(_s text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT encode(sha256(convert_to(_s, 'UTF8')), 'hex') $$;
GRANT USAGE ON SCHEMA t TO service_role; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO service_role;

SET ROLE service_role;

DO $$
DECLARE
  _trip uuid := '11111111-1111-4111-8111-111111111111';
  _user uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  _cb text := 'https://claude.ai/api/mcp/auth_callback';
  _v text := 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';   -- RFC 7636 appendix B
  _ch text := 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
  _r jsonb; _tid uuid; _tid2 uuid;
BEGIN
  -- PKCE helper matches the RFC 7636 test vector.
  PERFORM t.ok(public._oauth_pkce_s256(_v) = _ch, 'PKCE S256 matches RFC 7636 vector');

  -- Legacy PAT is untouched and still resolves.
  PERFORM t.ok((SELECT kind FROM public.api_tokens WHERE token_hash = t.h('legacy-pat')) = 'pat', 'legacy PAT got kind = pat');
  PERFORM t.ok((SELECT status FROM public.api_resolve_token(t.h('legacy-pat'), NULL)) = 'ok', 'legacy PAT still resolves (api_resolve_token)');
  PERFORM t.ok(public._proposal_token_ok((SELECT id FROM public.api_tokens WHERE token_hash = t.h('legacy-pat'))), 'legacy PAT still passes _proposal_token_ok');

  -- Clients.
  INSERT INTO public.oauth_clients (id, client_name, redirect_uris) VALUES ('client_dcr_000000001', 'Claude', ARRAY[_cb]);
  INSERT INTO public.oauth_clients (id, client_name, redirect_uris, kind, secret_hash)
    VALUES ('client_static_000001', 'ChatGPT', ARRAY['https://chatgpt.com/aip/g-1/oauth/callback'], 'static', t.h('s3cret'));

  -- 1. Successful exchange creates one oauth row that api_resolve_token accepts.
  INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, resource, expires_at)
    VALUES (t.h('code1'), 'client_dcr_000000001', _user, _trip, '{read,propose_day}', _cb, _ch, 'https://travelway.lovable.app/api/mcp', now() + interval '60 seconds');
  _r := public.oauth_exchange_code(t.h('code1'), 'client_dcr_000000001', NULL, _cb, _v, 'https://travelway.lovable.app/api/mcp', t.h('A1'), t.h('R1'));
  PERFORM t.ok(_r->>'status' = 'ok', 'exchange: valid code -> ok');
  _tid := (_r->>'token_id')::uuid;
  PERFORM t.ok((SELECT kind = 'oauth' AND trip_id = _trip AND scopes = '{read,propose_day}' AND label = 'Claude'
                  AND expires_at BETWEEN now() + interval '29 days' AND now() + interval '31 days'
                  AND refresh_expires_at BETWEEN now() + interval '89 days' AND now() + interval '91 days'
                FROM public.api_tokens WHERE id = _tid), 'exchange: row is kind oauth, trip, scopes, 30d / 90d');
  PERFORM t.ok((SELECT status FROM public.api_resolve_token(t.h('A1'), NULL)) = 'ok', 'exchange: access token resolves');
  PERFORM t.ok((SELECT used_at IS NOT NULL AND token_id = _tid FROM public.oauth_codes WHERE code_hash = t.h('code1')), 'exchange: code marked used, linked to token');

  -- 2. Single use: second exchange fails and revokes what the code issued.
  _r := public.oauth_exchange_code(t.h('code1'), 'client_dcr_000000001', NULL, _cb, _v, 'https://travelway.lovable.app/api/mcp', t.h('A1b'), t.h('R1b'));
  PERFORM t.ok(_r->>'status' = 'invalid_grant', 'single use: second exchange -> invalid_grant');
  PERFORM t.ok((SELECT revoked_at IS NOT NULL FROM public.api_tokens WHERE id = _tid), 'single use: reuse revokes the issued connection');
  PERFORM t.ok((SELECT status FROM public.api_resolve_token(t.h('A1'), NULL)) = 'revoked', 'single use: its access token no longer resolves');
  PERFORM t.ok(NOT EXISTS (SELECT 1 FROM public.api_tokens WHERE token_hash = t.h('A1b')), 'single use: no second row');

  -- 3. Expired code.
  INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, created_at, expires_at)
    VALUES (t.h('code-exp'), 'client_dcr_000000001', _user, _trip, '{read}', _cb, _ch, now() - interval '5 minutes', now() - interval '1 minute');
  _r := public.oauth_exchange_code(t.h('code-exp'), 'client_dcr_000000001', NULL, _cb, _v, NULL, t.h('A3'), t.h('R3'));
  PERFORM t.ok(_r->>'status' = 'invalid_grant' AND NOT EXISTS (SELECT 1 FROM public.api_tokens WHERE token_hash = t.h('A3')), 'expired code -> invalid_grant, nothing issued');

  -- 4. Wrong verifier consumes the code; the right verifier afterwards fails too.
  INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, expires_at)
    VALUES (t.h('code4'), 'client_dcr_000000001', _user, _trip, '{read}', _cb, _ch, now() + interval '60 seconds');
  _r := public.oauth_exchange_code(t.h('code4'), 'client_dcr_000000001', NULL, _cb, repeat('x', 43), NULL, t.h('A4'), t.h('R4'));
  PERFORM t.ok(_r->>'status' = 'invalid_grant', 'wrong PKCE verifier -> invalid_grant');
  _r := public.oauth_exchange_code(t.h('code4'), 'client_dcr_000000001', NULL, _cb, _v, NULL, t.h('A4'), t.h('R4'));
  PERFORM t.ok(_r->>'status' = 'invalid_grant' AND NOT EXISTS (SELECT 1 FROM public.api_tokens WHERE token_hash = t.h('A4')), 'code burned by a failed attempt');

  -- 5. Wrong redirect_uri, wrong client, wrong resource.
  INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, resource, expires_at) VALUES
    (t.h('code5a'), 'client_dcr_000000001', _user, _trip, '{read}', _cb, _ch, NULL, now() + interval '60 seconds'),
    (t.h('code5b'), 'client_dcr_000000001', _user, _trip, '{read}', _cb, _ch, NULL, now() + interval '60 seconds'),
    (t.h('code5c'), 'client_dcr_000000001', _user, _trip, '{read}', _cb, _ch, 'https://travelway.lovable.app/api/mcp', now() + interval '60 seconds');
  PERFORM t.ok(public.oauth_exchange_code(t.h('code5a'), 'client_dcr_000000001', NULL, _cb || 'x', _v, NULL, t.h('A5'), t.h('R5'))->>'status' = 'invalid_grant', 'wrong redirect_uri -> invalid_grant');
  PERFORM t.ok(public.oauth_exchange_code(t.h('code5b'), 'client_static_000001', t.h('s3cret'), _cb, _v, NULL, t.h('A5'), t.h('R5'))->>'status' = 'invalid_grant', 'wrong client -> invalid_grant');
  PERFORM t.ok(public.oauth_exchange_code(t.h('code5c'), 'client_dcr_000000001', NULL, _cb, _v, 'https://evil.example/mcp', t.h('A5'), t.h('R5'))->>'status' = 'invalid_grant', 'wrong resource -> invalid_grant');

  -- 6. Static client needs its secret.
  INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, expires_at) VALUES
    (t.h('code6a'), 'client_static_000001', _user, _trip, '{read}', 'https://chatgpt.com/aip/g-1/oauth/callback', _ch, now() + interval '60 seconds'),
    (t.h('code6b'), 'client_static_000001', _user, _trip, '{read}', 'https://chatgpt.com/aip/g-1/oauth/callback', _ch, now() + interval '60 seconds');
  PERFORM t.ok(public.oauth_exchange_code(t.h('code6a'), 'client_static_000001', t.h('wrong'), 'https://chatgpt.com/aip/g-1/oauth/callback', _v, NULL, t.h('A6'), t.h('R6'))->>'status' = 'invalid_grant', 'static client, wrong secret -> invalid_grant');
  PERFORM t.ok(public.oauth_exchange_code(t.h('code6b'), 'client_static_000001', t.h('s3cret'), 'https://chatgpt.com/aip/g-1/oauth/callback', _v, NULL, t.h('A6'), t.h('R6'))->>'status' = 'ok', 'static client, right secret -> ok');

  -- 7. Lost trip access between consent and exchange.
  INSERT INTO public.trips (id, owner_id) VALUES ('22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, expires_at)
    VALUES (t.h('code7'), 'client_dcr_000000001', _user, '22222222-2222-4222-8222-222222222222', '{read}', _cb, _ch, now() + interval '60 seconds');
  PERFORM t.ok(public.oauth_exchange_code(t.h('code7'), 'client_dcr_000000001', NULL, _cb, _v, NULL, t.h('A7'), t.h('R7'))->>'status' = 'invalid_grant', 'no access to the trip -> invalid_grant');

  -- 8. Refresh rotation keeps the same row (proposals keep token_id) and kills the old access token.
  INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, expires_at)
    VALUES (t.h('code8'), 'client_dcr_000000001', _user, _trip, '{read,propose_day}', _cb, _ch, now() + interval '60 seconds');
  _r := public.oauth_exchange_code(t.h('code8'), 'client_dcr_000000001', NULL, _cb, _v, NULL, t.h('B1'), t.h('Q1'));
  _tid := (_r->>'token_id')::uuid;
  _r := public.oauth_rotate_refresh(t.h('Q1'), 'client_dcr_000000001', NULL, t.h('B2'), t.h('Q2'));
  PERFORM t.ok(_r->>'status' = 'ok' AND (_r->>'token_id')::uuid = _tid, 'rotate: ok, same token_id');
  PERFORM t.ok((SELECT status FROM public.api_resolve_token(t.h('B1'), NULL)) = 'invalid', 'rotate: old access token no longer resolves');
  PERFORM t.ok((SELECT status FROM public.api_resolve_token(t.h('B2'), NULL)) = 'ok', 'rotate: new access token resolves');
  PERFORM t.ok(public._proposal_token_ok(_tid), 'rotate: proposals of this connection stay valid');
  PERFORM t.ok(EXISTS (SELECT 1 FROM public.oauth_retired_refresh WHERE refresh_hash = t.h('Q1') AND token_id = _tid), 'rotate: old refresh recorded as retired');

  -- 9. Reuse of a rotated refresh: within 60 s only fails; later it revokes the connection.
  _r := public.oauth_rotate_refresh(t.h('Q1'), 'client_dcr_000000001', NULL, t.h('B3'), t.h('Q3'));
  PERFORM t.ok(_r->>'status' = 'invalid_grant' AND (SELECT revoked_at IS NULL FROM public.api_tokens WHERE id = _tid), 'reuse within 60 s: fails, connection kept (parallel retry)');
  UPDATE public.oauth_retired_refresh SET retired_at = now() - interval '2 minutes' WHERE refresh_hash = t.h('Q1');
  _r := public.oauth_rotate_refresh(t.h('Q1'), 'client_dcr_000000001', NULL, t.h('B3'), t.h('Q3'));
  PERFORM t.ok(_r->>'status' = 'invalid_grant', 'reuse of old refresh: invalid_grant');
  PERFORM t.ok((SELECT revoked_at IS NOT NULL FROM public.api_tokens WHERE id = _tid), 'reuse of old refresh: revokes the connection');
  PERFORM t.ok((SELECT status FROM public.api_resolve_token(t.h('B2'), NULL)) = 'revoked', 'reuse: current access token revoked too');
  PERFORM t.ok(public.oauth_rotate_refresh(t.h('Q2'), 'client_dcr_000000001', NULL, t.h('B4'), t.h('Q4'))->>'status' = 'invalid_grant', 'reuse: current refresh no longer works');
  PERFORM t.ok(NOT public._proposal_token_ok(_tid), 'reuse: pending proposals of the connection are blocked');

  -- 10. Refresh presented by another client revokes; expired refresh fails.
  INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, expires_at) VALUES
    (t.h('code10'), 'client_dcr_000000001', _user, _trip, '{read}', _cb, _ch, now() + interval '60 seconds'),
    (t.h('code11'), 'client_dcr_000000001', _user, _trip, '{read}', _cb, _ch, now() + interval '60 seconds');
  _tid := (public.oauth_exchange_code(t.h('code10'), 'client_dcr_000000001', NULL, _cb, _v, NULL, t.h('C1'), t.h('P1'))->>'token_id')::uuid;
  -- (Separate statements: a subquery in the same statement would read the snapshot from before the call.)
  _r := public.oauth_rotate_refresh(t.h('P1'), 'client_static_000001', t.h('s3cret'), t.h('C2'), t.h('P2'));
  PERFORM t.ok(_r->>'status' = 'invalid_grant', 'refresh from another client -> invalid_grant');
  PERFORM t.ok((SELECT revoked_at IS NOT NULL FROM public.api_tokens WHERE id = _tid), 'refresh from another client -> connection revoked');
  _tid2 := (public.oauth_exchange_code(t.h('code11'), 'client_dcr_000000001', NULL, _cb, _v, NULL, t.h('D1'), t.h('E1'))->>'token_id')::uuid;
  UPDATE public.api_tokens SET refresh_expires_at = now() - interval '1 second' WHERE id = _tid2;
  PERFORM t.ok(public.oauth_rotate_refresh(t.h('E1'), 'client_dcr_000000001', NULL, t.h('D2'), t.h('E2'))->>'status' = 'invalid_grant', 'expired refresh -> invalid_grant');

  -- 11. A user revoking the connection in the app (revoked_at, as revokeApiToken does) stops refresh.
  UPDATE public.api_tokens SET refresh_expires_at = now() + interval '1 day', revoked_at = now() WHERE id = _tid2;
  PERFORM t.ok(public.oauth_rotate_refresh(t.h('E1'), 'client_dcr_000000001', NULL, t.h('D2'), t.h('E2'))->>'status' = 'invalid_grant', 'revoked connection cannot refresh');

  -- 12. Bad input never reaches the tables.
  PERFORM t.ok(public.oauth_exchange_code('nothex', 'x', NULL, _cb, _v, NULL, t.h('Z1'), t.h('Z2'))->>'status' = 'invalid_request', 'exchange: malformed hash -> invalid_request');
  PERFORM t.ok(public.oauth_exchange_code(t.h('c'), 'x', NULL, _cb, 'short', NULL, t.h('Z1'), t.h('Z2'))->>'status' = 'invalid_request', 'exchange: short verifier -> invalid_request');
  PERFORM t.ok(public.oauth_exchange_code(t.h('c'), 'x', NULL, _cb, _v, NULL, t.h('Z1'), t.h('Z1'))->>'status' = 'invalid_request', 'exchange: same access and refresh hash -> invalid_request');
  PERFORM t.ok(public.oauth_rotate_refresh(t.h('Q9'), 'x', NULL, t.h('Z1'), t.h('Q9'))->>'status' = 'invalid_request', 'rotate: new refresh = old -> invalid_request');
  PERFORM t.ok(public.oauth_exchange_code(t.h('never-issued'), 'client_dcr_000000001', NULL, _cb, _v, NULL, t.h('Z1'), t.h('Z2'))->>'status' = 'invalid_grant', 'exchange: unknown code -> invalid_grant');
END $$;

-- 13. Table constraints (each must fail).
DO $$
DECLARE _trip uuid := '11111111-1111-4111-8111-111111111111'; _user uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  _cases text[] := ARRAY[
    $q$INSERT INTO public.api_tokens (user_id, token_hash, label, trip_id, expires_at, kind) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'x1', 'l', '11111111-1111-4111-8111-111111111111', now(), 'oauth')$q$,
    $q$INSERT INTO public.api_tokens (user_id, token_hash, label, expires_at, refresh_hash) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'x2', 'l', now(), repeat('a', 64))$q$,
    $q$INSERT INTO public.api_tokens (user_id, token_hash, label, expires_at, kind) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'x3', 'l', now(), 'other')$q$,
    $q$INSERT INTO public.oauth_clients (id, client_name, redirect_uris) VALUES ('client_bad_uri_00001', 'x', ARRAY['http://evil.example/cb'])$q$,
    $q$INSERT INTO public.oauth_clients (id, client_name, redirect_uris) VALUES ('client_bad_uri_00002', 'x', ARRAY['https://x.example/cb#frag'])$q$,
    $q$INSERT INTO public.oauth_clients (id, client_name, redirect_uris, kind) VALUES ('client_no_secret_001', 'x', ARRAY['https://x.example/cb'], 'static')$q$,
    $q$INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, expires_at) VALUES (repeat('b', 64), 'client_dcr_000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', '{read}', 'https://claude.ai/api/mcp/auth_callback', repeat('c', 43), now() + interval '1 hour')$q$,
    $q$INSERT INTO public.oauth_codes (code_hash, client_id, user_id, trip_id, scopes, redirect_uri, code_challenge, expires_at) VALUES (repeat('d', 64), 'client_dcr_000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', '{admin}', 'https://claude.ai/api/mcp/auth_callback', repeat('c', 43), now() + interval '1 minute')$q$
  ];
  _q text; _failed boolean;
BEGIN
  FOREACH _q IN ARRAY _cases LOOP
    _failed := false;
    BEGIN EXECUTE _q; EXCEPTION WHEN check_violation OR foreign_key_violation OR not_null_violation THEN _failed := true; END;
    PERFORM t.ok(_failed, 'constraint rejects: ' || left(_q, 90));
  END LOOP;
  -- Allowed: a local test redirect (MCP Inspector) and a plain PAT insert as createApiToken does it.
  INSERT INTO public.oauth_clients (id, client_name, redirect_uris) VALUES ('client_localhost_001', 'Inspector', ARRAY['http://localhost:6274/oauth/callback']);
  INSERT INTO public.api_tokens (user_id, token_hash, label, trip_id, scopes, expires_at)
    VALUES (_user, t.h('new-pat'), 'ChatGPT', _trip, '{read}', now() + interval '90 days');
  PERFORM t.ok((SELECT kind FROM public.api_tokens WHERE token_hash = t.h('new-pat')) = 'pat', 'new PAT insert without kind -> pat');
  PERFORM t.ok((SELECT status FROM public.api_resolve_token(t.h('new-pat'), NULL)) = 'ok', 'new PAT resolves');
END $$;
RESET ROLE;
