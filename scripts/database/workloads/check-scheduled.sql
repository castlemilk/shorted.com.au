-- Exercise the deployed query shapes as the respective role. EXPLAIN validates
-- privileges and SQL plans without executing any production writes.
SET LOCAL ROLE shorted_job_key_metrics;
SELECT count(*) >= 0 FROM (SELECT cm.stock_code FROM public."company-metadata" cm
  WHERE EXISTS (SELECT 1 FROM public.stock_prices sp WHERE sp.stock_code = cm.stock_code
  AND sp.date >= current_date - 90) ORDER BY cm.key_metrics_updated_at NULLS FIRST LIMIT 1) AS stocks;
EXPLAIN UPDATE public."company-metadata" SET key_metrics='{}', key_metrics_updated_at=now() WHERE stock_code='BHP';
RESET ROLE;

SET LOCAL ROLE shorted_job_index_sync;
SELECT index_code FROM public.index_metadata WHERE source='yahoo' ORDER BY index_code LIMIT 1;
EXPLAIN INSERT INTO public.index_prices(index_code,date,open,high,low,close,volume)
  VALUES ('XJO',current_date,1,1,1,1,1) ON CONFLICT (index_code,date) DO UPDATE
  SET open=EXCLUDED.open,high=EXCLUDED.high,low=EXCLUDED.low,close=EXCLUDED.close,volume=EXCLUDED.volume,updated_at=now();
EXPLAIN DELETE FROM public.index_prices WHERE index_code='XJO' AND date=current_date;
RESET ROLE;

SET LOCAL ROLE shorted_job_news_images;
EXPLAIN SELECT id,url,source FROM public.news_articles WHERE image_url IS NULL ORDER BY published_at DESC LIMIT 1;
EXPLAIN UPDATE public.news_articles SET image_url='probe',image_pulled_at=now() WHERE id IS NULL AND image_url IS NULL;
RESET ROLE;
SET LOCAL ROLE shorted_job_news_resolver;
EXPLAIN SELECT id,url FROM public.news_articles WHERE source='googlenews' AND image_url IS NULL ORDER BY published_at DESC LIMIT 1;
EXPLAIN UPDATE public.news_articles SET image_url='probe',image_pulled_at=now(),url='probe' WHERE id IS NULL AND image_url IS NULL;
RESET ROLE;
SET LOCAL ROLE shorted_job_news_cluster;
EXPLAIN SELECT id,stock_code,headline,published_at FROM public.news_articles WHERE cluster_id IS NULL ORDER BY published_at DESC LIMIT 1;
EXPLAIN UPDATE public.news_articles SET cluster_id=NULL,cluster_is_primary=false WHERE id IS NULL AND cluster_id IS NULL;
RESET ROLE;

SET LOCAL ROLE shorted_job_news_digest;
EXPLAIN SELECT headline,url,image_url FROM public.news_articles WHERE cluster_id IS NULL OR cluster_is_primary ORDER BY published_at DESC LIMIT 10;
EXPLAIN SELECT headline,slug,hero_image_url,og_image_url FROM public.editorial_takes WHERE published_at IS NOT NULL ORDER BY published_at DESC LIMIT 5;
EXPLAIN INSERT INTO public.broadcasts(type,subject,html_body,text_body,source_ref)
  VALUES ('news_digest','probe','probe','probe','probe') ON CONFLICT (type,source_ref) WHERE source_ref IS NOT NULL DO NOTHING;
RESET ROLE;
SET LOCAL ROLE shorted_job_economy_freshness;
EXPLAIN SELECT s.source_key,max(o.period) FROM public.economic_series s JOIN public.economic_observations o ON o.series_id=s.id GROUP BY s.source_key;
EXPLAIN SELECT max(computed_at) FROM public.economic_correlations;
RESET ROLE;

DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['shorted_job_key_metrics','shorted_job_index_sync',
    'shorted_job_news_images','shorted_job_news_resolver','shorted_job_news_cluster',
    'shorted_job_news_digest','shorted_job_economy_freshness'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=role_name AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls))
       OR has_schema_privilege(role_name,'public','CREATE')
       OR has_any_column_privilege(role_name,'auth.users','SELECT,INSERT,UPDATE,REFERENCES')
       OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')
         AND (relowner=role_name::regrole OR has_table_privilege(role_name,oid,'TRUNCATE'))) THEN
      RAISE EXCEPTION 'unexpected administrative privilege for %',role_name;
    END IF;
  END LOOP;
  IF has_column_privilege('shorted_job_news_images','public.news_articles','url','UPDATE')
     OR has_column_privilege('shorted_job_key_metrics','public."company-metadata"','stock_code','UPDATE')
     OR has_column_privilege('shorted_job_news_digest','public.broadcasts','status','UPDATE') THEN
    RAISE EXCEPTION 'unexpected column grant';
  END IF;
END $$;
