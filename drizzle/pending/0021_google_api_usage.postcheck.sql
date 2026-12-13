-- Read-only check after 0021. Every column must be true.
SELECT
  t.table_ok, t.rls_ok, g.no_client_table_grants, f.function_ok, f.no_client_execute,
  (t.table_ok AND t.rls_ok AND g.no_client_table_grants AND f.function_ok AND f.no_client_execute) AS all_ok
FROM
  (SELECT count(*) = 1 AS table_ok, coalesce(bool_and(c.relrowsecurity), false) AS rls_ok
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = 'google_api_usage' AND c.relkind = 'r') t,
  (SELECT NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants
     WHERE table_schema = 'public' AND table_name = 'google_api_usage'
       AND grantee IN ('anon', 'authenticated', 'PUBLIC')) AS no_client_table_grants) g,
  (SELECT count(*) = 1 AS function_ok,
          coalesce(bool_and(NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                        AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        AND has_function_privilege('service_role', p.oid, 'EXECUTE')), false) AS no_client_execute
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'consume_google_quota') f;
