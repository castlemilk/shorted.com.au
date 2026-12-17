-- 000170: ASX T+1 Daily Gross Short Sales ("Early Short-Flow") table and
-- read-path indexes.
--
-- LOCK-FREE ON REPLAY. Prod replays allowlisted migrations on every deploy
-- (.github/workflows/terraform-deploy.yml). Table and indexes use IF NOT EXISTS.
--
-- METHODOLOGY NOTE:
--   ASX Daily Gross Short Sales (https://www.asx.com.au/data/shortsell.txt)
--   report daily T+1 gross short turnover (shares sold short on that trading
--   day, before intraday covering or netting). This is distinct from ASIC's
--   T+4 aggregate net short position report (public.shorts). Missing or zero
--   issued_capital keeps gross_short_pct NULL rather than coercing to 0.
--
-- No grants to anon, authenticated or PUBLIC; 000138 runs after this file and
-- closes public.asx_gross_short_sales to the Supabase Data API.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.asx_gross_short_sales (
    report_date       DATE NOT NULL,
    stock_code        VARCHAR(16) NOT NULL
        CONSTRAINT asx_gross_short_sales_stock_code_check CHECK (btrim(stock_code) <> ''),
    company_name      TEXT NOT NULL DEFAULT '',
    product_class     TEXT NOT NULL DEFAULT 'ORDINARY'
        CONSTRAINT asx_gross_short_sales_product_class_check CHECK (btrim(product_class) <> ''),
    gross_short_sales BIGINT NOT NULL
        CONSTRAINT asx_gross_short_sales_volume_check CHECK (gross_short_sales >= 0),
    issued_capital    BIGINT
        CONSTRAINT asx_gross_short_sales_issued_capital_check CHECK (issued_capital IS NULL OR issued_capital >= 0),
    gross_short_pct   DOUBLE PRECISION
        CONSTRAINT asx_gross_short_sales_pct_check CHECK (gross_short_pct IS NULL OR gross_short_pct >= 0),
    source            TEXT NOT NULL DEFAULT 'asx-gross-short-sales',
    source_url        TEXT NOT NULL DEFAULT '',
    fetched_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (report_date, stock_code, product_class)
);

CREATE INDEX IF NOT EXISTS idx_asx_gross_short_sales_date_pct
    ON public.asx_gross_short_sales (report_date DESC, gross_short_pct DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_asx_gross_short_sales_stock_date
    ON public.asx_gross_short_sales (stock_code, report_date DESC);

COMMENT ON TABLE public.asx_gross_short_sales IS
    'ASX T+1 Daily Gross Short Sales reported from https://www.asx.com.au/data/shortsell.txt. Measures daily gross short turnover (distinct from ASIC T+4 aggregate net short positions in public.shorts). NULL issued_capital or gross_short_pct denotes missing/unreported figures, never zero.';

COMMIT;
