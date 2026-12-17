-- Rollback 000173: revoke shorted_api_runtime privileges and policies on
-- public.politician_appointments and public.commonwealth_grants.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $revoke$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shorted_api_runtime') THEN
    RETURN;
  END IF;

  DROP POLICY IF EXISTS shorted_api_select ON public.politician_appointments;
  REVOKE SELECT ON TABLE public.politician_appointments FROM shorted_api_runtime;

  DROP POLICY IF EXISTS shorted_api_select ON public.commonwealth_grants;
  REVOKE SELECT ON TABLE public.commonwealth_grants FROM shorted_api_runtime;
END
$revoke$;

COMMIT;
