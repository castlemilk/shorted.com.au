#!/usr/bin/env bash
# Render contract for the shorted-jobs chart. Needs helm + yq (mikefarah v4).
#
#   deploy/kubernetes/jobs/chart/tests/render.sh
#
# Guards the properties that would page someone (or silently not) if they
# drifted: nothing runs until explicitly enabled, every schedule still matches
# the Cloud Scheduler trigger it replaced, per-workload secret isolation, keyless
# GCP auth only where a job writes to GCS, and immutable image tags.
set -euo pipefail

chart="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo_root="$(cd "${chart}/../../../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "${tmp}"' EXIT

fails=0
fail() { echo "FAIL: $*" >&2; fails=$((fails + 1)); }
pass() { echo "ok   $*"; }

render() { helm template shorted-jobs "${chart}" --namespace shorted-jobs "$@"; }

helm lint "${chart}" >/dev/null && pass "helm lint"
render >"${tmp}/default.yaml"

cronjobs() { yq -N 'select(.kind == "CronJob") | .metadata.name' "$1" | sort; }
field() { # field <file> <cronjob> <yq expr on the CronJob>
  yq -N "select(.kind == \"CronJob\" and .metadata.name == \"$2\") | $3" "$1"
}
secret_key() { # secret_key <file> <cronjob> <ENV>
  field "$1" "$2" ".spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == \"$3\") | .valueFrom.secretKeyRef.key"
}

# --- 1. The schedule table: CronJob -> the Cloud Scheduler cron it replaces. --
# Each cron string must ALSO still appear in the Terraform that defines the
# Cloud Run trigger, so a schedule changed on one side only fails here.
declare -A want_schedule=(
  [shorts-data-sync]="0 10 * * *"
  [shorts-data-sync-poll]="32,37,47 11 * * 1-5"
  [shorts-data-sync-poll-late]="15 12-15 * * 1-5"
  [house-price-collector-council-regional-backup]="15 13 * * *"
  [house-price-collector-enqueue-delta]="0 10 * * *"
  [house-price-collector-enqueue-full]="0 8 1,15 * *"
  [house-price-collector-crawl-finalize]="*/30 * * * *"
  [house-price-collector-freshness]="0 18 * * *"
  [house-price-collector-property-resolve]="20 21 * * *"
  [house-price-collector-monthly]="0 16 5 * *"
  [house-price-collector-drop-index]="0 18 * * *"
  [shorted-economy-freshness]="23 21 8 * *"
  [influence-register-freshness]="47 21 * * 1"
  [influence-collector-monthly]="0 18 5 * *"
  [shorted-announcements]="0 11 * * *"
  [shorted-index-sync]="30 11 * * *"
  [shorted-price-sync]="0 10 * * 1-5"
  [shorted-picks]="30 13 * * 1-5"
  [shorted-picks-fundamentals]="0 15 * * *"
  [shorted-ownership]="45 12 * * *"
  [shorted-economy]="0 17 5 * *"
  [shorted-weekly-report]="0 11 * * 5"
  [shorted-weekly-report-monthly]="0 1 1 * *"
  [shorted-news]="0 */4 * * *"
  [shorted-news-backfill-images]="0 3 * * *"
  [shorted-news-resolve-googlenews]="0 4 * * 1"
  [shorted-news-cluster]="30 */2 * * *"
  [shorted-news-digest]="0 1 * * 5"
  [shorted-signals]="0 13 * * 1"
  [director-trade-extractor]="30 12 * * *"
  [financial-report-extractor]="0 14 * * *"
  [asx-discovery]="0 12 * * 0"
  [shorted-alerts]="55 * * * 1-5"
  [shorted-key-metrics]="40 19 * * *"
  [shorted-strategies-daily]="0,20,40 13-16 * * 1-5"
  [shorted-strategies-backtest]="20 * * * *"
  [influence-register-appointments]="0 22 * * 1"
  [influence-register-discover]="30 19 * * 1"
  [influence-grantconnect-grants]="0 19 * * 0"
)

got_names="$(cronjobs "${tmp}/default.yaml")"
want_names="$(printf '%s\n' "${!want_schedule[@]}" | sort)"
if [[ "${got_names}" == "${want_names}" ]]; then
  pass "exactly the ${#want_schedule[@]} expected CronJobs render"
else
  fail "CronJob set drifted:"$'\n'"$(diff <(echo "${want_names}") <(echo "${got_names}") || true)"
fi

tf_sources="$(cat "${repo_root}"/terraform/environments/prod/main.tf "${repo_root}"/terraform/modules/*/main.tf "${repo_root}"/terraform/modules/*/variables.tf)"
# VKE-native jobs have no Cloud Scheduler trigger, so there is nothing in Terraform to match.
native="$(yq -N '.vkeNative[]' "${chart}/values.yaml")"
for name in "${!want_schedule[@]}"; do
  want="${want_schedule[${name}]}"
  got="$(field "${tmp}/default.yaml" "${name}" '.spec.schedule')"
  [[ "${got}" == "${want}" ]] || fail "${name}: schedule '${got}' != '${want}'"
  # Workflow-triggered clocks have their own ownership and cadence contract.
  if [[ "${name}" != influence-register-freshness && "${name}" != shorted-economy-freshness ]] && ! grep -qxF "${name}" <<<"${native}"; then
    grep -qF "\"${want}\"" <<<"${tf_sources}" || fail "${name}: '${want}' no longer appears in Terraform — was the Cloud Scheduler trigger changed without the CronJob?"
  fi
  zone=Etc/UTC
  case "${name}" in
    house-price-collector-council-regional-backup) zone=Australia/Melbourne ;;
    shorts-data-sync-poll*|house-price-collector-enqueue-*|house-price-collector-freshness|house-price-collector-property-resolve|house-price-collector-crawl-finalize) zone=Australia/Sydney ;;
  esac
  [[ "$(field "${tmp}/default.yaml" "${name}" '.spec.timeZone')" == "${zone}" ]] || fail "${name}: expected ${zone}"
done
pass "schedules match the Cloud Scheduler triggers and time zones"

# A matching clock alone can still launch the wrong mode. Compare commands
# and the environment the reporter uses to distinguish the two ASIC windows.
for window in publish late; do
  name=shorts-data-sync-poll
  [[ "${window}" == late ]] && name=shorts-data-sync-poll-late
  [[ "$(field "${tmp}/default.yaml" "${name}" '.spec.jobTemplate.spec.template.spec.containers[0].args | join(" ")')" == "short-data-sync -poll" ]] || fail "${name}: poll arguments"
  [[ "$(field "${tmp}/default.yaml" "${name}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "SHORTED_POLL_WINDOW") | .value')" == "${window}" ]] || fail "${name}: poll monitor identity"
done
for kind in delta full; do
  job="house-price-collector-enqueue-${kind}"
  [[ "$(field "${tmp}/default.yaml" "${job}" '.spec.jobTemplate.spec.template.spec.containers[0].args | join(" ")')" == "-mode server-enqueue -selection ${kind}" ]] || fail "${job}: dispatch arguments"
done
job=house-price-collector-property-resolve
[[ "$(field "${tmp}/default.yaml" "${job}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "CRAWL_PROPERTY_RESOLVE_MAX") | .value')" == "700" ]] || fail "${job}: address lookup cap"
[[ "$(field "${tmp}/default.yaml" "${job}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "CRAWL_DRY_RUN") | .value')" == "false" ]] || fail "${job}: write mode"

# --- 1b. VKE-native jobs: a CronJob with no Cloud Run twin. ----------------
# Nothing else in this file reads them as twins, so pin what they must be here.
while IFS= read -r name; do
  [[ -n "${name}" ]] || continue
  [[ -n "$(field "${tmp}/default.yaml" "${name}" '.metadata.name')" ]] || fail "${name}: vkeNative job did not render a CronJob"
  [[ "$(yq ".jobs.\"${name}\".cloudRun" "${chart}/values.yaml")" == "null" ]] || fail "${name}: a vkeNative job must not have a cloudRun twin"
done <<<"${native}"
pass "every vkeNative job renders a CronJob with no Cloud Run twin"

# shorted-alerts: the evaluator's contract. A dry run by default is set in the
# chart only as ALERTS_DRY_RUN=false, so a regression here would start live sends
# or leave the job unable to find its secrets.
alerts=shorted-alerts
[[ "$(field "${tmp}/default.yaml" "${alerts}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "ALERTS_DRY_RUN") | .value')" == "false" ]] \
  || fail "shorted-alerts: ALERTS_DRY_RUN must be \"false\" in the chart"
[[ "$(secret_key "${tmp}/default.yaml" "${alerts}" RESEND_API_KEY)" == "RESEND_API_KEY" ]] || fail "shorted-alerts: RESEND_API_KEY key"
[[ "$(secret_key "${tmp}/default.yaml" "${alerts}" INTERNAL_SERVICE_SECRET)" == "INTERNAL_SERVICE_SECRET" ]] || fail "shorted-alerts: INTERNAL_SERVICE_SECRET key"
[[ "$(secret_key "${tmp}/default.yaml" "${alerts}" UNSUBSCRIBE_SECRET)" == "UNSUBSCRIBE_SECRET" ]] || fail "shorted-alerts: UNSUBSCRIBE_SECRET key"
[[ "$(field "${tmp}/default.yaml" "${alerts}" '.spec.jobTemplate.spec.backoffLimitPerIndex')" == "0" ]] || fail "shorted-alerts: backoffLimitPerIndex must be 0"
[[ "$(field "${tmp}/default.yaml" "${alerts}" '.spec.jobTemplate.spec.template.spec.activeDeadlineSeconds')" == "900" ]] || fail "shorted-alerts: per-attempt activeDeadlineSeconds must be 900"
shorts_url="$(field "${tmp}/default.yaml" "${alerts}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "SHORTS_API_URL") | .value')"
[[ "${shorts_url}" == "http://shorts-api.shorted-jobs.svc.cluster.local:9091" || "${shorts_url}" == *.run.app ]] || fail "shorted-alerts: SHORTS_API_URL must be the in-cluster shorts-api service or Cloud Run origin, not the edge"
[[ -z "$(field "${tmp}/default.yaml" "${alerts}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "GOOGLE_APPLICATION_CREDENTIALS") | .name')" ]] \
  || fail "shorted-alerts: writes no GCS, so it must have no GOOGLE_APPLICATION_CREDENTIALS"
pass "shorted-alerts: live, Resend and entitlement secrets isolated, origin URL, no WIF"

# shorted-key-metrics: writes only when KEY_METRICS_DRY_RUN is "false" (the job defaults to a dry run), one
# attempt (a retry reruns the same refusals; the next daily run is the retry), a 3000-second deadline above the
# 40-minute budget, VKE-native, no GCS identity.
km=shorted-key-metrics
[[ "$(field "${tmp}/default.yaml" "${km}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "KEY_METRICS_DRY_RUN") | .value')" == "false" ]] \
  || fail "shorted-key-metrics: KEY_METRICS_DRY_RUN must be \"false\" in the chart"
[[ "$(field "${tmp}/default.yaml" "${km}" '.spec.jobTemplate.spec.backoffLimitPerIndex')" == "0" ]] || fail "shorted-key-metrics: backoffLimitPerIndex must be 0"
[[ "$(field "${tmp}/default.yaml" "${km}" '.spec.jobTemplate.spec.template.spec.activeDeadlineSeconds')" == "3000" ]] || fail "shorted-key-metrics: per-attempt activeDeadlineSeconds must be 3000"
[[ -z "$(field "${tmp}/default.yaml" "${km}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "GOOGLE_APPLICATION_CREDENTIALS") | .name')" ]] \
  || fail "shorted-key-metrics: writes no GCS, so it must have no GOOGLE_APPLICATION_CREDENTIALS"
pass "shorted-key-metrics: writes only on KEY_METRICS_DRY_RUN=false, one attempt, 3000s deadline, no WIF"

# shorted-strategies-daily: writes only when STRATEGIES_DRY_RUN is "false" (the job itself defaults to a dry run),
# is VKE-native, has no GCS identity, and its per-attempt deadline is one hour.
strat=shorted-strategies-daily
[[ "$(field "${tmp}/default.yaml" "${strat}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "STRATEGIES_DRY_RUN") | .value')" == "false" ]] \
  || fail "shorted-strategies-daily: STRATEGIES_DRY_RUN must be \"false\" in the chart"
[[ "$(field "${tmp}/default.yaml" "${strat}" '.spec.jobTemplate.spec.backoffLimitPerIndex')" == "0" ]] || fail "shorted-strategies-daily: backoffLimitPerIndex must be 0"
[[ "$(field "${tmp}/default.yaml" "${strat}" '.spec.jobTemplate.spec.template.spec.activeDeadlineSeconds')" == "3600" ]] || fail "shorted-strategies-daily: per-attempt activeDeadlineSeconds must be 3600"
[[ -z "$(field "${tmp}/default.yaml" "${strat}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "GOOGLE_APPLICATION_CREDENTIALS") | .name')" ]] \
  || fail "shorted-strategies-daily: writes no GCS, so it must have no GOOGLE_APPLICATION_CREDENTIALS"
pass "shorted-strategies-daily: writes only on STRATEGIES_DRY_RUN=false, one attempt, no WIF"

# shorted-strategies-backtest: writes only when STRATEGIES_DRY_RUN is "false" (the job itself defaults to a
# dry run), one attempt, a 5400-second deadline, a 896Mi request and a 3Gi limit (the whole history of a
# batch is held in memory), VKE-native, no GCS identity.
bt=shorted-strategies-backtest
[[ "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.activeDeadlineSeconds')" == "9300" ]] || fail "backtest needs 65 minutes to schedule before its 90-minute execution budget"
[[ "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "STRATEGIES_DRY_RUN") | .value')" == "false" ]] \
  || fail "shorted-strategies-backtest: STRATEGIES_DRY_RUN must be \"false\" in the chart"
[[ "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.backoffLimitPerIndex')" == "0" ]] || fail "shorted-strategies-backtest: backoffLimitPerIndex must be 0"
[[ "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.template.spec.activeDeadlineSeconds')" == "5400" ]] || fail "shorted-strategies-backtest: per-attempt activeDeadlineSeconds must be 5400"
[[ "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.template.spec.containers[0].resources.requests.memory')" == "896Mi" ]] || fail "shorted-strategies-backtest: memory request must be 896Mi"
[[ "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.template.spec.containers[0].resources.limits.memory')" == "3Gi" ]] || fail "shorted-strategies-backtest: memory limit must be 3Gi"
[[ -z "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "GOOGLE_APPLICATION_CREDENTIALS") | .name')" ]] \
  || fail "shorted-strategies-backtest: writes no GCS, so it must have no GOOGLE_APPLICATION_CREDENTIALS"
[[ "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "GOMEMLIMIT") | .value')" == "700MiB" ]] \
  || fail "shorted-strategies-backtest: GOMEMLIMIT must be 700MiB"
[[ "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.template.spec.containers[0].resources.limits.cpu')" == "650m" ]] \
  || fail "shorted-strategies-backtest: CPU limit must be 650m"
[[ "$(field "${tmp}/default.yaml" "${bt}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "GOMAXPROCS") | .value')" == "1" ]] \
  || fail "shorted-strategies-backtest: Go parallelism must be one"
pass "shorted-strategies-backtest: writes only on STRATEGIES_DRY_RUN=false, one attempt, 896Mi/3Gi, GOMEMLIMIT 700MiB, no WIF"

owner=shorted-ownership
[[ "$(field "${tmp}/default.yaml" "$owner" '.spec.concurrencyPolicy')" == "Forbid" ]] || fail "ownership runs must not overlap"
[[ "$(field "${tmp}/default.yaml" "$owner" '.spec.jobTemplate.spec.template.spec.containers[0].args | join(" ")')" == "ownership -mode all -limit 3000 -workers 1" ]] || fail "ownership must read notices sequentially"
[[ "$(field "${tmp}/default.yaml" "$owner" '.spec.jobTemplate.spec.template.spec.activeDeadlineSeconds')" == "14400" ]] || fail "ownership needs four hours per attempt"
[[ "$(field "${tmp}/default.yaml" "$owner" '.spec.jobTemplate.spec.template.spec.nodeSelector."vke.vultr.com/node-pool"')" == "core-large" ]] || fail "ownership needs an 8 GB worker"
[[ "$(field "${tmp}/default.yaml" "$owner" '.spec.jobTemplate.spec.template.spec.containers[0].resources.requests.cpu')" == "150m" ]] || fail "ownership must reserve 150m CPU"
[[ "$(field "${tmp}/default.yaml" "$owner" '.spec.jobTemplate.spec.template.spec.containers[0].resources.limits.cpu')" == "650m" ]] || fail "ownership must be capped at 650m CPU"
[[ "$(field "${tmp}/default.yaml" "$owner" '.spec.jobTemplate.spec.template.spec.containers[0].resources.requests.memory')" == "896Mi" ]] || fail "ownership must reserve 896Mi"
[[ "$(field "${tmp}/default.yaml" "$owner" '.spec.jobTemplate.spec.template.spec.containers[0].resources.limits.memory')" == "2304Mi" ]] || fail "ownership must allow a large PDF child and the parent"
pass "ownership: one notice at a time during a four-hour attempt on core-large"

# --- 2. Nothing runs by default; enabling is per job and needs suspendAll=false.
# Exactly the jobs in `enabled` run (none while suspendAll is true).
want_live="$(yq -N 'select(.suspendAll != true) | .enabled[]' "${chart}/values.yaml" | sort | tr '\n' ' ')"
got_live="$(yq -N 'select(.kind == "CronJob" and .spec.suspend != true) | .metadata.name' "${tmp}/default.yaml" | sort | tr '\n' ' ')"
if [[ "${got_live}" == "${want_live}" ]]; then
  pass "exactly the enabled CronJobs run (${got_live:-none})"
else
  fail "live CronJobs '${got_live}' != enabled '${want_live}'"
fi

render --set suspendAll=false --set 'enabled[0]=shorts-data-sync' >"${tmp}/one.yaml"
live="$(yq -N 'select(.kind == "CronJob" and .spec.suspend == false) | .metadata.name' "${tmp}/one.yaml")"
[[ "${live}" == "shorts-data-sync" ]] && pass "enabled[] unsuspends only the listed job" || fail "enabled[] live set = '${live}'"

render --set suspendAll=true --set 'enabled[0]=shorts-data-sync' >"${tmp}/guarded.yaml"
[[ -z "$(yq -N 'select(.kind == "CronJob" and .spec.suspend == false) | .metadata.name' "${tmp}/guarded.yaml")" ]] \
  && pass "suspendAll=true overrides enabled[]" || fail "suspendAll=true did not hold"

# --- 3. Database credentials, CA mounts and per-workload Gemini isolation. ---
yq -N -o=json -I=0 'select(.kind == "CronJob")' "${tmp}/default.yaml" > "${tmp}/cronjobs.jsonl"
yq -N '.scopedDatabaseJobs[]' "${chart}/values.yaml" > "${tmp}/scoped-jobs"
python3 - "${tmp}/cronjobs.jsonl" "${tmp}/scoped-jobs" <<'PYTHON'
import json, pathlib, sys
expected = set(pathlib.Path(sys.argv[2]).read_text().splitlines())
seen = set()
for line in pathlib.Path(sys.argv[1]).read_text().splitlines():
    job = json.loads(line)
    name = job["metadata"]["name"]
    pod = job["spec"]["jobTemplate"]["spec"]["template"]["spec"]
    container = pod["containers"][0]
    creds = [e for e in container["env"] if "secretKeyRef" in e.get("valueFrom", {})]
    for env in creds:
        ref = env["valueFrom"]["secretKeyRef"]
        dedicated = env["name"] == "DATABASE_URL" and name in expected
        assert ref["name"] == (name + "-database" if dedicated else "shorted-jobs-env"), (name, env["name"])
        if dedicated:
            assert ref["key"] == "DATABASE_URL"
            seen.add(name)
    mounts = [v for v in container.get("volumeMounts", []) if v["name"] == "postgres-ca"]
    if name in expected:
        assert len([e for e in container["env"] if e["name"] == "DATABASE_URL"]) == 1
        assert len(mounts) == 1 and mounts[0]["readOnly"] and mounts[0]["mountPath"] == "/var/run/shorted-postgres"
        vol = next(v["secret"] for v in pod["volumes"] if v["name"] == "postgres-ca")
        assert vol["secretName"] == name + "-database" and vol["items"] == [{"key":"ca.crt", "path":"ca.crt"}]
        assert {e["name"]: e.get("value") for e in container["env"]}.get("PGSSLMODE") == "verify-full"
    else:
        assert not mounts
assert seen == expected, (seen, expected)
PYTHON
pass "each scoped job receives its own database login and CA"

for job in shorted-news shorted-news-backfill-images shorted-news-resolve-googlenews shorted-news-cluster shorted-news-digest; do
  [[ "$(secret_key "${tmp}/default.yaml" "${job}" GEMINI_API_KEY)" == "GEMINI_API_KEY_NEWS" ]] || fail "${job}: GEMINI_API_KEY must come from GEMINI_API_KEY_NEWS"
done
for job in director-trade-extractor financial-report-extractor; do
  [[ "$(secret_key "${tmp}/default.yaml" "${job}" GEMINI_API_KEY)" == "GEMINI_API_KEY_REPORT_EXTRACTOR" ]] || fail "${job}: GEMINI_API_KEY must come from GEMINI_API_KEY_REPORT_EXTRACTOR"
done
[[ "$(secret_key "${tmp}/default.yaml" financial-report-extractor LANGEXTRACT_API_KEY)" == "GEMINI_API_KEY_REPORT_EXTRACTOR" ]] || fail "financial-report-extractor: LANGEXTRACT_API_KEY key"
for job in shorted-weekly-report shorted-weekly-report-monthly; do
  [[ "$(secret_key "${tmp}/default.yaml" "${job}" GEMINI_API_KEY)" == "GEMINI_API_KEY" ]] || fail "${job}: GEMINI_API_KEY key"
done
[[ "$(secret_key "${tmp}/default.yaml" financial-report-extractor OPENROUTER_API_KEY)" == "OPENROUTER_API_KEY" ]] \
  && [[ "$(field "${tmp}/default.yaml" financial-report-extractor '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "EXTRACTOR_BACKEND") | .value')" == "openrouter" ]] \
  || fail "financial-report-extractor must run the openrouter backend with its key"
pass "Gemini keys stay isolated per workload; the financial extractor runs on OpenRouter"

# --- 4. Keyless GCP auth only where a job writes to GCS. ----------------------
wif_jobs="$(yq -N 'select(.kind == "CronJob") | select(.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "GOOGLE_APPLICATION_CREDENTIALS")) | .metadata.name' "${tmp}/default.yaml" | sort | tr '\n' ' ')"
[[ "${wif_jobs}" == "asx-discovery financial-report-extractor house-price-collector-enqueue-delta house-price-collector-enqueue-full shorted-price-sync shorts-data-sync shorts-data-sync-poll shorts-data-sync-poll-late " ]] && pass "WIF only on jobs accessing GCS or authenticating dispatch" || fail "WIF job set = '${wif_jobs}'"
grep -q '//iam.googleapis.com/projects/334313144667/locations/global/workloadIdentityPools/vke-omega/providers/omega' "${tmp}/default.yaml" \
  && pass "WIF audience targets rosy-clover's vke-omega/omega provider" || fail "WIF audience missing"
grep -Eq 'google-application-credentials\.json|gcpCredentials|private_key' "${tmp}/default.yaml" && fail "JSON-key credential wiring rendered" || pass "no JSON-key credentials"

# --- 5. Images, resume key, per-attempt deadlines, monitoring labels. --------
yq -N 'select(.kind == "CronJob" or .kind == "Deployment") | .. | select(has("image")) | .image' "${tmp}/default.yaml" | grep -Eq ':latest$|:$' \
  && fail "a mutable or empty image tag rendered" || pass "images pinned to immutable tags"
missing_exec="$(yq -N 'select(.kind == "CronJob") | select([.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "CLOUD_RUN_EXECUTION")] | length == 0) | .metadata.name' "${tmp}/default.yaml")"
[[ -z "${missing_exec}" ]] && pass "CLOUD_RUN_EXECUTION (resume key) injected everywhere" || fail "missing CLOUD_RUN_EXECUTION: ${missing_exec}"
attempt_src="$(field "${tmp}/default.yaml" shorted-picks '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "CLOUD_RUN_TASK_ATTEMPT") | .valueFrom.fieldRef.fieldPath')"
[[ "${attempt_src}" == "metadata.annotations['batch.kubernetes.io/job-index-failure-count']" ]] \
  && [[ "$(field "${tmp}/default.yaml" shorted-picks '.spec.jobTemplate.spec.completionMode')" == "Indexed" ]] \
  && pass "CLOUD_RUN_TASK_ATTEMPT comes from the Indexed Job's per-index failure count" || fail "CLOUD_RUN_TASK_ATTEMPT wiring"
[[ "$(field "${tmp}/default.yaml" house-price-collector-drop-index '.spec.jobTemplate.spec.template.spec.activeDeadlineSeconds')" == "14400" ]] \
  && pass "drop-index keeps its 4h per-attempt timeout" || fail "drop-index timeout"
[[ "$(field "${tmp}/default.yaml" director-trade-extractor '.spec.jobTemplate.spec.backoffLimitPerIndex')" == "0" ]] \
  && pass "extractors keep max_retries=0" || fail "director-trade-extractor backoffLimit"
unlabelled="$(yq -N 'select(.kind == "CronJob") | select(.spec.jobTemplate.metadata.labels["shorted.com.au/cron-monitor"] != "true") | .metadata.name' "${tmp}/default.yaml")"
[[ -z "${unlabelled}" ]] && pass "every CronJob is opted into the reporter" || fail "not monitored: ${unlabelled}"
[[ "$(yq -N 'select(.kind == "Deployment" and .metadata.name == "cronjob-reporter") | .spec.template.spec.containers[0].args[0]' "${tmp}/default.yaml")" == "cronjob-reporter" ]] \
  && pass "reporter Deployment renders" || fail "reporter Deployment missing"

# --- 5b. The picker's shadow parity: on in both CronJobs and in Terraform. --
# Both picks CronJobs run one Cloud Run job, so they must carry the same env
# (CLAUDE.md: change args/env in BOTH). The switch only has meaning in
# -mode refresh; the job itself gates on that.
for picks_job in shorted-picks shorted-picks-fundamentals; do
  [[ "$(field "${tmp}/default.yaml" "${picks_job}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "STRATEGY_PARITY_SHADOW") | .value')" == "on" ]] \
    && pass "${picks_job} runs the parity shadow" || fail "${picks_job}: STRATEGY_PARITY_SHADOW is not on"
done
# Only inside module "shorted_job_picks": the same line in another module would
# pass a check that names the picks job.
awk '/^module "shorted_job_picks" \{/{f=1} f{print} f && /^\}/{exit}' "${repo_root}/terraform/environments/prod/main.tf" \
  | grep -qE '^ *STRATEGY_PARITY_SHADOW *= *"on"$' \
  && pass "Terraform's picks job sets STRATEGY_PARITY_SHADOW" || fail "terraform/environments/prod/main.tf: STRATEGY_PARITY_SHADOW is not on for the picks job"

# Go runtimes receive the actual pod memory limit in bytes. The Python image
# uses the worker ceiling and its provider budget, without Go runtime settings.
for job in shorted-news asx-discovery house-price-collector-monthly; do
  [[ "$(field "${tmp}/default.yaml" "${job}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "SHORTED_CONTAINER_MEMORY_BYTES") | .valueFrom.resourceFieldRef.resource')" == "limits.memory" ]] || fail "${job}: missing Go memory budget"
done
[[ -z "$(field "${tmp}/default.yaml" director-trade-extractor '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "SHORTED_CONTAINER_MEMORY_BYTES") | .name')" ]] || fail "Python image received a Go memory budget"
for job in shorted-news director-trade-extractor; do
  [[ "$(field "${tmp}/default.yaml" "${job}" '.spec.jobTemplate.spec.template.spec.containers[0].env[] | select(.name == "SHORTED_MAX_WORKERS") | .value')" == 4 ]] || fail "${job}: unexpected worker ceiling"
done
[[ "$(field "${tmp}/default.yaml" shorted-news-backfill-images '.spec.jobTemplate.spec.template.spec.activeDeadlineSeconds')" == 1350 ]] || fail "news image backfill needs time for four workers"
pass "Go heap budgets, worker ceilings and image backfill deadline"

# --- 6. Render-time guards fail loudly. -------------------------------------
render --set 'jobs.shorted-news.image=nope' >/dev/null 2>&1 && fail "unknown image key rendered" || pass "unknown image key fails the render"
render --set 'images.jobs.tag=' >/dev/null 2>&1 && fail "empty image tag rendered" || pass "empty image tag fails the render"
render --set 'jobs.shorted-news.profiles[0]=nope' >/dev/null 2>&1 && fail "unknown profile rendered" || pass "unknown profile fails the render"

if ((fails > 0)); then
  echo "${fails} check(s) failed" >&2
  exit 1
fi
echo "all chart checks passed"
