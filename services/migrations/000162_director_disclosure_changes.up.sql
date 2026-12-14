-- Reviewed Appendix 3Y changes, with an identity for each security or parcel in a form.
-- Crawler records in director_trades keep their original identity and write path.
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.director_disclosure_changes (
    id uuid PRIMARY KEY,
    stock_code varchar(10) NOT NULL,
    filing_id text NOT NULL CHECK (filing_id ~ '^[0-9]{8}$'),
    form_page integer NOT NULL CHECK (form_page > 0),
    lot_index smallint NOT NULL CHECK (lot_index > 0),
    director_name text NOT NULL CHECK (btrim(director_name) <> ''),
    trade_type text NOT NULL CHECK (trade_type IN ('buy', 'sell', 'exercise_options', 'other')),
    change_description text NOT NULL,
    security_class text NOT NULL CHECK (btrim(security_class) <> ''),
    quantity bigint NOT NULL CHECK (quantity > 0),
    price_per_unit numeric,
    total_value numeric,
    trade_date date NOT NULL,
    lodged_on date NOT NULL CHECK (lodged_on >= trade_date),
    source_url text NOT NULL CHECK (source_url LIKE 'https://%'),
    UNIQUE (stock_code, filing_id, form_page, lot_index)
);

CREATE INDEX IF NOT EXISTS idx_director_disclosure_changes_stock_date
    ON public.director_disclosure_changes (stock_code, trade_date DESC);

REVOKE ALL ON TABLE public.director_disclosure_changes FROM PUBLIC;
DO $roles$
BEGIN
    IF to_regrole('anon') IS NOT NULL THEN
        REVOKE ALL ON TABLE public.director_disclosure_changes FROM anon;
    END IF;
    IF to_regrole('authenticated') IS NOT NULL THEN
        REVOKE ALL ON TABLE public.director_disclosure_changes FROM authenticated;
    END IF;
END;
$roles$;
