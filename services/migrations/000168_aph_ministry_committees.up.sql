-- 000168: APH Parliamentary Handbook ministry, shadow ministry, and
-- parliamentary committee appointments for politicians.
--
-- LOCK-FREE ON REPLAY. Prod replays allowlisted migrations on every deploy
-- (.github/workflows/terraform-deploy.yml). Table and indexes use IF NOT EXISTS.
--
-- LICENCE & EDITORIAL POSTURE (docs/feature/politicians/data-sources.md):
--   - Source is the APH Parliamentary Handbook OData API
--     (handbookapi.aph.gov.au/api/ministryrecords & /api/committeerecords),
--     published under CC BY-NC-ND 4.0.
--   - Only extracted structured facts are stored; title and role strings are
--     stored verbatim as atoms and never rewritten or assembled into prose.
--   - Editorial Rule 5: zero magnitude/financial columns belong in this table.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.politician_appointments (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    politician_id    UUID NOT NULL REFERENCES public.politicians(id) ON DELETE CASCADE,
    aph_phid         TEXT NOT NULL
        CONSTRAINT politician_appointments_phid_check CHECK (btrim(aph_phid) <> ''),
    appointment_kind TEXT NOT NULL
        CONSTRAINT politician_appointments_kind_check
        CHECK (appointment_kind IN ('ministry', 'shadow_ministry', 'committee')),
    title            TEXT NOT NULL
        CONSTRAINT politician_appointments_title_check CHECK (btrim(title) <> ''),
    role             TEXT NOT NULL DEFAULT '',
    start_date       DATE,
    end_date         DATE,
    is_current       BOOLEAN NOT NULL DEFAULT FALSE,
    source           TEXT NOT NULL DEFAULT 'aph-parliamentary-handbook',
    source_licence   TEXT NOT NULL DEFAULT 'cc-by-nc-nd-4.0-facts-only',
    source_url       TEXT NOT NULL DEFAULT '',
    fetched_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Natural idempotency key per politician, appointment kind, verbatim title,
-- verbatim role, and start date (coalescing unknown start dates to 0001-01-01).
CREATE UNIQUE INDEX IF NOT EXISTS idx_politician_appointments_natural_key
    ON public.politician_appointments (
        politician_id,
        appointment_kind,
        title,
        role,
        COALESCE(start_date, DATE '0001-01-01')
    );

-- Fast profile lookup: current appointments first, then most recent starts.
CREATE INDEX IF NOT EXISTS idx_politician_appointments_politician_current
    ON public.politician_appointments (politician_id, is_current DESC, start_date DESC);

-- Lookup by APH Parliamentary Handbook person identifier.
CREATE INDEX IF NOT EXISTS idx_politician_appointments_phid
    ON public.politician_appointments (aph_phid);

COMMENT ON TABLE public.politician_appointments IS
    'Official ministry, shadow ministry, and parliamentary committee appointments from the APH Parliamentary Handbook OData API (CC BY-NC-ND 4.0, extracted facts only). Title and role strings are stored verbatim as atoms.';

COMMENT ON COLUMN public.politician_appointments.title IS
    'Verbatim portfolio or committee title as published by the APH Parliamentary Handbook OData API; never rewritten into prose.';

COMMENT ON COLUMN public.politician_appointments.role IS
    'Verbatim role or capacity (e.g. Minister, Assistant Minister, Chair, Deputy Chair, Member) as published by APH.';

COMMIT;
