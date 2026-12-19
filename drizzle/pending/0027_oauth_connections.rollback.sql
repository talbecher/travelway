-- Rollback for 0027_oauth_connections.sql.
--
-- FIRST revokes every OAuth connection: once the kind column is gone, an oauth row would look like
-- a plain token and keep working until it expires. Then drops the 0027 functions, tables,
-- constraints, index and columns. Personal tokens (kind = 'pat') are not touched, and no existing
-- function is changed (0027 changed none).
--
-- TWO SEPARATE THINGS, as in 0019/0020/0023/0025:
--   (A) the objects in the database -> this file.
--   (B) the Drizzle registration: drizzle/migrations/0027_*.sql, its _journal.json entry,
--       meta/0027_snapshot.json, and one row in drizzle.__drizzle_migrations.
-- While 0027 stays in the journal on main, the next migrate could re-apply it. Full rollback:
--   1. git revert the registration files on main (and any code that calls the oauth_* functions), then Publish.
--   2. Run this file.
--   3. Optional: DELETE FROM drizzle.__drizzle_migrations WHERE hash = '<sha256 of the 0027 file>';

BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'api_tokens' AND column_name = 'kind') THEN
    EXECUTE 'UPDATE public.api_tokens SET revoked_at = now() WHERE kind = ''oauth'' AND revoked_at IS NULL';
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.oauth_exchange_code(text, text, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.oauth_rotate_refresh(text, text, text, text, text);

DROP TABLE IF EXISTS public.oauth_retired_refresh;
DROP TABLE IF EXISTS public.oauth_codes;

ALTER TABLE public.api_tokens DROP CONSTRAINT IF EXISTS api_tokens_kind_fields;
ALTER TABLE public.api_tokens DROP CONSTRAINT IF EXISTS api_tokens_oauth_client_fk;
DROP INDEX IF EXISTS public.api_tokens_refresh_hash_key;
ALTER TABLE public.api_tokens DROP COLUMN IF EXISTS refresh_expires_at;
ALTER TABLE public.api_tokens DROP COLUMN IF EXISTS refresh_hash;
ALTER TABLE public.api_tokens DROP COLUMN IF EXISTS oauth_client_id;
ALTER TABLE public.api_tokens DROP COLUMN IF EXISTS kind;

DROP TABLE IF EXISTS public.oauth_clients;
DROP FUNCTION IF EXISTS public._oauth_redirect_uris_ok(text[]);
DROP FUNCTION IF EXISTS public._oauth_scopes_ok(text[]);
DROP FUNCTION IF EXISTS public._oauth_pkce_s256(text);
COMMIT;
