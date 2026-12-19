-- Read-only check after 0027. Expected: exactly 1 row, every column true (all_ok last).
WITH tabs AS (
  SELECT c.relname, c.relrowsecurity
  FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
    AND c.relname IN ('oauth_clients', 'oauth_codes', 'oauth_retired_refresh')
), fns AS (
  SELECT p.oid, p.proname, p.prosecdef, p.proconfig, p.proacl, p.proowner
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname IN ('oauth_exchange_code', 'oauth_rotate_refresh', '_oauth_redirect_uris_ok', '_oauth_scopes_ok', '_oauth_pkce_s256')
), cols AS (
  SELECT column_name, column_default, is_nullable FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'api_tokens'
    AND column_name IN ('kind', 'oauth_client_id', 'refresh_hash', 'refresh_expires_at')
), r AS (
  SELECT
    (SELECT count(*) FROM tabs) = 3                                                      AS tables_ok,
    (SELECT coalesce(bool_and(relrowsecurity), false) FROM tabs)                          AS rls_on,
    NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                AND tablename IN ('oauth_clients', 'oauth_codes', 'oauth_retired_refresh')) AS no_policies,
    NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants
                WHERE table_schema = 'public'
                  AND table_name IN ('oauth_clients', 'oauth_codes', 'oauth_retired_refresh')
                  AND grantee IN ('anon', 'authenticated', 'PUBLIC'))                     AS no_client_table_grants,
    (SELECT count(*) FROM cols) = 4
      AND EXISTS (SELECT 1 FROM cols WHERE column_name = 'kind' AND is_nullable = 'NO' AND column_default LIKE '''pat''%') AS columns_ok,
    NOT EXISTS (SELECT 1 FROM public.api_tokens WHERE kind NOT IN ('pat', 'oauth'))      AS kinds_ok,
    (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.api_tokens'::regclass
       AND conname IN ('api_tokens_kind_fields', 'api_tokens_oauth_client_fk')) = 2      AS constraints_ok,
    EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'api_tokens_refresh_hash_key') AS refresh_unique,
    (SELECT count(*) FROM fns) = 5
      AND (SELECT count(*) FROM fns WHERE proname IN ('oauth_exchange_code', 'oauth_rotate_refresh')) = 2 AS single_overloads,
    (SELECT bool_and(NOT prosecdef AND coalesce(proconfig::text LIKE '%search_path=public, pg_temp%', false)) FROM fns) AS invoker_search_path,
    (SELECT bool_and(NOT has_function_privilege('anon', oid, 'EXECUTE')
                 AND NOT has_function_privilege('authenticated', oid, 'EXECUTE')
                 AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(proacl, acldefault('f', proowner))) a WHERE a.grantee = 0)
                 AND has_function_privilege('service_role', oid, 'EXECUTE')) FROM fns)  AS service_role_only
)
SELECT r.*,
       (tables_ok AND rls_on AND no_policies AND no_client_table_grants AND columns_ok AND kinds_ok
        AND constraints_ok AND refresh_unique AND single_overloads AND invoker_search_path AND service_role_only) AS all_ok
FROM r;
