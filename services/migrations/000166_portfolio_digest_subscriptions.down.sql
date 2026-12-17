BEGIN;
SET LOCAL lock_timeout = '5s';

DROP VIEW IF EXISTS paprika_shorted_ops.portfolio_digest_audience;
DROP TABLE IF EXISTS public.portfolio_digest_subscriptions;

COMMIT;
