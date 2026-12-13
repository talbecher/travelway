-- Rollback for 0020_trips_guard_protected_columns.sql. Drops only the trigger and its function;
-- RLS policies, claim_share and every other object are untouched. After this, members can again
-- change owner_id / share_token / shared_user_ids (the original hole).
--
-- TWO SEPARATE THINGS, as in 0019's rollback:
--   (A) the trigger and function in the database -> this file.
--   (B) the Drizzle registration: drizzle/migrations/0020_*.sql, its _journal.json entry,
--       meta/0020_snapshot.json, and one row in drizzle.__drizzle_migrations.
-- While 0020 stays in the journal on main, the next migrate could re-apply it. Full rollback:
--   1. git revert the registration files on main, then Publish.
--   2. Run this file.
--   3. Optional: DELETE FROM drizzle.__drizzle_migrations WHERE hash = '<sha256 of the 0020 file>';
-- No data is changed by either direction.

BEGIN;
DROP TRIGGER IF EXISTS trips_guard_protected_columns ON public.trips;
DROP FUNCTION IF EXISTS public.trips_guard_protected_columns();
COMMIT;
