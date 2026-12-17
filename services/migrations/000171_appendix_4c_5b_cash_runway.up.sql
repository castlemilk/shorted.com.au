-- 000171: ASX Appendix 4C & Appendix 5B quarterly cash runway extractions.
--
-- LOCK-FREE ON REPLAY. Prod replays allowlisted migrations on every deploy
-- (.github/workflows/terraform-deploy.yml). Table and indexes use IF NOT EXISTS.
--
-- Missing / N/A figures (such as Item 8.5 / 8.7 / 8.8 estimated quarters of
-- funding when operating cash flow is positive or unstated) MUST remain NULL
-- rather than being coerced to 0. Monetary amounts are stored scaled by
-- unit_multiplier in the filing's reported currency (recorded in `currency`).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.appendix_cash_runway (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_code                  VARCHAR(16) NOT NULL,
  form_type                   TEXT NOT NULL CHECK (form_type IN ('appendix_4c', 'appendix_5b')),
  quarter_end_date            DATE NOT NULL,
  announcement_date           DATE NOT NULL,
  announcement_headline       TEXT NOT NULL DEFAULT '',
  source_url                  TEXT NOT NULL DEFAULT '',
  net_operating_cash_flow_aud DOUBLE PRECISION,
  cash_and_equivalents_aud    DOUBLE PRECISION,
  unused_financing_aud        DOUBLE PRECISION,
  total_available_funding_aud DOUBLE PRECISION,
  estimated_quarters_funding  DOUBLE PRECISION,
  is_cash_flow_positive       BOOLEAN,
  currency                    TEXT NOT NULL DEFAULT 'AUD',
  unit_multiplier             BIGINT NOT NULL DEFAULT 1000,
  extraction_method           TEXT NOT NULL DEFAULT 'deterministic_pdf',
  extracted_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (stock_code, form_type, quarter_end_date)
);

CREATE INDEX IF NOT EXISTS idx_appendix_cash_runway_quarters
  ON public.appendix_cash_runway (estimated_quarters_funding ASC NULLS LAST, announcement_date DESC);

CREATE INDEX IF NOT EXISTS idx_appendix_cash_runway_stock_quarter
  ON public.appendix_cash_runway (stock_code, quarter_end_date DESC);

COMMIT;
