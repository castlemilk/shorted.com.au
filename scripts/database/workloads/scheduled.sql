-- Apply once as the migration owner inside a single transaction (psql -X -1).
-- New roles start without a login. Activate each only when its credential is ready.
SET LOCAL lock_timeout = '2s';

CREATE ROLE shorted_job_key_metrics NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO shorted_job_key_metrics;
GRANT SELECT (stock_code, key_metrics_updated_at) ON public."company-metadata" TO shorted_job_key_metrics;
CREATE POLICY shorted_job_key_metrics_select ON public."company-metadata" FOR SELECT TO shorted_job_key_metrics USING (true);
GRANT UPDATE (key_metrics, key_metrics_updated_at) ON public."company-metadata" TO shorted_job_key_metrics;
CREATE POLICY shorted_job_key_metrics_update ON public."company-metadata" FOR UPDATE TO shorted_job_key_metrics USING (true) WITH CHECK (true);
GRANT SELECT (stock_code, date) ON public.stock_prices TO shorted_job_key_metrics;
CREATE POLICY shorted_job_key_metrics_select ON public.stock_prices FOR SELECT TO shorted_job_key_metrics USING (true);

CREATE ROLE shorted_job_news_images NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO shorted_job_news_images;
GRANT SELECT (id, url, source, image_url, published_at) ON public.news_articles TO shorted_job_news_images;
CREATE POLICY shorted_job_news_images_select ON public.news_articles FOR SELECT TO shorted_job_news_images USING (true);
GRANT UPDATE (image_url, image_pulled_at) ON public.news_articles TO shorted_job_news_images;
CREATE POLICY shorted_job_news_images_update ON public.news_articles FOR UPDATE TO shorted_job_news_images USING (true) WITH CHECK (true);

CREATE ROLE shorted_job_news_resolver NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO shorted_job_news_resolver;
GRANT SELECT (id, url, source, image_url, published_at) ON public.news_articles TO shorted_job_news_resolver;
CREATE POLICY shorted_job_news_resolver_select ON public.news_articles FOR SELECT TO shorted_job_news_resolver USING (true);
GRANT UPDATE (url, image_url, image_pulled_at) ON public.news_articles TO shorted_job_news_resolver;
CREATE POLICY shorted_job_news_resolver_update ON public.news_articles FOR UPDATE TO shorted_job_news_resolver USING (true) WITH CHECK (true);

CREATE ROLE shorted_job_news_cluster NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO shorted_job_news_cluster;
GRANT SELECT (id, stock_code, headline, published_at, cluster_id) ON public.news_articles TO shorted_job_news_cluster;
CREATE POLICY shorted_job_news_cluster_select ON public.news_articles FOR SELECT TO shorted_job_news_cluster USING (true);
GRANT UPDATE (cluster_id, cluster_is_primary) ON public.news_articles TO shorted_job_news_cluster;
CREATE POLICY shorted_job_news_cluster_update ON public.news_articles FOR UPDATE TO shorted_job_news_cluster USING (true) WITH CHECK (true);

CREATE ROLE shorted_job_news_digest NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO shorted_job_news_digest;
GRANT SELECT (headline, url, image_url, published_at, cluster_id, cluster_is_primary) ON public.news_articles TO shorted_job_news_digest;
CREATE POLICY shorted_job_news_digest_select ON public.news_articles FOR SELECT TO shorted_job_news_digest USING (true);
GRANT SELECT (headline, slug, hero_image_url, og_image_url, published_at) ON public.editorial_takes TO shorted_job_news_digest;
CREATE POLICY shorted_job_news_digest_select ON public.editorial_takes FOR SELECT TO shorted_job_news_digest USING (published_at IS NOT NULL);
GRANT SELECT (type, source_ref) ON public.broadcasts TO shorted_job_news_digest;
CREATE POLICY shorted_job_news_digest_select ON public.broadcasts FOR SELECT TO shorted_job_news_digest USING (type = 'news_digest');
GRANT INSERT (type, subject, html_body, text_body, source_ref) ON public.broadcasts TO shorted_job_news_digest;
CREATE POLICY shorted_job_news_digest_insert ON public.broadcasts FOR INSERT TO shorted_job_news_digest WITH CHECK (type = 'news_digest' AND status = 'draft');

CREATE ROLE shorted_job_index_sync NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO shorted_job_index_sync;
GRANT SELECT (index_code, source_symbol, source) ON public.index_metadata TO shorted_job_index_sync;
CREATE POLICY shorted_job_index_sync_select ON public.index_metadata FOR SELECT TO shorted_job_index_sync USING (true);
GRANT SELECT (index_code, date, open, high, low, close, volume) ON public.index_prices TO shorted_job_index_sync;
CREATE POLICY shorted_job_index_sync_select ON public.index_prices FOR SELECT TO shorted_job_index_sync USING (true);
GRANT INSERT (index_code, date, open, high, low, close, volume) ON public.index_prices TO shorted_job_index_sync;
CREATE POLICY shorted_job_index_sync_insert ON public.index_prices FOR INSERT TO shorted_job_index_sync WITH CHECK (true);
GRANT UPDATE (open, high, low, close, volume, updated_at) ON public.index_prices TO shorted_job_index_sync;
CREATE POLICY shorted_job_index_sync_update ON public.index_prices FOR UPDATE TO shorted_job_index_sync USING (true) WITH CHECK (true);
GRANT DELETE ON public.index_prices TO shorted_job_index_sync;
CREATE POLICY shorted_job_index_sync_delete ON public.index_prices FOR DELETE TO shorted_job_index_sync USING (true);

CREATE ROLE shorted_job_economy_freshness NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO shorted_job_economy_freshness;
GRANT SELECT (id, source_key) ON public.economic_series TO shorted_job_economy_freshness;
GRANT SELECT (series_id, period) ON public.economic_observations TO shorted_job_economy_freshness;
GRANT SELECT (computed_at) ON public.economic_correlations TO shorted_job_economy_freshness;
CREATE POLICY shorted_job_economy_freshness_select ON public.economic_series FOR SELECT TO shorted_job_economy_freshness USING (true);
CREATE POLICY shorted_job_economy_freshness_select ON public.economic_observations FOR SELECT TO shorted_job_economy_freshness USING (true);
CREATE POLICY shorted_job_economy_freshness_select ON public.economic_correlations FOR SELECT TO shorted_job_economy_freshness USING (true);
