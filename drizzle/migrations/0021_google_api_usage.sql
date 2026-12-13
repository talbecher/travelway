-- Per-user daily counters for Google Places requests, plus one global row (the all-zero uuid,
-- kind 'all'). consume_google_quota reserves units atomically before a server function calls
-- Google: the row lock taken by ON CONFLICT ... DO UPDATE ... WHERE keeps concurrent calls under
-- the limit. Limits are passed in by server code (src/lib/google-quota.ts); SQL only checks ranges.
-- service_role only: clients have no grants on the table or the function, so a user cannot burn
-- the global budget with direct calls. Nothing calls this yet (wired up in a later change).
CREATE TABLE IF NOT EXISTS public.google_api_usage (
  scope uuid NOT NULL,     -- user id, or the all-zero uuid for the global row
  day date NOT NULL,       -- UTC day
  kind text NOT NULL,
  units integer NOT NULL CHECK (units >= 0),
  PRIMARY KEY (scope, day, kind)
);
ALTER TABLE public.google_api_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.google_api_usage FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.google_api_usage TO service_role;

CREATE OR REPLACE FUNCTION public.consume_google_quota(
  _user uuid, _kind text, _units int, _user_limit int, _global_limit int)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  _day date := (now() AT TIME ZONE 'UTC')::date;
  _global constant uuid := '00000000-0000-0000-0000-000000000000';
  _n int;
BEGIN
  IF _user IS NULL OR _user = _global OR _kind !~ '^[a-z_]{1,32}$'
     OR _units NOT BETWEEN 1 AND 10 OR _user_limit < _units OR _user_limit > 100000
     OR _global_limit < _units OR _global_limit > 10000000 THEN
    RETURN 'invalid';
  END IF;
  INSERT INTO public.google_api_usage AS u (scope, day, kind, units) VALUES (_user, _day, _kind, _units)
    ON CONFLICT (scope, day, kind) DO UPDATE SET units = u.units + EXCLUDED.units
    WHERE u.units + EXCLUDED.units <= _user_limit
    RETURNING u.units INTO _n;
  IF _n IS NULL THEN RETURN 'user_limit'; END IF;
  INSERT INTO public.google_api_usage AS u (scope, day, kind, units) VALUES (_global, _day, 'all', _units)
    ON CONFLICT (scope, day, kind) DO UPDATE SET units = u.units + EXCLUDED.units
    WHERE u.units + EXCLUDED.units <= _global_limit
    RETURNING u.units INTO _n;
  IF _n IS NULL THEN
    UPDATE public.google_api_usage SET units = units - _units WHERE scope = _user AND day = _day AND kind = _kind;
    RETURN 'global_limit';
  END IF;
  RETURN 'ok';
END $$;
REVOKE ALL ON FUNCTION public.consume_google_quota(uuid, text, int, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_google_quota(uuid, text, int, int, int) TO service_role;
