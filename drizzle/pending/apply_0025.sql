-- 0025_get_trip_members.sql
-- Member names for the trip members list. auth.users is not readable by clients, so this is a
-- SECURITY DEFINER read that returns ONLY: user id, a display name (full_name, else name, from the
-- Google profile metadata, cut to 80 characters), whether the user is the owner, and the join order
-- (owner 0, then shared_user_ids order). No email, no avatar, no other metadata.
-- A caller who is not signed in, or cannot access the trip (can_access_trip), gets 0 rows, not an
-- error, so the function cannot be used to probe whether a trip id exists.

CREATE OR REPLACE FUNCTION public.get_trip_members(_trip_id uuid)
RETURNS TABLE (user_id uuid, display_name text, is_owner boolean, join_order integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_trip(_trip_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
  WITH m AS (
    SELECT t.owner_id AS uid, 0 AS ord, true AS owner_flag
      FROM public.trips t WHERE t.id = _trip_id
    UNION ALL
    SELECT s.uid, s.ord::integer, false
      FROM public.trips t,
           unnest(t.shared_user_ids) WITH ORDINALITY AS s(uid, ord)
     WHERE t.id = _trip_id AND s.uid IS DISTINCT FROM t.owner_id
  )
  SELECT m.uid,
         left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'), 80),
         m.owner_flag,
         m.ord
    FROM m
    LEFT JOIN auth.users u ON u.id = m.uid
   ORDER BY m.ord;
END $$;

REVOKE ALL ON FUNCTION public.get_trip_members(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_trip_members(uuid) TO authenticated;
