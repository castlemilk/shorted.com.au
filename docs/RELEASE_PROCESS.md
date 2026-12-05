# Web Release Process

For release failures or production regressions, use `$shorted-prod-troubleshooting` first. The skill lives at `/Users/benebsworth/.codex/skills/shorted-prod-troubleshooting/SKILL.md` and covers logs, metrics, Cloudflare RUM, build/hook success, E2E smoke, Vercel, Cloudflare wrangler, API edge, and data checks.

CI uses one production path in `terraform-deploy.yml`:

1. Run the existing tests and validate deployment secrets.
2. Run Firebase and Stripe preflights, then `vercel build --target production`.
3. Upload the production artifact with `vercel deploy --prebuilt --target production --skip-domain`.
4. Promote that exact deployment with `vercel promote` and revalidate ISR pages.
5. Verify the live site with the existing Post-Deploy Smoke Test workflow.

Each prebuilt production build gets a new `NEXT_DEPLOYMENT_ID`. Next 15.5
includes it in the browser assets and server configuration but omits it from
the routes manifest, so `scripts/vercel-deployment-identity.mjs` verifies the
Next build and binds the same ID into Vercel's Build Output API configuration
before upload. Vercel Skew Protection must also stay enabled on the
`document-analyser/shorted-com-au` project. Check the live asset URLs for
`?dpl=` after release; do not reuse an ID for a new build.

PRs do not deploy Vercel previews or run preview browser smoke. The Perf Budget
workflow retains its production build and blocking bundle-size comparison; it
no longer installs Chromium, starts a server or runs Lighthouse. The Lighthouse
CLI and local release/browser tests remain available for deliberate local checks.
The retired `release-preview-smoke.yml` workflow is removed, including its duplicate
main promotion. CI no longer provides a separate web-only manual preview release.

## Local Release

Dry run through preview and smoke:

```bash
npm run release:web
```

Promote after the preview smoke passes:

```bash
PROMOTE_TO_PROD=1 RELEASE_CONFIRM_PROMOTE=1 npm run release:web
```

The local script removes `web/.next`, `.vercel/output`, and `web/.vercel/output` before building, runs `vercel build --target production`, then deploys the release candidate with `vercel deploy --prebuilt --target production --force --skip-domain`. Production aliases only move through `vercel promote` after the smoke suite passes.

## Local release: what broke on 2026-10-07, and the fixes

The **Deploy Infrastructure** workflow has been disabled since early October
2026 (as have the scheduled workflows); Cuttlefish's `shorted-ci` runs tests
only. A merge to `main` deploys nothing, so every production release is the
local path above, run from a checkout at the merge commit. Three things the
script leaves to the operator's shell, found the hard way:

1. **Sensitive variables pull as placeholders.** `vercel env pull` writes
   every variable marked sensitive (`REDIS_URL`, `MARKET_DATA_API_URL`,
   `SHORTED_SSR_BYPASS_SECRET`, `REVALIDATION_SECRET`, the Resend keys) as the
   literal string `[SENSITIVE]`, and `vercel build` prerenders with them, so
   the KV client throws `Invalid URL: redis://[SENSITIVE]` and the build fails
   collecting page data. Strip those lines from `.vercel/.env.production.local`
   before `vercel build` (the KV layer falls back to in-memory, as it always
   has in CI). Never `source` the pulled file into the shell: it poisons the
   release unit subset the same way.
2. **The function bundles reference `web/.env.example` and
   `web/.env.local.example`.** The `@vercel/next` builder lists every `.env*`
   file in the project root in each function's `filePathMap`; the tgz archive
   does not carry them, and the deploy fails with
   `ENOENT: readlink '/vercel/path0/web/.env.example'`. The non-archive upload
   (450 MB of individual files) aborted on `fetch failed`. Remove those two keys
   from every `.vercel/output/functions/*/.vc-config.json` `filePathMap` (they
   are metadata only; nothing reads them at runtime) and archive-upload. A stray
   `web/.env.local` at build time is mapped the same way: delete it first.
3. **Linking.** Link explicitly, `vercel link --yes --scope document-analyser
   --project shorted-com-au`, before anything else: `--yes` on an unlinked
   directory would create a project named after the directory.

Then run the post-promote sweep using the paths printed by
`node scripts/post-promote-isr-paths.mjs` through
`/api/revalidate`, with `REVALIDATION_SECRET` in the `X-Revalidate-Secret`
header. Then call `/api/static-pages/warm-cache?mode=deploy` and `mode=repair`
to refresh build-time shells without expiring every housing profile. The warm calls
take the secret as a bearer, and the warm routes refuse a secret in the query
string. The workflow sends the testing user agent and bypass header on these
calls too, so the example does:

```bash
for mode in deploy repair; do
  curl --fail --silent --show-error --max-time 145 \
    -A "Mozilla/5.0 Shorted-E2E/1.0" \
    -H "X-Shorted-Testing-Bypass: $CLOUDFLARE_TESTING_BYPASS_SECRET" \
    -H "Authorization: Bearer $REVALIDATION_SECRET" \
    "https://shorted.com.au/api/static-pages/warm-cache?mode=$mode"
done
```

Without the bearer both calls answer 401, and the shells stay empty until the
repair cron runs (every six hours, `web/vercel.json`). A `mode=repair` answer
of 202 means it found a shell and invalidated it again: call it once more after
about 20 seconds, as the workflow does.

Newsroom takes do not ride the web release at all: `shorted-news-publish`'s
image is built only by the disabled workflow, so a merged `content/news`
article is published from the checkout with
`npx tsx src/index.ts publish-content --slug=…` (see the newsroom skill).

## Release Validation Gates

The release path must fail before deploy if client auth or payments are misconfigured:

- `npm --prefix web run firebase:preflight` validates required public Firebase config, normalizes escaped newline values, and checks the API key against `identitytoolkit.googleapis.com`.
- `npm --prefix web run stripe:preflight` validates configured Stripe checkout price IDs against the active Stripe account.
- `node e2e/release-smoke-ci.mjs` includes the Firebase Google sign-in bootstrap check. It opens `/signin`, clicks "Continue with Google", verifies Identity Toolkit returns 200 responses, rejects `API_KEY_INVALID`, rejects escaped newline API keys, and confirms Firebase can create a Google auth URI through the browser flow or direct Identity Toolkit probe.

Firebase and Stripe preflights remain mandatory in `scripts/release-web.sh` and `.github/workflows/terraform-deploy.yml`. Browser bootstrap runs in the local release and production post-deploy smoke; it is no longer a CI pre-promotion gate. `node --test scripts/release-pipeline.test.mjs` asserts these contracts.

Firebase auth details and triage commands live in `docs/FIREBASE_AUTH_VALIDATION.md`.

Useful environment overrides:

```bash
export VERCEL_TOKEN="..."
export VERCEL_SCOPE="document-analyser"
export RELEASE_API_BASE_URL="https://api.shorted.com.au"
export CLOUDFLARE_TESTING_BYPASS_SECRET="..."
export RELEASE_SHORTS_SERVICE_ENDPOINT="https://shorts-...a.run.app"
export RELEASE_MARKET_DATA_API_URL="https://market-data-...a.run.app"
```

`CLOUDFLARE_TESTING_BYPASS_SECRET` must match the Cloudflare rate-limit testing bypass secret. Release smoke uses a browser-like user-agent containing the E2E marker, and sends the bypass secret when configured:

- `User-Agent: ... Shorted-E2E/1.0`
- `X-Shorted-Testing-Bypass: <secret>`

To create or rotate the bypass, apply the same generated value to Cloudflare Terraform and to Cuttlefish, which runs the deploy and the post-deploy smoke:

```bash
export CLOUDFLARE_TESTING_BYPASS_SECRET="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"

cd terraform/environments/prod
export TF_VAR_rate_limit_testing_bypass_secret="$CLOUDFLARE_TESTING_BYPASS_SECRET"
terraform plan
terraform apply

printf '%s' "$CLOUDFLARE_TESTING_BYPASS_SECRET" | cuttle secrets set CLOUDFLARE_TESTING_BYPASS_SECRET --project shorted
```

The deploy and the post-deploy smoke run on Cuttlefish and read this secret from its project store. No GitHub repo secret is read for it. If a copy exists under a GitHub environment (`cuttle secrets set ... --environment prod`), the apply job reads that copy first, so update it too.

Smoke against `https://shorted.com.au` should include that secret. Without it, Cloudflare may return 403s for browser-loaded resources during Playwright runs; smoke the emitted Vercel deployment URL when the secret is not available locally.

Specs run by the shared Playwright config import `test` from `web/e2e/helpers/test.ts`, which sends the same bypass when the secret is present to our own origins and this machine only: `shorted.com.au`, `www`, `api.shorted.com.au`, a Vercel preview of the app, and localhost (`web/e2e/helpers/testing-bypass-scope.mjs`). It covers the browser's requests and the `request` fixture's, not `page.request`. The header is never set in `extraHTTPHeaders`: those reach every host a page contacts, and a stock page also contacts Google (Analytics, Tag Manager, the logo bucket) and Cloudflare's beacon. Release smoke scopes its own headers the same way (`scoped-release-headers.mjs`). The helper that reads the secret lives at `web/e2e/helpers/cloudflare-testing-bypass.ts` and reads, in order:

- `CLOUDFLARE_TESTING_BYPASS_SECRET`
- `SHORTED_CLOUDFLARE_TESTING_BYPASS_SECRET`
- `TF_VAR_rate_limit_testing_bypass_secret`

GitHub post-deploy curl smoke also sends `User-Agent: Mozilla/5.0 Shorted-E2E/1.0` and the secret header when the repository secret is configured.

## Post-Deployment Verification

The **Post-Deploy Smoke Test** workflow is the production health check after main-branch deploys, scheduled checks, and manual verification runs. It performs two layers:

1. Fast curl checks for key pages and lightweight API endpoints through `https://shorted.com.au`, always with the trusted-test user-agent and secret header.
2. The full `web/e2e/release-smoke.spec.ts` suite against `BASE_URL=https://shorted.com.au` and `RELEASE_API_BASE_URL=https://api.shorted.com.au`.

The workflow must fail if `CLOUDFLARE_TESTING_BYPASS_SECRET` is missing. Browser-based production smoke goes through Cloudflare, so the secret is required to avoid false failures from bot challenges or rate limits while preserving managed WAF and app-level permissions.

Run it manually after infrastructure or release-process changes:

```bash
gh workflow run post-deploy-smoke.yml --ref main
```

For local production verification, use the same command shape:

```bash
cd web
set -a; source ../.env; set +a
export CLOUDFLARE_TESTING_BYPASS_SECRET="${CLOUDFLARE_TESTING_BYPASS_SECRET:-$TF_VAR_rate_limit_testing_bypass_secret}"
BASE_URL=https://shorted.com.au \
RELEASE_API_BASE_URL=https://api.shorted.com.au \
CLOUDFLARE_TESTING_BYPASS_SECRET="$CLOUDFLARE_TESTING_BYPASS_SECRET" \
node e2e/release-smoke-ci.mjs
```

If production smoke sees a Cloudflare challenge despite both headers, verify the live `shorted-app-api-security-skip` ruleset in phase `http_request_firewall_custom` is not using the disabled sentinel expression `http.host eq "__shorted-testing-bypass-disabled.invalid__"`. The Cuttlefish project secret `CLOUDFLARE_TESTING_BYPASS_SECRET` and Terraform variable `TF_VAR_rate_limit_testing_bypass_secret` must match after any rotation. Re-check this after Terraform or Cloudflare deploys, because applying Terraform without the Terraform secret variable can restore the disabled expression.

## Re-running a failed job (infrastructure failures)

CI runs on the Cuttlefish rig (`Gamma-128GB`). When the rig is saturated,
jobs can fail before they run a single step. Those are not code failures, and
the fix is to re-run them, not to change the code.

Recognise one with `cuttle run diagnose <run-id>`:

- The attempt has no step output, and the cause is an infrastructure cause
  (`infrastructure: ...`), typically `micropod: exit code unavailable`,
  `micropod: create cf-attempt-…: deadline_exceeded`, or a start response that
  was lost or refused.
- The attempt was interrupted with its outcome unknown and no step output. On
  2026-10-25 this showed as `interrupted_outcome_unknown` on the check. That
  label is not in the cuttle CLI or the Cuttlefish source, so match on the
  shape of the diagnose output, not on the exact string.
  A step that printed output, or a failure with a real non-zero exit code, is
  a code or test failure: read its log and do not re-run it blindly.

To re-run every failed job for a commit:

```bash
cuttle --project shorted gha retry <owner/repo> <sha>
# or one check only:
cuttle --project shorted gha retry <owner/repo> <sha> --check-run <check-run-id>
```

Each failed job is retried in place and its GitHub check goes back to in
progress. `cuttle run retry` retries a single run instead. Before re-running a
deploy job, check whether its earlier attempt reached `terraform-apply`. Only
re-run `terraform-apply` when that attempt produced no step output, because a
second apply over a partly applied one is not a safe default.

## GitHub Release

Use **Deploy Infrastructure** (`terraform-deploy.yml`) for production CI.
Main pushes and the existing release/manual triggers retain the `prod` environment
protection. PRs cannot promote. `plan_only=true` cannot deploy the frontend, and
production web promotion explicitly requires successful tests and secret validation.
The existing service-URL fallback after a Terraform failure remains, subject to
those test and secret gates. Manual/release runs still depend on their existing
cloud identity policy; this change grants no additional access.

The upload uses `--skip-domain` so a failed upload cannot move production aliases.
The following `vercel promote` step moves the domain to that same artifact, without
a preview browser-smoke stage. Production post-deploy smoke still runs on main,
on its existing schedule and by manual dispatch. It is a health check after release,
not a prerequisite to promotion. The local release script keeps its preview/smoke
and explicit-promotion behavior.

## Required Secrets

- `VERCEL_TOKEN`
- `CLOUDFLARE_TESTING_BYPASS_SECRET`
- `NEXT_PUBLIC_FIREBASE_API_KEY_PROD`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN_PROD`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID_PROD`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET_PROD`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID_PROD`
- `NEXT_PUBLIC_FIREBASE_APP_ID_PROD`

Production CI resolves service endpoints from Terraform outputs or its existing Cloud Run fallback. `RELEASE_SHORTS_SERVICE_ENDPOINT` and `RELEASE_MARKET_DATA_API_URL` remain optional local release overrides.

### On-demand Telesis stock smoke

Run the **Telesis production smoke** workflow on `main` to execute the saved
BHP stock API and browser checks in parallel. The receipt includes a result ID,
queue delay, execution time and total elapsed time for each check. The API
requires a nonempty point series. The browser requires the canonical stock page
to render a numeric short interest percentage. The two checks are configured
for on-demand use. Keep the broader post-deploy smoke until the Telesis gate
has passed in production and supplies the required release coverage.

The production CI token can trigger only these two saved checks. The browser
has a separate edge credential. Its verifier accepts one HTTPS GET of the BHP
stock page with an empty original query and expires on 5 March 2027 at 03:21
UTC. Rate limits and managed WAF rules still apply. The edge removes the proof
before forwarding and uses the canonical stock URL upstream. CI has no access
to the browser credential. To revoke it immediately, remove the
`browser_smoke_verifier` setting and apply the Shorted edge release. To rotate,
provision the replacement runner binding and deploy its verifier through the
same release. Keep the credential out of saved scripts, Terraform and logs.
