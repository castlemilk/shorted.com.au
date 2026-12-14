-- Run on a restored Shorted database. Exercise the same quota upsert as the
-- service and roll it back. Keeping the row in one transaction also checks RLS.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE shorted_api_runtime;
DO $check$
DECLARE
    probe text := 'restore-check-' || gen_random_uuid()::text;
    n bigint;
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = current_user
               AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
       OR has_schema_privilege(current_user, 'public', 'CREATE')
       OR has_table_privilege(current_user, 'public.shorts', 'INSERT,UPDATE,DELETE,TRUNCATE')
       OR EXISTS (SELECT FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
                  WHERE s.nspname = 'auth' AND c.relname = 'users'
                  AND has_any_column_privilege(current_user,c.oid,'SELECT'))
       OR EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace
                  AND relkind IN ('r','p') AND
                  (relowner = current_user::regrole OR has_table_privilege(current_user,oid,'TRUNCATE'))) THEN
        RAISE EXCEPTION 'API role has unexpected privileges';
    END IF;
    IF NOT EXISTS (SELECT FROM public.shorts WHERE "PRODUCT_CODE" = 'BHP' AND "TOTAL_PRODUCT_IN_ISSUE" > 0)
       OR NOT EXISTS (SELECT FROM public.shorts WHERE "PRODUCT_CODE" = 'CBA') THEN
        RAISE EXCEPTION 'Expected restored stock observations';
    END IF;
    INSERT INTO public.api_usage_monthly(identifier, period_month, request_count)
        VALUES (probe, DATE '2000-01-01', 1);
    INSERT INTO public.api_usage_monthly AS u(identifier, period_month, request_count)
        VALUES (probe, DATE '2000-01-01', 1)
        ON CONFLICT (identifier, period_month) DO UPDATE SET request_count = u.request_count + 1
        RETURNING request_count INTO n;
    IF n <> 2 THEN RAISE EXCEPTION 'Quota upsert failed'; END IF;
    PERFORM 1 FROM public.subscriptions LIMIT 1;
    UPDATE public.editorial_takes SET updated_at = now() WHERE false;
END
$check$;
ROLLBACK;
