-- Read-only cross-dataset freshness, pipeline run status, and anomaly audit.
-- Executed via `task data:health` inside a single READ ONLY transaction.

SELECT dataset, rows, max_date, notes FROM (
  SELECT 1 AS ord, 'shorts' AS dataset, count(*)::bigint AS rows, max("DATE")::date::text AS max_date,
         (SELECT count(*)::text || ' rows on max date' FROM shorts WHERE "DATE" = (SELECT max("DATE") FROM shorts)) AS notes FROM shorts
  UNION ALL SELECT 2, 'asic_report_ingests', count(*), max(report_date)::text, max(last_ingested_at)::date::text || ' last ingested' FROM asic_report_ingests
  UNION ALL SELECT 3, 'stock_prices', count(*), max(date)::text, (SELECT count(*)::text || ' stocks on max date' FROM stock_prices WHERE date = (SELECT max(date) FROM stock_prices)) FROM stock_prices
  UNION ALL SELECT 4, 'index_prices', count(*), max(date)::text, (SELECT string_agg(index_code || ':' || max_d::text, ', ' ORDER BY index_code) FROM (SELECT index_code, max(date) AS max_d FROM index_prices GROUP BY index_code) t) FROM index_prices
  UNION ALL SELECT 5, 'company-metadata (key_metrics)', count(*), max(key_metrics_updated_at)::date::text, count(*) FILTER (WHERE key_metrics_updated_at >= now() - interval '7 days')::text || ' updated 7d' FROM "company-metadata"
  UNION ALL SELECT 6, 'asx_announcements', count(*), max(announcement_date)::date::text, count(*) FILTER (WHERE announcement_date >= now() - interval '7 days')::text || ' in 7d' FROM asx_announcements
  UNION ALL SELECT 7, 'news_articles', count(*), max(published_at)::date::text, count(*) FILTER (WHERE published_at >= now() - interval '7 days')::text || ' in 7d' FROM news_articles
  UNION ALL SELECT 8, 'editorial_takes', count(*), max(published_at)::date::text, count(*) FILTER (WHERE published_at >= now() - interval '7 days')::text || ' in 7d' FROM editorial_takes
  UNION ALL SELECT 9, 'weekly_reports', count(*), max(report_date)::text, max(week_slug) || ' (created ' || max(created_at)::date::text || ')' FROM weekly_reports
  UNION ALL SELECT 10, 'director_trades (valid)', count(*), max(trade_date)::text, count(*) FILTER (WHERE extracted_at >= now() - interval '7 days')::text || ' extracted 7d' FROM director_trades WHERE trade_date <= current_date + 7
  UNION ALL SELECT 11, 'substantial_holder_notices', count(*), max(announced_on)::text, count(*) FILTER (WHERE parsed_at >= now() - interval '7 days')::text || ' parsed 7d' FROM substantial_holder_notices
  UNION ALL SELECT 12, 'appendix_cash_runway', count(*), max(quarter_end_date)::text, max(extracted_at)::date::text || ' last extracted' FROM appendix_cash_runway
  UNION ALL SELECT 13, 'financial_report_extractions', count(*), max(report_date)::text, max(extracted_at)::date::text || ' last extracted' FROM financial_report_extractions
  UNION ALL SELECT 14, 'stock_fundamentals', count(*), max(period_end)::text, 'sync: ' || (SELECT max(last_success_at)::date::text FROM stock_fundamentals_sync) FROM stock_fundamentals
  UNION ALL SELECT 15, 'dividend_history', count(*), max(ex_date)::text, max(created_at)::date::text || ' last added' FROM dividend_history
  UNION ALL SELECT 16, 'stock_signals', count(*), (SELECT max(last_fetched_at)::date::text FROM stock_signals_runs), count(*)::text || ' rows' FROM stock_signals
  UNION ALL SELECT 17, 'strategy_daily_runs', count(*), max(as_of)::text, (SELECT phase || '/' || status || ' asic=' || coalesce(asic_report_date::text, 'null') FROM strategy_daily_runs ORDER BY as_of DESC, started_at DESC LIMIT 1) FROM strategy_daily_runs
  UNION ALL SELECT 18, 'economic_observations', count(*), max(period)::text, (SELECT count(*)::text || ' series' FROM economic_series) FROM economic_observations
  UNION ALL SELECT 19, 'economic_correlations', count(*), max(last_period)::text, 'computed ' || max(computed_at)::date::text FROM economic_correlations
  UNION ALL SELECT 20, 'house_prices', count(*), max(period)::text, max(fetched_at)::date::text || ' last fetched' FROM house_prices
  UNION ALL SELECT 21, 'property_listings', count(*), max(last_seen_at)::date::text, count(*) FILTER (WHERE last_seen_at >= now() - interval '7 days')::text || ' seen 7d' FROM property_listings
  UNION ALL SELECT 22, 'property_price_events', count(*), max(observed_at)::date::text, count(*) FILTER (WHERE observed_at >= now() - interval '7 days')::text || ' in 7d' FROM property_price_events
  UNION ALL SELECT 23, 'housing_drop_index_daily', count(*), max(snapshot_date)::text, max(computed_at)::date::text || ' computed' FROM housing_drop_index_daily
  UNION ALL SELECT 24, 'fund_holdings', count(*), (SELECT max(as_at)::text FROM fund_holding_snapshots), (SELECT max(fetched_at)::date::text || ' fetched (' || count(*)::text || ' snaps)' FROM fund_holding_snapshots) FROM fund_holdings
  UNION ALL SELECT 25, 'register_statements', count(*), max(lodged_date)::text, (SELECT max(fetched_at)::date::text || ' doc fetched' FROM register_documents) FROM register_statements
  UNION ALL SELECT 26, 'politician_appointments', count(*), max(fetched_at)::date::text, count(*) FILTER (WHERE is_current)::text || ' current' FROM politician_appointments
  UNION ALL SELECT 27, 'corporate_tax', count(*), max(income_year)::text, NULL FROM corporate_tax
  UNION ALL SELECT 28, 'commonwealth_grants', count(*), max(approval_date)::text, max(fetched_at)::date::text || ' fetched' FROM commonwealth_grants
  UNION ALL SELECT 29, 'industry_intelligence_records', count(*), max(as_of)::text, count(distinct source_key)::text || ' sources' FROM industry_intelligence_records WHERE as_of <= current_date + 7
) q ORDER BY ord;

-- Latest sync_status runs
SELECT id, status, started_at::timestamp(0) AS started, completed_at::timestamp(0) AS completed,
       shorts_records_updated AS shorts_rows, left(coalesce(error_message, ''), 90) AS error
FROM sync_status
ORDER BY started_at DESC
LIMIT 6;

-- Latest industry intelligence collector run per source
SELECT DISTINCT ON (source_key)
  source_key, status, started_at::date AS last_run, records_seen, records_imported, records_failed,
  left(coalesce(error_message, ''), 80) AS error
FROM industry_intelligence_collection_runs
ORDER BY source_key, started_at DESC;

-- Anomalies & future-date guardrails
SELECT anomaly, count, sample FROM (
  SELECT 'director_trades future dates (> +7d)' AS anomaly, count(*), max(trade_date)::text AS sample FROM director_trades WHERE trade_date > current_date + 7
  UNION ALL SELECT 'industry_intelligence future dates (> +7d)', count(*), max(as_of)::text FROM industry_intelligence_records WHERE as_of > current_date + 7
  UNION ALL SELECT 'house_price_ingest_runs erroring', count(*), string_agg(source, ', ' ORDER BY source) FROM house_price_ingest_runs WHERE status != 'ok'
) a WHERE count > 0;
