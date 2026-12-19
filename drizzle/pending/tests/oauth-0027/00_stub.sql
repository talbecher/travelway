-- Test-only stand-in for the production objects 0027 touches. Not a migration. Never run in production.
-- Roles as in Supabase, including its default privileges (new tables and functions are granted to
-- anon and authenticated), so the test proves that 0027 revokes them.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

CREATE TABLE public.trips (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL DEFAULT 't',
  owner_id uuid NOT NULL, shared_user_ids uuid[] NOT NULL DEFAULT '{}');
GRANT ALL ON public.trips TO service_role;
CREATE TABLE public.api_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  label text NOT NULL,
  trip_id uuid REFERENCES public.trips(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_used_at timestamptz
);
CREATE INDEX api_tokens_user_idx ON public.api_tokens(user_id);
REVOKE ALL ON public.api_tokens FROM anon, authenticated;
GRANT ALL ON public.api_tokens TO service_role;
ALTER TABLE public.api_tokens ENABLE ROW LEVEL SECURITY;
-- No policies: only the server role can read or write tokens.
CREATE OR REPLACE FUNCTION public.api_resolve_token(_hash text, _trip_id uuid)
RETURNS TABLE(status text, token_user_id uuid, resolved_trip_id uuid)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  _t public.api_tokens%ROWTYPE;
  _trip uuid;
BEGIN
  SELECT * INTO _t FROM public.api_tokens t WHERE t.token_hash = _hash;
  IF NOT FOUND THEN RETURN QUERY SELECT 'invalid'::text, NULL::uuid, NULL::uuid; RETURN; END IF;
  IF _t.revoked_at IS NOT NULL THEN RETURN QUERY SELECT 'revoked'::text, NULL::uuid, NULL::uuid; RETURN; END IF;
  IF _t.expires_at <= now() THEN RETURN QUERY SELECT 'expired'::text, NULL::uuid, NULL::uuid; RETURN; END IF;

  IF _t.trip_id IS NOT NULL THEN
    IF _trip_id IS NOT NULL AND _trip_id <> _t.trip_id THEN
      RETURN QUERY SELECT 'scope_mismatch'::text, NULL::uuid, NULL::uuid; RETURN;
    END IF;
    _trip := _t.trip_id;
  ELSE
    IF _trip_id IS NULL THEN RETURN QUERY SELECT 'missing_trip'::text, NULL::uuid, NULL::uuid; RETURN; END IF;
    _trip := _trip_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.trips tr
    WHERE tr.id = _trip AND (tr.owner_id = _t.user_id OR _t.user_id = ANY(tr.shared_user_ids))
  ) THEN
    RETURN QUERY SELECT 'no_access'::text, NULL::uuid, NULL::uuid; RETURN;
  END IF;

  UPDATE public.api_tokens SET last_used_at = now()
  WHERE id = _t.id AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes');

  RETURN QUERY SELECT 'ok'::text, _t.user_id, _trip;
END $$;
REVOKE ALL ON FUNCTION public.api_resolve_token(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_resolve_token(text, uuid) TO service_role;
ALTER TABLE public.api_tokens ADD COLUMN IF NOT EXISTS scopes text[] NOT NULL DEFAULT '{read}';
CREATE OR REPLACE FUNCTION public._proposal_token_ok(_token_id uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.api_tokens t WHERE t.id = _token_id
    AND t.revoked_at IS NULL AND t.expires_at > now() AND 'propose_day' = ANY(t.scopes))
$$;

-- Seed: one owner, one trip, one legacy PAT created before 0027.
INSERT INTO public.trips (id, owner_id) VALUES ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
INSERT INTO public.api_tokens (user_id, token_hash, label, trip_id, expires_at, scopes)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', encode(sha256('legacy-pat'), 'hex'), 'ChatGPT',
        '11111111-1111-4111-8111-111111111111', now() + interval '30 days', '{read,propose_day}');
