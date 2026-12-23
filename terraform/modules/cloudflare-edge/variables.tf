/**
 * Cloudflare Edge Module — Variables
 *
 * Manages DNS, edge caching worker, WAF, rate limiting, and TLS
 * for shorted.com.au behind Cloudflare.
 */

# ---- Cloudflare Account ----

variable "cloudflare_zone_id" {
  description = "Cloudflare Zone ID for shorted.com.au"
  type        = string
}

variable "domain" {
  description = "Primary domain behind Cloudflare (e.g. api.shorted.com.au)"
  type        = string
}

variable "environment" {
  description = "Environment label (dev/prod)"
  type        = string
  default     = "dev"
}

# ---- Origin ----

variable "shorts_api_origin" {
  description = "Origin URL for the Shorts API Cloud Run service (e.g. https://shorts-xxxxx.australia-southeast2.run.app)"
  type        = string
}

variable "market_data_origin" {
  description = "Origin URL for the Market Data API Cloud Run service"
  type        = string
  default     = ""
}

variable "frontend_origin" {
  description = "Origin URL for the Vercel frontend (e.g. https://shorted.com.au)"
  type        = string
  default     = "https://shorted.com.au"
}

# ---- Edge Worker ----

variable "worker_name" {
  description = "Name of the Cloudflare Worker"
  type        = string
  default     = "shorted-edge-cache"
}

variable "cache_ttl_seconds" {
  description = "Default edge cache TTL in seconds for cacheable API responses"
  type        = number
  default     = 300
}

variable "top_shorts_cache_ttl" {
  description = "Cache TTL for top shorts / treemap / weekly report (infrequently changing, high-traffic). ASIC data changes daily, so 30min is safe."
  type        = number
  default     = 1800
}

variable "stock_data_cache_ttl" {
  description = "Cache TTL for individual stock data pages, search, director trades, dividends (15min default; underlying datasets update daily)"
  type        = number
  default     = 900
}

variable "news_cache_ttl" {
  description = "Cache TTL for news and announcements (15min default; news ingestion runs every 4 hours)"
  type        = number
  default     = 900
}

variable "public_daily_cache_ttl" {
  description = "Public GET edge-read max-age/s-maxage for daily-updated API data"
  type        = number
  default     = 3600
}

variable "public_stale_cache_ttl" {
  description = "Public GET edge-read stale-while-revalidate window for daily-updated API data"
  type        = number
  default     = 86400
}

variable "static_cache_ttl" {
  description = "Cache TTL for static assets (images, fonts, JS/CSS)"
  type        = number
  default     = 86400
}

variable "stock_page_cache_ttl" {
  description = "Seconds Cloudflare may reuse published anonymous public ISR HTML after an origin fill"
  type        = number
  default     = 21600
}

variable "cache_rules_enabled" {
  description = "Enable edge cache rules for frontend static assets (evaluated before Worker)"
  type        = bool
  default     = true
}

variable "edge_analytics_sample_rate" {
  description = "Sample rate for JSON edge request analytics logs emitted by the Worker (0 disables, 1 logs every request)"
  type        = number
  default     = 0.01

  validation {
    condition     = var.edge_analytics_sample_rate >= 0 && var.edge_analytics_sample_rate <= 1
    error_message = "edge_analytics_sample_rate must be between 0 and 1."
  }
}

# Sample rate for the ALLOWED arm of the edge_rate_limit event stream only.
#
# LIMITED decisions are ALWAYS emitted at 100% and this variable cannot change
# that — a 429 is rare and high-signal, and sampling it at 1% would hide almost
# every one. This number is the denominator's rate: the volume of eligible
# requests that were let through.
#
# -1 (the default) means "inherit edge_analytics_sample_rate", so there is one
# number to turn by default. Set it explicitly (e.g. 0.001) only when the
# allowed arm is too expensive at the general analytics rate.
variable "edge_rate_limit_sample_rate" {
  description = "Sample rate for ALLOWED edge_rate_limit events (-1 inherits edge_analytics_sample_rate). Limited decisions are always emitted at 100%."
  type        = number
  default     = -1

  validation {
    condition     = var.edge_rate_limit_sample_rate == -1 || (var.edge_rate_limit_sample_rate >= 0 && var.edge_rate_limit_sample_rate <= 1)
    error_message = "edge_rate_limit_sample_rate must be -1 (inherit) or between 0 and 1."
  }
}

# Cloudflare Workers Analytics Engine dataset for rate limit decisions.
#
# DISABLED BY DEFAULT (""): no binding is attached, and worker.js no-ops on the
# missing binding. Set to a dataset name (e.g. "shorted_edge_rate_limit") to
# turn on writeDataPoint, which makes "429s by bucket over time" a SQL query
# against the Analytics Engine SQL API instead of a log grep.
#
# Requires a Workers Paid subscription on the account (confirmed present).
# Datasets are created implicitly on first write; there is no dataset resource
# to declare.
variable "edge_rate_limit_analytics_dataset" {
  description = "Analytics Engine dataset name for edge_rate_limit data points. Empty string leaves the binding unattached (feature off)."
  type        = string
  default     = ""
}

# Sample rate for the edge_upstream_latency stream.
#
# This stream is bucketed latency by cache_status and rpc_method — the "which
# RPCs are slow, and is the cache earning its keep" question. It is a
# distribution, so it is meaningful at a low rate; it is also the one stream you
# may legitimately want to turn UP well above the general analytics rate while
# investigating a latency regression, without multiplying the cost of every
# other event. -1 inherits edge_analytics_sample_rate.
variable "edge_upstream_latency_sample_rate" {
  description = "Sample rate for edge_upstream_latency events (-1 inherits edge_analytics_sample_rate)."
  type        = number
  default     = -1

  validation {
    condition     = var.edge_upstream_latency_sample_rate == -1 || (var.edge_upstream_latency_sample_rate >= 0 && var.edge_upstream_latency_sample_rate <= 1)
    error_message = "edge_upstream_latency_sample_rate must be -1 (inherit) or between 0 and 1."
  }
}

# Sample rate for the ROUTINE arm of edge_bypass_used only.
#
# The `testing` class and every `rejected` outcome are emitted at 100% and this
# variable CANNOT change that — those are the leaked-secret and probe detectors,
# and sampling a rare security signal at 1% means never seeing it.
#
# What this samples is the `ssr` accepted/unconfigured arm, which is EVERY
# first-party request the Vercel rewrites proxy: the steady state, the highest
# volume class on the API host, and a condition that is true by design.
# -1 inherits edge_analytics_sample_rate.
variable "edge_bypass_sample_rate" {
  description = "Sample rate for routine (accepted SSR) edge_bypass_used events (-1 inherits edge_analytics_sample_rate). Testing-class and rejected outcomes are always 100%."
  type        = number
  default     = -1

  validation {
    condition     = var.edge_bypass_sample_rate == -1 || (var.edge_bypass_sample_rate >= 0 && var.edge_bypass_sample_rate <= 1)
    error_message = "edge_bypass_sample_rate must be -1 (inherit) or between 0 and 1."
  }
}

# Cloudflare Workers Analytics Engine dataset for edge_origin_error and
# edge_upstream_latency.
#
# DELIBERATELY A SECOND DATASET, not edge_rate_limit_analytics_dataset.
# Analytics Engine columns are positional PER DATASET, and the rate limit
# schema is pinned to rate limit fields; two differently-shaped events cannot
# share one table without writing nonsense into each other's columns. These two
# events DO share a shape (origin, outcome class, RPC, duration), so they share
# one dataset keyed by blob1/index1.
#
# DISABLED BY DEFAULT (""): no binding is attached and worker.js no-ops. The
# JSON console line is the source of truth either way. Set a dataset name to
# make "is the origin healthy right now" and "which RPCs are slow" SQL queries
# rather than log greps — which matters here because the account has NO Logpush
# job configured.
variable "edge_events_analytics_dataset" {
  description = "Analytics Engine dataset name for edge_origin_error + edge_upstream_latency data points. Empty string leaves the binding unattached (feature off)."
  type        = string
  default     = ""
}

# ---- Rate Limiting ----

variable "rate_limit_enabled" {
  description = "Enable Cloudflare rate limiting rules"
  type        = bool
  default     = true
}

variable "api_rate_limit_requests" {
  description = "Max requests per minute for API endpoints (anonymous)"
  type        = number
  default     = 60
}

variable "api_rate_limit_period" {
  description = "Rate limit period in seconds (Cloudflare free plan requires 10)"
  type        = number
  default     = 10
}

variable "search_rate_limit_requests" {
  description = "Deprecated — unused (Cloudflare Free has only 1 rule limit). Kept for compatibility."
  type        = number
  default     = 20
}

variable "frontend_domain" {
  description = "Frontend domain behind Cloudflare (e.g. shorted.com.au)"
  type        = string
  default     = ""
}

variable "frontend_rate_limit_requests" {
  description = "Max requests per period (unified limit for API + frontend)"
  type        = number
  default     = 60
}

# ---- Edge (Worker) rate limiting — burst + sustained bucket matrix ----
#
# These configure the Cloudflare Workers Rate Limiting API bindings consumed by
# services/edge-worker/worker.js. Per-minute limiting moved to the edge from the
# app-layer Upstash limiter after the shared Upstash database's command quota
# was exhausted, which degraded rate limiting AND froze the page cache in the
# same failure.
#
# WHAT THIS LAYER IS. A tier-blind ORIGIN-PROTECTION ceiling. It is not the
# place documented tier limits are enforced — the free 60/min API and 120/min
# browser tiers are enforced in-process in services/pkg/ratelimit, and monthly
# quotas are accounted there too. Nothing here should ever fire for a real user
# or a paying customer; if it does, the number is wrong, not the traffic.
#
# WHY EVERY CLASS HAS TWO NUMBERS. The Cloudflare binding's `period` is a hard
# enum of 10 or 60 seconds, so "burst" and "sustained" cannot be one binding.
# The 10s bucket stops a hammering script within a second or two; the 60s bucket
# stops a slow grind the 10s window would never see.
#
# WHERE THE BROWSER NUMBERS COME FROM (measured with Playwright against prod,
# logged out, counting only limitable requests — HTML documents and /api/auth
# are never limited):
#
#     /shorts/BHP   9 limitable requests per page load (the heaviest page)
#     /             6
#     /top          2
#
# Worst realistic human burst = 3-4 stock pages in 10s = 27-36 requests.
# Hardest realistic minute = 10-15 pages = 90-135 requests. A power user working
# screener/chart controls fires ~1 RPC per control change, so 15-20 RPCs in 10s
# is reachable. The anonymous browser defaults below (100/10s, 600/60s) are ~3x
# and ~4.4x those measurements. Re-measure before tightening.

variable "edge_rate_limit_enabled" {
  description = <<-EOT
    Enable the worker's edge rate limiting (all buckets, both surfaces).

    Default ON at the module level. The precondition that kept this off when it
    first shipped is now met: rewrite-proxied traffic carries a first-party
    identity (web/src/middleware.ts attaches the SSR bypass header), so shared
    Vercel egress IPs no longer land in the anonymous per-IP bucket — they land
    in the first-party runaway bucket instead.

    Production pins this explicitly from a root variable so enabling prod stays
    a deliberate, single-line tfvar change with an instant rollback. See
    services/edge-worker/README.md, "Enablement and rollback".
  EOT
  type        = bool
  default     = true
}

variable "edge_rate_limit_trust_crawler_ua" {
  description = <<-EOT
    When Cloudflare Bot Management is not populating request.cf.botManagement,
    treat a search-crawler user-agent as a crawler and skip rate limiting.

    SEO is the product: a 429 to Googlebot is a crawl-rate penalty that
    suppresses indexation for days, so the SEO-safe error is the one we choose.
    The UA is spoofable, but all it buys is exemption from an origin-protection
    ceiling — the zone WAF, SBFM (sbfm_verified_bots = "allow") and DDoS layers
    still apply. Set false to require a real verifiedBot signal.
  EOT
  type        = bool
  default     = true
}

# --- api.shorted.com.au, authenticated (keyed by SHA-256 of the token) ---

variable "edge_rate_limit_key_burst_requests" {
  description = "10-second burst ceiling for a single API credential. A runaway/abuse ceiling, NOT a tier — the documented paid API tier is per-minute unlimited."
  type        = number
  default     = 100
}

variable "edge_rate_limit_key_requests_per_minute" {
  description = <<-EOT
    60-second ceiling for a single API credential (keyed by SHA-256 of the
    token). This is a RUNAWAY/ABUSE ceiling, not a tier: the worker cannot
    resolve a caller's paid tier without a database lookup, and the documented
    paid API tier is per-minute UNLIMITED. 600/60s is 10 req/s sustained, which
    leaves a legitimate bulk pull entirely unimpeded while still stopping a
    leaked or shared key from hammering the origin. (The previous 120 would have
    throttled paying customers doing exactly what they pay for.)
  EOT
  type        = number
  default     = 600
}

# --- api.shorted.com.au, anonymous (keyed by real client IP) ---

variable "edge_rate_limit_anon_burst_requests" {
  description = "10-second burst ceiling for unauthenticated direct API callers, keyed by client IP. Proportional to the documented anonymous API tier of 30/min."
  type        = number
  default     = 10
}

variable "edge_rate_limit_anon_requests_per_minute" {
  description = "60-second ceiling for unauthenticated direct API callers, keyed by client IP. Matches the documented anonymous API tier (30/min) exactly — an anonymous caller hitting the public API host directly has no entitlement beyond it. First-party rewrite traffic never lands here."
  type        = number
  default     = 30
}

# --- api.shorted.com.au, /mcp, anonymous (keyed by real client IP) ---

variable "edge_rate_limit_mcp_anon_burst_requests" {
  description = <<-EOT
    10-second ceiling for anonymous MCP callers, keyed by client IP.

    /mcp is not shaped like an API request. It is a handshake followed by a
    burst of tool calls that the MCP SDK issues SEQUENTIALLY, so elapsed time
    is no mitigation: Phase 2 measured a "compare these five stocks" turn
    crossing the anonymous API bucket's 10/10s before the model had finished
    thinking. 60/10s is roughly six times that ceiling — high enough that a
    normal agent turn never touches it, low enough that a scripted loop does.

    NOT an exemption. /mcp is an unauthenticated tool surface, and until the
    app-layer limiter ships this is its ONLY ceiling; afterwards it remains the
    abuse ceiling for callers who never authenticate. Authenticated MCP callers
    carry a bearer token and resolve to the api-key bucket instead.
  EOT
  type        = number
  default     = 60
}

variable "edge_rate_limit_mcp_anon_requests_per_minute" {
  description = "60-second ceiling for anonymous MCP callers, keyed by client IP. Paired with the burst ceiling above; see it for the sizing rationale."
  type        = number
  default     = 300
}

# --- api.shorted.com.au, first-party (Vercel SSR + the Next.js rewrite proxy) ---

variable "edge_rate_limit_first_party_burst_requests" {
  description = <<-EOT
    10-second ceiling for proven first-party traffic (SSR bypass secret), keyed
    by Vercel egress IP. A RUNAWAY DETECTOR, not a tier: it exists so an ISR
    regeneration loop cannot melt the origin, and it is sized so that ordinary
    regeneration bursts and rewrite fan-out never reach it. 600/10s is 60 req/s
    from a single egress IP in a single colo. If this ever fires on real
    traffic, RAISE IT — it carries no entitlement meaning. Burst-only on
    purpose: a 60s window here would be measuring normal fan-out, not a fault.
  EOT
  type        = number
  default     = 600
}

# --- shorted.com.au, anonymous browser (keyed by REAL client IP) ---

variable "edge_rate_limit_browser_anon_burst_requests" {
  description = "10-second ceiling for anonymous browser API calls, keyed by the real client IP. Default 100 is ~3x the measured worst human burst (3-4 stock pages in 10s = 27-36 limitable requests). See the measurement note at the top of this section."
  type        = number
  default     = 100
}

variable "edge_rate_limit_browser_anon_requests_per_minute" {
  description = "60-second ceiling for anonymous browser API calls, keyed by the real client IP. Default 600 is ~4.4x the measured hardest browsing minute (10-15 pages = 90-135 limitable requests). Its job is stopping egregious hammering, not policing browsing — Cloudflare SBFM already challenges automated traffic."
  type        = number
  default     = 600
}

# --- shorted.com.au, signed-in browser (keyed by session-cookie hash) ---

variable "edge_rate_limit_browser_auth_burst_requests" {
  description = "10-second ceiling for signed-in browser API calls, keyed by a hash of the next-auth session cookie (NOT the IP, so an office/CGNAT egress cannot collapse colleagues into one bucket). Double the anonymous allowance."
  type        = number
  default     = 200
}

variable "edge_rate_limit_browser_auth_requests_per_minute" {
  description = "60-second ceiling for signed-in browser API calls, keyed by a hash of the next-auth session cookie. Double the anonymous allowance."
  type        = number
  default     = 1200
}

# --- Namespace IDs ---
#
# `namespace_id` is an account-scoped identifier YOU choose — there is no
# provisioning step. Two bindings sharing one share counters EVEN ACROSS
# DIFFERENT WORKERS on the account, so every ID below must stay unique.
# Convention here: 20xx, burst and sustained adjacent per class.

variable "edge_rate_limit_key_namespace_id" {
  description = "Rate limiting namespace ID for the per-token 60s bucket."
  type        = string
  default     = "2001"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_key_namespace_id))
    error_message = "edge_rate_limit_key_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_anon_namespace_id" {
  description = "Rate limiting namespace ID for the anonymous per-IP 60s bucket."
  type        = string
  default     = "2002"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_anon_namespace_id))
    error_message = "edge_rate_limit_anon_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_key_burst_namespace_id" {
  description = "Rate limiting namespace ID for the per-token 10s burst bucket."
  type        = string
  default     = "2003"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_key_burst_namespace_id))
    error_message = "edge_rate_limit_key_burst_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_anon_burst_namespace_id" {
  description = "Rate limiting namespace ID for the anonymous per-IP 10s burst bucket."
  type        = string
  default     = "2004"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_anon_burst_namespace_id))
    error_message = "edge_rate_limit_anon_burst_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_mcp_anon_burst_namespace_id" {
  description = "Rate limiting namespace ID for the anonymous MCP per-IP 10s burst bucket."
  type        = string
  default     = "2010"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_mcp_anon_burst_namespace_id))
    error_message = "edge_rate_limit_mcp_anon_burst_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_mcp_anon_namespace_id" {
  description = "Rate limiting namespace ID for the anonymous MCP per-IP 60s sustained bucket."
  type        = string
  default     = "2011"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_mcp_anon_namespace_id))
    error_message = "edge_rate_limit_mcp_anon_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_first_party_namespace_id" {
  description = "Rate limiting namespace ID for the first-party (SSR/rewrite) 10s runaway bucket."
  type        = string
  default     = "2005"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_first_party_namespace_id))
    error_message = "edge_rate_limit_first_party_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_browser_anon_burst_namespace_id" {
  description = "Rate limiting namespace ID for the anonymous browser 10s burst bucket."
  type        = string
  default     = "2006"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_browser_anon_burst_namespace_id))
    error_message = "edge_rate_limit_browser_anon_burst_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_browser_anon_namespace_id" {
  description = "Rate limiting namespace ID for the anonymous browser 60s bucket."
  type        = string
  default     = "2007"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_browser_anon_namespace_id))
    error_message = "edge_rate_limit_browser_anon_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_browser_auth_burst_namespace_id" {
  description = "Rate limiting namespace ID for the signed-in browser 10s burst bucket."
  type        = string
  default     = "2008"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_browser_auth_burst_namespace_id))
    error_message = "edge_rate_limit_browser_auth_burst_namespace_id must be a stringified positive integer."
  }
}

variable "edge_rate_limit_browser_auth_namespace_id" {
  description = "Rate limiting namespace ID for the signed-in browser 60s bucket."
  type        = string
  default     = "2009"

  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.edge_rate_limit_browser_auth_namespace_id))
    error_message = "edge_rate_limit_browser_auth_namespace_id must be a stringified positive integer."
  }
}

variable "rate_limit_testing_bypass_secret" {
  description = "Optional shared secret that allows trusted E2E/load-test traffic to bypass Cloudflare bot/browser challenges when paired with the configured test user-agent. Leave empty to disable."
  type        = string
  sensitive   = true
  default     = ""

  validation {
    condition = var.rate_limit_testing_bypass_secret == "" || (
      length(var.rate_limit_testing_bypass_secret) >= 16 &&
      can(regex("^[A-Za-z0-9._~:-]+$", var.rate_limit_testing_bypass_secret))
    )
    error_message = "rate_limit_testing_bypass_secret must be empty or a URL-safe token of at least 16 characters."
  }
}

variable "rate_limit_testing_bypass_header_name" {
  description = "Lowercase HTTP header name carrying the Cloudflare trusted testing bypass secret."
  type        = string
  default     = "x-shorted-testing-bypass"

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]*$", var.rate_limit_testing_bypass_header_name))
    error_message = "rate_limit_testing_bypass_header_name must be lowercase letters, numbers, and hyphens only."
  }
}

variable "rate_limit_testing_bypass_user_agent" {
  description = "User-agent substring required with the bypass secret for trusted E2E/load-test traffic."
  type        = string
  default     = "Shorted-E2E"

  validation {
    condition     = length(var.rate_limit_testing_bypass_user_agent) > 0 && can(regex("^[A-Za-z0-9._~+/-]+$", var.rate_limit_testing_bypass_user_agent))
    error_message = "rate_limit_testing_bypass_user_agent must be a non-empty token without spaces, quotes, or backslashes."
  }
}

variable "rate_limit_ssr_bypass_secret" {
  description = "Optional shared secret that allows shorted.com.au's own Vercel SSR fetcher to bypass the Cloudflare zone rate limit when paired with the configured SSR user-agent marker. Server-held only — never expose to browsers. Leave empty to disable."
  type        = string
  sensitive   = true
  default     = ""

  validation {
    condition = var.rate_limit_ssr_bypass_secret == "" || (
      length(var.rate_limit_ssr_bypass_secret) >= 16 &&
      can(regex("^[A-Za-z0-9._~:-]+$", var.rate_limit_ssr_bypass_secret))
    )
    error_message = "rate_limit_ssr_bypass_secret must be empty or a URL-safe token of at least 16 characters."
  }
}

variable "rate_limit_ssr_bypass_header_name" {
  description = "Lowercase HTTP header name carrying the first-party SSR bypass secret."
  type        = string
  default     = "x-shorted-ssr-bypass"

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]*$", var.rate_limit_ssr_bypass_header_name))
    error_message = "rate_limit_ssr_bypass_header_name must be lowercase letters, numbers, and hyphens only."
  }
}

variable "rate_limit_ssr_bypass_user_agent" {
  description = "User-agent substring required with the SSR bypass secret for first-party Vercel SSR traffic."
  type        = string
  default     = "shorted-web-ssr"

  validation {
    condition     = length(var.rate_limit_ssr_bypass_user_agent) > 0 && can(regex("^[A-Za-z0-9._~+/-]+$", var.rate_limit_ssr_bypass_user_agent))
    error_message = "rate_limit_ssr_bypass_user_agent must be a non-empty token without spaces, quotes, or backslashes."
  }
}

# ---- WAF / Security ----

variable "waf_enabled" {
  description = "Enable Cloudflare WAF managed rules"
  type        = bool
  default     = true
}

variable "bot_protection_enabled" {
  description = "Enable Cloudflare bot management"
  type        = bool
  default     = true
}

variable "blocked_countries" {
  description = "List of country codes to block at the edge (ISO 3166-1 alpha-2)"
  type        = list(string)
  default     = []
}

# ---- Purge Secret ----

variable "cache_purge_secret" {
  description = "Shared secret for the /api/cache/purge endpoint"
  type        = string
  sensitive   = true
  default     = ""
}

# ---- KV Edge Cache ----

variable "prewarm_enabled" {
  description = "Enable KV-based edge cache pre-warming (runs daily after ASIC data sync)"
  type        = bool
  default     = true
}

variable "prewarm_secret" {
  description = "Shared secret for the pre-warm worker HTTP endpoint (used by Cloudflare cron)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "prewarm_cron_schedule" {
  description = "Cron schedule for pre-warm trigger (12 PM UTC = 2h after 10 AM UTC daily sync, safe buffer for 30-min sync deadline)"
  type        = string
  default     = "0 12 * * *"
}

# ---- DNS Control ----

variable "chat_service_origin" {
  description = "Origin URL for Chat Service Cloud Run"
  type        = string
  default     = ""
}

variable "vercel_cname" {
  description = "CNAME target for Vercel-hosted frontend"
  type        = string
  default     = "cname.vercel-dns.com"
}

variable "create_frontend_records" {
  description = "Create CNAME records for shorted.com.au and www.shorted.com.au"
  type        = bool
  default     = true
}

variable "create_api_record" {
  description = "Create CNAME record for api.shorted.com.au"
  type        = bool
  default     = true
}

# ---- AI crawler policy ----

variable "manage_ai_crawler_settings" {
  description = <<-EOT
    Manage the zone's AI Crawl Control via Terraform (cloudflare_bot_management).
    Requires the Cloudflare API token to have the "Zone → Bot Management → Edit"
    permission — the default token scoped for Workers/DNS/cache returns 403.
    Flip to true after re-scoping CLOUDFLARE_API_TOKEN.
  EOT
  type        = bool
  default     = false
}

variable "ai_bots_protection" {
  description = <<-EOT
    Cloudflare AI bots protection. "disabled" = allow AI crawlers (GPTBot,
    ClaudeBot, CCBot…), which is deliberate: the site's discovery strategy
    depends on AI crawler access (llms.txt, Content-Signals in robots.txt,
    MCP server). "block" also injects a managed robots.txt with Disallow
    rules ABOVE our own — which silently defeated the AI-allow policy until
    it was switched off in June 2026. Keep "disabled" unless that strategy
    changes.
  EOT
  type        = string
  default     = "disabled"

  validation {
    condition     = contains(["block", "disabled", "only_on_ad_pages"], var.ai_bots_protection)
    error_message = "ai_bots_protection must be one of: block, disabled, only_on_ad_pages."
  }
}

variable "javascript_detections_enabled" {
  description = <<-EOT
    Cloudflare Bot Management JavaScript Detections zone toggle. Keep true for
    zone-wide automatic injection. Set false only when the frontend is deployed
    with manual JavaScript Detections on sensitive browser paths.
  EOT
  type        = bool
  default     = true
}

variable "markdown_for_agents" {
  description = "Cloudflare Markdown for Agents (content_converter zone setting). Serves markdown to Accept: text/markdown clients. Requires Pro+ plan."
  type        = string
  default     = "on"

  validation {
    condition     = contains(["on", "off"], var.markdown_for_agents)
    error_message = "markdown_for_agents must be \"on\" or \"off\"."
  }
}

variable "web_analytics_rum" {
  description = "Cloudflare Web Analytics RUM zone setting. \"on\" enables automatic beacon injection for proxied hostnames when Web Analytics is configured for the zone."
  type        = string
  default     = "on"

  validation {
    condition     = contains(["on", "off"], var.web_analytics_rum)
    error_message = "web_analytics_rum must be \"on\" or \"off\"."
  }
}

# ---- DNS email-security records (SPF / DMARC) ----

variable "dns_security_enabled" {
  description = "Create the SPF and DMARC TXT records for the apex domain. The domain uses Google Workspace for mail; these records harden it against spoofing and improve deliverability."
  type        = bool
  default     = true
}

variable "spf_record" {
  description = <<-EOT
    SPF policy published as an apex TXT record. Default authorises Google
    Workspace only and soft-fails everything else (~all) — the safe first
    policy. Tighten to -all once DMARC aggregate reports confirm no
    legitimate senders are missed. Add include: mechanisms here if a
    transactional-email provider (e.g. Resend, SendGrid) is later wired up.
  EOT
  type        = string
  default     = "v=spf1 include:_spf.google.com ~all"
}

variable "dmarc_record" {
  description = <<-EOT
    DMARC policy published as a _dmarc TXT record. Default is p=quarantine
    (pct=100) with aggregate and failure reports sent to support@shorted.com.au,
    the inbox that already receives operator billing notices.
    Quarantine was approved once every sender on shorted.com.au was confirmed
    aligned: Resend (alerts, broadcasts, notifications, operator notices) signs
    DKIM with d=shorted.com.au (resend._domainkey) and its SPF covers the
    send.shorted.com.au MAIL FROM, which is relaxed-aligned (aspf=r); Google
    Workspace signs with google._domainkey and is authorised by the apex SPF.
    Move to p=reject only after the quarantine aggregate
    reports show no legitimate failures.
  EOT
  type        = string
  default     = "v=DMARC1; p=quarantine; pct=100; rua=mailto:support@shorted.com.au; ruf=mailto:support@shorted.com.au; fo=1; adkim=r; aspf=r"
}

# ---- DNSSEC ----

variable "manage_dnssec" {
  description = <<-EOT
    Enable DNSSEC signing on the Cloudflare zone. Creating the resource makes
    Cloudflare sign the zone and exposes the DS record (see the dnssec_ds_record
    output). DNSSEC only becomes active once that DS record is published at the
    domain registrar — a manual, outward-facing step. Enabling signing alone is
    safe and breaks nothing until the DS is published.
  EOT
  type        = bool
  default     = true
}

# =============================================================================
# Crawler policy — the edge half of web/src/app/robots.txt/route.ts
# =============================================================================
# Measured in zone analytics over the 7 days to 2026-11-07: AI crawlers were
# 107k requests and AI search 77k; Baidu alone 109k, mostly a JS-rendering bot
# pulling topojson and chunks; Reflectionbot fetched each housing state page
# ~1,100 times a day; ShapBot hit /signin 2k times. robots.txt now steers the
# named agents to the data-licence page and caps the AI group with a
# Crawl-delay, and these two rules hold for the agents that ignore it.

variable "crawler_redirect_enabled" {
  description = "Redirect the steered crawlers to the data-licence page at the edge (a zone Single Redirect; no origin request)."
  type        = bool
  default     = true
}

variable "crawler_redirect_user_agents" {
  description = <<-EOT
    User-agent substrings redirected to `crawler_redirect_target` on the HTML
    host. Must equal STEERED_CRAWLERS in web/src/@/lib/seo/crawl-policy.ts
    (crawler-policy.test.mjs holds them equal): a crawler robots.txt steers is
    steered here, and one steered here is told so in robots.txt.
  EOT
  type        = list(string)
  default = [
    "Baiduspider",
    "Bytespider",
    "PetalBot",
    "MJ12bot",
    "SemrushBot",
    "AhrefsBot",
    "DotBot",
    "DataForSeoBot",
    "Reflectionbot",
    "ShapBot",
    "SERankingBacklinksBot",
    "KeenableBot",
    "ExaSearchBot",
    "BLEXBot",
    "Amazonbot",
    "Meta-ExternalAgent",
  ]
}

variable "crawler_redirect_target" {
  description = "Where a steered crawler is sent: the page that explains the licence, the API and the crawl policy. Must be the robots route's DATA_LICENCE_PATH on the apex."
  type        = string
  default     = "https://shorted.com.au/docs/data-licence"
}

variable "ai_crawler_rate_limit_enabled" {
  description = "Rate limit verified AI crawlers and AI search bots on the HTML host, per address. Needs rate_limit_enabled; the Pro plan allows two rate limiting rules and this is the second."
  type        = bool
  default     = true
}

variable "ai_crawler_rate_limit_requests" {
  description = "Requests per period per address for a verified AI crawler before it is answered 429 for the mitigation timeout. 15/min keeps polite AI search bots responsive while throttling aggressive multi-IP training crawlers (GPTBot)."
  type        = number
  default     = 15
}

variable "ai_crawler_rate_limit_period" {
  description = "Window in seconds for ai_crawler_rate_limit_requests. Cloudflare's rate limiting rules accept 10 or 60 on the Pro plan."
  type        = number
  default     = 60
  validation {
    condition     = contains([10, 60], var.ai_crawler_rate_limit_period)
    error_message = "ai_crawler_rate_limit_period must be 10 or 60."
  }
}

variable "browser_smoke_verifier" {
  description = "Public SHA-256 fingerprint and UTC expiry of the dedicated Shorted browser identity."
  type = object({
    sha256     = string
    expires_at = number
  })
  default = null
  validation {
    condition     = var.browser_smoke_verifier == null ? true : can(regex("^[0-9a-f]{64}$", var.browser_smoke_verifier.sha256)) && var.browser_smoke_verifier.expires_at > 0
    error_message = "Supply a lowercase SHA-256 fingerprint and a positive Unix expiry."
  }
}

variable "vke_api_tunnel_enabled" {
  description = "Provision the Cloudflare Tunnel and Access service token in Terraform (requires Zero Trust Edit on CLOUDFLARE_API_TOKEN). Leave false and supply vke_api_external_tunnel_id when the tunnel is provisioned out-of-band."
  type        = bool
  default     = false
}

variable "vke_api_external_tunnel_id" {
  description = "Pre-provisioned Cloudflare Tunnel UUID for Omega VKE shorts-api (used when vke_api_tunnel_enabled = false so CI only needs Zone DNS + Workers permissions)."
  type        = string
  default     = ""
}

variable "vke_api_access_client_id" {
  description = "Pre-provisioned Cloudflare Access service token client ID for origin-vke.shorted.com.au (used when vke_api_tunnel_enabled = false)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "vke_api_access_client_secret" {
  description = "Pre-provisioned Cloudflare Access service token client secret for origin-vke.shorted.com.au (used when vke_api_tunnel_enabled = false)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "vke_api_primary_enabled" {
  description = "Route api.shorted.com.au primarily to Omega VKE via Cloudflare Tunnel, with automatic failover to Cloud Run (SHORTS_API_ORIGIN) on tunnel/cluster failure. Requires vke_api_tunnel_enabled = true."
  type        = bool
  default     = false
}

variable "vke_api_origin_hostname" {
  description = "Access-protected origin hostname routed through the Omega VKE Cloudflare Tunnel."
  type        = string
  default     = "origin-vke.shorted.com.au"
}

variable "vke_api_service_url" {
  description = "In-cluster HTTP Service URL targeted by the Cloudflare Tunnel ingress rule."
  type        = string
  default     = "http://shorts-api.shorted-jobs.svc.cluster.local:9091"
}

variable "flaggr_api_key" {
  description = "Optional Flaggr project API token (fgr_...) for runtime evaluation of vke_api_flaggr_key in the edge Worker. Empty disables dynamic Flaggr lookup."
  type        = string
  default     = ""
  sensitive   = true
}

variable "flaggr_service_id" {
  description = "Optional Flaggr service ID for runtime feature flag evaluation in the edge Worker."
  type        = string
  default     = ""
}

variable "flaggr_environment" {
  description = "Flaggr environment name passed during edge flag evaluation."
  type        = string
  default     = "production"
}

variable "flaggr_api_url" {
  description = "Flaggr API base URL."
  type        = string
  default     = "https://flaggr.dev"
}

variable "vke_api_flaggr_key" {
  description = "Boolean Flaggr flag key controlling Omega VKE primary routing for api.shorted.com.au (toggle off in Flaggr to shift back to Cloud Run within 15s)."
  type        = string
  default     = "shorts-api-vke-primary"
}

variable "web_deephost_origin" {
  description = "Optional DeepHost origin URL for shorted.com.au web frontend (e.g. https://shorted-web.apps.deephost.benebsworth.com). Empty leaves the web origin router unprovisioned."
  type        = string
  default     = ""
}

variable "web_deephost_flaggr_key" {
  description = "Boolean Flaggr flag key controlling DeepHost primary routing for shorted.com.au with automatic failover to Vercel."
  type        = string
  default     = "shorted-web-deephost-primary"
}

variable "web_deephost_router_enabled" {
  description = "Attach the Flaggr-gated web_origin_router Worker to https://shorted.com.au/* (requires web_deephost_origin != \"\"). Keep false until the DeepHost release is live and verified."
  type        = bool
  default     = false
}
