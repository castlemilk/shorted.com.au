variable "project_id" {
  description = "GCP project ID"
  type        = string
}

variable "region" {
  description = "GCP region for Cloud Run job"
  type        = string
  default     = "australia-southeast2"
}

variable "scheduler_region" {
  description = "GCP region for Cloud Scheduler"
  type        = string
  default     = "australia-southeast2"
}

variable "environment" {
  description = "Environment name (development, staging, production)"
  type        = string
  default     = "production"
}

# ---------------------------------------------------------------------------
# This job is monolith-only. There is no legacy image input and no mode
# toggle: image + command + args + sizing are fixed together in main.tf's
# locals. See main.tf's header for the (git revert) rollback procedure.
# ---------------------------------------------------------------------------

variable "shorted_jobs_image" {
  description = "Docker image URL for the consolidated `shorted <job>` binary (services/jobs). Required — a plan-time precondition rejects an empty value."
  type        = string
  default     = ""
}

variable "sync_days_shorts" {
  description = "SYNC_DAYS_SHORTS — how many days of ASIC files to look back when the shorts table is empty. 7 is the Go job's compiled default."
  type        = number
  default     = 7

  validation {
    condition     = var.sync_days_shorts >= 1 && floor(var.sync_days_shorts) == var.sync_days_shorts
    error_message = "sync_days_shorts must be a positive integer."
  }
}

variable "bucket_name" {
  description = "Name for the GCS bucket storing short selling data (must be globally unique)"
  type        = string
  default     = "" # If empty, defaults to 'shorted-short-selling-data'
}

variable "revalidation_url" {
  description = "Frontend on-demand revalidation endpoint, pinged after a sync writes new data to bust cached SSR pages."
  type        = string
  default     = "https://shorted.com.au/api/revalidate"
}

variable "manage_revalidation_secret" {
  description = <<-EOT
    Whether the REVALIDATION_SECRET Secret Manager secret exists and should be
    mounted into the job + granted to its SA. Defaults to false for
    environments where the secret is not provisioned; the job skips
    revalidation gracefully when it is unset (pages self-heal on the ISR TTL).
    Set true once the secret is created AND the matching value is set in the
    frontend (Vercel) env to enable event-driven cache invalidation.
  EOT
  type        = bool
  default     = false
}


variable "reader_service_accounts" {
  description = <<-EOT
    Service accounts granted roles/storage.objectViewer on the short-selling
    data bucket — in practice the shorts API, which serves
    GET /api/admin/jobs/validate-sync by reading the validation report this job
    publishes at validations/<execution>.json.

    Granted HERE rather than from the consuming module: binding IAM on a bucket
    owned by another module is what produced the getIamPolicy 403 documented in
    terraform/modules/report-extractor/main.tf, and keeping the grant in the
    owning module also keeps the module dependency one-directional.
  EOT
  type        = list(string)
  default     = []
}

variable "scheduler_paused" {
  description = "Pause the job's Cloud Scheduler trigger. Set true once the job runs as a Kubernetes CronJob on omega instead (deploy/kubernetes/jobs; driven by local.jobs_on_vke in environments/prod/main.tf). The Cloud Run job itself stays deployed for admin Run-now and manual executions."
  type        = bool
  default     = false
}

variable "enable_poll_schedule" {
  description = <<-EOT
    Create the intraday `short-data-sync -poll` Cloud Scheduler job and the
    job-scoped roles/run.developer grant its args override needs. ASIC
    publishes each day's file at 11:30 Australia/Sydney (measured 2026-10-01..06
    from the CSVs' Last-Modified); the daily 10:00 UTC run lands ~9.5h later.
    The poll closes that gap; the daily run stays the backstop and the only
    run that reconciles. false removes both resources.
  EOT
  type        = bool
  default     = true
}

variable "poll_schedules" {
  description = <<-EOT
    Cron expressions (in Australia/Sydney) for the `-poll` trigger, one Cloud
    Scheduler job per entry. ASIC posts each day's CSV at 11:30:11 local, to
    the second (Last-Modified on every file 2026-09-24..10-01, across the
    AEST->AEDT change), so the `publish` entry polls just after that moment:
    11:32 catches the normal day, 11:37 and 11:47 a CDN or scheduler lag. The
    `late` entry is the fallback for a genuinely late file, hourly to 15:15.
    Seven polls a weekday instead of twenty, and a poll that finds nothing
    writes nothing. The daily 10:00 UTC run remains the backstop. The key
    `publish` keeps the original `<job>-poll` scheduler name; any other key
    is suffixed (`<job>-poll-<key>`). Cron minute lists apply to every hour
    in the expression, which is why a near-publication burst plus an hourly
    tail needs two entries rather than one.
  EOT
  type        = map(string)
  default = {
    publish = "32,37,47 11 * * 1-5"
    late    = "15 12-15 * * 1-5"
  }
}

variable "poll_schedule_paused" {
  description = "Per-window cutover override. Unspecified windows retain the module scheduler_paused setting."
  type        = map(bool)
  default     = {}
}
