BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TABLE IF EXISTS public.commonwealth_grants;

COMMIT;
