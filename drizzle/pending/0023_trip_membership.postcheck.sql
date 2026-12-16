-- Read-only check after 0023. Expected: exactly 2 rows (leave_trip, remove_trip_member), every column true.
SELECT p.proname,
       count(*) OVER (PARTITION BY p.proname) = 1                              AS single_overload,
       p.prosecdef                                                             AS definer,
       coalesce(p.proconfig::text LIKE '%search_path=public, pg_temp%', false) AS search_path_set,
       has_function_privilege('authenticated', p.oid, 'EXECUTE')               AS authenticated_exec,
       NOT has_function_privilege('anon', p.oid, 'EXECUTE')                    AS anon_blocked,
       NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee = 0)                                        AS public_blocked
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('leave_trip', 'remove_trip_member');
