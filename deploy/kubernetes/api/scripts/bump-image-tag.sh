#!/usr/bin/env bash
# Point images.api.tag in deploy/kubernetes/api/chart/values.yaml at one immutable tag.
#
#   deploy/kubernetes/api/scripts/bump-image-tag.sh main-3349f251
#
# Called alongside deploy/kubernetes/jobs/scripts/bump-image-tag.sh by
# terraform-deploy.yml (`bump-vke-jobs-image`) after terraform-apply succeeds.
set -euo pipefail

tag="${1:-}"
if [[ ! "${tag}" =~ ^main-[0-9a-f]{8}$ ]]; then
  echo "usage: $0 main-<8 hex>   (got '${tag}'; only immutable main-<sha> tags are deployable)" >&2
  exit 2
fi

values="$(cd "$(dirname "${BASH_SOURCE[0]}")/../chart" && pwd)/values.yaml"

tmp="$(mktemp)"
trap 'rm -f "${tmp}"' EXIT
awk -v tag="${tag}" '
  /^[^ #]/ { in_images = ($0 ~ /^images:[[:space:]]*$/) }
  in_images && /^  [a-zA-Z0-9_-]+:[[:space:]]*$/ { in_api = ($0 ~ /^  api:[[:space:]]*$/) }
  in_images && in_api && /^    tag:[[:space:]]/ { print "    tag: " tag; n++; next }
  { print }
  END { if (n != 1) { printf("expected 1 api image tag under images.api:, rewrote %d\n", n) > "/dev/stderr"; exit 1 } }
' "${values}" >"${tmp}"
cat "${tmp}" >"${values}"

grep -c "^    tag: ${tag}$" "${values}" | grep -qx 1
echo "api values.yaml images.api.tag -> ${tag}"
