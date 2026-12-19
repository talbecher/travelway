-- Read only: which drizzle/migrations files are present in this database (by their objects).
WITH f AS (
  SELECT p.proname, p.pronargs, p.prosrc
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
), c AS (
  SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'
), t AS (
  SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
), tg AS (
  SELECT tgname FROM pg_trigger WHERE NOT tgisinternal
), pol AS (
  SELECT schemaname, tablename, policyname, coalesce(qual, '') AS qual, coalesce(with_check, '') AS chk
  FROM pg_policies
)
SELECT name, applied FROM (VALUES
  (0,  '0000_day_replace_proposals',
       EXISTS (SELECT 1 FROM t WHERE relname = 'day_replace_proposals')
       AND EXISTS (SELECT 1 FROM c WHERE table_name = 'api_tokens' AND column_name = 'scopes')
       AND EXISTS (SELECT 1 FROM tg WHERE tgname = 'day_replace_proposals_guard')
       AND EXISTS (SELECT 1 FROM f WHERE proname = 'apply_day_proposal')),
  (1,  '0001_proposal_quota_excludes_revoked',
       EXISTS (SELECT 1 FROM f WHERE proname = 'api_create_day_proposal' AND prosrc LIKE '%_proposal_token_ok(p.token_id)%')),
  (2,  '0002_checklist_proposals',
       EXISTS (SELECT 1 FROM t WHERE relname = 'checklist_proposals')
       AND EXISTS (SELECT 1 FROM tg WHERE tgname = 'checklist_proposals_guard')
       AND EXISTS (SELECT 1 FROM f WHERE proname = 'apply_checklist_proposal')),
  (3,  '0003_checklist_proposal_hardening',
       EXISTS (SELECT 1 FROM c WHERE table_name = 'checklist_proposals' AND column_name = 'payload_hash')
       AND EXISTS (SELECT 1 FROM f WHERE proname = '_checklist_token_live')),
  (4,  '0004_document_proposals_private_files',
       (SELECT count(*) FROM t WHERE relname IN ('document_proposals', 'document_uploads', 'document_files')) = 3
       AND EXISTS (SELECT 1 FROM c WHERE table_name = 'documents' AND column_name = 'file_path')
       AND EXISTS (SELECT 1 FROM tg WHERE tgname = 'documents_file_guard')
       AND EXISTS (SELECT 1 FROM f WHERE proname = 'server_upload_for_user')),
  (5,  '0005_trip_files_staging_upload_policy',
       EXISTS (SELECT 1 FROM pol WHERE schemaname = 'storage' AND policyname = 'trip members stage document files')),
  (6,  '0006_fix_trip_files_staging_path_depth',
       EXISTS (SELECT 1 FROM pol WHERE schemaname = 'storage' AND policyname = 'trip members stage document files' AND chk LIKE '%= 3%')),
  (7,  '0007_day_proposal_locations',
       EXISTS (SELECT 1 FROM c WHERE table_name = 'day_replace_proposals' AND column_name = 'location_sources')),
  (8,  '0008_day_proposal_locations_fix_record',
       EXISTS (SELECT 1 FROM f WHERE proname = 'api_create_day_proposal' AND prosrc LIKE '%_mlat := NULL; _mlng := NULL; _murl := NULL;%')),
  (9,  '0009_revise_day_proposal_locations',
       EXISTS (SELECT 1 FROM f WHERE proname = 'revise_day_proposal_locations')),
  (10, '0010_revise_guard_branch_fix',
       EXISTS (SELECT 1 FROM f WHERE proname = 'day_replace_proposals_guard' AND prosrc LIKE '%IF current_setting(''app.in_day_proposal_revise'', true) = ''on'' THEN%')),
  (11, '0011_detach_document_file',
       EXISTS (SELECT 1 FROM f WHERE proname = 'detach_document_file')),
  (12, '0012_day_proposal_saved_place_source',
       EXISTS (SELECT 1 FROM c WHERE table_name = 'day_replace_proposals' AND column_name = 'location_source_names')),
  (13, '0013_item_proposals_itinerary_expenses',
       EXISTS (SELECT 1 FROM t WHERE relname = 'item_proposals')
       AND EXISTS (SELECT 1 FROM tg WHERE tgname = 'item_proposals_guard')
       AND EXISTS (SELECT 1 FROM f WHERE proname = 'api_create_itinerary_proposal')),
  (14, '0014_recommendations_visited_at',
       EXISTS (SELECT 1 FROM c WHERE table_name = 'recommendations' AND column_name = 'visited_at')),
  (15, '0015_expense_proposal_live_rate',
       EXISTS (SELECT 1 FROM f WHERE proname = 'api_create_expense_proposal' AND pronargs = 6)
       AND NOT EXISTS (SELECT 1 FROM f WHERE proname = 'api_create_expense_proposal' AND pronargs = 5)),
  (16, '0016_revise_locations_keep_null_fields',
       EXISTS (SELECT 1 FROM f WHERE proname = 'revise_day_proposal_locations' AND prosrc LIKE '%_e || jsonb_strip_nulls(jsonb_build_object(''latitude''%')),
  (17, '0017_rec_photos_owner_read',
       EXISTS (SELECT 1 FROM pol WHERE schemaname = 'storage' AND policyname = 'auth read rec-photos' AND qual LIKE '%owner%')),
  (18, '0018_trips_cover_photo_path',
       EXISTS (SELECT 1 FROM c WHERE table_name = 'trips' AND column_name = 'cover_photo_path')),
  (19, '0019_trip_files_cover_policies',
       (SELECT count(*) FROM pol WHERE schemaname = 'storage'
          AND policyname IN ('trip_files_cover_insert', 'trip_files_cover_select', 'trip_files_cover_delete')) = 3),
  (20, '0020_trips_guard_protected_columns',
       EXISTS (SELECT 1 FROM tg WHERE tgname = 'trips_guard_protected_columns')
       AND EXISTS (SELECT 1 FROM f WHERE proname = 'trips_guard_protected_columns')),
  (21, '0021_google_api_usage',
       EXISTS (SELECT 1 FROM t WHERE relname = 'google_api_usage')
       AND EXISTS (SELECT 1 FROM f WHERE proname = 'consume_google_quota')),
  (23, '0023_trip_membership',
       EXISTS (SELECT 1 FROM f WHERE proname = 'leave_trip' AND pronargs = 1)
       AND EXISTS (SELECT 1 FROM f WHERE proname = 'remove_trip_member' AND pronargs = 2)),
  (25, '0025_get_trip_members',
       EXISTS (SELECT 1 FROM f WHERE proname = 'get_trip_members' AND pronargs = 1)),
  (27, '0027_oauth_connections',
       (SELECT count(*) FROM t WHERE relname IN ('oauth_clients', 'oauth_codes', 'oauth_retired_refresh')) = 3
       AND EXISTS (SELECT 1 FROM c WHERE table_name = 'api_tokens' AND column_name = 'refresh_hash')
       AND EXISTS (SELECT 1 FROM f WHERE proname = 'oauth_exchange_code' AND pronargs = 8)
       AND EXISTS (SELECT 1 FROM f WHERE proname = 'oauth_rotate_refresh' AND pronargs = 5)),
  (99, 'prerequisite: storage bucket trip-files (0004-0006, 0019)',
       EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'trip-files'))
) AS v(ord, name, applied)
ORDER BY ord;
