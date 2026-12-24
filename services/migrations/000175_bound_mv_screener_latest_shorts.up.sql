-- Bound mv_screener_data's latest_shorts CTE to the most recent month of ASIC
-- reporting, matching mv_top_shorts and mv_company_state_exposure.
--
-- Previously latest_shorts took DISTINCT ON ("PRODUCT_CODE") across the entire
-- shorts archive back to 2010, so 2,487 stale/delisted tickers (CSJ from 2012,
-- EHE, CZZ, TPD, RDH, CAN, etc.) polluted /screener, /scans, /battlegrounds,
-- and MCP screen_stocks. Bounding to max("DATE") - INTERVAL '1 month' leaves
-- only actively reported ASX securities.

DROP MATERIALIZED VIEW IF EXISTS mv_screener_data;

CREATE MATERIALIZED VIEW mv_screener_data AS
WITH latest_shorts AS (
         SELECT DISTINCT ON (shorts."PRODUCT_CODE") shorts."PRODUCT_CODE" AS stock_code,
            shorts."PRODUCT" AS product_name,
            shorts."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" AS short_pct,
            shorts."REPORTED_SHORT_POSITIONS" AS reported_short_positions,
            shorts."DATE" AS short_date
           FROM shorts
          WHERE ((shorts."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" > (0)::double precision) AND (shorts."DATE" > ((SELECT max(s2."DATE") FROM shorts s2) - '1 mon'::interval)) AND (shorts."PRODUCT" !~~* '%DEFERRED%'::text) AND (shorts."PRODUCT" !~* 'ETF\M'::text) AND (length(shorts."PRODUCT_CODE") <= 4) AND (shorts."PRODUCT" !~ '[0-9]+(\.[0-9]+)?\s*%'::text) AND ((shorts."TOTAL_PRODUCT_IN_ISSUE" IS NULL) OR (shorts."TOTAL_PRODUCT_IN_ISSUE" >= (5000000)::double precision)))
          ORDER BY shorts."PRODUCT_CODE", shorts."DATE" DESC
        ), short_change AS (
         SELECT ls_1.stock_code,
            (ls_1.short_pct - COALESCE(prev."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS", ls_1.short_pct)) AS short_pct_change_4w
           FROM (latest_shorts ls_1
             LEFT JOIN LATERAL ( SELECT shorts."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS"
                   FROM shorts
                  WHERE ((shorts."PRODUCT_CODE" = ls_1.stock_code) AND (shorts."DATE" <= (ls_1.short_date - '28 days'::interval)))
                  ORDER BY shorts."DATE" DESC
                 LIMIT 1) prev ON (true))
        ), latest_price AS (
         SELECT DISTINCT ON (stock_prices.stock_code) stock_prices.stock_code,
            stock_prices.close AS latest_price,
            stock_prices.volume AS latest_volume,
            stock_prices.date AS price_date
           FROM stock_prices
          ORDER BY stock_prices.stock_code, stock_prices.date DESC
        ), avg_volume AS (
         SELECT stock_prices.stock_code,
            (avg(stock_prices.volume))::bigint AS avg_volume_20d
           FROM stock_prices
          WHERE ((stock_prices.date >= (CURRENT_DATE - '35 days'::interval)) AND (stock_prices.volume > 0))
          GROUP BY stock_prices.stock_code
         HAVING (count(*) >= 5)
        ), price_change AS (
         SELECT lp_1.stock_code,
                CASE
                    WHEN ((prev.close IS NOT NULL) AND (prev.close > (0)::numeric)) THEN (((lp_1.latest_price - prev.close) / prev.close) * (100)::numeric)
                    ELSE (0)::numeric
                END AS price_change_1m
           FROM (latest_price lp_1
             LEFT JOIN LATERAL ( SELECT stock_prices.close
                   FROM stock_prices
                  WHERE (((stock_prices.stock_code)::text = (lp_1.stock_code)::text) AND (stock_prices.date <= (lp_1.price_date - '30 days'::interval)))
                  ORDER BY stock_prices.date DESC
                 LIMIT 1) prev ON (true))
        ), director_summary AS (
         SELECT director_trades.stock_code,
            (COALESCE(sum(
                CASE
                    WHEN ((director_trades.trade_type)::text = 'buy'::text) THEN COALESCE(director_trades.total_value, (0)::numeric)
                    ELSE (0)::numeric
                END), (0)::numeric) - COALESCE(sum(
                CASE
                    WHEN ((director_trades.trade_type)::text = 'sell'::text) THEN COALESCE(director_trades.total_value, (0)::numeric)
                    ELSE (0)::numeric
                END), (0)::numeric)) AS net_director_buy_value,
            count(*) FILTER (WHERE ((director_trades.trade_type)::text = 'buy'::text)) AS director_buy_count,
            count(*) FILTER (WHERE ((director_trades.trade_type)::text = 'sell'::text)) AS director_sell_count
           FROM director_trades
          WHERE (director_trades.trade_date >= (CURRENT_DATE - '90 days'::interval))
          GROUP BY director_trades.stock_code
        ), news_summary AS (
         SELECT news_articles.stock_code,
            count(*) AS news_count_30d,
            avg(
                CASE
                    WHEN ((news_articles.sentiment)::text = 'positive'::text) THEN 1.0
                    WHEN ((news_articles.sentiment)::text = 'negative'::text) THEN '-1.0'::numeric
                    ELSE 0.0
                END) AS avg_sentiment,
            count(*) FILTER (WHERE news_articles.is_price_sensitive) AS price_sensitive_count
           FROM news_articles
          WHERE (news_articles.published_at >= (CURRENT_TIMESTAMP - '30 days'::interval))
          GROUP BY news_articles.stock_code
        ), dividend_summary AS (
         SELECT dividend_history.stock_code,
            sum(dividend_history.amount_per_share) AS trailing_12m_dividend,
            avg(dividend_history.franking_percentage) AS avg_franking_pct
           FROM dividend_history
          WHERE (dividend_history.ex_date >= (CURRENT_DATE - '1 year'::interval))
          GROUP BY dividend_history.stock_code
        )
 SELECT ls.stock_code,
    ls.product_name,
    COALESCE(cm.company_name, ls.product_name) AS company_name,
    COALESCE(cm.industry, ''::text) AS industry,
    ls.short_pct,
    COALESCE(sc.short_pct_change_4w, (0)::double precision) AS short_pct_change_4w,
    COALESCE(lp.latest_price, (0)::numeric) AS latest_price,
    COALESCE(pc.price_change_1m, (0)::numeric) AS price_change_1m,
    COALESCE(lp.latest_volume, (0)::bigint) AS latest_volume,
    COALESCE(((cm.key_metrics ->> 'market_cap'::text))::double precision, (0)::double precision) AS market_cap,
    COALESCE(((cm.key_metrics ->> 'pe_ratio'::text))::double precision, (0)::double precision) AS pe_ratio,
    COALESCE(((cm.key_metrics ->> 'dividend_yield'::text))::double precision, (0)::double precision) AS dividend_yield,
    COALESCE(ds.net_director_buy_value, (0)::numeric) AS net_director_buy_value,
    COALESCE(ds.director_buy_count, (0)::bigint) AS director_buy_count,
    COALESCE(ds.director_sell_count, (0)::bigint) AS director_sell_count,
    COALESCE(ns.news_count_30d, (0)::bigint) AS news_count_30d,
    COALESCE(ns.avg_sentiment, (0)::numeric) AS avg_sentiment,
    COALESCE(ns.price_sensitive_count, (0)::bigint) AS price_sensitive_count,
    COALESCE(divs.trailing_12m_dividend, (0)::numeric) AS trailing_12m_dividend,
    COALESCE(divs.avg_franking_pct, (0)::numeric) AS avg_franking_pct,
    COALESCE(NULLIF(cm.logo_icon_gcs_url, ''::text), cm.logo_gcs_url, ''::text) AS logo_url,
    COALESCE(av.avg_volume_20d, (0)::bigint) AS avg_volume_20d,
        CASE
            WHEN (COALESCE(av.avg_volume_20d, (0)::bigint) > 0) THEN round(((ls.reported_short_positions / (av.avg_volume_20d)::double precision))::numeric, 2)
            ELSE (0)::numeric
        END AS days_to_cover
   FROM ((((((((latest_shorts ls
     LEFT JOIN "company-metadata" cm ON ((cm.stock_code = ls.stock_code)))
     LEFT JOIN short_change sc ON ((sc.stock_code = ls.stock_code)))
     LEFT JOIN latest_price lp ON (((lp.stock_code)::text = ls.stock_code)))
     LEFT JOIN avg_volume av ON (((av.stock_code)::text = ls.stock_code)))
     LEFT JOIN price_change pc ON (((pc.stock_code)::text = ls.stock_code)))
     LEFT JOIN director_summary ds ON (((ds.stock_code)::text = ls.stock_code)))
     LEFT JOIN news_summary ns ON (((ns.stock_code)::text = ls.stock_code)))
     LEFT JOIN dividend_summary divs ON (((divs.stock_code)::text = ls.stock_code)))
WITH DATA;

CREATE UNIQUE INDEX idx_mv_screener_data_stock_code ON public.mv_screener_data USING btree (stock_code);
CREATE INDEX idx_mv_screener_data_short_pct ON public.mv_screener_data USING btree (short_pct DESC);
CREATE INDEX idx_mv_screener_data_market_cap ON public.mv_screener_data USING btree (market_cap DESC);
CREATE INDEX idx_mv_screener_data_industry ON public.mv_screener_data USING btree (industry);
CREATE INDEX idx_mv_screener_data_days_to_cover ON public.mv_screener_data USING btree (days_to_cover DESC);

-- Restore runtime and job SELECT grants (guarded for local dev databases that
-- do not create Supabase / workload roles).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON public.mv_screener_data TO service_role;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shorted_api_runtime') THEN
        GRANT SELECT ON public.mv_screener_data TO shorted_api_runtime;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shorted_job_strategies_daily') THEN
        GRANT SELECT ON public.mv_screener_data TO shorted_job_strategies_daily;
    END IF;
END $$;

ANALYZE mv_screener_data;
