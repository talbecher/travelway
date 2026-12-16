-- Rollback for 0023_trip_membership.sql. Drops only the two functions; trips, api_tokens, RLS
-- policies, the 0020 trigger and every other object are untouched. No data is changed in either
-- direction (members already removed or tokens already revoked stay that way).
--
-- TWO SEPARATE THINGS, as in 0019/0020:
--   (A) the functions in the database -> this file.
--   (B) the Drizzle registration: drizzle/migrations/0023_*.sql, its _journal.json entry,
--       meta/0023_snapshot.json, and one row in drizzle.__drizzle_migrations.
-- While 0023 stays in the journal on main, the next migrate could re-apply it. Full rollback:
--   1. git revert the registration files on main, then Publish.
--   2. Run this file.
--   3. Optional: DELETE FROM drizzle.__drizzle_migrations WHERE hash = '<sha256 of the 0023 file>';
-- Code that calls leave_trip / remove_trip_member must be reverted first (it would fail without them).

BEGIN;
DROP FUNCTION IF EXISTS public.leave_trip(uuid);
DROP FUNCTION IF EXISTS public.remove_trip_member(uuid, uuid);
COMMIT;
