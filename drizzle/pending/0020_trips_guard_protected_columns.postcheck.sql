SELECT
  t.trigger_ok, f.function_ok, (t.trigger_ok AND f.function_ok) AS all_ok
FROM
  (SELECT EXISTS (SELECT 1 FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = 'trips' AND tg.tgname = 'trips_guard_protected_columns'
       AND tg.tgenabled = 'O' AND NOT tg.tgisinternal) AS trigger_ok) t,
  (SELECT count(*) = 1 AS function_ok FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'trips_guard_protected_columns') f;
