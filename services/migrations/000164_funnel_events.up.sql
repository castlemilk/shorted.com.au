-- 000164: first-party monetisation funnel ledger and Paprika read-only ops views.
--
-- Records low-cardinality, non-PII monetisation funnel events from both browser
-- beacons (/api/analytics/funnel) and authoritative server routes (Stripe
-- checkout/webhook, digest subscribe) so conversion channels are observable in
-- Paprika Insights even when third-party analytics are blocked.
--
-- LOCK-FREE ON REPLAY. Prod replays allowlisted migrations on every deploy
-- (.github/workflows/terraform-deploy.yml). Table and indexes use IF NOT EXISTS
-- and views use CREATE OR REPLACE VIEW.
--
-- No grants to anon, authenticated or PUBLIC; 000138 runs after this file and
-- closes public.funnel_events to the Supabase Data API. Only the dedicated
-- read-only role paprika_shorted_reader (when present) receives SELECT on the
-- aggregate, PII-free views in paprika_shorted_ops.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.funnel_events (
  id               BIGSERIAL PRIMARY KEY,
  event_name       TEXT NOT NULL
    CONSTRAINT funnel_events_event_name_check CHECK (
      event_name IN (
        'funnel_gate_hit',
        'funnel_gate_cta',
        'digest_subscribe',
        'view_pricing',
        'pricing_interval_toggle',
        'pricing_ppp_copy',
        'research_capture_shown',
        'research_capture_cta',
        'sign_up',
        'begin_checkout',
        'purchase',
        'subscription_activated',
        'subscription_canceled',
        'payment_failed'
      )
    ),
  origin           TEXT NOT NULL DEFAULT 'client'
    CONSTRAINT funnel_events_origin_check CHECK (origin IN ('client', 'server')),
  surface          TEXT NOT NULL DEFAULT '/other'
    CONSTRAINT funnel_events_surface_check CHECK (char_length(surface) BETWEEN 1 AND 64),
  source           TEXT NOT NULL DEFAULT 'unknown'
    CONSTRAINT funnel_events_source_check CHECK (char_length(source) BETWEEN 1 AND 64),
  feature          TEXT NOT NULL DEFAULT 'general'
    CONSTRAINT funnel_events_feature_check CHECK (char_length(feature) BETWEEN 1 AND 64),
  gate             TEXT NOT NULL DEFAULT 'none'
    CONSTRAINT funnel_events_gate_check CHECK (gate IN ('none', 'signin', 'premium')),
  action           TEXT NOT NULL DEFAULT 'none'
    CONSTRAINT funnel_events_action_check CHECK (char_length(action) BETWEEN 1 AND 32),
  tier             TEXT NOT NULL DEFAULT 'none'
    CONSTRAINT funnel_events_tier_check CHECK (tier IN ('none', 'free', 'premium', 'api_access')),
  billing_interval TEXT NOT NULL DEFAULT 'none'
    CONSTRAINT funnel_events_billing_interval_check CHECK (billing_interval IN ('none', 'month', 'year')),
  country          TEXT NOT NULL DEFAULT 'ZZ'
    CONSTRAINT funnel_events_country_check CHECK (country ~ '^[A-Z]{2}$'),
  value_aud        INTEGER NOT NULL DEFAULT 0
    CONSTRAINT funnel_events_value_aud_check CHECK (value_aud BETWEEN 0 AND 100000),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_funnel_events_created_at
  ON public.funnel_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_funnel_events_name_created
  ON public.funnel_events (event_name, created_at DESC);

CREATE SCHEMA IF NOT EXISTS paprika_shorted_ops;

-- Aggregate funnel step counts across rolling 24h / 7d / 30d windows (zero PII).
CREATE OR REPLACE VIEW paprika_shorted_ops.funnel_steps_30d AS
SELECT
  event_name,
  origin,
  COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '24 hours')::BIGINT AS events_24h,
  COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '7 days')::BIGINT  AS events_7d,
  COUNT(*)::BIGINT                                                          AS events_30d,
  COALESCE(SUM(value_aud), 0)::BIGINT                                       AS value_aud_30d
FROM public.funnel_events
WHERE created_at >= now() - INTERVAL '30 days'
GROUP BY event_name, origin
ORDER BY events_30d DESC, event_name;

-- Channel & monetisation attribution over the last 30 days (zero PII).
CREATE OR REPLACE VIEW paprika_shorted_ops.funnel_channels_30d AS
SELECT
  surface,
  source,
  feature,
  tier,
  billing_interval,
  country,
  COUNT(*) FILTER (WHERE event_name = 'funnel_gate_hit')::BIGINT        AS gate_hits_30d,
  COUNT(*) FILTER (WHERE event_name = 'funnel_gate_cta')::BIGINT        AS gate_ctas_30d,
  COUNT(*) FILTER (WHERE event_name = 'digest_subscribe')::BIGINT       AS digest_subs_30d,
  COUNT(*) FILTER (WHERE event_name = 'sign_up')::BIGINT                AS signups_30d,
  COUNT(*) FILTER (WHERE event_name = 'begin_checkout')::BIGINT         AS checkouts_30d,
  COUNT(*) FILTER (WHERE event_name IN ('purchase', 'subscription_activated'))::BIGINT AS conversions_30d,
  COALESCE(SUM(value_aud) FILTER (WHERE event_name IN ('purchase', 'subscription_activated')), 0)::BIGINT AS revenue_aud_30d
FROM public.funnel_events
WHERE created_at >= now() - INTERVAL '30 days'
GROUP BY surface, source, feature, tier, billing_interval, country
ORDER BY conversions_30d DESC, checkouts_30d DESC, gate_hits_30d DESC;

-- Aggregate Stripe subscription mirror counts by tier and status (zero PII).
CREATE OR REPLACE VIEW paprika_shorted_ops.monetisation_subscriptions AS
SELECT
  COALESCE(tier, 'unknown') AS tier,
  COALESCE(status, 'unknown') AS status,
  COALESCE(cancel_at_period_end, false) AS cancel_at_period_end,
  COUNT(*)::BIGINT AS customers,
  COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '7 days')::BIGINT  AS new_7d,
  COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '30 days')::BIGINT AS new_30d
FROM public.api_subscriptions
GROUP BY COALESCE(tier, 'unknown'), COALESCE(status, 'unknown'), COALESCE(cancel_at_period_end, false)
ORDER BY customers DESC, tier, status;

-- Aggregate Weekly Digest subscriber counts by subscription state (zero PII).
CREATE OR REPLACE VIEW paprika_shorted_ops.digest_audience AS
SELECT
  CASE WHEN unsubscribed_at IS NULL THEN 'subscribed' ELSE 'unsubscribed' END AS status,
  COUNT(*)::BIGINT AS subscribers,
  COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '7 days')::BIGINT  AS new_7d,
  COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '30 days')::BIGINT AS new_30d,
  COUNT(*) FILTER (WHERE unsubscribed_at >= now() - INTERVAL '30 days')::BIGINT AS unsubscribed_30d
FROM public.subscriptions
GROUP BY CASE WHEN unsubscribed_at IS NULL THEN 'subscribed' ELSE 'unsubscribed' END
ORDER BY subscribers DESC, status;

DO $m164$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'paprika_shorted_reader') THEN
    GRANT USAGE ON SCHEMA paprika_shorted_ops TO paprika_shorted_reader;
    GRANT SELECT ON paprika_shorted_ops.funnel_steps_30d TO paprika_shorted_reader;
    GRANT SELECT ON paprika_shorted_ops.funnel_channels_30d TO paprika_shorted_reader;
    GRANT SELECT ON paprika_shorted_ops.monetisation_subscriptions TO paprika_shorted_reader;
    GRANT SELECT ON paprika_shorted_ops.digest_audience TO paprika_shorted_reader;
  END IF;
END
$m164$;

COMMIT;
