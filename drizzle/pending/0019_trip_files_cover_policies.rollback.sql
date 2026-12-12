-- Rollback for 0018_trips_cover_photo_path.sql and 0019_trip_files_cover_policies.sql (trip cover photo).
-- Drops only what those two added: the three trip-files cover policies and trips.cover_photo_path.
-- The staging policy ("trip members stage document files"), rec-photos policies and every other
-- object are not touched.
--
-- TWO SEPARATE THINGS — undoing one does not undo the other:
--   (A) the policies and the column in the database -> this file removes them.
--   (B) the Drizzle registration of 0018 / 0019 -> drizzle/migrations/0018_*.sql and 0019_*.sql,
--       their entries in meta/_journal.json, meta/0018_snapshot.json, meta/0019_snapshot.json, and one
--       row each in drizzle.__drizzle_migrations (hash of the file, created_at = the journal's "when").
-- Drizzle runs every journal entry whose "when" is newer than the newest created_at row. While 0018 /
-- 0019 stay in the journal on main, the next migrate could re-apply them.
-- Full, consistent rollback, in this order:
--   1. Revert the application code (cover upload / display) and the Drizzle registration files on main
--      (git revert), then Publish. The app then no longer reads or writes cover_photo_path.
--   2. Run this file.
--   3. Delete the two tracking rows:  DELETE FROM drizzle.__drizzle_migrations
--        WHERE (hash, created_at) IN (('<sha256 of 0018 file>', <0018 when>), ('<sha256 of 0019 file>', <0019 when>));
--      (Harmless to leave, but deleting restores the exact original state.)
-- DATA: dropping the column loses every trip's cover choice. The image files stay in
--   trip-files/{trip_id}/cover/ and become unreachable for clients (no policy); remove them with the
--   service role if wanted:  storage.from('trip-files').remove([...]) for names matching '<uuid>/cover/%'.

BEGIN;

DROP POLICY IF EXISTS "trip_files_cover_insert" ON storage.objects;
DROP POLICY IF EXISTS "trip_files_cover_select" ON storage.objects;
DROP POLICY IF EXISTS "trip_files_cover_delete" ON storage.objects;

ALTER TABLE public.trips DROP COLUMN IF EXISTS cover_photo_path;

COMMIT;
