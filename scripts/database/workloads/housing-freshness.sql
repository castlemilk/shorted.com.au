-- Install once in a transaction as the migration owner. Activate the login
-- only after provisioning its Kubernetes-only credential and trusted CA.
SET LOCAL lock_timeout = '2s';
CREATE ROLE shorted_job_housing_freshness NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA public TO shorted_job_housing_freshness;
GRANT SELECT (id, suburb, state_code, postcode, last_seen_at, is_active)
  ON public.property_listings TO shorted_job_housing_freshness;
GRANT SELECT (listing_pk, observed_at)
  ON public.property_price_events TO shorted_job_housing_freshness;
CREATE POLICY shorted_housing_freshness_read ON public.property_listings
  FOR SELECT TO shorted_job_housing_freshness USING (true);
CREATE POLICY shorted_housing_freshness_read ON public.property_price_events
  FOR SELECT TO shorted_job_housing_freshness USING (true);
DO $check$
DECLARE r name := 'shorted_job_housing_freshness';
BEGIN
  IF has_schema_privilege(r,'public','CREATE') OR has_any_column_privilege(r,'auth.users','SELECT')
    OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')
      AND (has_any_column_privilege(r,oid,'INSERT,UPDATE') OR has_table_privilege(r,oid,'DELETE,TRUNCATE')))
    OR EXISTS (SELECT FROM pg_class WHERE oid IN ('public.property_listings'::regclass, 'public.property_price_events'::regclass)
      AND NOT relrowsecurity) THEN
    RAISE EXCEPTION 'Unexpected freshness privileges or missing row security';
  END IF;
END $check$;
