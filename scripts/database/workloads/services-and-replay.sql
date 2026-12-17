-- Install once with psql -X -1 -v ON_ERROR_STOP=1. Passwords are provisioned separately.
SET LOCAL lock_timeout = '2s';
CREATE ROLE shorted_market_data NOLOGIN NOINHERIT;
CREATE ROLE shorted_job_alerts_replay NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA public TO shorted_market_data, shorted_job_alerts_replay;

DO $check$
DECLARE rel regclass;
BEGIN
  FOREACH rel IN ARRAY ARRAY['public.stock_prices'::regclass,'public.shorts'::regclass,
    'public."company-metadata"'::regclass,'public.sync_status'::regclass,'public.alert_monitors'::regclass,
    'public.alert_events'::regclass,'public.alert_email_suppressions'::regclass,'public.alert_evaluator_state'::regclass,
    'public.alert_evaluator_runs'::regclass,'public.director_trades'::regclass,
    'public.substantial_holder_notices'::regclass,'public.asx_announcements'::regclass,
    'public.asx_gross_short_sales'::regclass,'public.appendix_cash_runway'::regclass] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=rel) THEN
      RAISE EXCEPTION 'Expected row-level security on %', rel;
    END IF;
  END LOOP;
END $check$;

GRANT SELECT (stock_code, date, open, high, low, close, volume, adjusted_close)
  ON public.stock_prices TO shorted_market_data;
CREATE POLICY shorted_market_prices ON public.stock_prices FOR SELECT TO shorted_market_data USING (true);

DO $read$
DECLARE rel regclass;
BEGIN
  FOREACH rel IN ARRAY ARRAY['public.shorts'::regclass,'public."company-metadata"'::regclass,
    'public.sync_status'::regclass,'public.alert_monitors'::regclass,'public.alert_events'::regclass,
    'public.alert_email_suppressions'::regclass,'public.alert_evaluator_state'::regclass,
    'public.alert_evaluator_runs'::regclass,'public.director_trades'::regclass,
    'public.substantial_holder_notices'::regclass,'public.asx_announcements'::regclass,
    'public.asx_gross_short_sales'::regclass,'public.appendix_cash_runway'::regclass] LOOP
    EXECUTE format('GRANT SELECT ON %s TO shorted_job_alerts_replay',rel);
    EXECUTE format('CREATE POLICY shorted_alerts_replay_read ON %s FOR SELECT TO shorted_job_alerts_replay USING (true)',rel);
  END LOOP;
END $read$;

-- A replay can bootstrap the singleton, but cannot move the scheduled evaluator's watermarks.
GRANT INSERT (id) ON public.alert_evaluator_state TO shorted_job_alerts_replay;
CREATE POLICY shorted_replay_init ON public.alert_evaluator_state FOR INSERT TO shorted_job_alerts_replay WITH CHECK (id=1);
-- FOR KEY SHARE on a monitor needs an UPDATE privilege. Reject modifying the locked row.
GRANT UPDATE (id) ON public.alert_monitors TO shorted_job_alerts_replay;
CREATE POLICY shorted_replay_lock ON public.alert_monitors FOR UPDATE TO shorted_job_alerts_replay USING (true) WITH CHECK (false);

GRANT INSERT, UPDATE ON public.alert_events, public.alert_evaluator_runs TO shorted_job_alerts_replay;
CREATE POLICY shorted_replay_insert ON public.alert_events FOR INSERT TO shorted_job_alerts_replay WITH CHECK (true);
CREATE POLICY shorted_replay_update ON public.alert_events FOR UPDATE TO shorted_job_alerts_replay USING (true) WITH CHECK (true);
CREATE POLICY shorted_replay_insert ON public.alert_evaluator_runs FOR INSERT TO shorted_job_alerts_replay WITH CHECK (true);
CREATE POLICY shorted_replay_update ON public.alert_evaluator_runs FOR UPDATE TO shorted_job_alerts_replay USING (true) WITH CHECK (true);
GRANT DELETE ON public.alert_evaluator_runs TO shorted_job_alerts_replay;
CREATE POLICY shorted_replay_prune ON public.alert_evaluator_runs FOR DELETE TO shorted_job_alerts_replay
  USING (started_at < now() - interval '180 days');
CREATE POLICY shorted_replay_prune_limit ON public.alert_evaluator_runs AS RESTRICTIVE FOR DELETE TO shorted_job_alerts_replay
  USING (started_at < now() - interval '180 days');
DO $sequences$
DECLARE rel text; seq text;
BEGIN
  FOREACH rel IN ARRAY ARRAY['public.alert_events','public.alert_evaluator_runs'] LOOP
    seq := pg_get_serial_sequence(rel,'id');
    IF seq IS NOT NULL THEN EXECUTE format('GRANT USAGE ON SEQUENCE %s TO shorted_job_alerts_replay',seq); END IF;
  END LOOP;
END $sequences$;
