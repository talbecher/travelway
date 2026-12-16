-- TravelWay: drizzle/migrations 0018-0021 only as one idempotent script, in order.
-- Generated from the repository files; only these changes were made to them:
--   CREATE TABLE / CREATE [UNIQUE] INDEX / ADD COLUMN get IF NOT EXISTS;
--   every CREATE POLICY / CREATE TRIGGER is preceded by DROP ... IF EXISTS of the same name;
--   DROP POLICY gets IF EXISTS.
-- No UPDATE/DELETE/INSERT of existing rows. One transaction: any error changes nothing.
-- Re-running is safe; functions end at the latest definition (later sections replace earlier ones).
BEGIN;

-- ================= 0018_trips_cover_photo_path.sql =================
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS cover_photo_path text NULL;

-- ================= 0019_trip_files_cover_policies.sql =================
-- Trip cover photo: trip members may upload, read (signed URLs) and delete files directly under
-- trip-files/{trip_id}/cover/{file}. No UPDATE (a new photo is a new file). Existing policies and
-- other buckets are untouched; the staging INSERT policy keeps working (INSERT policies are OR'ed,
-- and these never match a staging/... path: it has 3 folders, these require exactly 2).
--
-- The uuid cast runs only inside CASE, after the regex matched: AND does not fix an evaluation
-- order, CASE does (its condition is evaluated before its THEN branch), and the cast depends on the
-- row's name, so it cannot be constant-folded ahead of the condition. A path whose first folder is
-- not a uuid (or is NULL) gives false, never a cast error.
DROP POLICY IF EXISTS "trip_files_cover_insert" ON storage.objects;
CREATE POLICY "trip_files_cover_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'trip-files'
    AND array_length(storage.foldername(name), 1) = 2
    AND (storage.foldername(name))[2] = 'cover'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN public.can_access_trip(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );
DROP POLICY IF EXISTS "trip_files_cover_select" ON storage.objects;
CREATE POLICY "trip_files_cover_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'trip-files'
    AND array_length(storage.foldername(name), 1) = 2
    AND (storage.foldername(name))[2] = 'cover'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN public.can_access_trip(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );
DROP POLICY IF EXISTS "trip_files_cover_delete" ON storage.objects;
CREATE POLICY "trip_files_cover_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'trip-files'
    AND array_length(storage.foldername(name), 1) = 2
    AND (storage.foldername(name))[2] = 'cover'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN public.can_access_trip(((storage.foldername(name))[1])::uuid)
      ELSE false
    END
  );

-- ================= 0020_trips_guard_protected_columns.sql =================
-- Members may edit a trip's details, but only its owner may change who owns it, its share link and
-- its member list. A non-owner may only add or remove themselves in shared_user_ids (claim_share
-- appends the joiner; a future leave_trip removes the caller); every other member stays as is, in order.
-- Independent of the UPDATE policy's name: no policy is dropped or created here.
-- auth.uid() is the end user's JWT subject, also inside SECURITY DEFINER functions (claim_share).
-- When it is NULL (service_role key, SQL editor, migrations, Auth admin user deletion) the update
-- does not come from a trip member, and RLS/grants already decide; the trigger allows it.
CREATE OR REPLACE FUNCTION public.trips_guard_protected_columns()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN
    RETURN NEW;
  END IF;
  IF OLD.owner_id IS NOT DISTINCT FROM _uid THEN
    RETURN NEW;
  END IF;
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'only the trip owner can change owner_id' USING ERRCODE = '42501';
  END IF;
  IF NEW.share_token IS DISTINCT FROM OLD.share_token THEN
    RAISE EXCEPTION 'only the trip owner can change share_token' USING ERRCODE = '42501';
  END IF;
  IF array_remove(NEW.shared_user_ids, _uid) IS DISTINCT FROM array_remove(OLD.shared_user_ids, _uid) THEN
    RAISE EXCEPTION 'only the trip owner can change other members' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trips_guard_protected_columns ON public.trips;
CREATE TRIGGER trips_guard_protected_columns BEFORE UPDATE ON public.trips
  FOR EACH ROW EXECUTE FUNCTION public.trips_guard_protected_columns();
REVOKE ALL ON FUNCTION public.trips_guard_protected_columns() FROM PUBLIC, anon;

-- ================= 0021_google_api_usage.sql =================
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

NOTIFY pgrst, 'reload schema';
COMMIT;

