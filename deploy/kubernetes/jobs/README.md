# Scheduled jobs on Kubernetes (omega VKE, via Paprika)

Shorted's scheduled batch jobs run as Kubernetes CronJobs on the omega Vultr VKE
cluster. Paprika delivers them, and Telesis cron monitors alert on them. They
replace Cloud Scheduler → Cloud Run Jobs, one job at a time.

```
 git main ──poll 60s──▶ Paprika Application `shorted-jobs` (ns shorted-jobs)
                          │ renders deploy/kubernetes/jobs/chart
                          ▼
             21 CronJobs ─┬─ Job/pod ── DB (Supabase), APIs, GCS via keyless WIF
                          │
      cronjob-reporter ◀──┘ watches Jobs, POSTs start / complete / fail
             │                (exit code, OOMKilled / DeadlineExceeded, log tail)
             ▼
   Telesis cron monitors ── failed · missed · timed out ──▶ email alert
```

## Layout

| Path | What |
|---|---|
| `chart/values.yaml` | Every job: image, args, env, secrets, schedule, timeout, retries. Mirrors its Cloud Run job in `terraform/environments/prod/main.tf` |
| `chart/templates/cronjobs.yaml` | One Indexed CronJob per job, with Cloud Run env parity (`CLOUD_RUN_EXECUTION`, `CLOUD_RUN_TASK_ATTEMPT`, …) |
| `chart/templates/reporter.yaml` | `shorted cronjob-reporter` Deployment, RBAC, and the health Service |
| `chart/templates/identity.yaml` | Default ServiceAccount, plus one WIF ServiceAccount and credential config per Google SA |
| `chart/tests/render.sh` | Render contract, run in CI by `repo-hygiene.yml` |
| `paprika/application.yaml` | The Paprika Application, applied by hand once |
| `scripts/bootstrap.sh` | Namespace, Artifact Registry pull secret, WIF pool/provider and bindings |
| `scripts/sync-secrets.sh` | Secret Manager → `shorted-jobs-env` |
| `scripts/register-monitors.py` | Telesis service, monitors, alerts → `shorted-jobs-cron-monitors` |
| `scripts/bump-image-tag.sh` | Called by CI after each main deploy |
| `services/jobs/internal/jobs/cronreporter/` | The reporter's source |

A job may set an optional `nodeSelector` in its `chart/values.yaml` entry, which the template renders onto the pod spec. `shorted-strategies-backtest` pins itself to the `core-large` pool (8 GB nodes) because its ~2.5 GiB working set does not fit the 4 GB `core` nodes, and on 2026-11-07 a run took one of them NotReady for 17 minutes. The ownership job also uses this pool. It reads one notice at a time, reserves 1280 MiB, and has four hours per attempt. A large filing can use the PDF reader's full single-document allowance.

## What moved, what stayed

Every **scheduled** Cloud Run job has a CronJob. One Cloud Run job with several
Cloud Scheduler triggers becomes several CronJobs. `shorted-news` has five
triggers, so it has five CronJobs, and each gets its own Telesis monitor.

Two other production clocks invoke Cloud Run from GitHub Actions. The chart stages suspended equivalents for both.

| Kubernetes job | Current clock (UTC) | Existing workflow |
|---|---|---|
| `shorted-economy-freshness` | 21:23 on the 8th of the month | `economy-freshness.yml` |
| `influence-register-freshness` | 21:47 on Mondays | `register-freshness.yml` |

Before switching either, provision its dedicated read-only database Secret and register its Telesis monitor. Compare a cluster canary's per-source report and exit status with the workflow. Verify that operators receive an actionable failure with the report, including the issue notification or its agreed replacement. Remove only the workflow's scheduled trigger in the same change that enables its CronJob. The workflow keeps `workflow_dispatch` for recovery. Check for an in-flight workflow before the first cluster tick. The ownership test rejects two clocks or a missing clock.

The following invocation paths still use Cloud Run:

| Job | Started by |
|---|---|
| `shorted-news-publish` | `POST /api/admin/news/publish` (shorts API, argv override) |
| `shorted-economy-freshness` manual recovery | workflow dispatch |
| `influence-collector` register modes | workflow dispatch and operator runs |
| `shorts-data-sync` validation runs | `GET /api/admin/jobs/validate-sync` |
| `shorted-price-sync` catch-ups / re-fetches | `.github/workflows/price-sync.yml` |
| `shorted-picks` other modes | admin MCP `run_picks_job` |
| `shorted-alerts-replay` (Cloud Run, not on the cluster) | admin MCP `run_alerts_smoke_test` (argv override: `alerts -date D -user UID -canary off`, fenced by `ALERTS_REPLAY_ONLY`) |
| any job, "Run now" | `/admin` Jobs page |

The Cloud Run jobs are **not deleted** when a schedule moves. Only their Cloud
Scheduler trigger is paused, so all of the above keeps working, and rollback
is a one-line revert.

## Monitoring: who catches what

Every chart job has a Telesis cron monitor, wherever it runs:

- **Live on omega** (in `enabled`): the reporter watches the Kubernetes Job.
- **Still on Cloud Run**: the reporter lists the Cloud Run job's executions
  (`-cloudrun-config`, rendered from each job's `cloudRun` mapping) through a
  keyless read-only identity, `vke-cronjob-reporter`, which has job-level
  `roles/run.viewer` from Terraform. An execution counts only when its
  effective args (and the env a schedule overrides, such as `REPORT_TYPE`)
  match the monitor exactly. Ad hoc runs are ignored rather than paged on:
  operator re-fetches, validation runs, freshness checks.

Kubernetes check-ins that fail temporarily retry after 1, 2, 4, then 5 minutes
while the Job is retained and within its reporting age. A terminal outcome is
attempted on the next poll even if its start is backing off. The reporter's
`/healthz` exposes `kubernetes_jobs_pending_retry` for the current backlog and
`checkins_since_boot.retryable_errors` for unsuccessful reconcile attempts
across Kubernetes Jobs. A restart retries outstanding events using their
existing idempotency keys.

A terminal Kubernetes report carries the Job controller's start and finish
times when available. Success uses the Job completion time when set.
Otherwise the reporter uses the terminal condition's transition time.
A missing or inconsistent start leaves only the finish. A retry keeps the
Job's timestamps and event key. Telesis can retain a delayed outcome beside
a timeout without clearing the timeout or advancing the next scheduled run.

The admin job monitor (`/admin`, `list_async_jobs`) reads these monitors
too, so a cut-over job shows its cluster runs instead of a paused trigger and
an old Cloud Run run. It needs a read-role Telesis project token; see
`docs/mcp-admin.md`, "Jobs on the omega cluster".

A cutover moves a job's reporting from Cloud Run to Kubernetes
automatically. **Keep `args` in `values.yaml` identical to the Cloud Run
job's.** A drifted job's runs no longer match, so its monitor pages as MISSED.
That is loud, but it is a false alarm.


| Failure | Caught by |
|---|---|
| Non-zero exit, crash | reporter → `fail` (exit code + reason + log tail) |
| OOMKilled | reporter → `fail` (`container exited 137 (OOMKilled)`) |
| Per-attempt timeout (`activeDeadlineSeconds`) | reporter → `fail` (`pod DeadlineExceeded`) |
| Image pull failure, pod never scheduled | reporter → `fail` at the Job-level deadline (timeout × attempts + scheduling grace, which defaults to 5 min); Telesis **timed out** is the backstop |
| CronJob suspended by mistake, controller down, cluster down | Telesis **missed** after schedule + 30 min grace |
| Reporter dead or unable to list Jobs | Telesis **missed** on the next job, plus the `cronjob-reporter heartbeat` monitor (10 min) |
| Manual `kubectl create job --from=cronjob/x` | reported like a scheduled run |

Each monitor has one alert, "consecutive failures ≥ 1", sent to
`monitoring.telesis.alertEmail`.

**Not caught, unlike Cloud Run.** The GCP `job_log_errors` policy also fired
on any ERROR log line from a run that exited 0. Kubernetes has no such signal.
A job that logs an error but exits 0 now reports success. Make such paths exit
non-zero (the `runner.ExitCodeError` pattern, e.g. exit 10 = degraded) if they
should page. The GCP policies still cover Cloud Run executions, which are now
only the manual and API-started runs.

## First-time setup

Do these in order. Each step is idempotent and prints a plan unless
`CONFIRM=prod` is set.

```bash
export KUBECONFIG=~/projects/paprika/terraform/omega-ha.kubeconfig
export CLOUDSDK_CORE_ACCOUNT=ben@shorted.com.au

# 1. Namespace, pull secret, WIF (pool vke-omega / provider omega in rosy-clover)
deploy/kubernetes/jobs/scripts/bootstrap.sh              # read the plan
CONFIRM=prod deploy/kubernetes/jobs/scripts/bootstrap.sh

# 2. Runtime secrets (keys derived from the chart; refuses if any is missing)
CONFIRM=prod deploy/kubernetes/jobs/scripts/sync-secrets.sh

# 3. The Paprika Application (every CronJob renders suspended)
kubectl apply -f deploy/kubernetes/jobs/paprika/application.yaml
kubectl -n shorted-jobs get application shorted-jobs -w      # wait for Healthy

# 4. Telesis monitors, alerts, and check-in URLs (needs a user session)
telesis login
CONFIRM=prod deploy/kubernetes/jobs/scripts/register-monitors.py

# 5. Chart image tags follow each main deploy: terraform-deploy's
#    bump-vke-jobs-image job promotes deploy/vke-jobs after every apply.
```

Check WIF before cutting over a GCS-writing job (`financial-report-extractor`,
`asx-discovery`, `shorted-price-sync`):

```bash
kubectl -n shorted-jobs create job wif-check --from=cronjob/asx-discovery  # runs the real job
```

## Cutting a job over

Cut over one PR per job or small batch. The change is two lists that
`scripts/tests/vke-jobs-cutover.test.mjs` forces to be equal:

1. Add the CronJob name to `enabled:` in `chart/values.yaml`, and set
   `suspendAll: false` if it is the first.
2. Add the same name to `local.jobs_on_vke` in
   `terraform/environments/prod/main.tf`.
3. Merge. `terraform-deploy` pauses the Cloud Scheduler trigger, then moves
   the `deploy/vke-jobs` branch, and only then does Paprika unsuspend the
   CronJob. If the deploy fails, nothing changes on the cluster; re-run it.
4. After the first scheduled run, check the monitor is **Healthy** in Telesis.
   Then compare the run's effect with a recent Cloud Run run (row counts, the
   job's own report).

Start with something cheap and frequent, like `shorted-news-cluster` (every
2h) or `shorted-index-sync`. Leave the paid LLM jobs and the 6h
`influence-collector-monthly` until a few have run cleanly.

The two ASIC polls have independent cutover switches. Preserve the Sydney publication burst and late-file window, their 900-second attempt deadlines and their distinct `SHORTED_POLL_WINDOW` reporter values. Exercise bucket access with the `shorts-data-sync` workload identity before promoting either poll or the daily job.

The six additional housing schedules retain their local time zones and their distinct command arguments. To pause a migrated housing mode, remove it from both cutover lists and set the corresponding Terraform emergency pause in the same change. Terraform rejects a conflicting cutover. Verify that the live CronJob is suspended before the next tick. For each enqueue mode, use the collector's `-auth-check` before sending production work. It must authenticate as the intended Google identity to BrandBrain. For freshness, install `scripts/database/workloads/housing-freshness.sql` in one transaction and provision the matching namespace credential as described in [workload database access](../../../docs/operations/workload-database-access.md). Confirm a canary reads the same 500-suburb catalog and preserves any real staleness alarm. Register the corresponding Telesis check-in and confirm the reporter can see it before its first tick.

The legacy stock-price HTTP triggers remain separately controllable. Their weekday call starts two hours before the Go sweep. Their Sunday request asks for seven days but the deployed handler has no request-body parameter and checks the previous weekday. Verify provider coverage, the availability time of new ASX closes, the stored run report and intended weekend repair in the replacement. Only then set `retire_legacy_stock_price_schedules`. Both triggers remain available for rollback. Verify the enabled scheduler, latest Kubernetes Job and resulting data after each handoff.

**Rollback:** remove the name from both lists and merge. The Cloud Scheduler
trigger resumes and the CronJob suspends.

**Emergency stop, everything, now** (no merge needed; Paprika keeps it until
the parameter is removed):

```bash
kubectl -n shorted-jobs patch application shorted-jobs --type merge \
  -p '{"spec":{"parameters":{"suspendAll":"true"}}}'
```

This stops the CronJobs only. Cloud Scheduler stays paused for cut-over jobs,
so run them on Cloud Run from `/admin` until one of the two is resumed.

## VKE-native jobs (no Cloud Run twin)

A job that has never run on Cloud Run has no Cloud Run job, no Cloud Scheduler
trigger and no entry in `local.jobs_on_vke`. `shorted-alerts` is the first. To
add one:

1. Add the CronJob under `jobs:` in `chart/values.yaml` with **no** `cloudRun:`
   key.
2. Add its name to the top-level `vkeNative:` list, and to `enabled:` to make it
   live.
3. `chart/tests/render.sh` reads `vkeNative`. It skips the Terraform schedule
   grep for these names and checks that each one renders a CronJob with no
   `cloudRun`. `scripts/tests/vke-jobs-cutover.test.mjs` exempts them from the
   pause-wiring checks and asserts that they have no Cloud Scheduler pause, no
   quoted name in `main.tf` and no `cloudRun` block.
4. Register its Telesis monitor with `scripts/register-monitors.py`, as for any
   CronJob.

Not done yet: `/admin` (`list_async_jobs`) cannot see these jobs, because
`cluster.go` maps only paused Cloud Scheduler triggers to monitors. Until it can,
read their state with `kubectl -n shorted-jobs get cronjob` and the Telesis
monitor.

### Adding secretEnv keys to a VKE-native job (before merge)

`sync-secrets.sh` derives the keys from the rendered chart, and it writes
`shorted-jobs-env` only when it is run. A job whose `secretEnv` names a key the
Secret does not hold fails with `CreateContainerConfigError`, and the next hourly
run fails with it too. So when the PR adds a `secretEnv` key, run the sync from the
PR branch **before** merge:

```bash
export KUBECONFIG=~/projects/paprika/terraform/omega-ha.kubeconfig
deploy/kubernetes/jobs/scripts/sync-secrets.sh               # plan: the new keys listed, none MISSING
CONFIRM=prod deploy/kubernetes/jobs/scripts/sync-secrets.sh  # writes the Secret (other jobs unaffected)
```

The same goes for a rotated secret. Re-run the sync after rotating a value in
Secret Manager, or the job keeps the copy it was given. The alerts runbook
(`docs/alerts-runbook.md`) has the full sequence for `shorted-alerts`.

## Operating

```bash
kubectl -n shorted-jobs get cronjobs                           # schedule, suspend, last run
kubectl -n shorted-jobs get jobs -L shorted.com.au/cronjob     # runs + reporter annotations
kubectl -n shorted-jobs logs job/<job-name>                    # a run's logs
kubectl -n shorted-jobs create job <name>-manual-$(date +%s) --from=cronjob/<name>   # run now
kubectl -n shorted-jobs logs deploy/cronjob-reporter           # what was reported
```

- **Logs** stay in the cluster for the last 3 successful and 5 failed runs per
  CronJob. There is no Cloud Logging for scheduled runs any more. A failure's
  last 60 lines, redacted, travel with its Telesis alert. The Go jobs still
  export OTel to Grafana Cloud.
- **Rotating a secret:** update Secret Manager, then re-run `sync-secrets.sh`.
  The next run reads it at pod start.
- **Cluster signing-key rotation** breaks WIF (`invalid_grant`), because the
  provider holds an uploaded JWKS. Fix with
  `ONLY=wif CONFIRM=prod scripts/bootstrap.sh`.
- **A Job annotated `shorted.com.au/checkin-end: rejected-404`** means Telesis
  no longer knows that check-in URL (monitor deleted or token rotated). Re-run
  `register-monitors.py`, which mints a new URL for any monitor missing from the
  Secret.

## Landmines

- **Two sources of truth while both exist.** Until a job's Cloud Run
  definition is retired, a change to its args, env, timeout or schedule must be
  made in `values.yaml` **and** Terraform. `render.sh` catches schedule drift
  only. `main` moved the financial-report extractor to daily, 120 filings and 4
  workers while this chart was being written, which is how this was found.
- **Cloud Run env is emulated, not inherited.** `CLOUD_RUN_EXECUTION` is the
  Job name, which is short-data-sync's resume key and price-sync's report key.
  `CLOUD_RUN_TASK_ATTEMPT` is the Indexed Job's
  `batch.kubernetes.io/job-index-failure-count` (0, 1, 2…, verified on 1.36),
  and picks and price-sync shrink a retry's budget on it. That is why the Jobs
  are `completionMode: Indexed` with `backoffLimitPerIndex`. Do not "simplify"
  them to a plain `backoffLimit`: the attempt number would silently become
  empty.
- **Admin surfaces read Cloud Run.** The `/admin` Jobs page, `price-sync.yml
  report_only=latest` and `shorts-data-repair.yml` list Cloud Run executions.
  They will not see a CronJob run. Telesis run history is the record for
  scheduled runs.
- **Telesis project tokens (`upk_…`) cannot register monitors.** The cron RPCs
  check a user's org role, and a project token is a synthetic user with none.
  Use `telesis login`.
- **`prune: true`.** Deleting a job from `values.yaml` deletes its CronJob.
  That is intended. Remove it from `enabled`/`jobs_on_vke` in the same PR, and
  resume or delete its Cloud Scheduler trigger deliberately.
- **No automatic rollback.** The Application self-heals drift but does not
  roll back on a failed health check. The first rollout proved why: its
  pinned image predated `cronjob-reporter`, and every newer release was
  applied and reverted to that broken snapshot in the same second until the
  retry budget ran out. Fix a bad chart forward with a commit. If Paprika has
  parked the app (`ReleaseRetriesExhausted`), run
  `kubectl -n shorted-jobs annotate applications.pipelines.paprika.io shorted-jobs paprika.io/manual-sync=$(date +%s) --overwrite`.
- **Paprika tracks `deploy/vke-jobs`, not `main`.** CI force-pushes it
  after each successful Terraform apply: the applied commit plus one commit
  setting that deploy's image tags. Image tags in `values.yaml` on main are
  therefore stale by design. Never push to that branch by hand except to
  recover; a hand push that runs ahead of Terraform re-creates the double-run
  window this design closes.
- **Image tags are immutable `main-<sha8>`.** `bump-vke-jobs-image` moves them
  after every successful apply on main. If `deploy/vke-jobs` falls behind the
  last deployed commit, that job did not run: check it before anything else.

## Scheduled jobs on Kubernetes: the full notes

Moved here from `CLAUDE.md` on 2026-11-07 (it keeps the short form).

Scheduled batch jobs are moving from Cloud Scheduler → Cloud Run Jobs to
Kubernetes CronJobs on the omega VKE cluster: **`deploy/kubernetes/jobs/`**
(chart + Paprika Application + scripts; runbook in its `README.md`). Paprika
polls main and renders the chart into namespace `shorted-jobs`. The
`shorted cronjob-reporter` Deployment (`services/jobs/internal/jobs/cronreporter/`)
turns every Job's lifecycle into Telesis cron-monitor check-ins, and Telesis
alerts on failed, missed and timed-out runs. That replaces the GCP
`job-monitoring` policies for scheduled runs.
The job-monitoring email channel also notifies the shorts API uptime alerts
(`terraform/modules/shorts-api/uptime.tf`), so keep `ALERT_RECIPIENT_EMAIL` set;
empty, the channel is destroyed and those alerts notify no one.

- **Cutover is two lists that must match**: `enabled:` in
  `deploy/kubernetes/jobs/chart/values.yaml` (unsuspends the CronJob) and
  `local.jobs_on_vke` in `terraform/environments/prod/main.tf` (pauses the
  Cloud Scheduler trigger). One without the other runs a job twice or not at
  all. `scripts/tests/vke-jobs-cutover.test.mjs` enforces it. Ships with both
  empty and `suspendAll: true`: nothing runs until a job is cut over.
- **Cloud Run jobs are NOT deleted.** Admin Run now, validation runs, news
  publish, the freshness/price-sync workflows and rollback all still use them.
  Until a job's Cloud Run definition is retired, **change its
  args/env/timeout in BOTH `values.yaml` and Terraform**. `chart/tests/render.sh`
  only pins schedules.
- **Cloud Run env is emulated.** `CLOUD_RUN_EXECUTION` = the Job name
  (short-data-sync resume key, price-sync report key). `CLOUD_RUN_TASK_ATTEMPT` =
  the Indexed Job's per-index failure count, so the Jobs must stay
  `completionMode: Indexed` + `backoffLimitPerIndex`.
- **Paprika tracks the `deploy/vke-jobs` branch, not main.** The deploy's `bump-vke-jobs-image` job moves it only after Terraform applies, so a cutover's CronJob can never go live before its Cloud Scheduler trigger is paused. When the Application tracked main, a failed image push on 2026-09-30 left six jobs live on both schedulers for about an hour.
- **Jobs still on Cloud Run are tracked too.** `cronjob-reporter` lists their executions through a keyless `vke-cronjob-reporter` identity (job-level `run.viewer`, `local.vke_reporter_watched_jobs`) and reports each run to the same Telesis monitor. An execution matches its monitor only by exact args and env, so keep chart `args` equal to the Cloud Run job's.
- **An ERROR log with exit 0 no longer pages** (the GCP log-metric policy did).
  Exit non-zero (`runner.ExitCodeError`) if a path should alert.
- Telesis **project tokens cannot register cron monitors** (user-role check).
  `register-monitors.py` needs `telesis login`. A read-role project token CAN
  read them (skunkworq/uptime project-token read access), which is how the
  admin job monitor shows cut-over jobs: a PAUSED Cloud Scheduler trigger whose
  name is a monitor's name (or its name plus `-schedule`) becomes state
  `CLUSTER` and takes its runs from Telesis (`jobmonitor/cluster.go`). Without
  `TELESIS_API_TOKEN` those jobs read as paused and overdue. Keep CronJob names
  matching their old trigger names, or the overlay cannot find them.
- **Key metrics are a scheduled job here.** `shorted-key-metrics` (VKE-native, daily
  19:40 UTC) refreshes `"company-metadata".key_metrics` from Yahoo quoteSummary; its
  contract, breakers and dry-run default are in `services/jobs/README.md` "key-metrics".
  The shorts API's `SyncKeyMetrics` RPC is retired (FailedPrecondition, no writes).

