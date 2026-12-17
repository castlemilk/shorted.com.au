-- 000174: Expand alert_monitors.condition CHECK constraint for Pro radar alerts
-- (capital_raising, gross_short_spike, cash_runway_below) and grant least-privilege
-- read access to shorted_job_alerts and shorted_job_alerts_replay on the five
-- non-ASIC signal tables read by the alerts evaluator:
--   - public.director_trades            (Appendix 3Y)
--   - public.substantial_holder_notices (Form 603/604/605)
--   - public.asx_announcements          (price-sensitive capital raisings)
--   - public.asx_gross_short_sales      (ASX T+1 daily gross short sales)
--   - public.appendix_cash_runway       (Appendix 4C/5B cash runway)
--
-- IDEMPOTENCY & LOCK SAFETY
-- Prod replays allowlisted migrations on every deploy. Constraint replacement,
-- RLS enablement, and policy creation are all guarded against existing catalog
-- state under a short lock_timeout so replays acquire no table locks.
--
-- No grants to anon, authenticated or PUBLIC; 000138 runs after this file and
-- keeps every table closed to the Supabase Data API.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $m174_alert_conditions$
DECLARE
    def TEXT;
BEGIN
    SELECT pg_get_constraintdef(c.oid)
      INTO def
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND t.relname = 'alert_monitors'
       AND c.conname = 'alert_monitors_condition_check';

    IF def IS NULL
       OR position('director_trade' in def) = 0
       OR position('substantial_holder' in def) = 0
       OR position('capital_raising' in def) = 0
       OR position('gross_short_spike' in def) = 0
       OR position('cash_runway_below' in def) = 0 THEN
        IF def IS NOT NULL THEN
            ALTER TABLE public.alert_monitors
                DROP CONSTRAINT alert_monitors_condition_check;
        END IF;

        ALTER TABLE public.alert_monitors
            ADD CONSTRAINT alert_monitors_condition_check
            CHECK (condition IN (
                'short_interest_above',
                'short_interest_rises',
                'new_top_ten_entry',
                'director_trade',
                'substantial_holder',
                'capital_raising',
                'gross_short_spike',
                'cash_runway_below'
            ));
    END IF;
END
$m174_alert_conditions$;

DO $m174_alerts_grants$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shorted_job_alerts') THEN
        GRANT SELECT ON TABLE public.director_trades TO shorted_job_alerts;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'director_trades' AND policyname = 'shorted_job_alerts_select'
        ) THEN
            CREATE POLICY shorted_job_alerts_select ON public.director_trades
                FOR SELECT TO shorted_job_alerts USING (true);
        END IF;

        GRANT SELECT ON TABLE public.substantial_holder_notices TO shorted_job_alerts;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'substantial_holder_notices' AND policyname = 'shorted_job_alerts_select'
        ) THEN
            CREATE POLICY shorted_job_alerts_select ON public.substantial_holder_notices
                FOR SELECT TO shorted_job_alerts USING (true);
        END IF;

        GRANT SELECT ON TABLE public.asx_announcements TO shorted_job_alerts;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'asx_announcements' AND policyname = 'shorted_job_alerts_select'
        ) THEN
            CREATE POLICY shorted_job_alerts_select ON public.asx_announcements
                FOR SELECT TO shorted_job_alerts USING (true);
        END IF;

        GRANT SELECT ON TABLE public.asx_gross_short_sales TO shorted_job_alerts;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'asx_gross_short_sales' AND policyname = 'shorted_job_alerts_select'
        ) THEN
            CREATE POLICY shorted_job_alerts_select ON public.asx_gross_short_sales
                FOR SELECT TO shorted_job_alerts USING (true);
        END IF;

        GRANT SELECT ON TABLE public.appendix_cash_runway TO shorted_job_alerts;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'appendix_cash_runway' AND policyname = 'shorted_job_alerts_select'
        ) THEN
            CREATE POLICY shorted_job_alerts_select ON public.appendix_cash_runway
                FOR SELECT TO shorted_job_alerts USING (true);
        END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shorted_job_alerts_replay') THEN
        GRANT SELECT ON TABLE public.director_trades TO shorted_job_alerts_replay;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'director_trades' AND policyname = 'shorted_alerts_replay_read'
        ) THEN
            CREATE POLICY shorted_alerts_replay_read ON public.director_trades
                FOR SELECT TO shorted_job_alerts_replay USING (true);
        END IF;

        GRANT SELECT ON TABLE public.substantial_holder_notices TO shorted_job_alerts_replay;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'substantial_holder_notices' AND policyname = 'shorted_alerts_replay_read'
        ) THEN
            CREATE POLICY shorted_alerts_replay_read ON public.substantial_holder_notices
                FOR SELECT TO shorted_job_alerts_replay USING (true);
        END IF;

        GRANT SELECT ON TABLE public.asx_announcements TO shorted_job_alerts_replay;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'asx_announcements' AND policyname = 'shorted_alerts_replay_read'
        ) THEN
            CREATE POLICY shorted_alerts_replay_read ON public.asx_announcements
                FOR SELECT TO shorted_job_alerts_replay USING (true);
        END IF;

        GRANT SELECT ON TABLE public.asx_gross_short_sales TO shorted_job_alerts_replay;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'asx_gross_short_sales' AND policyname = 'shorted_alerts_replay_read'
        ) THEN
            CREATE POLICY shorted_alerts_replay_read ON public.asx_gross_short_sales
                FOR SELECT TO shorted_job_alerts_replay USING (true);
        END IF;

        GRANT SELECT ON TABLE public.appendix_cash_runway TO shorted_job_alerts_replay;
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_policies
             WHERE schemaname = 'public' AND tablename = 'appendix_cash_runway' AND policyname = 'shorted_alerts_replay_read'
        ) THEN
            CREATE POLICY shorted_alerts_replay_read ON public.appendix_cash_runway
                FOR SELECT TO shorted_job_alerts_replay USING (true);
        END IF;
    END IF;
END
$m174_alerts_grants$;

COMMIT;
