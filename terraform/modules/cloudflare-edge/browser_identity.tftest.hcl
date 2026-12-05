mock_provider "cloudflare" {}

variables {
  cloudflare_zone_id = "00000000000000000000000000000000"
  domain             = "api.shorted.com.au"
  shorts_api_origin  = "https://origin.invalid"
  waf_enabled        = true
}

run "no_identity_by_default" {
  command = plan
  assert {
    condition     = length(cloudflare_ruleset.browser_smoke_verifier) == 0 && length(cloudflare_ruleset.browser_smoke_header) == 0 && length(cloudflare_ruleset.app_api_security_skip[0].rules) == 5
    error_message = "An unconfigured zone must not authorize synthetic navigation."
  }
}

run "one_public_stock_read" {
  command = plan
  variables {
    browser_smoke_verifier = {
      sha256     = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
      expires_at = 1804216860
    }
  }
  assert {
    condition = alltrue([for term in [
      "ssl and http.host eq \"shorted.com.au\" and http.request.method eq \"GET\"",
      "raw.http.request.uri.path eq \"/shorts/BHP\"",
      "http.request.uri.path eq \"/shorts/BHP\"",
      "raw.http.request.uri.query eq \"\"",
      "http.request.uri.query eq \"__shorted_browser=${var.browser_smoke_verifier.sha256}\"",
      "http.request.timestamp.sec lt ${var.browser_smoke_verifier.expires_at}"
    ] : strcontains(reverse(cloudflare_ruleset.app_api_security_skip[0].rules)[0].expression, term)])
    error_message = "Require a canonical public GET, the derived verifier and an unexpired grant."
  }
  assert {
    condition     = join(",", reverse(cloudflare_ruleset.app_api_security_skip[0].rules)[0].action_parameters.phases) == "http_request_sbfm"
    error_message = "The grant must preserve managed WAF and rate limiting."
  }
  assert {
    condition     = cloudflare_ruleset.browser_smoke_header[0].rules[0].action_parameters.headers["x-shorted-browser-proof"].operation == "remove" && strcontains(cloudflare_ruleset.browser_smoke_verifier[0].rules[0].action_parameters.uri.query.expression, "sha256(http.request.headers[\"x-shorted-browser-proof\"][0])")
    error_message = "Derive a fingerprint and strip the credential before upstream processing."
  }
}
