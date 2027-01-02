/**
 * Production Environment
 * Manages all infrastructure for the shorted-prod project
 */

terraform {
  required_version = ">= 1.5.0"

  # EXACT provider versions, plus the committed .terraform.lock.hcl beside this
  # file. Both used to float ("~> 5.19", lock file gitignored), so every deploy
  # installed whatever was newest. On 2026-09-26 cloudflare v5.26.0 shipped
  # mid-week, added a DNS attribute (include_shadow_metadata), turned all five
  # DNS records into no-op "updates", and then failed the apply with the
  # provider's own "inconsistent result after apply" bug — on a PR that
  # touched no Terraform. Upgrade on purpose: bump the version here, run
  # `terraform init -upgrade -backend=false`, then
  #   terraform providers lock -platform=linux_amd64 -platform=linux_arm64 \
  #     -platform=darwin_amd64 -platform=darwin_arm64
  # (all four, or init fails on whichever runner/laptop is missing), commit the
  # lock file, and read the plan.
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "5.45.2"
    }
    time = {
      source  = "hashicorp/time"
      version = "0.14.2"
    }
    random = {
      source  = "hashicorp/random"
      version = "3.9.1"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "5.26.0"
    }
  }

  backend "gcs" {
    bucket = "rosy-clover-477102-t5-terraform-state"
    prefix = "env/prod"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

provider "cloudflare" {
  # Prefer the scoped API Token (set CLOUDFLARE_API_TOKEN env var or
  # var.cloudflare_api_token). Fall back to legacy api_key + email when
  # neither is provided — keeps existing local-dev tfvars working.
  api_token = var.cloudflare_api_token != "" ? var.cloudflare_api_token : null
  api_key   = var.cloudflare_api_token == "" && var.cloudflare_global_api_key != "" ? var.cloudflare_global_api_key : null
  email     = var.cloudflare_api_token == "" && var.cloudflare_email != "" ? var.cloudflare_email : null
}

# Enable required APIs
resource "google_project_service" "required_apis" {
  for_each = toset([
    "run.googleapis.com",
    "cloudscheduler.googleapis.com",
    "artifactregistry.googleapis.com",
    "secretmanager.googleapis.com",
    "compute.googleapis.com",
    "iam.googleapis.com",
    "pubsub.googleapis.com",
    "storage.googleapis.com",
    "monitoring.googleapis.com",
    "logging.googleapis.com",
  ])

  project = var.project_id
  service = each.key

  disable_on_destroy = false
}

# Wait for APIs to fully propagate before creating resources
# Artifact Registry API can take up to 60s to fully propagate in GCP
resource "time_sleep" "wait_for_apis" {
  depends_on      = [google_project_service.required_apis]
  create_duration = "60s"
}

# Production-owned asset buckets. The retirement migration copied and verified
# the historical objects before runtime references were cut over.
locals {
  shared_asset_buckets = {
    company_logos     = "shorted-company-logos-prod"
    financial_reports = "shorted-financial-reports-prod"
  }

  # Age-based storage-class transitions for the financial-report corpus only.
  # See the dynamic lifecycle_rule on google_storage_bucket.shared_assets.
  report_storage_class_transitions = [
    { age = 30, storage_class = "NEARLINE" },
    { age = 180, storage_class = "COLDLINE" },
  ]
}

resource "google_storage_bucket" "shared_assets" {
  for_each = local.shared_asset_buckets

  name                        = each.value
  project                     = var.project_id
  location                    = var.region
  force_destroy               = false
  uniform_bucket_level_access = true

  labels = {
    environment = "prod"
    managed_by  = "terraform"
    workload    = replace(each.key, "_", "-")
  }

  versioning {
    enabled = true
  }

  lifecycle_rule {
    action {
      type = "Delete"
    }
    condition {
      num_newer_versions = 3
    }
  }

  # Financial reports are an immutable mirror of ASX announcement PDFs: written
  # once, served through a 7-day edge cache (sync.go sets Cache-Control
  # "public, max-age=604800"), and never rewritten. The retirement migration
  # copied ~127k report objects into this bucket, and on STANDARD they account
  # for essentially the whole Cloud Storage line for this project. Ageing them
  # to NEARLINE then COLDLINE cuts that materially: in australia-southeast2
  # STANDARD is $0.023/GB/mo, NEARLINE $0.016, COLDLINE $0.006.
  #
  # Logos are deliberately excluded. They are browser-facing and read
  # constantly, so a colder class would add a retrieval charge on every hit and
  # could cost more than it saves.
  #
  # ARCHIVE is deliberately not used: its 365-day minimum-duration charge is a
  # poor fit if the corpus is ever re-synced, and COLDLINE already captures most
  # of the saving. Objects are only transitioned, never deleted.
  dynamic "lifecycle_rule" {
    for_each = each.key == "financial_reports" ? local.report_storage_class_transitions : []

    content {
      action {
        type          = "SetStorageClass"
        storage_class = lifecycle_rule.value.storage_class
      }
      condition {
        age        = lifecycle_rule.value.age
        with_state = "LIVE"
      }
    }
  }

  soft_delete_policy {
    retention_duration_seconds = 604800 # 7 days
  }

  depends_on = [google_project_service.required_apis]
}

# Existing logo and report URLs are browser-facing, so the replacement buckets
# preserve object reads without granting public list or write permissions.
resource "google_storage_bucket_iam_member" "shared_assets_public_reader" {
  for_each = google_storage_bucket.shared_assets

  bucket = each.value.name
  role   = "roles/storage.objectViewer"
  member = "allUsers"
}

resource "google_storage_bucket_iam_member" "company_logos_writer" {
  bucket = google_storage_bucket.shared_assets["company_logos"].name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${module.enrichment_processor.service_account_email}"
}

# The news publish job writes article hero/layout images (takes/<slug>-*.png).
resource "google_storage_bucket_iam_member" "company_logos_news_publish_writer" {
  bucket = google_storage_bucket.shared_assets["company_logos"].name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${module.shorted_job_news_publish.service_account_email}"
}

# The daily Flaggr-gated automated newsroom job also writes hero/layout artwork
# to the prod public bucket (takes/<slug>-*.png).
resource "google_storage_bucket_iam_member" "company_logos_newsroom_daily_writer" {
  bucket = google_storage_bucket.shared_assets["company_logos"].name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${module.shorted_job_newsroom_daily.service_account_email}"
}

resource "google_storage_bucket_iam_member" "financial_reports_writer" {
  bucket = google_storage_bucket.shared_assets["financial_reports"].name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${module.report_extractor.service_account_email}"
}

# The crawler Single Redirect was created by hand on 2026-11-08 with the
# global key: the deploy token can update a zone ruleset by id but gets 403
# "request is not authorized" creating one (POST /zones/:id/rulesets), which
# failed the 2026-11-07 apply. Imported so Terraform owns it from here.
import {
  to = module.edge.cloudflare_ruleset.crawler_redirects[0]
  id = "zones/41b338d2d75853d7bedb9a93f1e824f1/becd3d6304bf49e3b17799d753902a04"
}

# Import existing Artifact Registry repository into Terraform state
import {
  to = google_artifact_registry_repository.shorted
  id = "projects/rosy-clover-477102-t5/locations/australia-southeast2/repositories/shorted"
}

# Import existing service accounts
import {
  to = module.shorts_api.google_service_account.shorts_api
  id = "projects/rosy-clover-477102-t5/serviceAccounts/shorts@rosy-clover-477102-t5.iam.gserviceaccount.com"
}

import {
  to = module.stock_price_ingestion.google_service_account.stock_price_ingestion
  id = "projects/rosy-clover-477102-t5/serviceAccounts/stock-price-ingestion@rosy-clover-477102-t5.iam.gserviceaccount.com"
}

# Note: Bucket 'shorted-short-selling-data' is used by dev project
# Prod uses a separate bucket name

# Import short-data-sync service accounts
import {
  to = module.short_data_sync.google_service_account.short_data_sync
  id = "projects/rosy-clover-477102-t5/serviceAccounts/shorts-data-sync@rosy-clover-477102-t5.iam.gserviceaccount.com"
}

import {
  to = module.short_data_sync.google_service_account.scheduler_invoker
  id = "projects/rosy-clover-477102-t5/serviceAccounts/shorts-data-sync-scheduler@rosy-clover-477102-t5.iam.gserviceaccount.com"
}

# Import enrichment-processor service account
import {
  to = module.enrichment_processor.google_service_account.enrichment_processor
  id = "projects/rosy-clover-477102-t5/serviceAccounts/enrichment-processor@rosy-clover-477102-t5.iam.gserviceaccount.com"
}

# Import existing market-data Cloud Run service (was previously deployed outside Terraform)
import {
  to = module.market_data.google_cloud_run_v2_service.market_data
  id = "projects/rosy-clover-477102-t5/locations/australia-southeast2/services/market-data"
}

# Note: market_discovery_sync service accounts will be created (don't exist yet in prod)

# Artifact Registry for Docker images
resource "google_artifact_registry_repository" "shorted" {
  location      = var.region
  repository_id = "shorted"
  description   = "Docker images for Shorted services"
  format        = "DOCKER"
  project       = var.project_id

  labels = {
    environment = "prod"
    managed_by  = "terraform"
  }

  cleanup_policies {
    id     = "keep-recent-images"
    action = "KEEP"
    most_recent_versions {
      keep_count = 10
    }
  }

  # A KEEP policy on its own deletes nothing. Artifact Registry only removes a
  # version when a DELETE policy matches it, with KEEP acting as an override.
  # Without this rule "keep-recent-images" was a no-op: the repository grew to
  # 449 versions / 23.6 GB and needed repeated out-of-band cleanups, which
  # deleted images once but installed no durable policy, so it regrew.
  #
  # Only UNTAGGED versions are eligible. A tag is the only signal Artifact
  # Registry exposes that an image may still be serving or be held as a
  # rollback target, and a tag-unaware delete has previously removed live
  # serving images. Tagged images are therefore never auto-deleted; bounding
  # them is a separate, deliberate retention decision.
  cleanup_policies {
    id     = "delete-untagged"
    action = "DELETE"
    condition {
      tag_state  = "UNTAGGED"
      older_than = "604800s" # 7 days
    }
  }

  cleanup_policy_dry_run = false

  depends_on = [time_sleep.wait_for_apis]
}

# Stock Price Ingestion Service
module "stock_price_ingestion" {
  source = "../../modules/stock-price-ingestion"

  schedules_paused = var.retire_legacy_stock_price_schedules && local.price_sync_on_vke

  project_id       = var.project_id
  region           = "us-central1"          # Tier 1 pricing — batch job, latency irrelevant
  scheduler_region = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment      = "production"
  image_url        = var.stock_price_ingestion_image
  min_instances    = 0
  max_instances    = 20 # Higher for production

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# The short-selling data bucket's name, written ONCE and consumed by two
# modules: short_data_sync OWNS it (and publishes per-stock validation reports
# to validations/<execution>.json), shorts_api READS from it.
#
# A literal rather than `module.short_data_sync.bucket_name` on the API side:
# short_data_sync already takes the API's service account (to grant it
# objectViewer), so taking the bucket name back the other way would make the
# two modules mutually dependent. One local, two consumers, no cycle.
locals {
  short_selling_bucket_name = "shorted-short-selling-data-prod" # Prod-specific bucket
}

# ---------------------------------------------------------------------------
# Scheduled jobs that run as Kubernetes CronJobs on the omega VKE cluster
# (deploy/kubernetes/jobs: delivered by Paprika, monitored by Telesis) instead
# of Cloud Scheduler -> Cloud Run.
#
# Listing a CronJob name here PAUSES the Cloud Scheduler trigger it replaces.
# The Cloud Run job itself stays deployed, so admin "Run now", validation runs,
# the GitHub-dispatched executions and rollback all keep working. Rollback =
# remove the name here AND from the chart.
#
# MUST equal `enabled` in deploy/kubernetes/jobs/chart/values.yaml — one list
# without the other runs a job twice or not at all (guarded by
# scripts/tests/vke-jobs-cutover.test.mjs). Runbook:
# deploy/kubernetes/jobs/README.md "Cutting a job over".
# ---------------------------------------------------------------------------
locals {
  price_sync_on_vke = contains(local.jobs_on_vke, "shorted-price-sync")

  jobs_on_vke = [
    "house-price-collector-crawl-finalize",
    "house-price-collector-drop-index",
    "house-price-collector-council-regional-backup",
    "house-price-collector-monthly",
    "shorted-news-cluster",
    "shorted-index-sync",
    "shorted-news",
    "shorted-news-backfill-images",
    "shorted-news-resolve-googlenews",
    "shorted-news-digest",
    "shorted-economy",
    "shorted-price-sync",
    "shorted-announcements",
    "shorted-picks",
    "shorted-picks-fundamentals",
    "shorted-weekly-report",
    "shorted-weekly-report-monthly",
    "shorted-signals",
    "director-trade-extractor",
    "financial-report-extractor",
    "shorts-data-sync",
    "shorts-data-sync-poll",
    "shorts-data-sync-poll-late",
    "influence-collector-monthly",
  ]
}

# ---------------------------------------------------------------------------
# cronjob-reporter's read-only Cloud Run identity.
#
# The reporter on omega (deploy/kubernetes/jobs) reports every scheduled job to
# Telesis. Jobs still on Cloud Run are reported by listing their executions,
# which needs roles/run.viewer on each job. It gets that as a keyless
# identity: its Kubernetes ServiceAccount (shorted-jobs/cronjob-reporter)
# exchanges a projected token through the vke-omega Workload Identity pool
# (created by deploy/kubernetes/jobs/scripts/bootstrap.sh) for this Google SA.
# Grants are per JOB, never project-wide: it can read executions, nothing else.
#
# Every Cloud Run job named in the chart's `cloudRun.job` must be listed here
# (scripts/tests/vke-jobs-cutover.test.mjs enforces it), or its runs would go
# unreported and its Telesis monitor would page as MISSED.
# ---------------------------------------------------------------------------
locals {
  vke_reporter_watched_jobs = {
    "shorts-data-sync"           = var.region
    "house-price-collector"      = var.region
    "influence-collector"        = var.region
    "shorted-announcements"      = var.region
    "shorted-index-sync"         = var.region
    "shorted-price-sync"         = var.region
    "shorted-picks"              = var.region
    "shorted-ownership"          = var.region
    "shorted-economy"            = var.region
    "shorted-economy-freshness"  = var.region
    "shorted-weekly-report"      = var.region
    "shorted-news"               = var.region
    "shorted-signals"            = var.region
    "director-trade-extractor"   = var.region
    "financial-report-extractor" = var.region
    "asx-discovery"              = "us-central1"
  }
}

resource "google_service_account" "vke_cronjob_reporter" {
  project      = var.project_id
  account_id   = "vke-cronjob-reporter"
  display_name = "omega cronjob-reporter (reads Cloud Run executions)"
  description  = "Keyless (WIF) identity of shorted-jobs/cronjob-reporter on omega VKE; job-level run.viewer only."
}

resource "google_service_account_iam_member" "vke_cronjob_reporter_wif" {
  service_account_id = google_service_account.vke_cronjob_reporter.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principal://iam.googleapis.com/projects/334313144667/locations/global/workloadIdentityPools/vke-omega/subject/system:serviceaccount:shorted-jobs:cronjob-reporter"
}

resource "google_cloud_run_v2_job_iam_member" "vke_cronjob_reporter_viewer" {
  for_each = local.vke_reporter_watched_jobs

  project  = var.project_id
  location = each.value
  name     = each.key
  role     = "roles/run.viewer"
  member   = "serviceAccount:${google_service_account.vke_cronjob_reporter.email}"

  depends_on = [
    module.short_data_sync,
    module.house_price_collector,
    module.influence_collector,
    module.shorted_job_announcements,
    module.shorted_job_index_sync,
    module.shorted_job_price_sync,
    module.shorted_job_picks,
    module.shorted_job_ownership,
    module.shorted_job_economy,
    module.shorted_job_weekly_report,
    module.shorted_job_news,
    module.shorted_job_signals,
    module.report_extractor,
    module.market_discovery_sync,
  ]
}

# Short Data Sync Job
module "short_data_sync" {
  source = "../../modules/short-data-sync"

  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment      = "production"
  bucket_name      = local.short_selling_bucket_name

  scheduler_paused = contains(local.jobs_on_vke, "shorts-data-sync")
  poll_schedule_paused = {
    publish = contains(local.jobs_on_vke, "shorts-data-sync-poll")
    late    = contains(local.jobs_on_vke, "shorts-data-sync-poll-late")
  }

  # The shorts API reads this bucket to serve
  # GET /api/admin/jobs/validate-sync. Granted from the OWNING module — bucket
  # IAM is writable by the CI deploy SA, which is the whole reason this
  # replaced the project-level roles/logging.viewer grant that broke every
  # apply (see modules/shorts-api/main.tf).
  reader_service_accounts = [module.shorts_api.service_account_email]
  # REVALIDATION_SECRET now exists in prod Secret Manager + the matching value
  # is set in the Vercel frontend env, so enable event-driven cache busting.
  manage_revalidation_secret = true

  # Jobs-monolith: the SAME `shorts-data-sync` job, scheduler and service
  # accounts run `shorted short-data-sync` from the consolidated binary.
  # Monolith-only since the cleanup slice — rollback is `git revert` of that
  # commit + apply (see modules/short-data-sync/main.tf).
  shorted_jobs_image = var.shorted_jobs_image

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# One catalog freshness boundary for collector delta selection and API status.
locals {
  crawl_delta_ttl_hours = 24
}

# House-price collector (ABS/RBA quarterly ingest + MV refresh)
module "house_price_collector" {
  source = "../../modules/house-price-collector"

  project_id            = var.project_id
  region                = var.region
  scheduler_region      = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment           = "production"
  image_url             = var.house_price_collector_image
  official_max_failures = var.house_price_collector_official_max_failures
  crawl_delta_ttl_hours = local.crawl_delta_ttl_hours

  council_backup_scheduler_paused = contains(local.jobs_on_vke, "house-price-collector-council-regional-backup")
  monthly_scheduler_paused        = contains(local.jobs_on_vke, "house-price-collector-monthly")
  drop_index_scheduler_paused     = contains(local.jobs_on_vke, "house-price-collector-drop-index")
  # REVALIDATION_SECRET exists in prod Secret Manager (shared with short-data-sync)
  # + the matching value is set in the Vercel frontend env, so enable event-driven
  # housing cache busting after a crawl-driven MV refresh.
  manage_revalidation_secret = true

  # Residential portal collection is paused (docs/feature/housing/operations.md):
  # pause enqueue-delta, enqueue-full, freshness, and property-resolve on both
  # Cloud Scheduler and Omega-HA while keeping view finalization, drop-index,
  # council backup, and monthly official feeds running on Omega-HA.
  server_schedules_paused            = false
  residential_crawl_schedules_paused = true
  server_schedule_on_kubernetes = {
    enqueue-delta    = contains(local.jobs_on_vke, "house-price-collector-enqueue-delta")
    enqueue-full     = contains(local.jobs_on_vke, "house-price-collector-enqueue-full")
    crawl-finalize   = contains(local.jobs_on_vke, "house-price-collector-crawl-finalize")
    freshness        = contains(local.jobs_on_vke, "house-price-collector-freshness")
    property-resolve = contains(local.jobs_on_vke, "house-price-collector-property-resolve")
  }

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Housing crawl ingest (S-ING, S-SRV): the CrawlIngestService that rigs push sweeps
# to. The shorts API image, run as SHORTS_SERVE_MODE=ingest, on its own pool. It ships
# INERT: its allowlist is empty, so it accepts no rig until a reviewed change lists one.
module "housing_ingest" {
  source = "../../modules/housing-ingest"

  project_id  = var.project_id
  region      = var.region
  environment = "production"
  image_url   = var.shorts_api_image
  # Emergency kid kill list (see the module variable). Empty unless an incident sets it.
  ingest_deny_kids = var.housing_ingest_deny_kids

  # Fleet-managed crawl cutover: the org claim BrandBrain's issuer stamps, and the
  # rigs allowed to push. A rig also needs an enabled housing_ingest_rigs row and
  # BrandBrain's housing_crawl_v1 grant (admin MCP housing_crawl_authorize).
  # Gamma-64: rig token issued 2026-10-29, expires 2027-01-27.
  ingest_org            = "brandbrain"
  ingest_allow_subjects = "rig:Bens-MacBook-Pro-2.local"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# ---------------------------------------------------------------------------
# Consolidated `shorted <job>` binary (services/jobs) — Phase 2 cutover.
# One image, one generic module, args select the subcommand.
# ---------------------------------------------------------------------------

# `shorted announcements ...` — replaces module.asx_announcement_crawler.
module "shorted_job_announcements" {
  source = "../../modules/shorted-job"

  otel_metrics = var.otel_metrics

  name             = "shorted-announcements"
  description      = "Daily crawl of ASX announcements for director trades, dividends, and news"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment      = "production"
  image_url        = var.shorted_jobs_image

  paused = contains(local.jobs_on_vke, "shorted-announcements")

  # Identical to the old module's container args, prefixed with the subcommand.
  args = [
    "announcements",
    "-director-trades",
    "-dividends",
    "-news-table",
    "-all-announcements",
    "-years", "2024,2025,2026",
    "-workers", "6",
  ]

  schedule = "0 11 * * *" # 11 AM UTC = 9 PM AEST

  env = {
    ENVIRONMENT                 = "production"
    OTEL_EXPORTER_OTLP_ENDPOINT = "https://otlp-gateway-prod-au-southeast-1.grafana.net/otlp"
    OTEL_EXPORTER_OTLP_PROTOCOL = "http/protobuf"
  }

  secret_env = {
    DATABASE_URL               = "DATABASE_URL"
    OTEL_EXPORTER_OTLP_HEADERS = "OTEL_EXPORTER_OTLP_HEADERS"
  }

  timeout_seconds = 5400 # 90 min cap, same as the old module
  cpu             = "2"
  memory          = "1Gi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `shorted market-data index-sync` — benchmark index levels (issue #556).
#
# Daily rather than monthly: the series is what a strategy's return is measured
# against, and a benchmark that lags the short panel makes every comparison
# against it wrong by however far it has drifted. It is also cheap — four
# symbols, a few seconds — so there is no reason to run it less often than the
# data it will be compared with.
#
# Scheduled after the ASIC sync and the price ingest so a day's short panel,
# prices and benchmark all land together.
module "shorted_job_index_sync" {
  source = "../../modules/shorted-job"

  otel_metrics = var.otel_metrics

  name             = "shorted-index-sync"
  description      = "Daily benchmark index levels (XJO, XKO, XAO, XJT) into index_prices"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1"
  environment      = "production"
  image_url        = var.shorted_jobs_image

  paused = contains(local.jobs_on_vke, "shorted-index-sync")

  # A 2-year window on every run. The upsert is idempotent, so re-fetching
  # settled history costs nothing and repairs any gap a failed run left behind
  # — cheaper and more reliable than tracking a high-water mark for four series.
  args = [
    "market-data",
    "index-sync",
    "-years", "2",
  ]

  schedule = "30 11 * * *" # 11:30 AM UTC, just after the announcements crawl

  env = {
    ENVIRONMENT                 = "production"
    OTEL_EXPORTER_OTLP_ENDPOINT = "https://otlp-gateway-prod-au-southeast-1.grafana.net/otlp"
    OTEL_EXPORTER_OTLP_PROTOCOL = "http/protobuf"
  }

  database_ca_secret = "shorted-database-root-ca"
  secret_env = {
    DATABASE_URL               = "shorted-index-sync-db-url"
    OTEL_EXPORTER_OTLP_HEADERS = "OTEL_EXPORTER_OTLP_HEADERS"
  }

  # Four HTTP fetches and a few thousand upserts. The generous ceiling is for a
  # slow upstream, not a long job.
  timeout_seconds = 900
  cpu             = "1"
  memory          = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `shorted market-data sync` — the daily ASX price sweep into stock_prices.
#
# Replaces the sweep module.market_discovery_sync's service ran behind
# POST /api/sync/all (that scheduler is paused). That sweep ran in a goroutine
# on a CPU-throttled service, restarted from the top of the list each day and
# never reached the end: 37 of 51 sampled stocks had no price after 20 August
# 2026. A job runs to completion, and this one takes stocks stalest first, so a
# run that stops early is resumed by the next rather than restarted.
#
# One request per stock (~2,000 codes at Yahoo's 4s pace) is a ~2.5 hour run;
# the timeout leaves room for a catch-up. Scheduled at 20:00 AEST / 21:00 AEDT,
# after the close, so every run has the day's session.
#
# Region: next to the database. Each stock is a few round trips, which from
# us-central1 cost ~150ms apiece against the Sydney pooler.
module "shorted_job_price_sync" {
  source = "../../modules/shorted-job"

  otel_metrics = var.otel_metrics

  name             = "shorted-price-sync"
  description      = "Daily ASX prices into stock_prices, every listed stock, stalest first"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1"
  environment      = "production"
  image_url        = var.shorted_jobs_image

  paused = local.price_sync_on_vke

  args = [
    "market-data",
    "sync",
  ]

  schedule = "0 10 * * 1-5" # weekdays 10:00 UTC, the retired scheduler's slot

  env = {
    ENVIRONMENT = "production"
    # The listed-stock CSV (asx-stocks/latest.csv) and the run report
    # (price-sync/<execution>.json) both live in the short-selling bucket.
    GCS_BUCKET_NAME      = local.short_selling_bucket_name
    PRIORITY_STOCK_COUNT = "100"
    DB_MAX_CONNS         = "2"
    DB_MIN_CONNS         = "0"
    # The sweep stops taking stocks after this long, publishes its report and
    # exits 10 (partial), which Cloud Run retries once from the stalest stock.
    # It sits 30 minutes under timeout_seconds so a slow run ends on its own
    # terms: the stock in flight may take up to 6 minutes, and the wrap-up
    # (checkpoint, coverage view, report) needs a few more. A task the
    # platform kills at its timeout is what "Cloud Run Job logged ERROR /
    # timeout" pages on (2026-09-27: the catch-up's first attempt, 6h, killed
    # with ~125 stocks left). Change one of the pair, change the other:
    # TestRunBudgetClearsTheTaskTimeout reads both from this file.
    SYNC_RUN_BUDGET             = "5h30m"
    REVALIDATION_URL            = "https://shorted.com.au/api/revalidate"
    OTEL_EXPORTER_OTLP_ENDPOINT = "https://otlp-gateway-prod-au-southeast-1.grafana.net/otlp"
    OTEL_EXPORTER_OTLP_PROTOCOL = "http/protobuf"
  }

  secret_env = {
    DATABASE_URL               = "DATABASE_URL"
    ALPHA_VANTAGE_API_KEY      = "ALPHA_VANTAGE_API_KEY"
    OTEL_EXPORTER_OTLP_HEADERS = "OTEL_EXPORTER_OTLP_HEADERS"
    REVALIDATION_SECRET        = "REVALIDATION_SECRET"
  }

  timeout_seconds = 21600 # 6h: a daily run is ~2.5h; SYNC_RUN_BUDGET above stops the sweep first
  # One retry: a run that stops early (its run budget, or a refusing upstream
  # tripping its circuit breaker) resumes from the stalest stock rather than
  # repeating work.
  max_retries = 1
  cpu         = "1"
  memory      = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# The price job reads the listed-stock CSV and writes its run report in the
# short-selling bucket (CI reads the report there: it cannot read Cloud
# Logging). Bucket-level, as the retired service's grant was.
resource "google_storage_bucket_iam_member" "price_sync_bucket" {
  bucket = local.short_selling_bucket_name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${module.shorted_job_price_sync.service_account_email}"
}

# `shorted economy -mode all` — replaces module.economy_collector.
module "shorted_job_economy" {
  source = "../../modules/shorted-job"

  name             = "shorted-economy"
  description      = "Monthly ABS/RBA/DCCEEW/FRED economy ingest"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment      = "production"
  image_url        = var.shorted_jobs_image

  paused = contains(local.jobs_on_vke, "shorted-economy")

  args     = ["economy", "-mode", "all"]
  schedule = "0 17 5 * *" # 5th of month, 17:00 UTC (an hour after the housing job)

  env = {
    ENVIRONMENT = "production"
    GCP_PROJECT = var.project_id
  }

  # FRED_API_KEY feeds the fred-us-macro importer. FRED rejects DEMO_KEY
  # outright (400 on every series, measured 2026-09-07), so the importer fails
  # rather than writing a partial catalog — which surfaces as a DEGRADED run
  # (exit 10) with the other sources still persisted, not a silent gap.
  #
  # ORDERING: the secret must EXIST before this applies, or the job revision is
  # rejected. Create it first (one-off, prod-gated):
  #
  #   printf %s "$KEY" | gcloud secrets create FRED_API_KEY \
  #     --project rosy-clover-477102-t5 --replication-policy=automatic --data-file=-
  database_ca_secret = "shorted-database-root-ca"
  secret_env = {
    DATABASE_URL = "shorted-economy-db-url"
    FRED_API_KEY = "FRED_API_KEY"
  }

  timeout_seconds = 1800
  cpu             = "1"
  memory          = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `shorted economy -mode freshness` — the read-only staleness sentinel, on its
# OWN Cloud Run Job.
#
# It used to share module.shorted_job_economy: .github/workflows/
# economy-freshness.yml executed the INGEST job with overridden args, so a
# false-positive stale verdict (2026-08-22) surfaced in Cloud Run and in the
# GCP alert as "the monthly economy ingest failed" — the loudest possible
# wording for the quietest possible fault. Same image, same env, different
# job name, so the two failure modes are distinguishable at a glance.
#
# No schedule: the GitHub workflow is the only caller (monthly, 8th), and it
# already owns the alerting (it files/closes a tracking issue). max_retries=0
# because a freshness verdict is a deterministic read of what is in the DB —
# retrying it re-reads the same rows and reaches the same conclusion.
#
# Deliberately absent from local.admin_runnable_jobs below: the jobmonitor
# catalog (services/shorts/internal/jobmonitor/catalog.go) does not list it, so
# an invoker binding would be a permission with no reachable caller.
module "shorted_job_economy_freshness" {
  source = "../../modules/shorted-job"

  name        = "shorted-economy-freshness"
  description = "Economy data freshness sentinel (read-only; invoked by economy-freshness.yml)"
  project_id  = var.project_id
  region      = var.region
  environment = "production"
  image_url   = var.shorted_jobs_image

  args     = ["economy", "-mode", "freshness"]
  schedule = "" # no Cloud Scheduler trigger — GitHub Actions executes it

  env = {
    ENVIRONMENT = "production"
    GCP_PROJECT = var.project_id
  }

  database_ca_secret = "shorted-database-root-ca"
  secret_env = {
    DATABASE_URL = "shorted-economy-freshness-db-url"
  }

  # Two aggregate queries and a printed report; the ingest's 30-minute ceiling
  # would only delay the verdict.
  timeout_seconds = 600
  max_retries     = 0
  cpu             = "1"
  memory          = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `shorted influence -mode register-freshness` — the read-only APH register
# staleness sentinel, on its OWN Cloud Run Job.
#
# Mirrors module.shorted_job_economy_freshness: .github/workflows/
# register-freshness.yml previously executed module.influence_collector with
# overridden args, so an expected aph-staleness verdict (issue #1012) surfaced
# in Cloud Run and jobmonitor as "the monthly influence ingest failed". Keeping
# the sentinel on its own job separates the weekly staleness check from the
# monthly ATO/CER/AusTender/AEC ingest.
module "shorted_job_register_freshness" {
  source = "../../modules/shorted-job"

  name        = "shorted-register-freshness"
  description = "APH parliamentary register freshness sentinel (read-only; invoked by register-freshness.yml)"
  project_id  = var.project_id
  region      = var.region
  environment = "production"
  image_url   = var.shorted_jobs_image

  args     = ["influence", "-mode", "register-freshness"]
  schedule = "" # no Cloud Scheduler trigger — GitHub Actions executes it

  env = {
    ENVIRONMENT = "production"
    GCP_PROJECT = var.project_id
  }

  secret_env = {
    DATABASE_URL = "DATABASE_URL"
  }

  timeout_seconds = 600
  max_retries     = 0
  cpu             = "1"
  memory          = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `shorted picks` — the stock picker's data layer (docs/plans/stock-picker.md
# §2.6, extended by docs/plans/fundamentals-coverage.md §3). ONE job, two
# schedules:
#
#   - primary, weekdays 13:30 UTC, `-mode refresh`: SET LOCAL
#     statement_timeout = 0; SELECT refresh_strategy_views() (mv_market_regime,
#     mv_fundamentals_growth, mv_fundamentals_quality once 000132 is applied,
#     mv_price_features). After the price sweep (module.shorted_job_price_sync
#     starts 10:00 UTC, ~2.5h), which is why this is NOT part of
#     refresh_all_materialized_views() at 10:00. Fails (exit 1) if any view
#     was skipped. After a successful refresh it waits 16 minutes (the API's
#     15-minute strategy cache + 1) and pings REVALIDATION_URL with tag
#     strategy-picks (best-effort: a failed ping never fails the run).
#   - "fundamentals", daily 15:00 UTC, `-mode all`: fundamentals, then
#     filings, then the view refresh (and the same revalidation, plus tag
#     fundamentals when this execution's fundamentals or filings step changed
#     stock_fundamentals).
#       fundamentals: ONE Yahoo fundamentals-timeseries GET per code through
#       pkg/stealthhttp at the sweep's 4s pace, carrying the full income
#       statement, balance sheet and cash flow (annual + trailing, quarterly
#       balance snapshots); sanity gates (FX-converted statements, the
#       NI/(EPS x shares) identity against the code's median k, scale breaks,
#       sign rules, stray TTM points) null what they refuse; Markit key
#       statistics fills revenue / net income per field. BUDGET-DRIVEN: no
#       count cap (PICKS_FUNDAMENTALS_MAX_CODES is deliberately unset), every
#       code in priority order (due 4D/4E filers, never attempted by market
#       cap, failures, stale successes) until PICKS_FUNDAMENTALS_BUDGET_MIN
#       (170) elapses; the ~2,300-code universe is ~155 minutes at 4s, and any
#       remainder carries to the next night. Stops early when more than 30% of
#       the last 100 Yahoo requests failed or 25 codes failed in a row. A task
#       retry (max_retries = 1, CLOUD_RUN_TASK_ATTEMPT > 0) caps the step at
#       20 minutes so it finishes filings and the refresh instead of a second
#       full pass.
#       filings: financial_report_extractions.metrics (module.report_extractor)
#       -> typed 'half' / 'annual' rows, source asx-filing-extraction.
#       DB-only, seconds.
#       refresh: refresh_strategy_views(), so the night's pull and filings
#       reach the views the same night.
#     fundamentals, filings and all take the picks_run_lease row (000132): a
#     second execution that finds it held logs the holder and exits 0, so a
#     manual run_picks_job never overlaps the schedule. Without 000132 the job
#     runs without the lease and writes the 000129 column set.
#     timeout_seconds = 12600 (210 min) holds the 170-minute budget, the last
#     fetch, filings, the refresh and the 16-minute revalidation wait.
#     Exit 10 = DEGRADED (under half the attempted codes answered, Yahoo
#     failed for most of them, or the filings step degraded); exit 1 =
#     nothing answered, a DB read failed, or the refresh failed or skipped a
#     view. The worst step decides.
#
# ORDERING: migrations 000129 + 000130 must exist before the first run, and
# 000132 before the full statements are written (the deploy allowlist
# replays them). See services/jobs/README.md "picks".
#
# In local.admin_runnable_jobs, paired with its jobmonitor catalog entry
# (services/shorts/internal/jobmonitor/catalog.go): "Run now" executes the
# deployed args, i.e. `-mode refresh`. The other modes (fundamentals, filings,
# all) are argument overrides: the schedule below sends one, and so does the
# admin MCP server's run_picks_job tool through the run.developer grant
# `shorts_api_picks_overrides` further down (argv built server-side from a
# closed enum, jobmonitor/picks.go). The schedule keeps name_suffix
# "fundamentals" so the existing scheduler job is updated in place rather than
# replaced.
module "shorted_job_picks" {
  source = "../../modules/shorted-job"

  name             = "shorted-picks"
  description      = "Stock picker: refresh_strategy_views() after the price sweep (weekdays); nightly full-statement fundamentals + filings pull"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment      = "production"
  image_url        = var.shorted_jobs_image

  paused = contains(local.jobs_on_vke, "shorted-picks")

  args     = ["picks", "-mode", "refresh"]
  schedule = "30 13 * * 1-5" # weekdays 13:30 UTC, after the 10:00 UTC price sweep

  schedules = [
    {
      name_suffix   = "fundamentals"
      cron          = "0 15 * * *" # daily 15:00 UTC (01:00 AEST)
      description   = "Nightly fundamentals pull (Yahoo full statements, Markit per-field fallback; budget-driven, priority order), then filing half-years, then refresh_strategy_views()"
      args_override = ["picks", "-mode", "all"]
      paused        = contains(local.jobs_on_vke, "shorted-picks-fundamentals")
    },
  ]

  env = {
    ENVIRONMENT                   = "production"
    GCP_PROJECT                   = var.project_id
    PICKS_FUNDAMENTALS_BUDGET_MIN = "170"
    REVALIDATION_URL              = "https://shorted.com.au/api/revalidate"
    STRATEGY_PARITY_SHADOW        = "on"
  }

  secret_env = {
    DATABASE_URL        = "DATABASE_URL"
    REVALIDATION_SECRET = "REVALIDATION_SECRET"
  }

  timeout_seconds = 12600
  max_retries     = 1
  cpu             = "1"
  memory          = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Alerts replay — the admin MCP server's run_alerts_smoke_test tool
# (services/shorts/internal/jobmonitor/alerts_replay.go).
#
# This is deliberately NOT the scheduled CronJob shorted-alerts
# (deploy/kubernetes/jobs, vkeNative): that one is the schedule, and its Telesis
# monitor must count only real runs. This job exists only to be overridden. The
# argv is built server-side (-date, -user, -canary off) and the shorts-api SA
# holds run.developer on this job alone (shorts_api_alerts_replay below).
#
# Its DEPLOYED args are a dry run, so an execution with no overrides (a console
# "Execute") evaluates and sends nothing. ALERTS_DRY_RUN=false is what lets an
# override send: the override's argv has no -dry-run, so the env default applies.
#
# No check-in or reporter wiring: a Cloud Run job reaches Telesis only through the
# reporter's watch list (vke_reporter_watched_jobs), and this job is not on it, so
# a replay can never be counted as a run of the shorted-alerts monitor.
module "shorted_job_alerts_replay" {
  source = "../../modules/shorted-job"

  name        = "shorted-alerts-replay"
  description = "Short-interest alert replay for one owner and one report date (admin smoke test only, never scheduled)"
  project_id  = var.project_id
  region      = var.region
  environment = "production"
  image_url   = var.shorted_jobs_image

  args     = ["alerts", "-dry-run"]
  schedule = ""

  env = {
    ENVIRONMENT    = "production"
    ALERTS_DRY_RUN = "false"
    # The live run is fenced to one owner's one day (config.go: ALERTS_REPLAY_ONLY).
    # The scheduled CronJob shorted-alerts does NOT set it, and must not.
    ALERTS_REPLAY_ONLY = "true"
    PUBLIC_SITE_URL    = "https://shorted.com.au"
    # The Cloud Run ORIGIN for the entitlement lookup (see the chart's shorted-alerts
    # comment): a lookup through the public hostname lands in the anonymous bucket.
    SHORTS_API_URL  = module.shorts_api.service_url
    ALERTS_FROM     = "Shorted Alerts <alerts@shorted.com.au>"
    ALERTS_REPLY_TO = "support@shorted.com.au"
  }

  database_ca_secret = "shorted-database-root-ca"

  secret_env = {
    DATABASE_URL            = "shorted-alerts-replay-db-url"
    RESEND_API_KEY          = "RESEND_API_KEY"
    INTERNAL_SERVICE_SECRET = "INTERNAL_SERVICE_SECRET"
    UNSUBSCRIBE_SECRET      = "UNSUBSCRIBE_SECRET"
  }

  # One replay evaluates one date for one owner, which is seconds of work. The
  # chart's scheduled run gets 900s for a whole evaluation. max_retries = 0: a
  # retry would re-send mail the claim already recorded; the admin re-runs it.
  timeout_seconds = 900
  max_retries     = 0
  cpu             = "1"
  memory          = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `shorted ownership` — who holds ASX stocks (/ownership and the stock page's
# Company tab). Daily, after shorted-announcements (11:00 UTC) has stored the
# day's substantial holding notice headlines: registry, APRA + ASX fund
# registers, index ETF holdings, super fund portfolio holdings disclosures,
# then up to 3000 notice PDFs, newest first (the first runs drain the backlog
# since 2024 in about five nights). OWNERSHIP_DRY_RUN=false is what makes it
# write; a hand run writes nothing. Memory: each notice PDF is read in a child
# process under a shared 2 GiB resident budget (an encrypted notice needs
# about 32x its size), plus the parent. Migration 000137 is in the deploy
# allowlist. After a run that stored rows it waits 11 minutes for the API's
# ownership cache, then revalidates tag + KV family "ownership".
module "shorted_job_ownership" {
  source = "../../modules/shorted-job"

  name             = "shorted-ownership"
  description      = "Ownership map: substantial holder notices, ETF and super fund holdings, APRA/ASX fund registers"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment      = "production"
  image_url        = var.shorted_jobs_image

  paused = contains(local.jobs_on_vke, "shorted-ownership")

  # Same args as the chart job: its Telesis monitor counts only an exact match.
  args     = ["ownership", "-mode", "all", "-limit", "3000", "-workers", "1"]
  schedule = "45 12 * * *" # daily 12:45 UTC, after the 11:00 UTC announcements ingest

  env = {
    ENVIRONMENT       = "production"
    GCP_PROJECT       = var.project_id
    OWNERSHIP_DRY_RUN = "false"
    REVALIDATION_URL  = "https://shorted.com.au/api/revalidate"
  }

  database_ca_secret = "shorted-database-root-ca"

  secret_env = {
    DATABASE_URL        = "shorted-ownership-db-url"
    REVALIDATION_SECRET = "REVALIDATION_SECRET"
  }

  timeout_seconds = 7200
  max_retries     = 1
  cpu             = "1"
  memory          = "4Gi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `shorted weekly-report` — replaces module.weekly_report_generator.
# Two schedules on one job, exactly as before: weekly (no override) + monthly
# (REPORT_TYPE=monthly via container_overrides). The ported job resolves the
# cadence from -report-type OR $REPORT_TYPE, so the env override is carried over
# byte-for-byte from the old scheduler body.
module "shorted_job_weekly_report" {
  source = "../../modules/shorted-job"

  otel_metrics = var.otel_metrics

  name             = "shorted-weekly-report"
  description      = "Weekly generation of short selling report with LLM narrative"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment      = "production"
  image_url        = var.shorted_jobs_image

  paused = contains(local.jobs_on_vke, "shorted-weekly-report")

  args     = ["weekly-report"]
  schedule = "0 11 * * 5" # Friday 11 AM UTC = 9 PM AEST

  schedules = [
    {
      name_suffix      = "monthly"
      cron             = "0 1 1 * *" # 1 AM UTC on the 1st (~11 AM AEST)
      description      = "Monthly generation of short selling report — auto-detects previous month"
      attempt_deadline = "1800s"
      env_override     = { REPORT_TYPE = "monthly" }
      paused           = contains(local.jobs_on_vke, "shorted-weekly-report-monthly")
    },
  ]

  env = {
    ENVIRONMENT                 = "production"
    OTEL_EXPORTER_OTLP_ENDPOINT = "https://otlp-gateway-prod-au-southeast-1.grafana.net/otlp"
    OTEL_EXPORTER_OTLP_PROTOCOL = "http/protobuf"
    REVALIDATION_URL            = "https://shorted.com.au/api/revalidate"
  }

  # GEMINI_API_KEY exists in prod Secret Manager (the old call site passed
  # gemini_secret_exists = true).
  secret_env = {
    DATABASE_URL               = "DATABASE_URL"
    OPENAI_API_KEY             = "OPENAI_API_KEY"
    GEMINI_API_KEY             = "GEMINI_API_KEY"
    OTEL_EXPORTER_OTLP_HEADERS = "OTEL_EXPORTER_OTLP_HEADERS"
    REVALIDATION_SECRET        = "REVALIDATION_SECRET"
  }

  timeout_seconds = 900 # same as the old module
  cpu             = "1"
  memory          = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `shorted news` — replaces module.news_aggregator.
# ONE Cloud Run Job, FIVE schedules (identical topology to the old module): the
# primary aggregate run plus four RUN_MODE overrides. The ported job defaults
# its -run-mode flag from $RUN_MODE, so the old scheduler bodies carry over
# unchanged.
module "shorted_job_news" {
  source = "../../modules/shorted-job"

  otel_metrics = var.otel_metrics

  name             = "shorted-news"
  description      = "Aggregate news from RSS feeds every 4 hours"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment      = "production"
  image_url        = var.shorted_jobs_image

  paused = contains(local.jobs_on_vke, "shorted-news")

  args     = ["news"]
  schedule = "0 */4 * * *" # every 4 hours

  schedules = [
    {
      name_suffix      = "backfill-images"
      paused           = contains(local.jobs_on_vke, "shorted-news-backfill-images")
      cron             = "0 3 * * *"
      description      = "Daily og:image backfill for news_articles rows missing image_url"
      attempt_deadline = "1800s"
      env_override = {
        RUN_MODE             = "backfill-images"
        BACKFILL_LIMIT       = "2000"
        BACKFILL_CONCURRENCY = "6"
      }
    },
    {
      name_suffix      = "resolve-googlenews"
      paused           = contains(local.jobs_on_vke, "shorted-news-resolve-googlenews")
      cron             = "0 4 * * 1"
      description      = "Weekly resolver: follow googlenews redirects to publisher articles and scrape og:image"
      attempt_deadline = "1800s"
      env_override = {
        RUN_MODE             = "resolve-googlenews"
        BACKFILL_LIMIT       = "1000"
        BACKFILL_CONCURRENCY = "4"
        BACKFILL_UPDATE_URL  = "true"
      }
    },
    {
      name_suffix      = "cluster"
      paused           = contains(local.jobs_on_vke, "shorted-news-cluster")
      cron             = "30 */2 * * *"
      description      = "Cluster duplicate-event news coverage into shared cluster_id groups"
      attempt_deadline = "600s"
      env_override = {
        RUN_MODE               = "cluster-news"
        CLUSTER_LOOKBACK_HOURS = "48"
        CLUSTER_MIN_OVERLAP    = "3"
      }
    },
    {
      name_suffix      = "digest"
      paused           = contains(local.jobs_on_vke, "shorted-news-digest")
      cron             = "0 1 * * 5"
      description      = "Weekly news digest: assemble draft broadcast for the current ISO week"
      attempt_deadline = "600s"
      env_override     = { RUN_MODE = "digest" }
    },
  ]

  env = {
    ENVIRONMENT                 = "production"
    PUBLIC_SITE_URL             = "https://shorted.com.au"
    OTEL_EXPORTER_OTLP_ENDPOINT = "https://otlp-gateway-prod-au-southeast-1.grafana.net/otlp"
    OTEL_EXPORTER_OTLP_PROTOCOL = "http/protobuf"
  }

  # News uses its OWN Gemini key secret (GEMINI_API_KEY_NEWS) — same mapping the
  # old module got from gemini_secret_name. EMAIL_IMG_SECRET must exist in
  # Secret Manager (it does: the old call site set email_img_secret_exists=true)
  # and must match the Vercel env var so /api/email/img verifies digest
  # thumbnail signatures.
  secret_env = {
    DATABASE_URL               = "DATABASE_URL"
    GEMINI_API_KEY             = "GEMINI_API_KEY_NEWS"
    EMAIL_IMG_SECRET           = "EMAIL_IMG_SECRET"
    OTEL_EXPORTER_OTLP_HEADERS = "OTEL_EXPORTER_OTLP_HEADERS"
  }

  timeout_seconds            = 900 # same as the old module
  scheduler_attempt_deadline = "600s"
  cpu                        = "1"
  memory                     = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `publish-content` — publish ONE merged content/news article to /news.
#
# Operator-invoked only: no schedule. It runs when POST /api/admin/news/publish
# executes it with an argv override built server-side from a validated slug
# (services/shorts/internal/jobmonitor/publish.go). The article files are baked
# into the take-writer image at build time, so the job can publish exactly
# what was merged to main and nothing a caller supplies.
#
# Its DEPLOYED args are a read-only `list-drafts`: a bare execution (a manual
# console click, a stray :run) prints the draft queue and writes nothing. The
# only way to publish is the override, and the only principal that may pass an
# override is the shorts-api SA, via the job-scoped run.developer grant below.
module "shorted_job_news_publish" {
  source = "../../modules/shorted-job"

  name        = "shorted-news-publish"
  description = "Publish one content/news article (admin API only, never scheduled)"
  project_id  = var.project_id
  region      = var.region
  environment = "production"
  image_url   = var.take_writer_image

  args     = ["list-drafts"]
  schedule = ""

  env = {
    ENVIRONMENT = "production"
    CONTENT_DIR = "/app/content/news"
    # Hero + layout images land in the prod-owned public bucket; the job SA's
    # write access is company_logos_news_publish_writer below.
    GCS_LOGO_BUCKET = local.shared_asset_buckets.company_logos
    # The draft page is not live yet, and the image has no Chromium: judge
    # images individually rather than from a full-page screenshot.
    VALIDATOR_SCREENSHOT = "0"
  }

  # All four secrets already exist in prod Secret Manager. Gemini uses the
  # NEWS workload's key (per-workload isolation; see
  # gemini-secret-isolation.test.mjs) — this is the same newsroom workload.
  secret_env = {
    DATABASE_URL        = "DATABASE_URL"
    GEMINI_API_KEY      = "GEMINI_API_KEY_NEWS"
    OPENAI_API_KEY      = "OPENAI_API_KEY"
    REVALIDATION_SECRET = "REVALIDATION_SECRET"
  }

  # Image generation dominates: a hero at `high` has been measured at ~180s
  # before falling back to `medium`, plus three layout images and a vision
  # check. max_retries = 0 because a retry re-pays for images, and a failed
  # publish leaves the article a draft — safe to re-run by hand.
  timeout_seconds = 1800
  max_retries     = 0
  cpu             = "1"
  memory          = "1Gi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `newsroom-daily` — Flaggr-gated automated daily newsroom generation.
#
# Runs daily at 06:00 AEST (20:00 UTC) and checks Flaggr before spending any
# LLM or image budget:
#   - newsroom-daily-enabled      : master ON/OFF switch (fail-closed if unset/unreachable)
#   - newsroom-daily-auto-publish : auto-publish grounded takes vs draft-only review mode
#   - newsroom-daily-with-images  : enable/disable OpenAI hero & layout artwork generation
#
# max_retries = 0 so a failed run never double-spends on image generation.
module "shorted_job_newsroom_daily" {
  source = "../../modules/shorted-job"

  name             = "shorted-newsroom-daily"
  description      = "Daily Flaggr-gated automated newsroom generation (06:00 AEST)"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1"
  environment      = "production"
  image_url        = var.take_writer_image

  args     = ["newsroom-daily", "--with-images"]
  schedule = "0 20 * * *" # Daily 20:00 UTC (06:00 AEST)

  env = merge(
    {
      ENVIRONMENT           = "production"
      CONTENT_DIR           = "/app/content/news"
      GCS_LOGO_BUCKET       = local.shared_asset_buckets.company_logos
      VALIDATOR_SCREENSHOT  = "0"
      MAX_TAKES_PER_DAY     = "3"
      MAX_DEEPDIVES_PER_DAY = "1"
      FLAGGR_ENVIRONMENT    = "production"
      FLAGGR_API_URL        = "https://flaggr.dev"
    },
    var.flaggr_service_id != "" ? { FLAGGR_SERVICE_ID = var.flaggr_service_id } : {},
  )

  # Shares the isolated NEWS Gemini workload key (see gemini-secret-isolation.test.mjs).
  # FLAGGR_API_KEY is wired from Secret Manager when configured in Cuttlefish.
  secret_env = merge(
    {
      DATABASE_URL        = "DATABASE_URL"
      GEMINI_API_KEY      = "GEMINI_API_KEY_NEWS"
      OPENAI_API_KEY      = "OPENAI_API_KEY"
      REVALIDATION_SECRET = "REVALIDATION_SECRET"
    },
    var.flaggr_api_key_secret_name != "" ? { FLAGGR_API_KEY = var.flaggr_api_key_secret_name } : {},
  )

  timeout_seconds = 1800
  max_retries     = 0
  cpu             = "2"
  memory          = "2Gi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# `shorted signals` — replaces module.signals_collector.
# workers=2: brandbrain single-instance 502s above ~2 concurrent grounded calls.
module "shorted_job_signals" {
  source = "../../modules/shorted-job"

  otel_metrics = var.otel_metrics

  name             = "shorted-signals"
  description      = "Weekly sweep of risk/reputation signals for top-shorted stocks via brandbrain"
  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1"
  environment      = "production"
  image_url        = var.shorted_jobs_image

  paused = contains(local.jobs_on_vke, "shorted-signals")

  args = [
    "signals",
    "--priority", "top-shorted",
    "--limit", "200",
    "--max-age-days", "30",
    "--workers", "2",
  ]

  schedule = "0 13 * * 1" # Mondays 13:00 UTC (11 PM AEST)

  env = {
    ENVIRONMENT                 = "production"
    BRANDBRAIN_URL              = "https://api.brandbrain.dev"
    OTEL_EXPORTER_OTLP_ENDPOINT = "https://otlp-gateway-prod-au-southeast-1.grafana.net/otlp"
    OTEL_EXPORTER_OTLP_PROTOCOL = "http/protobuf"
  }

  secret_env = {
    DATABASE_URL               = "DATABASE_URL"
    OTEL_EXPORTER_OTLP_HEADERS = "OTEL_EXPORTER_OTLP_HEADERS"
  }

  timeout_seconds = 3600 # 1 hour, same as the old module
  cpu             = "1"
  memory          = "512Mi"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Influence Collector Job (ATO tax / CER emissions / AusTender / AEC / lobbyists
# / trade). The APH register-of-interests crawl runs on the same job but is
# operator-invoked, never scheduled — see the module header.
module "influence_collector" {
  source = "../../modules/influence-collector"

  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment      = "production"
  # The consolidated `shorted <job>` image: main's jobs consolidation retired the
  # standalone influence-collector image and CI no longer builds it. The module
  # passes the `influence` subcommand in its args.
  image_url = var.shorted_jobs_image

  scheduler_paused = contains(local.jobs_on_vke, "influence-collector-monthly")

  # Prod is where the register crawl actually runs, so it owns the private PDF
  # bucket. report-extractor's SA is granted read HERE, not from that module:
  # binding IAM on another module's bucket produced the getIamPolicy 403 its
  # `removed {}` block documents.
  manage_register_bucket  = true
  reader_service_accounts = [module.report_extractor.service_account_email]

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Shorts API Service
module "shorts_api" {
  source = "../../modules/shorts-api"

  otel_metrics = var.otel_metrics

  # The housing-ingest service the admin housing-crawl tools read for admission
  # (roles/run.viewer on that one service; mcp_admin_ingest.go).
  housing_ingest_service_name = module.housing_ingest.service_name

  # The API's uptime alerts (uptime.tf) notify the same email channel as the
  # Cloud Run Job alerts. Empty when alert_recipient_email is unset.
  notification_channel_ids = compact([module.job_monitoring.notification_channel_id])

  project_id               = var.project_id
  region                   = var.region
  environment              = "production"
  image_url                = var.shorts_api_image
  min_instances            = 0 # Scale to zero when idle
  max_instances            = 25
  postgres_address         = var.postgres_address
  postgres_database        = var.postgres_database
  postgres_username        = "shorted_api_runtime.xivfykscsdagwsreyqgf"
  postgres_password_secret = "shorts-api-db-password"
  postgres_root_ca_pem     = file("${path.module}/shorted-supabase-root.crt")
  crawl_delta_ttl_hours    = local.crawl_delta_ttl_hours

  # App-layer rate limiting. The first-party class must exist before this can be
  # true at all, or our own SSR shares one anonymous bucket.
  rate_limit_enabled                = true
  rate_limit_ssr_bypass_secret      = var.rate_limit_ssr_bypass_secret
  rate_limit_ssr_bypass_header_name = var.rate_limit_ssr_bypass_header_name
  rate_limit_ssr_bypass_user_agent  = var.rate_limit_ssr_bypass_user_agent

  # Where the stock picker reads its inputs: the daily snapshot (PR-11b, after a
  # clean, conclusive parity weekday on 2026-11-06). Rollback: set "views" and
  # deploy. See modules/shorts-api/variables.tf.
  strategy_source = "snapshot"

  # Public depth of the strategy picks: the top 10 of the default ranking for
  # every caller of the public GetStrategyPicks, signed in or not, API tokens
  # included (PR-06b). A bearer token's full depth is GetViewerStrategyPicks,
  # which this does not touch; the web's Signals tab reads it when signed in.
  strategy_public_signals_limit = 10

  # Internal tier grants. The tfvar lists operator user ids, so revoking one is a
  # tfvar change rather than a code change. The paid-feature probe's identity
  # (web/src/server/paid-probe/constants.ts) is always appended, because the probe
  # has to hold the internal tier grant to validate the paid path at all. It is
  # not a tfvar, so editing the tfvar cannot silently turn the probe red.
  # The owner's own account is granted enterprise here, not through a hand-made
  # api_subscriptions row, so the owner's access no longer depends on a row that
  # Stripe can overwrite.
  internal_tier_user_ids = join(",", compact(concat(split(",", var.internal_tier_user_ids), ["svc-paid-probe", "JhKP8T9HoITH07eNBs4BOidsszP2"])))

  # Where GET /api/admin/jobs/validate-sync reads a validation report from.
  # Same bucket the sync job writes it to — see the local above.
  shorts_data_bucket = local.short_selling_bucket_name

  # Operator email on each newsletter subscribe — RESEND_API_KEY secret is
  # provisioned in prod, so bind it (from/to default to support@shorted.com.au).
  resend_secret_exists = true

  # Unsubscribe HMAC secret for broadcast emails — provisioned in prod Secret Manager.
  unsubscribe_secret_exists = true

  # Market moves: after a post or retraction the API pings the web's revalidate
  # endpoint, so the homepage strip, /market-moves and the stock cards re-render
  # at once. REVALIDATION_SECRET is already in prod Secret Manager (the jobs use it).
  revalidation_secret_exists = true
  revalidation_url           = "https://shorted.com.au/api/revalidate"
  # Set by the workflow only when RESEND_WEBHOOK_SECRET is in Cuttlefish (and so synced
  # to Secret Manager first); unset leaves the bounce webhook at 503.
  resend_webhook_secret_exists = var.resend_webhook_secret_exists

  # Telesis cron monitors for the jobs on the omega cluster, read with the
  # read-role project token stored as TELESIS_API_TOKEN (docs/mcp-admin.md).
  # The service is "shorted.com.au scheduled jobs".
  telesis_secret_exists = true
  telesis_org_id        = "2571efb1-144c-4ec4-9757-30cdc23c920f"
  telesis_service_id    = "2d6332a1-f560-4a54-9032-4ef174cd0256"

  # brandbrain-housing-grant-token exists with an enabled version (provisioned 2026-10-29 by
  # brandbrain scripts/infra/provision_housing_grant_token.sh). It lets the admin MCP's
  # housing_crawl_authorize grant or revoke housing_crawl_v1 on a BrandBrain rig.
  brandbrain_housing_grant_secret_exists = true

  # brandbrain-fleet-ops-token exists with an enabled version (provisioned 2026-10-31; the same
  # value is BrandBrain's BRANDBRAIN_FLEET_OPS_TOKEN, GSM brandbrain-486909/brandbrain-prod-fleet-ops-token).
  # It lets the admin MCP's housing-crawl status, debugging and smoke tools reach BrandBrain.
  brandbrain_fleet_ops_secret_exists = true

  # Keyless WIF trust so Omega VKE shorts-api pods inherit the exact same GCP IAM.
  vke_wif_project_number = "334313144667"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Reconcile pre-existing project-level IAM grants for the shorts SA into state.
# These bindings (run.viewer + cloudscheduler.viewer, added in #206 so the
# /api/admin/jobs endpoint can read Cloud Run executions + schedulers) already
# exist in prod (granted out-of-band). The CI deploy SA can getIamPolicy (read)
# but not setIamPolicy (write) at the project level, so a plain create 403s.
# Importing reconciles state without a write — after this applies once, there
# is no diff and the apply stays green. (import blocks are inert once in state.)
import {
  to = module.shorts_api.google_project_iam_member.shorts_api_run_viewer
  id = "rosy-clover-477102-t5 roles/run.viewer serviceAccount:shorts@rosy-clover-477102-t5.iam.gserviceaccount.com"
}

import {
  to = module.shorts_api.google_project_iam_member.shorts_api_scheduler_viewer
  id = "rosy-clover-477102-t5 roles/cloudscheduler.viewer serviceAccount:shorts@rosy-clover-477102-t5.iam.gserviceaccount.com"
}

# -----------------------------------------------------------------------------
# "Run now" — on-demand job execution from the admin console
# -----------------------------------------------------------------------------
# POST /api/admin/jobs/run calls projects.locations.jobs.run as the shorts SA, so
# that SA needs run.jobs.run on each job it may execute.
#
# PER-JOB rather than a project-level roles/run.developer, for two reasons:
#
#  1. It has to work in CI. The deploy SA can getIamPolicy but NOT setIamPolicy at
#     the project level (that is exactly why the two viewer grants above are
#     import blocks rather than resources) — a new project-level binding would
#     403 on every apply. A job-scoped binding is writable by CI today.
#  2. Blast radius. The console can execute precisely the jobs listed here and
#     nothing else; a project-level role would also cover every job added later,
#     silently.
#
# roles/run.invoker is the WEAKEST role that carries run.jobs.run. roles/run.developer
# would additionally permit runWithOverrides (executing a job with a different
# command/env than the deployed one); the endpoint never posts an overrides body,
# so it must not hold that permission.
#
# The two SUPERSEDED jobs (weekly-report-generator, signals-collector) are
# deliberately absent: jobmonitor refuses to run anything its catalog marks
# Retired, so a grant here would be a permission with no reachable caller.
#
# Tradeoff of the map-in-the-env shape: adding a job module means adding a line
# here, or "Run now" 403s for it. That is the intended failure — the alternative
# (an invoker-list variable threaded through five differently-shaped job modules)
# spreads the same decision across five files.
locals {
  # job name => the region it is DEPLOYED in (asx-discovery is us-central1 for
  # Tier-1 pricing; everything else follows var.region).
  admin_runnable_jobs = {
    (module.short_data_sync.job_name)                     = var.region
    (module.house_price_collector.job_name)               = var.region
    (module.influence_collector.job_name)                 = var.region
    (module.shorted_job_announcements.job_name)           = var.region
    (module.shorted_job_economy.job_name)                 = var.region
    (module.shorted_job_index_sync.job_name)              = var.region
    (module.shorted_job_price_sync.job_name)              = var.region
    (module.shorted_job_weekly_report.job_name)           = var.region
    (module.shorted_job_news.job_name)                    = var.region
    (module.shorted_job_picks.job_name)                   = var.region
    (module.shorted_job_signals.job_name)                 = var.region
    (module.report_extractor.director_job_name)           = var.region
    (module.report_extractor.reports_job_name)            = var.region
    (module.market_discovery_sync.asx_discovery_job_name) = "us-central1"
  }
}

resource "google_cloud_run_v2_job_iam_member" "shorts_api_run_now" {
  for_each = local.admin_runnable_jobs

  project  = var.project_id
  location = each.value
  name     = each.key
  role     = "roles/run.invoker"
  member   = "serviceAccount:${module.shorts_api.service_account_email}"
}

# Per-stock sync VALIDATION — POST /api/admin/jobs/validate-sync.
#
# roles/run.invoker (above) grants run.jobs.run but NOT
# run.jobs.runWithOverrides, which is exactly why the "Run now" endpoint cannot
# change what a job does — only whether it runs. The validation endpoint needs
# the override permission to pass `-shadow -stocks BHP,DRO`, so it gets
# roles/run.developer, and the grant is SCOPED TO ONE JOB rather than added to
# the fleet-wide loop above.
#
# What keeps the elevation safe is the pairing, not this binding alone:
#
#   * IAM narrows WHERE overrides are possible — this single job. Nothing else
#     in the fleet becomes override-able.
#   * The service narrows WHAT the override can say — the argv is constructed
#     server-side in jobmonitor.validationArgs() from a stock list validated
#     against ^[A-Z0-9]{1,5}$ (max 20 codes). A caller supplies stock codes and
#     nothing else; there is no path by which caller input becomes an argv
#     element verbatim, and `-shadow` is always present, so the run cannot write.
#
# Remove either half and this becomes a genuine privilege escalation. If the
# validation endpoint is ever deleted, delete this binding with it.
resource "google_cloud_run_v2_job_iam_member" "shorts_api_validate_sync" {
  project  = var.project_id
  location = var.region
  name     = module.short_data_sync.job_name
  role     = "roles/run.developer"
  member   = "serviceAccount:${module.shorts_api.service_account_email}"
}

# News publish — POST /api/admin/news/publish.
#
# Same pairing as the validation grant above: run.developer (runWithOverrides)
# scoped to this ONE job, and an argv the service constructs from a slug
# validated against ^[a-z0-9]+(-[a-z0-9]+)*$. The job is deliberately NOT in
# local.admin_runnable_jobs: "Run now" has nothing useful to do with it, and
# the override grant is the only execution path it needs.
resource "google_cloud_run_v2_job_iam_member" "shorts_api_news_publish" {
  project  = var.project_id
  location = var.region
  name     = module.shorted_job_news_publish.job_name
  role     = "roles/run.developer"
  member   = "serviceAccount:${module.shorts_api.service_account_email}"
}

# Stock picker data job — the admin MCP server's run_picks_job tool
# (services/shorts/internal/mcp/admin.go, scope jobs:run).
#
# Same pairing as the two grants above: run.developer (runWithOverrides) scoped
# to this ONE job, and an argv the service constructs — `picks -mode <mode>`
# with <mode> matched against the job's own four-value enum
# (jobmonitor.NormalizePicksMode; anything else is refused before GCP is
# asked). The deployed args are `-mode refresh`, so without this grant the only
# on-demand path is the fleet "Run now", which can never pull fundamentals or
# ingest filings; building first coverage in a new environment used to need an
# operator with gcloud. The job STAYS in local.admin_runnable_jobs (Run now =
# refresh); run.developer is a superset of run.invoker on this one job, so the
# two bindings overlap by design rather than conflict.
resource "google_cloud_run_v2_job_iam_member" "shorts_api_picks_overrides" {
  project  = var.project_id
  location = var.region
  name     = module.shorted_job_picks.job_name
  role     = "roles/run.developer"
  member   = "serviceAccount:${module.shorts_api.service_account_email}"
}

# Alerts replay — the admin MCP server's run_alerts_smoke_test tool. Same pairing
# as the picks grant above: run.developer (runWithOverrides) on this ONE job, and an
# argv jobmonitor/alerts_replay.go builds from a validated date and the verified
# token's uid. The job is not in local.admin_runnable_jobs: "Run now" has nothing
# useful to do with it, and its deployed args are a dry run.
resource "google_cloud_run_v2_job_iam_member" "shorts_api_alerts_replay" {
  project  = var.project_id
  location = var.region
  name     = module.shorted_job_alerts_replay.job_name
  role     = "roles/run.developer"
  member   = "serviceAccount:${module.shorts_api.service_account_email}"
}

# Housing crawl smoke — the admin MCP server's housing_crawl_smoke tool (scope crawl:operate,
# services/shorts/internal/jobmonitor/crawl_smoke.go). Same pairing as the picks and alerts
# grants: run.developer (runWithOverrides) on this ONE job, and an argv the service builds from
# a generated run id and a catalog slug, always `-mode server-enqueue -selection smoke`. The
# scheduled jobs use the same image; without this grant the smoke tool cannot start its enqueue.
resource "google_cloud_run_v2_job_iam_member" "shorts_api_crawl_smoke" {
  project  = var.project_id
  location = var.region
  name     = module.house_price_collector.job_name
  role     = "roles/run.developer"
  member   = "serviceAccount:${module.shorts_api.service_account_email}"
}

# Enrichment Processor Service
module "enrichment_processor" {
  source = "../../modules/enrichment-processor"

  otel_metrics = var.otel_metrics

  project_id        = var.project_id
  region            = "us-central1" # Tier 1 pricing — batch job, latency irrelevant
  environment       = "production"
  image_url         = var.enrichment_processor_image
  image_tag         = var.image_tag
  postgres_address  = var.postgres_address
  postgres_database = var.postgres_database
  postgres_username = var.postgres_username
  shorts_api_url    = module.shorts_api.service_url
  logo_bucket       = local.shared_asset_buckets.company_logos

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Weekly Report Generator Job
#
# SUPERSEDED by module.shorted_job_weekly_report (`shorted weekly-report`).
# The job stays deployed + manually executable; only its two schedulers are
# paused until the replacement has one green scheduled run. Rollback: set
# scheduler_paused = false here and paused = true on shorted_job_weekly_report.
module "weekly_report_generator" {
  source = "../../modules/weekly-report-generator"

  otel_metrics = var.otel_metrics

  project_id           = var.project_id
  region               = var.region
  scheduler_region     = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment          = "production"
  image_url            = var.weekly_report_generator_image
  gemini_secret_exists = true # GEMINI_API_KEY exists in Secret Manager (latest rotated 2026-07-11)
  scheduler_paused     = true

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Market Data API Service (Connect-RPC, port 8090)
module "market_data" {
  source = "../../modules/market-data"

  otel_metrics = var.otel_metrics

  project_id    = var.project_id
  region        = var.region
  environment   = "production"
  image_url     = var.market_data_image
  min_instances = 0
  max_instances = 10

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Chat Service (Connect-RPC AI chat, port 8080)
module "chat_service" {
  source = "../../modules/chat-service"

  otel_metrics = var.otel_metrics

  project_id                       = var.project_id
  region                           = var.region
  environment                      = "production"
  image_url                        = var.chat_service_image
  min_instances                    = 0
  max_instances                    = 5
  max_instance_request_concurrency = 8

  postgres_address  = var.postgres_address
  postgres_database = var.postgres_database
  postgres_username = var.postgres_username

  # Route chat tool calls through the Cloudflare Worker so repeated read tools
  # benefit from edge cache rather than always hitting the Shorts API origin.
  shorts_api_url = "https://api.shorted.com.au"

  gemini_secret_name                 = "GEMINI_API_KEY_CHAT"
  gemini_max_output_tokens           = 1024
  chat_max_input_chars               = 2000
  chat_history_limit                 = 20
  chat_max_messages_per_conversation = 100

  # The chat-model flag (Flaggr) picks a model per user. Each input is empty until
  # its secret exists, and the workflow sets them from the GitHub secrets.
  flaggr_api_key_secret_name   = var.flaggr_api_key_secret_name
  flaggr_service_id            = var.flaggr_service_id
  flaggr_environment           = "production"
  deepseek_api_key_secret_name = var.deepseek_api_key_secret_name
  # The chat-model route to DeepSeek is OpenRouter-hosted, pinned to DeepInfra and
  # Azure (US), not DeepSeek's PRC-hosted API. The owner chose that route, so the
  # direct API stays refused: CHAT_ALLOW_PRC_HOSTED_PROVIDER is "false". The
  # DEEPSEEK_API_KEY input stays wired, but the guard keeps the direct routes
  # inert while the flag is false. See docs/plans/chat-llm-providers.md §12.
  openrouter_api_key_secret_name = var.openrouter_api_key_secret_name
  allow_prc_hosted_provider      = false

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Market Discovery and Data Sync Jobs
module "market_discovery_sync" {
  source = "../../modules/market-discovery-sync"

  otel_metrics = var.otel_metrics

  project_id             = var.project_id
  region                 = "us-central1"          # Tier 1 pricing — batch job, latency irrelevant
  scheduler_region       = "australia-southeast1" # Cloud Scheduler only available in southeast1
  environment            = "production"
  asx_discovery_image    = var.asx_discovery_image
  market_data_sync_image = var.market_data_sync_image
  bucket_name            = module.short_data_sync.bucket_name

  asx_discovery_scheduler_paused = contains(local.jobs_on_vke, "asx-discovery")

  # Jobs-monolith cutover (slice 3) — both surfaces now run the consolidated
  # `shorted` binary IN PLACE: the SAME Cloud Run service/job resources, the
  # same service accounts, the same schedulers, just a new image + args. The
  # binary's ENTRYPOINT is /shorted; command is set explicitly so the args are
  # unambiguous. ROLLBACK: delete these six lines (or set the two *_override
  # vars to "") and apply — the legacy images come straight back. For the
  # service, `gcloud run services update-traffic market-data-sync
  # --to-revisions=<previous>=100 --region us-central1` is the instant path.
  market_data_sync_image_override = var.shorted_jobs_image
  market_data_sync_command        = ["/shorted"]
  market_data_sync_args           = ["market-data", "serve"]

  # The daily price sweep is module.shorted_job_price_sync. The service stays
  # up for its /api/gaps and /api/sync/stock endpoints; only the weekday
  # trigger of its sweep is paused. Rollback: false here, and paused = true on
  # shorted_job_price_sync.
  market_data_sync_scheduler_paused = true

  asx_discovery_image_override = var.shorted_jobs_browser_image
  asx_discovery_command        = ["/shorted"]
  asx_discovery_args           = ["discovery"]

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted,
    module.short_data_sync
  ]
}

# Signals collector — brandbrain risk/reputation signals (§6.9). Scale-to-zero job.
#
# SUPERSEDED by module.shorted_job_signals (`shorted signals ...`). The job stays
# deployed + manually executable; only its scheduler is paused until the
# replacement has one green scheduled run. Rollback: set scheduler_paused = false
# here and paused = true on shorted_job_signals.
module "signals_collector" {
  source = "../../modules/signals-collector"

  project_id       = var.project_id
  region           = var.region
  scheduler_region = "australia-southeast1"
  environment      = "production"
  image_url        = var.signals_collector_image
  scheduler_paused = true

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# Report extractor — director-trade + financial-report digest jobs (§6.9). Scale-to-zero.
# gemini_secret_exists=true: the GEMINI_API_KEY secret IS provisioned in prod (enabled
# version 1, also used by news-aggregator + chat-service). Without it both jobs exit(1)
# on startup (director) / silently produce zero digests (financial), so it must be wired.
module "report_extractor" {
  source = "../../modules/report-extractor"

  project_id           = var.project_id
  region               = var.region
  scheduler_region     = "australia-southeast1"
  environment          = "production"
  image_url            = var.report_extractor_image
  gemini_secret_exists = true
  gemini_secret_name   = "GEMINI_API_KEY_REPORT_EXTRACTOR"
  reports_bucket       = local.shared_asset_buckets.financial_reports
  # Director trades: 200 Appendix 3Y notices a day (was 20). The consensus
  # extractor (director_direct.py) measured ~$0.0006 and ~11 s per notice per
  # worker (2026-09-29 prod dry run), so a run is ~18 min of the 60-min
  # timeout at 2 workers and ~$0.12 a day. 20 a day could never clear the
  # ~1,260 notices the July-September outage misrecorded, let alone the
  # ~24,000 rows still "Unknown Director" or valueless.
  director_limit = 200
  # Financial reports: 360 a day, daily 14:00 UTC (120 from late September, 40
  # twice weekly before that), per
  # docs/plans/fundamentals-coverage.md 6.2. This run is the ONLY path to
  # half-year totals for the stock picker: Yahoo carries no ASX half-years, and
  # `shorted picks -mode filings` reads the revenue / NPAT / EPS this job
  # extracts from statutory filings into stock_fundamentals. The extractor
  # itself now spends the slots well (6.1): statutory results documents only
  # (no presentations, Form 20-F, Pillar 3, webcasts or transcripts), ONE per
  # company per run, recent filers (45 days) first, then companies with no
  # parsed filing yet by market cap, then the rest; thinking off; 8 pages.
  # About 840 documents a week clears the ~2,146-company backlog in about three
  # weeks, then keeps up with ~83 statutory filings a week. reports_limit also
  # sets GEMINI_MAX_RUN_ITEMS, the container's own hard cap, so the two move
  # together; the module default (10) is unchanged, and the module pins 4
  # workers, a 90-minute submit budget and a 7200 s timeout with no retries.
  # First run's measured wall time at 120: 108 min (2026-10-08), 54 (10-09) and
  # 7 (10-10). The 90-minute submit budget, not the limit, ends a slow day.
  # Raised to 360 on 2026-10-11. A read-only preview of the selection on prod
  # found 917 companies with an unparsed results document, 258 of them filed
  # in the last 45 days, so at 120 a run Commonwealth Bank's full year (filed
  # 12 Aug) ranked 260th and still waited three more nights. Measured cost (the
  # "Gemini tokens this run" lines of the 2026-10-08 to 10-10 runs): ~1.45M
  # prompt and ~0.12M completion tokens for 120 documents, ~12,100 prompt
  # tokens a document across the three models, so 360 a day is ~4.4M prompt
  # tokens. Check the billing export after the first week.
  reports_limit    = 360
  reports_schedule = "0 14 * * *"
  # CronJobs director-trade-extractor / financial-report-extractor on VKE.
  director_scheduler_paused = contains(local.jobs_on_vke, "director-trade-extractor")
  reports_scheduler_paused  = contains(local.jobs_on_vke, "financial-report-extractor")

  # Financial reports extract through OpenRouter: one validated call per
  # document, DeepSeek primary + cheapest-Gemini consensus
  # (services/report-extractor/direct_extract.py; module extractor_models).
  # The per-workload Gemini key above has been rejected as API_KEY_INVALID
  # since 2026-08-30, so this is also the fix for a month of empty runs.
  # ORDERING: the secret must exist before apply.
  openrouter_secret_name = "OPENROUTER_API_KEY"

  depends_on = [
    google_project_service.required_apis,
    google_artifact_registry_repository.shorted
  ]
}

# =============================================================================
# Observability — Cloud Monitoring alerting on Cloud Run Job failures
# =============================================================================
# GCP-native, free, no DB dependency. Pages on hard execution failures AND on
# ERROR-log / timeout terminations (the "exit 0 but did nothing" class, e.g. the
# short-data-sync uvicorn-zombie). No-op until alert_recipient_email is set.
module "job_monitoring" {
  source = "../../modules/job-monitoring"

  project_id            = var.project_id
  alert_recipient_email = var.alert_recipient_email

  # The freshness sentinels' exit codes ARE their verdicts, and
  # .github/workflows/{economy,register}-freshness.yml already turn a non-zero
  # run into a tracking issue with the per-source report attached. A parallel
  # email saying only "a Cloud Run Job failed" adds no information and reads as
  # an ingest outage. Any other failure of those jobs (crash, OOM, timeout) also
  # fails the workflow, so nothing loses coverage by being excluded here.
  excluded_job_names = [
    module.shorted_job_economy_freshness.job_name,
    module.shorted_job_register_freshness.job_name,
  ]

  depends_on = [google_project_service.required_apis]
}

# =============================================================================
# Cloudflare Edge — CDN, WAF, rate limiting, DNS
# =============================================================================

module "edge" {
  source = "../../modules/cloudflare-edge"

  cloudflare_zone_id = var.cloudflare_zone_id
  domain             = "api.shorted.com.au"
  environment        = "production"

  shorts_api_origin       = module.shorts_api.service_url
  chat_service_origin     = module.chat_service.service_url
  market_data_origin      = module.market_data.service_url
  frontend_origin         = "https://shorted.com.au"
  create_frontend_records = true # Proxy frontend through Cloudflare edge for caching + rate limiting

  # AI crawler policy: allow AI bots (llms.txt / Content-Signals / MCP
  # discovery strategy). Token re-scoped with Bot Management Edit June 2026.
  manage_ai_crawler_settings    = true
  ai_bots_protection            = "disabled"
  javascript_detections_enabled = false
  markdown_for_agents           = "on"


  # DNS hardening — SPF (Google Workspace) + DMARC (p=quarantine, pct=100) + DNSSEC
  # signing. DNSSEC is not enforced until the DS record (edge_dnssec_ds_record
  # output) is published at the .com.au registrar.
  dns_security_enabled = true
  manage_dnssec        = true

  # Daily-updated ASIC/market data (busted on sync via /api/cache/purge).
  cache_ttl_seconds             = 600
  top_shorts_cache_ttl          = 3600
  stock_data_cache_ttl          = 1800
  news_cache_ttl                = 900
  edge_events_analytics_dataset = "shorted_edge_events_production"

  rate_limit_enabled         = true
  api_rate_limit_requests    = 60
  search_rate_limit_requests = 20

  browser_smoke_verifier = {
    sha256     = "4b4ddb7c264ccb501d023b673c6edc0c20bd924c22313bbb64a50686481335e2"
    expires_at = 1804216860
  }

  rate_limit_testing_bypass_secret      = var.rate_limit_testing_bypass_secret
  rate_limit_testing_bypass_header_name = var.rate_limit_testing_bypass_header_name
  rate_limit_testing_bypass_user_agent  = var.rate_limit_testing_bypass_user_agent

  rate_limit_ssr_bypass_secret      = var.rate_limit_ssr_bypass_secret
  rate_limit_ssr_bypass_header_name = var.rate_limit_ssr_bypass_header_name
  rate_limit_ssr_bypass_user_agent  = var.rate_limit_ssr_bypass_user_agent

  # Worker rate limiting (burst + sustained buckets on both surfaces).
  # PINNED EXPLICITLY so prod stays opt-in even though the module now defaults
  # to enabled: flipping this is a one-line change with an instant rollback
  # (set it back to false and re-apply — the worker returns to fail-open).
  # Runbook + what to watch: services/edge-worker/README.md.
  edge_rate_limit_enabled = var.edge_rate_limit_enabled

  waf_enabled            = true
  bot_protection_enabled = true

  cache_purge_secret = var.cache_purge_secret
  prewarm_secret     = var.cache_purge_secret # reuse same shared secret for both worker bindings

  # Wire the pre-provisioned Omega VKE Cloudflare Tunnel (shorted-vke-api) + Access
  # service token via Zone DNS + Worker bindings (CI's Cloudflare token only needs
  # Zone DNS + Workers permissions). Default vke_api_primary_enabled = true after
  # full canary validation so cold overseas isolates never leak to Cloud Run;
  # Flaggr flag `shorts-api-vke-primary` remains an instant kill switch back to
  # Cloud Run at runtime without a Terraform apply.
  vke_api_tunnel_enabled       = false
  vke_api_external_tunnel_id   = "6800f199-aedb-4553-84fb-03842d3d42f6"
  vke_api_access_client_id     = var.vke_api_access_client_id
  vke_api_access_client_secret = var.vke_api_access_client_secret
  vke_api_primary_enabled      = true
  flaggr_api_key               = var.flaggr_api_key
  flaggr_service_id            = var.flaggr_service_id
  flaggr_environment           = "production"
  vke_api_flaggr_key           = "shorts-api-vke-primary"

  # DeepHost web frontend origin (Flaggr-gated behind `shorted-web-deephost-primary`,
  # disabled by default so Vercel remains the live default origin + automatic failover).
  web_deephost_origin         = "https://gamma-systems-pty-ltd-shorted-web.apps.deephost.benebsworth.com"
  web_deephost_flaggr_key     = "shorted-web-deephost-primary"
  web_deephost_router_enabled = true
}

output "edge_url" {
  description = "Edge-proxied URL for the API."
  value       = "https://api.shorted.com.au"
}

output "edge_worker_name" {
  description = "Name of the Cloudflare edge worker."
  value       = module.edge.worker_name
}

output "edge_dnssec_ds_record" {
  description = "DNSSEC DS record to publish at the .com.au registrar to activate DNSSEC. Run: terraform output -raw edge_dnssec_ds_record"
  value       = module.edge.dnssec_ds_record
}

output "vke_api_tunnel_id" {
  description = "Cloudflare Tunnel ID serving Omega VKE shorts-api."
  value       = module.edge.vke_api_tunnel_id
}

output "vke_api_tunnel_token" {
  description = "Cloudflare Tunnel run token for in-cluster shorts-cloudflared."
  value       = module.edge.vke_api_tunnel_token
  sensitive   = true
}

output "vke_api_access_client_id" {
  description = "Cloudflare Access service token client ID for origin-vke smoke checks."
  value       = module.edge.vke_api_access_client_id
  sensitive   = true
}

output "vke_api_access_client_secret" {
  description = "Cloudflare Access service token client secret for origin-vke smoke checks."
  value       = module.edge.vke_api_access_client_secret
  sensitive   = true
}
