-- Rollback for 0021_google_api_usage.sql. Drops only consume_google_quota and the
-- google_api_usage table; every other object is untouched.
--
-- TWO SEPARATE THINGS, as in 0019/0020's rollback:
--   (A) the function and table in the database -> this file.
--   (B) the Drizzle registration: drizzle/migrations/0021_*.sql, its _journal.json entry,
--       meta/0021_snapshot.json, and one row in drizzle.__drizzle_migrations.
-- While 0021 stays in the journal on main, the next migrate could re-apply it. Full rollback:
--   1. First revert any application code that calls consume_google_quota (none in 0021 itself);
--      otherwise those server functions fail closed and stop calling Google. Then git revert the
--      registration files on main, and Publish.
--   2. Run this file.
--   3. Optional: DELETE FROM drizzle.__drizzle_migrations WHERE hash = '<sha256 of the 0021 file>';
-- DATA: dropping the table loses the usage counters (only daily counts; nothing else).

BEGIN;
DROP FUNCTION IF EXISTS public.consume_google_quota(uuid, text, int, int, int);
DROP TABLE IF EXISTS public.google_api_usage;
COMMIT;
