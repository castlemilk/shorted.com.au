#!/usr/bin/env bash
# Copy registry manifests by digest, including all platforms and attestations.
set -eu -o pipefail
: "${SRC_REGISTRY:?}" "${DST_REGISTRY:?}" "${IMAGE_TAG:?}"
images=$(sed -n 's/^target "\([a-z][a-z0-9-]*\)" {$/\1/p' docker-bake.hcl)
[ -n "$images" ] || { echo "::error::no bake targets found"; exit 1; }

reused=0
copied=0
failed=()
for image in $images; do
  for tag in "$IMAGE_TAG" latest; do
    src="$SRC_REGISTRY/$image"
    dst="$DST_REGISTRY/$image:$tag"
    if ! digest=$(crane digest "$src:$tag") || ! [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]; then
      failed+=("$image:$tag")
      continue
    fi
    if [[ $(crane digest "$dst" 2>/dev/null) == "$digest" ]]; then
      reused=$((reused + 1))
    elif python3 scripts/ci/mirror-image.py "$src@$digest" "$dst" && [[ $(crane digest "$dst") == "$digest" ]]; then
      copied=$((copied + 1))
    else
      failed+=("$image:$tag")
    fi
  done
done
summary="Registry mirror: reused=$reused copied=$copied failed=${#failed[@]} duration_seconds=$SECONDS"
echo "$summary"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  echo "$summary" >> "$GITHUB_STEP_SUMMARY"
fi
if (( ${#failed[@]} )); then
  echo "::warning::Cuttlefish registry mirror failed for ${failed[*]} (GAR is unaffected)"
  exit 1
fi
