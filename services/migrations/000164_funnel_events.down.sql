BEGIN;
SET LOCAL lock_timeout = '5s';

DROP VIEW IF EXISTS paprika_shorted_ops.digest_audience;
DROP VIEW IF EXISTS paprika_shorted_ops.monetisation_subscriptions;
DROP VIEW IF EXISTS paprika_shorted_ops.funnel_channels_30d;
DROP VIEW IF EXISTS paprika_shorted_ops.funnel_steps_30d;
DROP TABLE IF EXISTS public.funnel_events;

COMMIT;
