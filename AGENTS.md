# Shorted

## Cuttlefish-only CI

Run CI, builds, tests, scheduled checks, packaging and releases on Cuttlefish. Prefer native Cuttlefish workflows. Where GitHub Actions orchestrates jobs, require an approved Cuttlefish-managed self-hosted runner for every job, including reusable workflows, matrices, templates and generated files. Never fall back to GitHub-hosted runners, even for public repositories or free minutes. Do not raise or remove spending caps.

Verify the project, runner labels, OS, architecture, toolchain, isolation and capacity before dispatch. Keep untrusted contributions off privileged rigs and preserve signing, approval and deployment boundaries. If no eligible rig is available, leave the job blocked and report the missing capability. Verify the actual runner and commit before reporting CI success.


A reader should be able to trace a figure to the right company, trading date and source. Follow a real example from ingestion to the rendered page. Keep missing data distinct from zero. Test what an anonymous reader sees after a signed-in user has visited the same page.

## Start locally

Use [the project guide](CLAUDE.md) for architecture, database permissions and feature-specific rules. Start with `task --list`, `task setup` on a fresh checkout, `task dev:up` and `task debug:doctor`. Use Micropod for container tasks on macOS. Keep the local database isolated from ambient production settings. Task sets `GOWORK=off` to match CI.

For a production, preview, release-smoke, Worker, Vercel, analytics, API, timeout or cache regression, start with the `shorted-prod-troubleshooting` skill. Inspect the actual build, requests and logs. Production writes require explicit authorisation and `CONFIRM=prod`. Check [Terraform](terraform/README.md) and the reviewed production configuration before any infrastructure change.

## Edge behaviour

The gateway's full runbook (routes, cache TTLs, bypass rules, bindings, troubleshooting and rollback) is [the edge gateway doc](docs/operations/cloudflare-edge-gateway.md).

- [The Worker](services/edge-worker/README.md) and `PUBLIC_READ_RPCS` in `services/edge-worker/worker.js` define cacheable public JSON POST reads. Keep signed-in depth, private responses, writes, streaming, chat, registration, health and purge requests out of cache. Check `X-Shorted-Cache` and the body on both a cold and a repeated request. A cache purge is a separate authorised action.
- Cloudflare proxies the site to Vercel, which controls frontend caching. Preserve client IP forwarding and test rate limiting. Keep the trusted test exception disabled by default and require both a test marker and the secret header. Preserve managed WAF, application auth, permissions, subscriptions and backend limits. Keep secrets out of logs and tracked configuration. Protect Terraform state.
- Use Cloudflare automatic analytics injection on proxied production hosts. Avoid duplicate beacons. The manual fallback requires an exact-host token and same-origin `/cdn-cgi/rum`. Use page views as the denominator for [route cost attribution](docs/observability/cost-attribution.md).

## Feature flags & Flaggr rollouts

[The flag guide](docs/feature-flags.md) says how to add, target, debug and retire one.

- **One list, one reader**: Add every flag to `web/src/@/lib/flags/registry.ts` and read it with `isFlagOn`. Never fetch Flaggr or write out its rules again. `node scripts/flags.mjs` lists the flags; `check` fails when the list and the code disagree.
- **Safe, explicit defaults on creation**: Every new Flaggr feature flag MUST be created with an explicit type (`boolean` for on/off gates), `enabled: false`, and `defaultValue: false` (or the safest conservative legacy/off value). Never create a flag enabled globally or with an unset/null `defaultValue`.
- **A switch to take a live feature down** (`fallback: true` in the registry) is the exception: it is on until Flaggr says off, and is created as "A switch that takes a feature down" in `docs/feature-flags.md` says.
- **Target `ben.ebsworth@gmail.com` first**: Before exposing any flagged change to general traffic, add an explicit user/email override or targeting rule for `ben.ebsworth@gmail.com` while keeping `defaultValue: false`. Verify the targeted flow end-to-end (including asset/chunk parity and smoke tests) and confirm with Ben before widening traffic.
- **Gradual percentage rollouts**: After `ben.ebsworth@gmail.com` canary verification passes, ramp via percentage rollout rules (`10%` → `25%` → `50%` → `100%`) while monitoring Flaggr RUM/error telemetry and backend metrics at each stage — never jump straight from `0%` to `100%`.
- **Fast kill-switch**: Edge/server flag caches must keep stale/TTL windows short (≤30s max-stale) so disabling a flag drains traffic immediately.

## Check the change

Run `node --test services/edge-worker/*.test.mjs terraform/modules/cloudflare-edge/rate-limit-expression.test.mjs` for edge work. Run `task verify` before a commit and `task check` before a push. After a requested rollout verify the actual production revision and public and private responses separately.
