-- 0023_trip_membership.sql
-- A non-owner member leaves a trip, and the owner removes a member. Both are SECURITY DEFINER:
-- the members' UPDATE policy WITH CHECK blocks a member removing themselves, and a client cannot
-- revoke api_tokens. auth.uid() is still the caller's JWT subject inside these functions, so the
-- trips_guard_protected_columns trigger (0020) keeps judging the real caller.
-- Both functions also revoke the departing member's API tokens for THIS trip only (trip_id = ...),
-- so rejoining through the share link does not revive an old token. Tokens without a trip_id
-- (legacy) are not touched.

CREATE OR REPLACE FUNCTION public.leave_trip(_trip_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _uid uuid := auth.uid();
  _n integer;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.trips WHERE id = _trip_id AND owner_id = _uid) THEN
    RAISE EXCEPTION 'the owner cannot leave the trip; delete it instead' USING ERRCODE = '42501';
  END IF;
  UPDATE public.trips
     SET shared_user_ids = array_remove(shared_user_ids, _uid)
   WHERE id = _trip_id AND _uid = ANY (shared_user_ids);
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n = 0 THEN
    -- same answer for "no such trip" and "not a member": no trip-id probing
    RAISE EXCEPTION 'not a member of this trip' USING ERRCODE = '42501';
  END IF;
  UPDATE public.api_tokens
     SET revoked_at = now()
   WHERE user_id = _uid AND trip_id = _trip_id AND revoked_at IS NULL;
END $$;

CREATE OR REPLACE FUNCTION public.remove_trip_member(_trip_id uuid, _user_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _uid uuid := auth.uid();
  _n integer;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.trips WHERE id = _trip_id AND owner_id = _uid) THEN
    RAISE EXCEPTION 'only the trip owner can remove members' USING ERRCODE = '42501';
  END IF;
  IF _user_id IS NULL OR _user_id = _uid THEN
    RAISE EXCEPTION 'the owner cannot be removed' USING ERRCODE = '22023';
  END IF;
  UPDATE public.trips
     SET shared_user_ids = array_remove(shared_user_ids, _user_id)
   WHERE id = _trip_id AND _user_id = ANY (shared_user_ids);
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n = 0 THEN
    RAISE EXCEPTION 'not a member of this trip' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.api_tokens
     SET revoked_at = now()
   WHERE user_id = _user_id AND trip_id = _trip_id AND revoked_at IS NULL;
END $$;

REVOKE ALL ON FUNCTION public.leave_trip(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_trip_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_trip(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_trip_member(uuid, uuid) TO authenticated;
