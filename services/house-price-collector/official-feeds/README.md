# Official advertised house-price pilot

Run with Python 3.9 or newer on macOS. The command checks one authorized scope, prints a JSON summary and exits. A complete check with usable advertised prices exits with 0. A blocked, incomplete, rate-limited or backoff check exits with 2. A complete check with zero qualifying prices reports `no_prices` and exits with 3. Zero prices alone are insufficient to establish feed health. The default writes no listing data to disk.

## REA Partner Listing Export

Use agency-authorized REA Client Credentials issued for this purpose. Inject `REA_CLIENT_ID` and `REA_CLIENT_SECRET` into the process environment with your secret manager. Set `REA_AGENCY_ID` to the six-letter authorized agency ID. The token response must grant `listing:listings:export`. This endpoint covers the specified agency's inventory. The cached ID is the agency-scoped REAXML `uniqueID`. The pilot treats HTTP 404 as incomplete because a non-success response cannot verify the scope for cache replacement.

```sh
export REA_AGENCY_ID='<authorized six-letter ID>'
python3 pilot.py rea
```

[REA authorization](https://partner.realestate.com.au/getting-started/authorization/) · [REA listing export](https://partner.realestate.com.au/listing-export/usage/) · [REA rate limits](https://partner.realestate.com.au/getting-started/rate-limiting/)

## Domain residential search

Inject `DOMAIN_API_KEY` issued for the Domain API project with residential listings access and `api_listings_read`. Set `DOMAIN_STATE` and `DOMAIN_SUBURB`. `DOMAIN_POSTCODE` is optional. The request uses a single exact suburb, the Sale listing type and the House property type.

```sh
export DOMAIN_STATE=VIC DOMAIN_SUBURB=Richmond DOMAIN_POSTCODE=3121
python3 pilot.py domain
```

[Domain residential search](https://developer.domain.com.au/docs/latest/apis/pkg_agents_listings/references/listings_detailedresidentialsearch/) · [Domain API key authentication](https://developer.domain.com.au/docs/latest/authentication/apikey/using-api-key/) · [Domain pagination](https://developer.domain.com.au/docs/latest/conventions/pagination/) · [Domain rate limits](https://developer.domain.com.au/docs/latest/conventions/rate-limiting/)

Only the official HTTPS API hosts are used and redirects are refused. Each invocation is bounded by page count, per-request socket timeout and payload size. Missing configuration blocks network access. The adapters use advertised price fields, apply REA visibility rules and recognize common formatted monetary amounts, guides and ranges. Contact prompts, unrecognized free text, phone numbers and private numeric search prices are excluded. Price text outside the supported formats is omitted, so the count reflects the usable observations this pilot recognized. Respect the JSON `retry_after_seconds` hint before rerunning a stateless check.

## Optional private cache

Use `--cache-dir` only if the provider agreement allows this retention. The directory must be owner-only and its parent must already exist. Keep it outside the repository and away from sync and backups. The cache contains provider name, query scope, provider-scoped listing ID, sanitized advertised display and observation time. It contains no addresses, contacts, credentials or raw responses.

```sh
python3 pilot.py domain --cache-dir "$HOME/.shorted-price-pilot"
python3 pilot.py prune --cache-dir "$HOME/.shorted-price-pilot"
```

Read the SQLite `current_prices` view to get only unexpired observations from the last complete check of each scope. A complete check replaces its exact scope, removing listings that disappeared or now withhold prices. A complete `no_prices` check clears that scope, including when the provider returned an empty result or every price was withheld. Domain checks with repeated listing IDs across pages or a changing reported total remain incomplete. A failed check hides that scope from the view without overwriting previous data with a partial response. The cache also remembers provider Retry-After deadlines, including maintenance responses with HTTP 503.

Rows expire from the view after 24 hours and are pruned with SQLite secure deletion whenever a cache command runs. The runner is a one-shot command, so expiry alone cannot physically remove idle files. Keep the default stateless mode if you cannot arrange external pruning at the required retention interval, and delete the private cache when the pilot ends.

[Domain API terms](https://www.domain.com.au/group/api-terms-and-conditions/) · [REA Partner terms](https://about.realestate.com.au/partner-platform-terms-partners/)

## Tests

```sh
python3 -m unittest discover -v
```

The suite exercises fixture responses and local or stubbed transports. Live verification requires provider credentials and an authorized scope.
