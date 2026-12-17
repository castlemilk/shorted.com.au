BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TABLE IF EXISTS public.appendix_cash_runway;

COMMIT;
