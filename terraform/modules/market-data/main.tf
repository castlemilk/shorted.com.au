/**
 * Market Data API Service Module
 *
 * Manages:
 * - Cloud Run service for the market data API (Connect-RPC on port 8090)
 * - Service account and IAM permissions
 * - Secret Manager references (DATABASE_URL)
 */

locals {
  service_name = "market-data"
  labels = {
    service     = "market-data"
    environment = var.environment
    managed_by  = "terraform"
  }
}

# Service Account for the Cloud Run service
resource "google_service_account" "market_data" {
  account_id   = local.service_name
  display_name = "Market Data API Service"
  description  = "Service account for the market data Connect-RPC API"
  project      = var.project_id
}

# Keep the serving revision able to cold-start during the credential rollout.
# Retire this grant after the new revision has taken traffic and passed a stock read.
resource "google_secret_manager_secret_iam_member" "database_url" {
  secret_id = "DATABASE_URL"
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.market_data.email}"
  project   = var.project_id
}

# Read-only market prices login for the next revision.
resource "google_secret_manager_secret_iam_member" "market_prices" {
  secret_id = "market-data-db-url"
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.market_data.email}"
  project   = var.project_id
}

resource "google_secret_manager_secret_iam_member" "database_ca" {
  secret_id = "shorted-database-root-ca"
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.market_data.email}"
  project   = var.project_id
}

# Grant access to OpenTelemetry OTLP headers secret
resource "google_secret_manager_secret_iam_member" "otel_headers" {
  secret_id = "OTEL_EXPORTER_OTLP_HEADERS"
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.market_data.email}"
  project   = var.project_id
}

resource "google_secret_manager_secret_iam_member" "otel_metrics_headers" {
  count     = var.otel_metrics.enabled ? 1 : 0
  project   = var.project_id
  secret_id = var.otel_metrics.headers_secret
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.market_data.email}"
}

# Cloud Run Service
resource "google_cloud_run_v2_service" "market_data" {
  name     = local.service_name
  location = var.region
  project  = var.project_id

  labels = local.labels

  template {
    service_account = google_service_account.market_data.email

    volumes {
      name = "postgres-ca"
      secret {
        secret = google_secret_manager_secret_iam_member.database_ca.secret_id
        items {
          version = "latest"
          path    = "ca.crt"
        }
      }
    }

    containers {
      volume_mounts {
        name       = "postgres-ca"
        mount_path = "/var/run/shorted-postgres"
      }

      image = var.image_url

      ports {
        container_port = 8090
        name           = "http1"
      }

      env {
        name  = "ENVIRONMENT"
        value = var.environment
      }

      env {
        name  = "GCP_PROJECT"
        value = var.project_id
      }

      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = "market-data-db-url"
            version = "latest"
          }
        }
      }

      env {
        name  = "MARKET_DATA_DB_MAX_CONNS"
        value = "3"
      }

      env {
        name  = "MARKET_DATA_DB_MIN_CONNS"
        value = "0"
      }

      # OpenTelemetry configuration (traces + metrics to Grafana Cloud)
      env {
        name  = "OTEL_EXPORTER_OTLP_ENDPOINT"
        value = var.otel_endpoint
      }

      env {
        name  = "OTEL_EXPORTER_OTLP_PROTOCOL"
        value = "http/protobuf"
      }

      env {
        name = "OTEL_EXPORTER_OTLP_HEADERS"
        value_source {
          secret_key_ref {
            secret  = "OTEL_EXPORTER_OTLP_HEADERS"
            version = "latest"
          }
        }
      }

      dynamic "env" {
        for_each = var.otel_metrics.enabled ? {
          OTEL_EXPORTER_OTLP_METRICS_ENDPOINT               = var.otel_metrics.endpoint
          OTEL_EXPORTER_OTLP_METRICS_PROTOCOL               = "http/protobuf"
          OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE = "cumulative"
        } : {}
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = var.otel_metrics.enabled ? [var.otel_metrics.headers_secret] : []
        content {
          name = "OTEL_EXPORTER_OTLP_METRICS_HEADERS"
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }

      resources {
        limits = {
          cpu    = "0.08"
          memory = "128Mi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      startup_probe {
        http_get {
          path = "/health"
          port = 8090
        }
        initial_delay_seconds = 0
        period_seconds        = 1
        timeout_seconds       = 1
        failure_threshold     = 40
      }

      liveness_probe {
        http_get {
          path = "/health"
          port = 8090
        }
        initial_delay_seconds = 30
        period_seconds        = 30
        timeout_seconds       = 10
        failure_threshold     = 3
      }
    }

    max_instance_request_concurrency = 1 # Required: cpu < 1 requires concurrency = 1

    scaling {
      min_instance_count = var.min_instances
      max_instance_count = var.max_instances
    }
  }

  traffic {
    type    = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST"
    percent = 100
  }

  depends_on = [
    google_secret_manager_secret_iam_member.market_prices,
    google_secret_manager_secret_iam_member.otel_headers,
    google_secret_manager_secret_iam_member.otel_metrics_headers
  ]
}

# Allow unauthenticated access (frontend calls this service)
resource "google_cloud_run_v2_service_iam_member" "public_access" {
  name     = google_cloud_run_v2_service.market_data.name
  location = google_cloud_run_v2_service.market_data.location
  project  = var.project_id
  role     = "roles/run.invoker"
  member   = "allUsers"
}
