-- Run once as the migration owner, in a transaction, before provisioning the
-- API login. This server role authorizes Shorted's trusted API, which applies
-- the end user's authorization on every request. Jobs have different rights.
SET LOCAL lock_timeout = '2s';

CREATE ROLE shorted_api_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO shorted_api_runtime;

-- Only relations used by the public API process, including its metering and
-- admin handlers. The standalone housing ingester uses its own database pool.
DO $rights$
DECLARE
    op text;
    rel text;
    rel_kind "char";
    row_security boolean;
    seq_name text;
BEGIN
    FOR op, rel IN
        SELECT privilege, unnest(relations)
        FROM (VALUES
            ('SELECT', ARRAY[
                'aec_candidate_donations', 'aec_candidate_returns', 'aec_donations_made',
                'aec_mp_returns', 'aec_party_returns', 'aec_receipts', 'aec_refresh_log',
                'alert_email_suppressions', 'alert_evaluator_runs',
                'alert_evaluator_state', 'alert_events', 'alert_monitors',
                'api_subscriptions', 'api_usage_monthly', 'appendix_cash_runway',
                'asic_report_ingests', 'asx_announcements', 'asx_gross_short_sales',
                'broadcasts', 'chat_conversations', 'chat_messages',
                'chat_usage_events', 'commonwealth_grants', 'company-metadata', 'corporate_tax',
                'crawl_dispatch', 'crawl_finalize_state', 'crawl_ingest_quarantine',
                'crawl_ingest_receipts', 'crawl_run_status',
                'director_disclosure_changes', 'director_trades', 'dividend_history',
                'economic_correlations', 'economic_observations', 'economic_series',
                'editorial_takes', 'embeddings', 'enrichment-jobs', 'enrichment-pending',
                'entities', 'entity_asx_map', 'entity_edges',
                'financial_report_extractions', 'fund_holding_snapshots',
                'fund_holdings', 'house_price_regions', 'house_prices',
                'housing_drop_index_daily', 'housing_ingest_rigs', 'housing_mv_refresh',
                'index_metadata', 'index_prices', 'industry_intelligence_records',
                'industry_intelligence_sources', 'lga', 'lga_series', 'market_moves',
                'market_moves_tokens', 'mv_aec_party_funding', 'mv_agency_stats',
                'mv_available_dates', 'mv_company_state_exposure',
                'mv_council_price_drops', 'mv_fundamentals_growth',
                'mv_fundamentals_quality', 'mv_housing_headline', 'mv_market_regime',
                'mv_price_features', 'mv_register_politician_monthly',
                'mv_register_politician_rollup', 'mv_register_public_holdings',
                'mv_register_suburb_property', 'mv_screener_data', 'mv_short_campaigns',
                'mv_state_price_drops', 'mv_suburb_crime_latest',
                'mv_suburb_listing_stats', 'mv_suburb_price_drops', 'mv_top_shorts',
                'mv_treemap_data', 'news_articles', 'oauth_authorization_codes',
                'oauth_clients', 'oauth_consent_tickets', 'oauth_refresh_tokens',
                'ownership_funds', 'ownership_institutions', 'politician_appointments',
                'politician_profile_facts',
                'politician_profile_overrides', 'politician_profile_resolved',
                'politician_terms', 'politicians', 'portfolio_digest_subscriptions',
                'property_listings',
                'property_price_events', 'property_valuations',
                'register_alias_proposals', 'register_declared_items',
                'register_documents', 'register_item_securities',
                'register_review_security_queue', 'register_review_skips',
                'register_security_aliases', 'register_statements', 'shorts',
                'stock_fundamentals', 'stock_fundamentals_sync',
                'stock_industry_history', 'stock_price_backfill_attempts',
                'stock_prices', 'stock_signals', 'strategy_backtest_requests',
                'strategy_backtest_runs', 'strategy_backtest_series',
                'strategy_backtest_trades', 'strategy_daily_runs',
                'strategy_features_daily', 'strategy_fundamentals_blobs',
                'strategy_paper_equity', 'strategy_paper_trades', 'strategy_recipes',
                'strategy_regime_daily', 'strategy_rule_versions',
                'strategy_signal_events', 'subscriptions',
                'substantial_holder_notice_attempts', 'substantial_holder_notices',
                'suburb_amenities', 'suburb_connectivity', 'suburb_demographics',
                'suburb_hazard_exposure', 'suburb_lga', 'suburb_planning', 'sync_status',
                'user_saved_strategies', 'v_aec_company_name_matches',
                'v_aec_party_group_names', 'v_fund_holdings_latest',
                'v_substantial_holdings_current', 'weekly_reports'
            ]),
            ('INSERT', ARRAY[
                'alert_email_suppressions', 'alert_monitors', 'api_subscriptions',
                'api_usage_monthly', 'broadcasts', 'enrichment-jobs',
                'enrichment-pending', 'funnel_events', 'housing_ingest_rigs', 'market_moves',
                'market_moves_tokens', 'oauth_authorization_codes', 'oauth_clients',
                'oauth_consent_tickets', 'oauth_refresh_tokens',
                'politician_profile_overrides', 'portfolio_digest_subscriptions',
                'register_review_skips',
                'register_security_aliases', 'strategy_backtest_requests',
                'subscriptions', 'user_saved_strategies'
            ]),
            ('UPDATE', ARRAY[
                'alert_events', 'alert_monitors', 'api_subscriptions',
                'api_usage_monthly', 'broadcasts', 'company-metadata', 'editorial_takes',
                'enrichment-jobs', 'enrichment-pending', 'housing_ingest_rigs',
                'market_moves', 'market_moves_tokens', 'oauth_authorization_codes',
                'oauth_clients', 'oauth_consent_tickets', 'oauth_refresh_tokens',
                'politician_profile_overrides', 'politicians', 'portfolio_digest_subscriptions',
                'register_alias_proposals', 'register_declared_items',
                'register_review_skips', 'register_security_aliases',
                'register_statements', 'subscriptions', 'sync_status'
            ]),
            ('DELETE', ARRAY[
                'alert_monitors', 'api_subscriptions', 'editorial_takes',
                'enrichment-jobs', 'oauth_clients', 'register_security_aliases',
                'user_saved_strategies'
            ])
        ) AS rights(privilege, relations)
    LOOP
        SELECT relkind, relrowsecurity INTO STRICT rel_kind, row_security
        FROM pg_class WHERE oid = format('public.%I', rel)::regclass;
        EXECUTE format('GRANT %s ON TABLE public.%I TO shorted_api_runtime', op, rel);

        IF rel_kind IN ('r', 'p') THEN
            IF NOT row_security THEN
                RAISE EXCEPTION 'Expected RLS on public.%', rel;
            END IF;
            EXECUTE format('CREATE POLICY %I ON public.%I FOR %s TO shorted_api_runtime %s',
                'shorted_api_' || lower(op), rel, op, CASE op
                    WHEN 'INSERT' THEN 'WITH CHECK (true)'
                    WHEN 'UPDATE' THEN 'USING (true) WITH CHECK (true)'
                    ELSE 'USING (true)' END);
        END IF;
        IF op = 'INSERT' THEN
            FOR seq_name IN SELECT pg_get_serial_sequence(format('public.%I', rel), attname)
                FROM pg_attribute WHERE attrelid = format('public.%I', rel)::regclass
                    AND attnum > 0 AND NOT attisdropped
            LOOP
                IF seq_name IS NOT NULL THEN
                    EXECUTE format('GRANT USAGE ON SEQUENCE %s TO shorted_api_runtime', seq_name);
                END IF;
            END LOOP;
        END IF;
    END LOOP;
END
$rights$;
