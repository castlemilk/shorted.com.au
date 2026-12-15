-- Run with temporary role membership in a transaction and roll it back.
SET LOCAL ROLE shorted_job_alerts;
EXPLAIN SELECT id FROM public.alert_monitors WHERE id IN ('probe') FOR KEY SHARE;
EXPLAIN DELETE FROM public.alert_evaluator_runs WHERE started_at < now() - interval '180 days';
RESET ROLE;
SET LOCAL ROLE shorted_job_ownership;
-- A plan alone does not exercise the invoker's lookup in the notice trigger.
-- Migration 000161 seeds two reviewed filings. An absent policy can silently
-- hide both even if the table grant is present.
DO $review$
BEGIN
  IF NOT EXISTS (SELECT FROM public.ownership_reviewed_holder_votes) THEN
    RAISE EXCEPTION 'ownership cannot read reviewed holder votes';
  END IF;
  IF has_table_privilege(current_user,'public.ownership_reviewed_holder_votes','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_any_column_privilege(current_user,'public.ownership_reviewed_holder_votes','INSERT,UPDATE,REFERENCES') THEN
    RAISE EXCEPTION 'unexpected write privilege on reviewed holder votes';
  END IF;
END $review$;
EXPLAIN INSERT INTO public.fund_holdings(snapshot_id,stock_code,security_name,units,value_aud,weight_pct,match_method)
 VALUES(0,'BHP','fixture',1,1,1,'ticker');
EXPLAIN DELETE FROM public.fund_holdings WHERE snapshot_id=0;
RESET ROLE;
SET LOCAL ROLE shorted_job_strategies_backtest;
EXPLAIN SELECT id FROM public.strategy_backtest_requests WHERE status='queued' FOR UPDATE SKIP LOCKED;
EXPLAIN UPDATE public.strategy_backtest_requests SET status='running' WHERE id=0;
RESET ROLE;
SET LOCAL ROLE shorted_job_strategies_daily;
EXPLAIN INSERT INTO public.picks_run_lease(name,holder,expires_at) VALUES('strategies-daily','fixture',now())
 ON CONFLICT(name) DO UPDATE SET holder=excluded.holder,expires_at=excluded.expires_at;
RESET ROLE;
SET LOCAL ROLE shorted_job_economy;
EXPLAIN SELECT s.source_key,max(o.period) FROM public.economic_series s
 JOIN public.economic_observations o ON o.series_id=s.id GROUP BY s.source_key;
EXPLAIN DELETE FROM public.economic_correlations WHERE base_series_key LIKE 'markets.%';
RESET ROLE;
SET LOCAL ROLE shorted_job_news;
EXPLAIN SELECT stock_code,company_name FROM public."company-metadata";
EXPLAIN UPDATE public.news_articles SET cluster_id=NULL,cluster_is_primary=false WHERE cluster_id IS NULL;
RESET ROLE;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['shorted_job_news','shorted_job_economy','shorted_job_alerts','shorted_job_strategies_daily',
    'shorted_job_strategies_backtest','shorted_job_ownership'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls))
       OR has_schema_privilege(r,'public','CREATE')
       OR has_any_column_privilege(r,'auth.users','SELECT,INSERT,UPDATE,REFERENCES')
       OR has_table_privilege(r,'public.shorts','INSERT,UPDATE,DELETE')
       OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')
         AND (relowner=r::regrole OR has_table_privilege(r,oid,'TRUNCATE'))) THEN
      RAISE EXCEPTION 'unexpected administrative privilege for %',r;
    END IF;
  END LOOP;
END $$;
