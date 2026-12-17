-- Scheduled modes only. Run as the migration owner in one transaction.
SET LOCAL lock_timeout = '2s';
CREATE ROLE shorted_job_alerts NOLOGIN NOINHERIT;
CREATE ROLE shorted_job_economy NOLOGIN NOINHERIT;
CREATE ROLE shorted_job_ownership NOLOGIN NOINHERIT;
CREATE ROLE shorted_job_strategies_daily NOLOGIN NOINHERIT;
CREATE ROLE shorted_job_strategies_backtest NOLOGIN NOINHERIT;
CREATE ROLE shorted_job_news NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA public TO shorted_job_alerts, shorted_job_economy, shorted_job_ownership,
  shorted_job_strategies_daily, shorted_job_strategies_backtest, shorted_job_news;

DO $grants$
DECLARE
    item record;
    role_name text;
    target regclass;
    target_kind "char";
    row_security boolean;
    predicate text;
    guard text;
    sequence_name text;
BEGIN
  FOR item IN
    SELECT workload, op, unnest(string_to_array(relations,' ')) AS rel
    FROM (VALUES
      ('alerts','SELECT','shorts company-metadata sync_status alert_monitors alert_events alert_email_suppressions alert_evaluator_state alert_evaluator_runs director_trades substantial_holder_notices asx_announcements asx_gross_short_sales appendix_cash_runway'),
      ('alerts','INSERT','alert_events alert_evaluator_state alert_evaluator_runs'),
      ('alerts','UPDATE','alert_events alert_evaluator_state alert_evaluator_runs'),
      ('alerts','DELETE','alert_evaluator_runs'),
      ('economy','SELECT','economic_series economic_observations economic_correlations industry_intelligence_sources stock_prices shorts company-metadata mv_company_state_exposure'),
      ('economy','INSERT','economic_series economic_observations economic_correlations industry_intelligence_sources'),
      ('economy','UPDATE','economic_series economic_observations industry_intelligence_sources'),
      ('economy','DELETE','economic_correlations'),
      ('ownership','SELECT','asx_announcements shorts company-metadata security_identifiers ownership_funds ownership_institutions fund_holding_snapshots fund_holdings substantial_holder_notice_attempts substantial_holder_notices'),
      ('ownership','INSERT','substantial_holder_notice_attempts substantial_holder_notices ownership_institutions fund_holding_snapshots fund_holdings security_identifiers ownership_funds'),
      ('ownership','UPDATE','substantial_holder_notice_attempts substantial_holder_notices ownership_institutions fund_holding_snapshots security_identifiers ownership_funds'),
      ('ownership','DELETE','fund_holdings'),
      ('strategies_daily','SELECT','picks_run_lease shorts stock_prices index_prices dividend_history asic_report_ingests company-metadata ownership_funds sync_status economic_observations economic_series stock_fundamentals stock_fundamentals_sync mv_fundamentals_growth mv_fundamentals_quality mv_market_regime mv_price_features mv_screener_data strategy_daily_runs strategy_rule_versions strategy_recipes strategy_features_daily strategy_regime_daily strategy_fundamentals_blobs strategy_paper_checkpoints strategy_paper_trades strategy_paper_equity strategy_signal_events'),
      ('strategies_daily','INSERT','picks_run_lease strategy_daily_runs strategy_rule_versions strategy_recipes strategy_features_daily strategy_regime_daily strategy_fundamentals_blobs strategy_paper_checkpoints strategy_paper_trades strategy_paper_equity strategy_signal_events'),
      ('strategies_daily','UPDATE','picks_run_lease strategy_daily_runs strategy_rule_versions strategy_features_daily strategy_regime_daily strategy_paper_checkpoints strategy_paper_trades'),
      ('strategies_daily','DELETE','picks_run_lease strategy_features_daily strategy_fundamentals_blobs strategy_signal_events'),
      ('strategies_backtest','SELECT','picks_run_lease shorts shorts_revisions stock_prices index_prices dividend_history asic_report_ingests company-metadata ownership_funds economic_observations economic_series stock_fundamentals stock_fundamentals_sync strategy_daily_runs strategy_recipes strategy_rule_versions strategy_backtest_requests strategy_backtest_runs strategy_backtest_series'),
      ('strategies_backtest','INSERT','picks_run_lease strategy_backtest_requests strategy_backtest_runs strategy_backtest_series strategy_backtest_trades'),
      ('strategies_backtest','UPDATE','picks_run_lease strategy_backtest_requests strategy_backtest_runs'),
      ('strategies_backtest','DELETE','picks_run_lease strategy_backtest_requests strategy_backtest_runs'),
      ('news','SELECT','company-metadata news_articles embeddings'),
      ('news','INSERT','news_articles embeddings'),
      ('news','UPDATE','embeddings')
    ) AS rights(workload,op,relations)
  LOOP
    role_name := 'shorted_job_' || item.workload;
    target := format('public.%I',item.rel)::regclass;
    SELECT relkind, relrowsecurity INTO STRICT target_kind, row_security FROM pg_class WHERE oid=target;
    IF target_kind IN ('r','p') AND NOT row_security THEN
      RAISE EXCEPTION 'Expected row-level security on %', target;
    END IF;
    EXECUTE format('GRANT %s ON %s TO %I',item.op,target,role_name);
    IF target_kind IN ('r','p') THEN
      predicate := CASE
        WHEN item.rel='picks_run_lease' THEN format('name = %L',replace(item.workload,'_','-'))
        WHEN item.rel='embeddings' THEN 'object_type = ''news_article'''
        WHEN item.rel='alert_evaluator_runs' AND item.op='DELETE' THEN 'started_at < now() - interval ''180 days'''
        WHEN item.rel='economic_correlations' AND item.op IN ('INSERT','DELETE') THEN 'base_series_key LIKE ''markets.%'''
        WHEN item.rel='industry_intelligence_sources' AND item.op IN ('INSERT','UPDATE') THEN 'signal_kind = ''economic_series'''
        ELSE 'true' END;
      guard := CASE item.op WHEN 'INSERT' THEN format('WITH CHECK (%s)',predicate)
        WHEN 'UPDATE' THEN format('USING (%s) WITH CHECK (%s)',predicate,predicate)
        ELSE format('USING (%s)',predicate) END;
      EXECUTE format('CREATE POLICY %I ON %s FOR %s TO %I %s',role_name||'_'||lower(item.op),target,item.op,role_name,guard);
    END IF;
    IF item.op='INSERT' THEN
      FOR sequence_name IN SELECT pg_get_serial_sequence(target::text,attname) FROM pg_attribute
        WHERE attrelid=target AND attnum>0 AND NOT attisdropped
      LOOP
        IF sequence_name IS NOT NULL THEN
          EXECUTE format('GRANT USAGE ON SEQUENCE %s TO %I',sequence_name,role_name);
        END IF;
      END LOOP;
    END IF;
  END LOOP;
END $grants$;

-- Share the notice trigger read with upgrades to existing collectors.
\ir ownership-reviewed-votes.sql

-- Evaluator takes FOR KEY SHARE locks before emitting alerts. PostgreSQL
-- requires an UPDATE privilege for this lock. A row modification must fail.
GRANT UPDATE (id) ON public.alert_monitors TO shorted_job_alerts;
CREATE POLICY shorted_job_alerts_lock ON public.alert_monitors FOR UPDATE TO shorted_job_alerts USING (true) WITH CHECK (false);
GRANT UPDATE (cluster_id, cluster_is_primary) ON public.news_articles TO shorted_job_news;
CREATE POLICY shorted_job_news_update ON public.news_articles FOR UPDATE TO shorted_job_news USING (true) WITH CHECK (true);
