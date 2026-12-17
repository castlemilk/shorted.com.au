BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TABLE IF EXISTS public.asx_gross_short_sales;

COMMIT;
