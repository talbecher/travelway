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
