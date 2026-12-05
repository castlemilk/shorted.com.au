-- Use temporary role membership inside a transaction and roll back afterwards.
SET LOCAL ROLE shorted_market_data;
EXPLAIN SELECT stock_code,date,open,high,low,close,volume,adjusted_close
  FROM public.stock_prices WHERE stock_code='BHP' ORDER BY date DESC LIMIT 1;
RESET ROLE;
SET LOCAL ROLE shorted_job_alerts_replay;
EXPLAIN INSERT INTO public.alert_evaluator_state(id) VALUES (1) ON CONFLICT (id) DO NOTHING;
EXPLAIN SELECT id FROM public.alert_monitors WHERE id='probe' FOR KEY SHARE;
EXPLAIN DELETE FROM public.alert_evaluator_runs WHERE started_at < now()-interval '180 days';
RESET ROLE;
DO $check$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['shorted_market_data','shorted_job_alerts_replay'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
      OR has_schema_privilege(r,'public','CREATE') OR has_any_column_privilege(r,'auth.users','SELECT')
      OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') AND has_table_privilege(r,oid,'TRUNCATE')) THEN
      RAISE EXCEPTION 'Unexpected privileges for %',r;
    END IF;
  END LOOP;
  IF has_any_column_privilege('shorted_job_alerts_replay','public.alert_evaluator_state','UPDATE')
    OR has_table_privilege('shorted_job_alerts_replay','public.alert_events','DELETE')
    OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')
      AND (has_any_column_privilege('shorted_market_data',oid,'INSERT,UPDATE') OR has_table_privilege('shorted_market_data',oid,'DELETE')))
    THEN RAISE EXCEPTION 'Unexpected write access'; END IF;
END $check$;
