-- 000173: Grant least-privilege runtime SELECT access and RLS policies to
-- shorted_api_runtime on the Parliament & Influence v2 tables
-- (000168 politician_appointments and 000169 commonwealth_grants).
--
-- LOCK-FREE ON REPLAY. Prod replays allowlisted migrations on every deploy
-- (.github/workflows/terraform-deploy.yml). RLS enablement and policy creation
-- are guarded against existing catalog state so replays take no table locks.
--
-- No grants to anon, authenticated or PUBLIC; 000138 runs after this file and
-- keeps both tables closed to the Supabase Data API.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $grants$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shorted_api_runtime') THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.politician_appointments'::regclass AND relkind = 'r' AND NOT relrowsecurity
  ) THEN
    ALTER TABLE public.politician_appointments ENABLE ROW LEVEL SECURITY;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.commonwealth_grants'::regclass AND relkind = 'r' AND NOT relrowsecurity
  ) THEN
    ALTER TABLE public.commonwealth_grants ENABLE ROW LEVEL SECURITY;
  END IF;

  -- 1. public.politician_appointments (GET /api/v1/politician-appointments: read-only)
  GRANT SELECT ON TABLE public.politician_appointments TO shorted_api_runtime;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'politician_appointments' AND policyname = 'shorted_api_select'
  ) THEN
    CREATE POLICY shorted_api_select ON public.politician_appointments
      FOR SELECT TO shorted_api_runtime USING (true);
  END IF;

  -- 2. public.commonwealth_grants (GET /api/v1/commonwealth-grants: read-only)
  GRANT SELECT ON TABLE public.commonwealth_grants TO shorted_api_runtime;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'commonwealth_grants' AND policyname = 'shorted_api_select'
  ) THEN
    CREATE POLICY shorted_api_select ON public.commonwealth_grants
      FOR SELECT TO shorted_api_runtime USING (true);
  END IF;
END
$grants$;

COMMIT;
