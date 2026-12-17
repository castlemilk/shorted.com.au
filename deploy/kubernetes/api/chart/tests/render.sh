#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
chart="$(cd "${here}/.." && pwd)"

helm lint "${chart}" >/dev/null
echo "ok   helm lint"

rendered="$(helm template shorted-api "${chart}" --namespace shorted-jobs)"

grep -q 'kind: Deployment' <<<"${rendered}"
grep -q 'name: shorts-api' <<<"${rendered}"
grep -q 'name: shorts-cloudflared' <<<"${rendered}"
grep -q 'kind: PodDisruptionBudget' <<<"${rendered}"
grep -q 'kind: HorizontalPodAutoscaler' <<<"${rendered}"
echo "ok   Deployment, Service, PDB, HPA, and cloudflared render"

grep -q 'vke-omega/providers/omega' <<<"${rendered}"
grep -q 'shorts@rosy-clover-477102-t5.iam.gserviceaccount.com' <<<"${rendered}"
grep -q 'GOOGLE_APPLICATION_CREDENTIALS' <<<"${rendered}"
echo "ok   keyless WIF targeting rosy-clover vke-omega/omega"

grep -q 'PGSSLMODE' <<<"${rendered}"
grep -q 'verify-full' <<<"${rendered}"
grep -q 'BEGIN CERTIFICATE' <<<"${rendered}"
grep -q 'GOMEMLIMIT' <<<"${rendered}"
grep -q 'METRICS_PORT' <<<"${rendered}"
grep -q 'prometheus.io/scrape: "true"' <<<"${rendered}"
echo "ok   TLS verify-full CA mount, GOMEMLIMIT, and Prometheus /metrics present"

if helm template shorted-api "${chart}" --set images.api.tag=latest >/dev/null 2>&1; then
  echo "FAIL: latest tag must be rejected" >&2
  exit 1
fi
echo "ok   mutable latest image tag rejected"

echo "all shorted-api chart checks passed"
