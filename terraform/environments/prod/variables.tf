variable "project_id" {
  description = "GCP project ID"
  type        = string
  default     = "rosy-clover-477102-t5" # shorted-prod
}

variable "region" {
  description = "GCP region"
  type        = string
  default     = "australia-southeast2"
}

variable "stock_price_ingestion_image" {
  description = "Docker image URL for stock-price-ingestion service"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/stock-price-ingestion:latest"
}

variable "house_price_collector_image" {
  description = "Docker image URL for house-price-collector job"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/house-price-collector:latest"
}

variable "house_price_collector_official_max_failures" {
  description = "Maximum official housing sources that may fail before the collector job exits non-zero"
  type        = number
  default     = 0

  validation {
    condition = (
      var.house_price_collector_official_max_failures >= 0 &&
      floor(var.house_price_collector_official_max_failures) == var.house_price_collector_official_max_failures
    )
    error_message = "house_price_collector_official_max_failures must be a non-negative integer."
  }
}

variable "shorted_jobs_image" {
  description = "Docker image URL for the consolidated `shorted <job>` batch binary (services/jobs)"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/shorted-jobs:latest"
}

variable "shorted_jobs_browser_image" {
  description = "Docker image URL for the browser (Debian + Chromium) variant of the consolidated `shorted <job>` binary (services/jobs/Dockerfile.browser) — used by `shorted discovery`"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/shorted-jobs-browser:latest"
}

variable "shorts_api_image" {
  description = "Docker image URL for shorts API service"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/shorts:latest"
}

variable "postgres_address" {
  description = "PostgreSQL server address (using transaction pooler port 6543)"
  type        = string
  default     = "aws-0-ap-southeast-2.pooler.supabase.com:6543"
}

variable "postgres_database" {
  description = "PostgreSQL database name"
  type        = string
  default     = "postgres"
}

variable "postgres_username" {
  description = "PostgreSQL username"
  type        = string
  default     = "postgres.xivfykscsdagwsreyqgf"
}

variable "asx_discovery_image" {
  description = "Docker image URL for asx-discovery job"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/asx-discovery:latest"
}

variable "market_data_sync_image" {
  description = "Docker image URL for market-data-sync job"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/market-data-sync:latest"
}

variable "enrichment_processor_image" {
  description = "Docker image URL for enrichment-processor service"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/enrichment-processor:latest"
}

variable "image_tag" {
  description = "Image tag for forcing new Cloud Run revisions"
  type        = string
  default     = ""
}

variable "weekly_report_generator_image" {
  description = "Docker image URL for weekly-report-generator job"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/weekly-report-generator:latest"
}

variable "market_data_image" {
  description = "Docker image URL for market-data API service"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/market-data:latest"
}

variable "signals_collector_image" {
  description = "Docker image URL for the signals-collector job"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/signals-collector:latest"
}

variable "take_writer_image" {
  description = "Docker image URL for the take-writer newsroom CLI (scripts/take-writer), with content/news baked in"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/take-writer:latest"
}

variable "report_extractor_image" {
  description = "Docker image URL shared by both report-extractor jobs"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/report-extractor:latest"
}

variable "chat_service_image" {
  description = "Docker image URL for chat-service"
  type        = string
  default     = "australia-southeast2-docker.pkg.dev/rosy-clover-477102-t5/shorted/chat-service:latest"
}

# Chat-model flag inputs. The workflow sets each from its GitHub secret, and an
# empty value leaves the flag off. Names are set only once the secret exists.
variable "flaggr_api_key_secret_name" {
  description = "Secret Manager secret for the Flaggr token; empty until FLAGGR_API_KEY is set"
  type        = string
  default     = ""
}

variable "flaggr_api_key" {
  description = "Optional Flaggr project API token for Cloudflare edge Worker dynamic flag evaluation; empty disables edge Flaggr lookup."
  type        = string
  default     = ""
  sensitive   = true
}

variable "vke_api_access_client_id" {
  description = "Cloudflare Access service token client ID for origin-vke.shorted.com.au."
  type        = string
  default     = ""
  sensitive   = true
}

variable "vke_api_access_client_secret" {
  description = "Cloudflare Access service token client secret for origin-vke.shorted.com.au."
  type        = string
  default     = ""
  sensitive   = true
}

variable "flaggr_service_id" {
  description = "Flaggr service id for the chat-model flag; empty until FLAGGR_SERVICE_ID is set"
  type        = string
  default     = ""
}

variable "deepseek_api_key_secret_name" {
  description = "Secret Manager secret for the DeepSeek key; empty until DEEPSEEK_API_KEY is set"
  type        = string
  default     = ""
}

variable "resend_webhook_secret_exists" {
  description = "True once RESEND_WEBHOOK_SECRET is in Cuttlefish; the workflow syncs it to Secret Manager and sets this. False keeps /webhooks/resend at 503"
  type        = bool
  default     = false
}

variable "openrouter_api_key_secret_name" {
  description = "Secret Manager secret for the chat-only OpenRouter key (OPENROUTER_API_KEY_CHAT, with its own spend cap); empty until the workflow sees OPENROUTER_API_KEY_CHAT"
  type        = string
  default     = ""
}

# ---- Cloudflare Edge ----

variable "cloudflare_global_api_key" {
  description = "DEPRECATED: Cloudflare Global API Key. Kept for local-dev compatibility; CI uses cloudflare_api_token."
  type        = string
  sensitive   = true
  default     = ""
}

variable "cloudflare_api_token" {
  description = "Cloudflare scoped API Token (preferred). Provider auto-reads CLOUDFLARE_API_TOKEN env var; this variable lets callers pass it explicitly."
  type        = string
  sensitive   = true
  default     = ""
}

variable "cloudflare_email" {
  description = "Cloudflare account email."
  type        = string
  default     = ""
}

variable "cloudflare_zone_id" {
  description = "Cloudflare Zone ID for shorted.com.au (public DNS identifier, not a secret)."
  type        = string
  default     = "41b338d2d75853d7bedb9a93f1e824f1"
}

variable "chat_service_origin" {
  description = "Chat Service Cloud Run origin URL"
  type        = string
  default     = ""
}

variable "cache_purge_secret" {
  description = "Shared secret for edge cache purge endpoint"
  type        = string
  sensitive   = true
  default     = ""
}

variable "rate_limit_testing_bypass_secret" {
  description = "Optional shared secret for trusted E2E/load-test traffic to bypass Cloudflare bot/browser challenges. Leave empty to disable."
  type        = string
  sensitive   = true
  default     = ""
}

variable "rate_limit_testing_bypass_header_name" {
  description = "Lowercase HTTP header carrying the Cloudflare trusted testing bypass secret."
  type        = string
  default     = "x-shorted-testing-bypass"
}

variable "rate_limit_testing_bypass_user_agent" {
  description = "User-agent substring required with the bypass secret for trusted E2E/load-test traffic."
  type        = string
  default     = "Shorted-E2E"
}

variable "rate_limit_ssr_bypass_secret" {
  description = "Optional shared secret for shorted.com.au's own Vercel SSR fetcher to bypass the Cloudflare zone rate limit. Server-held only. Leave empty to disable."
  type        = string
  sensitive   = true
  default     = ""
}

variable "rate_limit_ssr_bypass_header_name" {
  description = "Lowercase HTTP header carrying the first-party SSR bypass secret."
  type        = string
  default     = "x-shorted-ssr-bypass"
}

variable "rate_limit_ssr_bypass_user_agent" {
  description = "User-agent substring required with the SSR bypass secret for first-party Vercel SSR traffic."
  type        = string
  default     = "shorted-web-ssr"
}

variable "edge_rate_limit_enabled" {
  description = <<-EOT
    Enable the Cloudflare Worker's rate limiting in PRODUCTION (burst +
    sustained buckets on both api.shorted.com.au and shorted.com.au).

    Opt-in on purpose. The module defaults to true; prod pins it here so
    turning it on is a deliberate, reviewable change and turning it off is an
    instant rollback (set false, re-apply — the worker returns to fail-open in
    ~30s, no code deploy required).

    Before flipping: confirm web/src/middleware.ts is deployed (it attaches the
    first-party SSR marker to rewrite-proxied RPCs) and that
    rate_limit_ssr_bypass_secret is set in this environment — without both,
    rewrite traffic falls into the anonymous per-IP bucket behind a shared
    Vercel egress IP. After flipping, watch the 429 rate in the Worker
    analytics / Cloudflare dashboard. See services/edge-worker/README.md.

    ENABLED 2026-08-22 after establishing the traffic model empirically:
    browser API calls are rewritten (next.config.mjs) to the Cloud Run
    origin DIRECTLY, not through api.shorted.com.au, so the feared
    "shared Vercel egress IP lands in the anon bucket" case does not
    occur in prod. Browser traffic is limited on the shorted.com.au
    surface with the REAL client IP at 100/10s + 600/60s, against a
    measured worst-case human burst of ~36/10s and ~135/60s (stock page
    = 9 limitable requests, homepage 6, /top 2).

    Rollback is this one line back to false + apply (~30s, no code
    deploy) — the worker checks the flag before touching any bucket.
  EOT
  type        = bool
  default     = true
}

variable "alert_recipient_email" {
  description = "Email for Cloud Run Job failure + ERROR-log/timeout alerts. Empty disables all alerting (the job_monitoring module becomes a no-op)."
  type        = string
  # Alerting is ON by default in prod. CI applies always pass
  # TF_VAR_alert_recipient_email from the ALERT_RECIPIENT_EMAIL GitHub secret
  # (currently ben.ebsworth@gmail.com — that value wins in CI), so the layer
  # has been armed there since June 2026. This non-empty default protects the
  # LOCAL apply path: with the old "" default, a hand apply without the env
  # var silently destroyed the channel + both policies. "" remains the
  # explicit kill switch.
  default = "ben@shorted.com.au"
}

# Comma-separated user ids granted the internal API tier. See
# docs/rate-limiting.md §2.05 — empty by default, so this grants nothing until
# a value is supplied in tfvars.
variable "internal_tier_user_ids" {
  description = "Comma-separated user ids granted the internal API tier"
  type        = string
  default     = ""
}

variable "otel_metrics" {
  description = "Optional metrics-only OTLP routing. Enable after the dedicated header secret is provisioned; generic OTLP trace settings are unchanged."
  type = object({
    enabled        = optional(bool, false)
    endpoint       = optional(string, "")
    headers_secret = optional(string, "")
  })
  default = {}

  validation {
    condition = !var.otel_metrics.enabled || (
      can(regex("^https://[^/@?#[:space:]]+/v1/metrics$", var.otel_metrics.endpoint)) &&
      can(regex("^[A-Za-z0-9_-]+$", var.otel_metrics.headers_secret)) &&
      var.otel_metrics.headers_secret != "OTEL_EXPORTER_OTLP_HEADERS"
    )
    error_message = "Enabled metrics routing requires an HTTPS /v1/metrics endpoint without credentials/query and a dedicated Secret Manager header-secret ID; generic Grafana credentials must not be reused."
  }
}

variable "housing_ingest_deny_kids" {
  description = "HOUSING_INGEST_DENY_KIDS for the housing ingest: comma-separated kid values to reject. Empty unless an incident needs a signing key killed."
  type        = string
  default     = ""
}

variable "retire_legacy_stock_price_schedules" {
  description = "Pause the legacy HTTP price schedules after verifying Kubernetes price coverage and availability."
  type        = bool
  default     = false
}
