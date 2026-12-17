# =============================================================================
# Cloudflare Tunnel + Zero Trust Access — Omega VKE Shorts API origin
#
# Mirrors Greenveil's proven paprika_api tunnel pattern:
#   - Remotely managed Cloudflare Tunnel routed to the in-cluster shorts-api
#     Service (`http://shorts-api.shorted-jobs.svc.cluster.local:9091`) with a
#     closed `http_status:404` fallback.
#   - Proxied DNS CNAME `origin-vke.shorted.com.au` gated by a dedicated
#     Cloudflare Zero Trust Access service token so direct-to-origin traffic
#     cannot bypass the edge worker's cache/rate-limits.
#   - `origin_request` is deliberately omitted so cloudflared keeps its 90s
#     keepAliveTimeout, which sits 30s below shorts-api's 120s ServerIdleTimeout.
# =============================================================================

locals {
  vke_api_origin_url = "https://${var.vke_api_origin_hostname}"
  vke_api_record_name = replace(
    var.vke_api_origin_hostname,
    ".shorted.com.au",
    "",
  )
  vke_api_origin_active            = var.vke_api_tunnel_enabled || var.vke_api_external_tunnel_id != ""
  vke_api_tunnel_id                = var.vke_api_tunnel_enabled ? cloudflare_zero_trust_tunnel_cloudflared.shorts_vke_api[0].id : var.vke_api_external_tunnel_id
  vke_api_access_client_id_eff     = var.vke_api_tunnel_enabled ? cloudflare_zero_trust_access_service_token.vke_api_origin[0].client_id : var.vke_api_access_client_id
  vke_api_access_client_secret_eff = var.vke_api_tunnel_enabled ? cloudflare_zero_trust_access_service_token.vke_api_origin[0].client_secret : var.vke_api_access_client_secret
}

resource "cloudflare_zero_trust_tunnel_cloudflared" "shorts_vke_api" {
  count = var.vke_api_tunnel_enabled ? 1 : 0

  account_id = data.cloudflare_zone.shorted.account.id
  name       = "shorted-vke-api"
  config_src = "cloudflare"
}

data "cloudflare_zero_trust_tunnel_cloudflared_token" "shorts_vke_api" {
  count = var.vke_api_tunnel_enabled ? 1 : 0

  account_id = data.cloudflare_zone.shorted.account.id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.shorts_vke_api[0].id
}

resource "cloudflare_dns_record" "vke_api_origin" {
  count = local.vke_api_origin_active ? 1 : 0

  zone_id = var.cloudflare_zone_id
  name    = local.vke_api_record_name
  type    = "CNAME"
  content = "${local.vke_api_tunnel_id}.cfargotunnel.com"
  proxied = true
  ttl     = 1

  lifecycle {
    ignore_changes = [include_shadow_metadata]
  }
}

resource "cloudflare_zero_trust_tunnel_cloudflared_config" "shorts_vke_api" {
  count = var.vke_api_tunnel_enabled ? 1 : 0

  account_id = data.cloudflare_zone.shorted.account.id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.shorts_vke_api[0].id
  source     = "cloudflare"

  config = {
    ingress = [
      {
        hostname = var.vke_api_origin_hostname
        service  = var.vke_api_service_url
      },
      {
        service = "http_status:404"
      },
    ]
  }
}

resource "cloudflare_zero_trust_access_service_token" "vke_api_origin" {
  count = var.vke_api_tunnel_enabled ? 1 : 0

  account_id = data.cloudflare_zone.shorted.account.id
  name       = "shorted-edge-to-vke-api"
  duration   = "8760h"
}

resource "cloudflare_zero_trust_access_application" "vke_api_origin" {
  count = var.vke_api_tunnel_enabled ? 1 : 0

  account_id                = data.cloudflare_zone.shorted.account.id
  name                      = "Shorted VKE API origin"
  type                      = "self_hosted"
  domain                    = var.vke_api_origin_hostname
  app_launcher_visible      = false
  service_auth_401_redirect = true

  policies = [
    {
      name       = "Allow Shorted edge Worker"
      decision   = "non_identity"
      precedence = 1
      include = [
        {
          service_token = {
            token_id = cloudflare_zero_trust_access_service_token.vke_api_origin[0].id
          }
        },
      ]
    },
  ]
}
