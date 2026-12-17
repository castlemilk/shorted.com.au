-- 000166: persisted weekly portfolio short-exposure digest subscriptions and
-- PII-free Paprika ops audience view.
--
-- LOCK-FREE ON REPLAY. Prod replays allowlisted migrations on every deploy
-- (.github/workflows/terraform-deploy.yml). Table and indexes use IF NOT EXISTS
-- and the ops view uses CREATE OR REPLACE VIEW.
--
-- No grants to anon, authenticated or PUBLIC; 000138 runs after this file and
-- closes public.portfolio_digest_subscriptions to the Supabase Data API.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.portfolio_digest_subscriptions (
  user_id           TEXT PRIMARY KEY
    CONSTRAINT portfolio_digest_user_id_check CHECK (char_length(user_id) BETWEEN 1 AND 128),
  email             TEXT NOT NULL
    CONSTRAINT portfolio_digest_email_check CHECK (char_length(email) BETWEEN 3 AND 320),
  recipient_name    TEXT,
  holdings          JSONB NOT NULL DEFAULT '[]'::jsonb
    CONSTRAINT portfolio_digest_holdings_check CHECK (
      jsonb_typeof(holdings) = 'array' AND jsonb_array_length(holdings) <= 50
    ),
  enabled           BOOLEAN NOT NULL DEFAULT true,
  cadence           TEXT NOT NULL DEFAULT 'weekly'
    CONSTRAINT portfolio_digest_cadence_check CHECK (cadence IN ('weekly')),
  unsubscribe_token TEXT NOT NULL
    CONSTRAINT portfolio_digest_unsub_token_check CHECK (char_length(unsubscribe_token) BETWEEN 16 AND 128),
  last_sent_at      TIMESTAMPTZ,
  unsubscribed_at   TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portfolio_digest_active
  ON public.portfolio_digest_subscriptions (updated_at DESC)
  WHERE enabled = true AND unsubscribed_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_portfolio_digest_unsub_token
  ON public.portfolio_digest_subscriptions (unsubscribe_token);

CREATE SCHEMA IF NOT EXISTS paprika_shorted_ops;

-- Aggregate weekly portfolio digest audience counts (zero PII).
CREATE OR REPLACE VIEW paprika_shorted_ops.portfolio_digest_audience AS
SELECT
  CASE
    WHEN enabled = true AND unsubscribed_at IS NULL THEN 'active'
    WHEN unsubscribed_at IS NOT NULL THEN 'unsubscribed'
    ELSE 'paused'
  END AS status,
  COUNT(*)::BIGINT AS subscribers,
  COALESCE(SUM(jsonb_array_length(holdings)), 0)::BIGINT AS tracked_holdings,
  COUNT(*) FILTER (WHERE last_sent_at >= now() - INTERVAL '7 days')::BIGINT AS sent_7d,
  COUNT(*) FILTER (WHERE created_at >= now() - INTERVAL '7 days')::BIGINT AS new_7d
FROM public.portfolio_digest_subscriptions
GROUP BY 1
ORDER BY subscribers DESC, status;

DO $m166$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'paprika_shorted_reader') THEN
    GRANT USAGE ON SCHEMA paprika_shorted_ops TO paprika_shorted_reader;
    GRANT SELECT ON paprika_shorted_ops.portfolio_digest_audience TO paprika_shorted_reader;
  END IF;
END
$m166$;

COMMIT;
