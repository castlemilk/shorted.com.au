-- Run once as the migration owner with psql -X -1 -v ON_ERROR_STOP=1 -f.
-- Migration 000161 reads the reviewed rows as the writer of the notice.
SET LOCAL lock_timeout = '2s';
DO $check$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_catalog.pg_class
    WHERE oid = 'public.ownership_reviewed_holder_votes'::regclass
      AND relkind = 'r' AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Expected row-level security on public.ownership_reviewed_holder_votes';
  END IF;
END $check$;

GRANT SELECT ON public.ownership_reviewed_holder_votes TO shorted_job_ownership;
CREATE POLICY shorted_job_ownership_select ON public.ownership_reviewed_holder_votes
  FOR SELECT TO shorted_job_ownership USING (true);
