#!/usr/bin/env bash
{ set +x; } 2>/dev/null
# Sync GCP Secret Manager secrets required by shorted-api into the
# `shorted-api-env` Kubernetes Secret in `shorted-jobs` on Omega VKE.
#
#   KUBECONFIG=~/.kube/paprika-vke CLOUDSDK_CORE_ACCOUNT=ben@shorted.com.au \
#     deploy/kubernetes/api/scripts/sync-secrets.sh             # plan only
#   ... CONFIRM=prod deploy/kubernetes/api/scripts/sync-secrets.sh   # apply
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-rosy-clover-477102-t5}"
NAMESPACE="${NAMESPACE:-shorted-jobs}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
chart="${here}/../chart"

for bin in kubectl gcloud helm yq jq; do
  command -v "${bin}" >/dev/null 2>&1 || { echo "${bin} is required" >&2; exit 1; }
done

secret_name="$(yq '.secretEnv.secretName' "${chart}/values.yaml")"
required_keys="$(helm template shorted-api "${chart}" --namespace "${NAMESPACE}" \
  | yq -N '.. | select(has("secretKeyRef")) | .secretKeyRef | select(.name == "'"${secret_name}"'" and (.optional // false) != true) | .key' \
  | sort -u)"
optional_keys="$(helm template shorted-api "${chart}" --namespace "${NAMESPACE}" \
  | yq -N '.. | select(has("secretKeyRef")) | .secretKeyRef | select(.name == "'"${secret_name}"'" and (.optional // false) == true) | .key' \
  | sort -u)"

echo "==> ${secret_name} in ${NAMESPACE} (context $(kubectl config current-context)) required keys:"
missing=0
keys_to_sync=()
while read -r key; do
  [[ -n "${key}" ]] || continue
  if gcloud secrets describe "${key}" --project "${PROJECT_ID}" >/dev/null 2>&1; then
    echo "    ${key}"
    keys_to_sync+=("${key}")
  else
    echo "    ${key}  <-- MISSING in Secret Manager (${PROJECT_ID})" >&2
    missing=1
  fi
done <<<"${required_keys}"

while read -r key; do
  [[ -n "${key}" ]] || continue
  if gcloud secrets versions access latest --secret "${key}" --project "${PROJECT_ID}" >/dev/null 2>&1; then
    echo "    ${key} (optional, present)"
    keys_to_sync+=("${key}")
  else
    echo "    ${key} (optional, absent — skipped)"
  fi
done <<<"${optional_keys}"

if ((missing)); then
  echo "refusing to sync a partial Secret" >&2
  exit 1
fi

if [[ "${CONFIRM:-}" != "prod" ]]; then
  echo "==> PLAN ONLY — re-run with CONFIRM=prod to write the Secret"
  exit 0
fi

if ! secret_json="$(
  for key in "${keys_to_sync[@]}"; do
    if ! value_b64="$(gcloud secrets versions access latest --secret "${key}" --project "${PROJECT_ID}" 2>/dev/null | base64 | tr -d '\n')"; then
      echo "cannot read latest version of ${key}" >&2
      exit 1
    fi
    if [[ -z "${value_b64}" ]]; then
      echo "latest version of ${key} is empty" >&2
      exit 1
    fi
    printf '%s\t%s\n' "${key}" "${value_b64}"
  done | jq -R -s --arg name "${secret_name}" --arg ns "${NAMESPACE}" '
  (split("\n") | map(select(length > 0) | split("\t") | {(.[0]): .[1]}) | add) as $data
  | {
      apiVersion: "v1", kind: "Secret", type: "Opaque",
      metadata: {name: $name, namespace: $ns, labels: {"app.kubernetes.io/part-of": "shorted", "shorted.com.au/synced-from": "gcp-secret-manager"}},
      data: $data
    }'
)"; then
  echo "refusing to sync an incomplete Secret; nothing was applied" >&2
  exit 1
fi
printf '%s' "${secret_json}" | kubectl apply -f -
echo "==> synced ${#keys_to_sync[@]} keys into ${NAMESPACE}/${secret_name}"
