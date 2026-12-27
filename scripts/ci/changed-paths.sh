#!/usr/bin/env bash
# Says whether a pull request changes a path that matches the pattern, as `run=true|false` in
# GITHUB_OUTPUT. When it cannot tell, it says true: a check that ran for nothing is the cheaper
# mistake. Usage: BASE_SHA=.. HEAD_SHA=.. bash scripts/ci/changed-paths.sh '^web/src/'
set -euo pipefail
pattern="${1:?a pattern for grep -E}"

answer() { echo "$2"; echo "run=$1" >> "${GITHUB_OUTPUT:-/dev/null}"; exit 0; }

[[ ${BASE_SHA:-} =~ ^[0-9a-f]{40}$ && ${HEAD_SHA:-} =~ ^[0-9a-f]{40}$ ]] || answer true "No two commits to compare."
if [[ $(git rev-parse --is-shallow-repository) == true ]]; then
  git fetch --quiet --no-tags --filter=blob:none --unshallow origin "$BASE_SHA" "$HEAD_SHA" || answer true "The history could not be read."
fi
paths=$(git diff --no-renames --name-only "$(git merge-base "$BASE_SHA" "$HEAD_SHA")" "$HEAD_SHA" --) || answer true "The changes could not be listed."
if first=$(grep -E -m1 -- "$pattern" <<<"$paths"); then answer true "Changed: $first"; fi
answer false "Nothing here touches it."
