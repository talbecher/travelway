-- Rollback for 0025_get_trip_members.sql. Drops only the function; no data is changed.
--
-- TWO SEPARATE THINGS, as in 0019/0020/0023:
--   (A) the function in the database -> this file.
--   (B) the Drizzle registration: drizzle/migrations/0025_*.sql, its _journal.json entry,
--       meta/0025_snapshot.json, and one row in drizzle.__drizzle_migrations.
-- While 0025 stays in the journal on main, the next migrate could re-apply it. Full rollback:
--   1. git revert the registration files on main (and the UI that calls get_trip_members), then Publish.
--   2. Run this file.
--   3. Optional: DELETE FROM drizzle.__drizzle_migrations WHERE hash = '<sha256 of the 0025 file>';

BEGIN;
DROP FUNCTION IF EXISTS public.get_trip_members(uuid);
COMMIT;
