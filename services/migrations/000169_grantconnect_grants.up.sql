-- 000169: GrantConnect Commonwealth Grants (CC-BY 4.0) table and exact-match
-- ASX lookup index.
--
-- LOCK-FREE ON REPLAY. Prod replays allowlisted migrations on every deploy
-- (.github/workflows/terraform-deploy.yml). Table and indexes use IF NOT EXISTS.
--
-- EDITORIAL STANDARDS (docs/influence-editorial-standards.md §2 & §3):
--   - Source is GrantConnect (Department of Finance), licensed under CC-BY 4.0.
--   - Public stock joins are permitted ONLY at match_confidence = 'exact_abn'
--     or 'verified_manual'. Unmatched rows carry stock_code = NULL and are
--     excluded from the public stock lookup partial index.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.commonwealth_grants (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    grant_award_id   TEXT NOT NULL UNIQUE
        CONSTRAINT commonwealth_grants_award_id_check CHECK (btrim(grant_award_id) <> ''),
    agency           TEXT NOT NULL
        CONSTRAINT commonwealth_grants_agency_check CHECK (btrim(agency) <> ''),
    program_title    TEXT NOT NULL DEFAULT '',
    grantee_name     TEXT NOT NULL
        CONSTRAINT commonwealth_grants_grantee_name_check CHECK (btrim(grantee_name) <> ''),
    grantee_abn      TEXT,
    stock_code       TEXT,
    match_confidence TEXT NOT NULL DEFAULT 'unmatched'
        CONSTRAINT commonwealth_grants_match_confidence_check
        CHECK (match_confidence IN ('exact_abn', 'verified_manual', 'unmatched')),
    value_aud        NUMERIC(18,2),
    approval_date    DATE,
    start_date       DATE,
    end_date         DATE,
    state_code       TEXT,
    postcode         TEXT,
    source           TEXT NOT NULL DEFAULT 'grantconnect',
    source_licence   TEXT NOT NULL DEFAULT 'cc-by-4.0',
    source_url       TEXT NOT NULL DEFAULT '',
    fetched_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT commonwealth_grants_public_match_check CHECK (
        (stock_code IS NULL AND match_confidence = 'unmatched')
        OR (stock_code IS NOT NULL AND match_confidence IN ('exact_abn', 'verified_manual'))
    )
);

-- Public stock lookup index: strictly enforces Editorial §2 by indexing only
-- exact_abn and verified_manual mappings.
CREATE INDEX IF NOT EXISTS idx_commonwealth_grants_stock_approval
    ON public.commonwealth_grants (stock_code, approval_date DESC)
    WHERE stock_code IS NOT NULL AND match_confidence IN ('exact_abn', 'verified_manual');

-- Exact ABN spine lookup for entity reconciliation.
CREATE INDEX IF NOT EXISTS idx_commonwealth_grants_abn
    ON public.commonwealth_grants (grantee_abn)
    WHERE grantee_abn IS NOT NULL;

-- Agency & recency lookup.
CREATE INDEX IF NOT EXISTS idx_commonwealth_grants_agency_approval
    ON public.commonwealth_grants (agency, approval_date DESC);

COMMENT ON TABLE public.commonwealth_grants IS
    'Commonwealth grant awards ingested from GrantConnect (CC-BY 4.0). Public ASX stock joins are permitted only via exact_abn or verified_manual confidence (editorial standards §2).';

COMMIT;
