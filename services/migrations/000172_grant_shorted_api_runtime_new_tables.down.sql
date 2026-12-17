-- Rollback 000172: revoke shorted_api_runtime privileges and policies on the
-- four tables added in 000164 / 000166 / 000170 / 000171.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $revoke$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shorted_api_runtime') THEN
    RETURN;
  END IF;

  DROP POLICY IF EXISTS shorted_api_select ON public.asx_gross_short_sales;
  REVOKE SELECT ON TABLE public.asx_gross_short_sales FROM shorted_api_runtime;

  DROP POLICY IF EXISTS shorted_api_select ON public.appendix_cash_runway;
  REVOKE SELECT ON TABLE public.appendix_cash_runway FROM shorted_api_runtime;

  DROP POLICY IF EXISTS shorted_api_select ON public.portfolio_digest_subscriptions;
  DROP POLICY IF EXISTS shorted_api_insert ON public.portfolio_digest_subscriptions;
  DROP POLICY IF EXISTS shorted_api_update ON public.portfolio_digest_subscriptions;
  REVOKE SELECT, INSERT, UPDATE ON TABLE public.portfolio_digest_subscriptions FROM shorted_api_runtime;

  DROP POLICY IF EXISTS shorted_api_insert ON public.funnel_events;
  REVOKE USAGE ON SEQUENCE public.funnel_events_id_seq FROM shorted_api_runtime;
  REVOKE INSERT ON TABLE public.funnel_events FROM shorted_api_runtime;
END
$revoke$;

COMMIT;
