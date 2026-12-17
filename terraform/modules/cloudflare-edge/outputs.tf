/**
 * Cloudflare Edge Module — Outputs
 */

output "worker_name" {
  description = "Name of the deployed Cloudflare Worker"
  value       = cloudflare_workers_script.edge_cache.script_name
}

output "dns_record_hostname" {
  description = "The API hostname pointing to Cloudflare proxy"
  value       = var.create_api_record ? cloudflare_dns_record.api[0].name : var.domain
}

output "frontend_dns_hostname" {
  description = "The frontend hostname pointing to Cloudflare proxy"
  value       = var.create_frontend_records ? cloudflare_dns_record.frontend[0].name : "shorted.com.au"
}

output "edge_cache_enabled" {
  description = "Whether edge caching is active"
  value       = true
}

output "waf_enabled" {
  description = "Whether WAF managed rules are enabled"
  value       = var.waf_enabled
}

output "frontend_hostname" {
  description = "The frontend hostname (shorted.com.au)"
  value       = "shorted.com.au"
}

output "api_hostname" {
  description = "The API hostname (api.shorted.com.au)"
  value       = var.domain
}

output "kv_namespace_id" {
  description = "Cloudflare Workers KV namespace ID for edge cache"
  value       = cloudflare_workers_kv_namespace.edge_cache.id
}

output "kv_namespace_title" {
  description = "Title of the KV namespace"
  value       = cloudflare_workers_kv_namespace.edge_cache.title
}

output "prewarm_enabled" {
  description = "Whether KV pre-warming is enabled"
  value       = var.prewarm_enabled
}

output "prewarm_worker_name" {
  description = "Name of the pre-warm Cloudflare Worker"
  value       = var.prewarm_enabled ? cloudflare_workers_script.prewarm[0].script_name : null
}

output "prewarm_cron_schedule" {
  description = "Cron schedule for the pre-warm trigger"
  value       = var.prewarm_enabled ? tolist(cloudflare_workers_cron_trigger.prewarm[0].schedules)[0] : null
}

output "dnssec_ds_record" {
  description = <<-EOT
    DNSSEC DS record to publish at the .com.au registrar to activate DNSSEC.
    Empty until manage_dnssec = true is applied. After apply, run
    `terraform output -raw edge_dnssec_ds_record` and enter it at the registrar.
  EOT
  value       = var.manage_dnssec ? cloudflare_zone_dnssec.shorted[0].ds : null
}

output "dnssec_details" {
  description = "DNSSEC key material for registrar DS entry (key_tag, algorithm, digest_type, digest)."
  value = var.manage_dnssec ? {
    key_tag          = cloudflare_zone_dnssec.shorted[0].key_tag
    algorithm        = cloudflare_zone_dnssec.shorted[0].algorithm
    digest_type      = cloudflare_zone_dnssec.shorted[0].digest_type
    digest           = cloudflare_zone_dnssec.shorted[0].digest
    digest_algorithm = cloudflare_zone_dnssec.shorted[0].digest_algorithm
    public_key       = cloudflare_zone_dnssec.shorted[0].public_key
  } : null
}

output "vke_api_tunnel_id" {
  description = "Cloudflare Tunnel ID serving Omega VKE shorts-api."
  value       = var.vke_api_tunnel_enabled ? cloudflare_zero_trust_tunnel_cloudflared.shorts_vke_api[0].id : null
}

output "vke_api_tunnel_token" {
  description = "Cloudflare Tunnel run token for in-cluster shorts-cloudflared."
  value       = var.vke_api_tunnel_enabled ? data.cloudflare_zero_trust_tunnel_cloudflared_token.shorts_vke_api[0].token : null
  sensitive   = true
}

output "vke_api_origin_url" {
  description = "Access-protected origin URL routed to Omega VKE shorts-api."
  value       = var.vke_api_tunnel_enabled ? local.vke_api_origin_url : null
}

output "vke_api_access_client_id" {
  description = "Cloudflare Access service token client ID for origin-vke smoke checks."
  value       = var.vke_api_tunnel_enabled ? cloudflare_zero_trust_access_service_token.vke_api_origin[0].client_id : null
  sensitive   = true
}

output "vke_api_access_client_secret" {
  description = "Cloudflare Access service token client secret for origin-vke smoke checks."
  value       = var.vke_api_tunnel_enabled ? cloudflare_zero_trust_access_service_token.vke_api_origin[0].client_secret : null
  sensitive   = true
}
