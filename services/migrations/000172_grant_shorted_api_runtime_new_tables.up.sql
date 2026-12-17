-- 000172: Grant least-privilege runtime access to shorted_api_runtime on the
-- newly added Shorts API tables (000164 funnel_events, 000166
-- portfolio_digest_subscriptions, 000170 asx_gross_short_sales, and 000171
-- appendix_cash_runway) with matching row-level security policies.
--
-- LOCK-FREE ON REPLAY. Prod replays allowlisted migrations on every deploy
-- (.github/workflows/terraform-deploy.yml). RLS enablement and policy creation
-- are guarded against existing catalog state so replays take no table locks.
--
-- No grants to anon, authenticated or PUBLIC; 000138 runs after this file and
-- keeps all four tables closed to the Supabase Data API.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $grants$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shorted_api_runtime') THEN
    RETURN;
  END IF;

  -- Ensure RLS is enabled on all four tables (lock-free when already enabled).
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.asx_gross_short_sales'::regclass AND relkind = 'r' AND NOT relrowsecurity
  ) THEN
    ALTER TABLE public.asx_gross_short_sales ENABLE ROW LEVEL SECURITY;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.appendix_cash_runway'::regclass AND relkind = 'r' AND NOT relrowsecurity
  ) THEN
    ALTER TABLE public.appendix_cash_runway ENABLE ROW LEVEL SECURITY;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.portfolio_digest_subscriptions'::regclass AND relkind = 'r' AND NOT relrowsecurity
  ) THEN
    ALTER TABLE public.portfolio_digest_subscriptions ENABLE ROW LEVEL SECURITY;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.funnel_events'::regclass AND relkind = 'r' AND NOT relrowsecurity
  ) THEN
    ALTER TABLE public.funnel_events ENABLE ROW LEVEL SECURITY;
  END IF;

  -- 1. public.asx_gross_short_sales (GET /api/v1/gross-short-sales: read-only)
  GRANT SELECT ON TABLE public.asx_gross_short_sales TO shorted_api_runtime;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'asx_gross_short_sales' AND policyname = 'shorted_api_select'
  ) THEN
    CREATE POLICY shorted_api_select ON public.asx_gross_short_sales
      FOR SELECT TO shorted_api_runtime USING (true);
  END IF;

  -- 2. public.appendix_cash_runway (GET /api/v1/cash-runway: read-only)
  GRANT SELECT ON TABLE public.appendix_cash_runway TO shorted_api_runtime;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'appendix_cash_runway' AND policyname = 'shorted_api_select'
  ) THEN
    CREATE POLICY shorted_api_select ON public.appendix_cash_runway
      FOR SELECT TO shorted_api_runtime USING (true);
  END IF;

  -- 3. public.portfolio_digest_subscriptions (internal digest subscribe / send / unsubscribe)
  GRANT SELECT, INSERT, UPDATE ON TABLE public.portfolio_digest_subscriptions TO shorted_api_runtime;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'portfolio_digest_subscriptions' AND policyname = 'shorted_api_select'
  ) THEN
    CREATE POLICY shorted_api_select ON public.portfolio_digest_subscriptions
      FOR SELECT TO shorted_api_runtime USING (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'portfolio_digest_subscriptions' AND policyname = 'shorted_api_insert'
  ) THEN
    CREATE POLICY shorted_api_insert ON public.portfolio_digest_subscriptions
      FOR INSERT TO shorted_api_runtime WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'portfolio_digest_subscriptions' AND policyname = 'shorted_api_update'
  ) THEN
    CREATE POLICY shorted_api_update ON public.portfolio_digest_subscriptions
      FOR UPDATE TO shorted_api_runtime USING (true) WITH CHECK (true);
  END IF;

  -- 4. public.funnel_events (POST /api/internal/funnel-events: append-only batch insert)
  GRANT INSERT ON TABLE public.funnel_events TO shorted_api_runtime;
  GRANT USAGE ON SEQUENCE public.funnel_events_id_seq TO shorted_api_runtime;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'funnel_events' AND policyname = 'shorted_api_insert'
  ) THEN
    CREATE POLICY shorted_api_insert ON public.funnel_events
      FOR INSERT TO shorted_api_runtime WITH CHECK (true);
  END IF;
END
$grants$;

COMMIT;
