-- 0027_oauth_connections.sql
-- Storage for OAuth connections (MCP connector without copying a token). Server only.
--
-- An OAuth connection is ONE row in api_tokens (kind = 'oauth'): token_hash is the current access
-- token, so api_resolve_token, the proposal functions and _proposal_token_ok keep working unchanged,
-- and proposals keep pointing at the same token_id across refreshes. A refresh replaces token_hash
-- and refresh_hash in place. Existing tokens get kind = 'pat' and are not changed in any other way.
--
-- New objects:
--   oauth_clients          registered clients (dynamic registration or a static client with a secret)
--   oauth_codes            single-use authorization codes (hash only), PKCE S256 challenge, 10 min max
--   oauth_retired_refresh  refresh hashes already rotated out, for reuse detection
--   oauth_exchange_code    code -> new connection, atomically (code consumed on every attempt)
--   oauth_rotate_refresh   refresh -> new access + refresh, atomically; reuse of a rotated refresh
--                          revokes the connection (60-second grace for a client's parallel retry)
-- Everything is service_role only: RLS on with no policies, no client grants, no client EXECUTE.
-- No existing function is changed. Re-runnable.

-- ---------- helpers ----------
CREATE OR REPLACE FUNCTION public._oauth_redirect_uris_ok(_uris text[])
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT cardinality(_uris) BETWEEN 1 AND 10
     AND NOT EXISTS (
       SELECT 1 FROM unnest(_uris) u
       WHERE u IS NULL OR char_length(u) > 2000 OR position('#' IN u) > 0
          OR NOT (u ~ '^https://[^/?#]+' OR u ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]{1,5})?(/|$)'))
$$;

CREATE OR REPLACE FUNCTION public._oauth_scopes_ok(_scopes text[])
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT cardinality(_scopes) BETWEEN 1 AND 10
     AND _scopes <@ ARRAY['read', 'read_checklist', 'propose_day', 'propose_checklist',
                          'upload_documents', 'propose_itinerary', 'propose_expenses']::text[]
$$;

-- RFC 7636 S256: BASE64URL(SHA256(verifier)) without padding.
CREATE OR REPLACE FUNCTION public._oauth_pkce_s256(_verifier text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT rtrim(translate(encode(sha256(convert_to(_verifier, 'UTF8')), 'base64'), '+/', '-_'), '=')
$$;

-- ---------- tables ----------
CREATE TABLE IF NOT EXISTS public.oauth_clients (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{16,64}$'),
  client_name text NOT NULL CHECK (char_length(btrim(client_name)) BETWEEN 1 AND 100),
  redirect_uris text[] NOT NULL CHECK (public._oauth_redirect_uris_ok(redirect_uris)),
  kind text NOT NULL DEFAULT 'dcr' CHECK (kind IN ('dcr', 'static')),
  secret_hash text CHECK (secret_hash IS NULL OR secret_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  CONSTRAINT oauth_clients_secret_kind CHECK ((kind = 'static') = (secret_hash IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.oauth_codes (
  code_hash text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  client_id text NOT NULL REFERENCES public.oauth_clients(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  scopes text[] NOT NULL CHECK (public._oauth_scopes_ok(scopes)),
  redirect_uri text NOT NULL CHECK (public._oauth_redirect_uris_ok(ARRAY[redirect_uri])),
  code_challenge text NOT NULL CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  resource text CHECK (resource IS NULL OR char_length(resource) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  token_id uuid REFERENCES public.api_tokens(id) ON DELETE SET NULL,
  CONSTRAINT oauth_codes_short_lived CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes')
);
CREATE INDEX IF NOT EXISTS oauth_codes_expires_idx ON public.oauth_codes (expires_at);

-- ---------- api_tokens: one row per OAuth connection ----------
ALTER TABLE public.api_tokens ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'pat';
ALTER TABLE public.api_tokens ADD COLUMN IF NOT EXISTS oauth_client_id text;
ALTER TABLE public.api_tokens ADD COLUMN IF NOT EXISTS refresh_hash text;
ALTER TABLE public.api_tokens ADD COLUMN IF NOT EXISTS refresh_expires_at timestamptz;

ALTER TABLE public.api_tokens DROP CONSTRAINT IF EXISTS api_tokens_oauth_client_fk;
ALTER TABLE public.api_tokens ADD CONSTRAINT api_tokens_oauth_client_fk
  FOREIGN KEY (oauth_client_id) REFERENCES public.oauth_clients(id) ON DELETE CASCADE;
ALTER TABLE public.api_tokens DROP CONSTRAINT IF EXISTS api_tokens_kind_fields;
ALTER TABLE public.api_tokens ADD CONSTRAINT api_tokens_kind_fields CHECK (
  (kind = 'pat' AND oauth_client_id IS NULL AND refresh_hash IS NULL AND refresh_expires_at IS NULL)
  OR (kind = 'oauth' AND oauth_client_id IS NOT NULL AND trip_id IS NOT NULL
      AND refresh_hash ~ '^[0-9a-f]{64}$' AND refresh_expires_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS api_tokens_refresh_hash_key ON public.api_tokens (refresh_hash) WHERE refresh_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.oauth_retired_refresh (
  refresh_hash text PRIMARY KEY CHECK (refresh_hash ~ '^[0-9a-f]{64}$'),
  token_id uuid NOT NULL REFERENCES public.api_tokens(id) ON DELETE CASCADE,
  retired_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_retired_refresh_token_idx ON public.oauth_retired_refresh (token_id);

-- ---------- service_role only ----------
ALTER TABLE public.oauth_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_retired_refresh ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oauth_clients, public.oauth_codes, public.oauth_retired_refresh FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.oauth_clients, public.oauth_codes, public.oauth_retired_refresh TO service_role;

-- ---------- code exchange ----------
-- Hashes are SHA-256 hex of the raw values, computed by the server (raw tokens never reach SQL).
-- Every failure answers the same 'invalid_grant'. The code is consumed on the first attempt,
-- successful or not; presenting a consumed code revokes the connection it created (RFC 6749 10.5).
CREATE OR REPLACE FUNCTION public.oauth_exchange_code(
  _code_hash text, _client_id text, _client_secret_hash text, _redirect_uri text, _code_verifier text,
  _resource text, _access_hash text, _refresh_hash text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  _c public.oauth_codes%ROWTYPE;
  _cl public.oauth_clients%ROWTYPE;
  _token_id uuid;
  _now timestamptz := now();
  _access_exp timestamptz := now() + interval '30 days';
  _refresh_exp timestamptz := now() + interval '90 days';
BEGIN
  IF _code_hash IS NULL OR _code_hash !~ '^[0-9a-f]{64}$'
     OR _access_hash IS NULL OR _access_hash !~ '^[0-9a-f]{64}$'
     OR _refresh_hash IS NULL OR _refresh_hash !~ '^[0-9a-f]{64}$'
     OR _access_hash = _refresh_hash
     OR _code_verifier IS NULL OR _code_verifier !~ '^[A-Za-z0-9._~-]{43,128}$' THEN
    RETURN jsonb_build_object('status', 'invalid_request');
  END IF;

  -- Housekeeping: codes are kept one day after expiry (enough for reuse detection).
  DELETE FROM public.oauth_codes WHERE expires_at < _now - interval '1 day';

  SELECT * INTO _c FROM public.oauth_codes WHERE code_hash = _code_hash FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'invalid_grant'); END IF;

  IF _c.used_at IS NOT NULL THEN
    IF _c.token_id IS NOT NULL THEN
      UPDATE public.api_tokens SET revoked_at = _now WHERE id = _c.token_id AND revoked_at IS NULL;
    END IF;
    RETURN jsonb_build_object('status', 'invalid_grant');
  END IF;
  UPDATE public.oauth_codes SET used_at = _now WHERE code_hash = _code_hash;

  IF _c.expires_at <= _now OR _c.client_id IS DISTINCT FROM _client_id OR _c.redirect_uri IS DISTINCT FROM _redirect_uri
     OR (_c.resource IS NOT NULL AND _c.resource IS DISTINCT FROM _resource)
     OR public._oauth_pkce_s256(_code_verifier) <> _c.code_challenge THEN
    RETURN jsonb_build_object('status', 'invalid_grant');
  END IF;

  SELECT * INTO _cl FROM public.oauth_clients WHERE id = _c.client_id;
  IF NOT FOUND OR (_cl.kind = 'static' AND _cl.secret_hash IS DISTINCT FROM _client_secret_hash) THEN
    RETURN jsonb_build_object('status', 'invalid_grant');
  END IF;

  -- Live access to the trip at exchange time (the same rule as api_resolve_token).
  IF NOT EXISTS (SELECT 1 FROM public.trips tr WHERE tr.id = _c.trip_id
                 AND (tr.owner_id = _c.user_id OR _c.user_id = ANY(tr.shared_user_ids))) THEN
    RETURN jsonb_build_object('status', 'invalid_grant');
  END IF;

  INSERT INTO public.api_tokens (user_id, token_hash, label, trip_id, scopes, expires_at,
                                 kind, oauth_client_id, refresh_hash, refresh_expires_at)
  VALUES (_c.user_id, _access_hash, _cl.client_name, _c.trip_id, _c.scopes, _access_exp,
          'oauth', _cl.id, _refresh_hash, _refresh_exp)
  RETURNING id INTO _token_id;

  UPDATE public.oauth_codes SET token_id = _token_id WHERE code_hash = _code_hash;
  UPDATE public.oauth_clients SET last_used_at = _now WHERE id = _cl.id;

  RETURN jsonb_build_object('status', 'ok', 'token_id', _token_id, 'trip_id', _c.trip_id, 'scopes', to_jsonb(_c.scopes),
                            'expires_at', _access_exp, 'refresh_expires_at', _refresh_exp);
END $$;

-- ---------- refresh rotation ----------
-- Replaces the access and refresh hashes of the same api_tokens row, so proposals keep their
-- token_id. A refresh that was already rotated out revokes the connection, unless it was rotated
-- less than 60 seconds ago (a client retrying in parallel): then it only fails.
CREATE OR REPLACE FUNCTION public.oauth_rotate_refresh(
  _refresh_hash text, _client_id text, _client_secret_hash text, _new_access_hash text, _new_refresh_hash text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  _t public.api_tokens%ROWTYPE;
  _cl public.oauth_clients%ROWTYPE;
  _r public.oauth_retired_refresh%ROWTYPE;
  _now timestamptz := now();
  _access_exp timestamptz := now() + interval '30 days';
  _refresh_exp timestamptz := now() + interval '90 days';
BEGIN
  IF _refresh_hash IS NULL OR _refresh_hash !~ '^[0-9a-f]{64}$'
     OR _new_access_hash IS NULL OR _new_access_hash !~ '^[0-9a-f]{64}$'
     OR _new_refresh_hash IS NULL OR _new_refresh_hash !~ '^[0-9a-f]{64}$'
     OR _new_access_hash = _new_refresh_hash OR _new_refresh_hash = _refresh_hash THEN
    RETURN jsonb_build_object('status', 'invalid_request');
  END IF;

  SELECT * INTO _t FROM public.api_tokens WHERE refresh_hash = _refresh_hash FOR UPDATE;
  IF NOT FOUND THEN
    SELECT * INTO _r FROM public.oauth_retired_refresh WHERE refresh_hash = _refresh_hash;
    IF FOUND AND _r.retired_at < _now - interval '60 seconds' THEN
      UPDATE public.api_tokens SET revoked_at = _now WHERE id = _r.token_id AND revoked_at IS NULL;
    END IF;
    RETURN jsonb_build_object('status', 'invalid_grant');
  END IF;

  IF _t.kind <> 'oauth' OR _t.revoked_at IS NOT NULL OR _t.refresh_expires_at <= _now THEN
    RETURN jsonb_build_object('status', 'invalid_grant');
  END IF;

  SELECT * INTO _cl FROM public.oauth_clients WHERE id = _t.oauth_client_id;
  IF NOT FOUND OR _t.oauth_client_id IS DISTINCT FROM _client_id
     OR (_cl.kind = 'static' AND _cl.secret_hash IS DISTINCT FROM _client_secret_hash) THEN
    -- Someone else is holding this connection's refresh token: end the connection.
    UPDATE public.api_tokens SET revoked_at = _now WHERE id = _t.id;
    RETURN jsonb_build_object('status', 'invalid_grant');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.trips tr WHERE tr.id = _t.trip_id
                 AND (tr.owner_id = _t.user_id OR _t.user_id = ANY(tr.shared_user_ids))) THEN
    UPDATE public.api_tokens SET revoked_at = _now WHERE id = _t.id;
    RETURN jsonb_build_object('status', 'invalid_grant');
  END IF;

  INSERT INTO public.oauth_retired_refresh (refresh_hash, token_id, retired_at) VALUES (_refresh_hash, _t.id, _now);
  DELETE FROM public.oauth_retired_refresh WHERE token_id = _t.id AND retired_at < _now - interval '90 days';

  UPDATE public.api_tokens
     SET token_hash = _new_access_hash, expires_at = _access_exp,
         refresh_hash = _new_refresh_hash, refresh_expires_at = _refresh_exp
   WHERE id = _t.id;
  UPDATE public.oauth_clients SET last_used_at = _now WHERE id = _cl.id;

  RETURN jsonb_build_object('status', 'ok', 'token_id', _t.id, 'trip_id', _t.trip_id, 'scopes', to_jsonb(_t.scopes),
                            'expires_at', _access_exp, 'refresh_expires_at', _refresh_exp);
END $$;

REVOKE ALL ON FUNCTION public.oauth_exchange_code(text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oauth_rotate_refresh(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._oauth_redirect_uris_ok(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._oauth_scopes_ok(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._oauth_pkce_s256(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oauth_exchange_code(text, text, text, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.oauth_rotate_refresh(text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public._oauth_redirect_uris_ok(text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public._oauth_scopes_ok(text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public._oauth_pkce_s256(text) TO service_role;
