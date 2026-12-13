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
