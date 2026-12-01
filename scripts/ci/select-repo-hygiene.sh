#!/usr/bin/env bash
# Compare the exact PR head with its merge base. Workflow dispatch and any
# incomplete comparison keep every gate enabled.
set -euo pipefail

emit() {
  printf '%s\n' "newsroom=$1" "extractor=$2" "chart=$3" "openapi=$4" >> "$GITHUB_OUTPUT"
}

all_checks() {
  echo "Repository hygiene is running all checks. $1"
  emit true true true true
  exit 0
}

[[ ${EVENT_NAME:-} == pull_request ]] || all_checks "This is not a pull request."
[[ ${BASE_SHA:-} =~ ^[0-9a-f]{40}$ && ${HEAD_SHA:-} =~ ^[0-9a-f]{40}$ ]] ||
  all_checks "The event has no exact comparison commits."

shallow=$(git rev-parse --is-shallow-repository) || all_checks "Git history is unavailable."
if [[ $shallow == true ]]; then
  # Fetch only the two event commits and their history. Partial clone avoids
  # downloading historical file contents while finding the merge base.
  git fetch --quiet --no-tags --filter=blob:none --unshallow origin "$BASE_SHA" "$HEAD_SHA" ||
    all_checks "Git could not complete the comparison history."
fi
[[ $(git rev-parse --is-shallow-repository) == false ]] ||
  all_checks "The comparison history is still shallow."
merge_base=$(git merge-base --all "$BASE_SHA" "$HEAD_SHA") ||
  all_checks "Git could not identify the merge base."
[[ $merge_base =~ ^[0-9a-f]{40}$ ]] || all_checks "The merge base is ambiguous."

paths=$(mktemp)
trap 'rm -f -- "$paths"' EXIT
# Treat renames as deletion plus addition so both paths reach the map.
# NUL termination preserves spaces, newlines and unusual byte sequences.
git diff --ignore-submodules=none --no-renames --name-only -z "$merge_base" "$HEAD_SHA" -- >"$paths" ||
  all_checks "Git could not list the changed files."
[[ -s $paths ]] || all_checks "The comparison returned no changed files."

newsroom=false
extractor=false
chart=false
openapi=false

# Portal provenance also enforces cross-cutting repository and release
# contracts, so it runs for every admitted change. Each other job adds
# its actual inputs below. Independent matches keep shared inputs additive.
while IFS= read -r -d '' path; do
  matched=false
  case "$path" in
    .github/workflows/repo-hygiene.yml|cuttlefish/*|scripts/ci/select-repo-hygiene.sh|\
    scripts/tests/repo-hygiene-selection.test.mjs|.node-version|.nvmrc|.npmrc|.gitmodules|.gitattributes)
      all_checks "Shared workflow, tooling or selection inputs changed."
      ;;
  esac
  case "$path" in
    scripts/take-writer/*|content/news/*)
      newsroom=true
      matched=true
      ;;
  esac
  case "$path" in
    services/report-extractor/*|services/pkg/extractiontrust/*|services/jobs/internal/jobs/ownership/*)
      extractor=true
      matched=true
      ;;
  esac
  case "$path" in
    deploy/kubernetes/jobs/*|terraform/*|.github/workflows/terraform-deploy.yml|\
    scripts/tests/metrics-routing.test.py|scripts/tests/vke-jobs-cutover.test.mjs)
      chart=true
      matched=true
      ;;
  esac
  case "$path" in
    Makefile|package.json|package-lock.json|proto/*|api/schema/*|services/go.mod|services/go.sum|services/cmd/openapi-postprocess/*|\
    services/gen/proto/*|services/pkg/protovisibility/*|sdks/java/*|web/package.json|web/package-lock.json|web/.npmrc|\
    web/scripts/generate-api-markdown.mjs|web/scripts/generate-private-docs.mjs|docs/mcp-admin.md|web/docs/*|\
    web/public/openapi.json|web/public/openapi.yaml|web/public/docs/*|web/src/server/private-docs/*|web/src/gen/*|\
    scripts/generate-openapi-spec.mjs|scripts/tests/openapi-drift.test.mjs)
      openapi=true
      matched=true
      ;;
  esac
  # Remaining paths here are read by the always-on provenance contracts,
  # cover documentation accompanying reviewed code, or are generated artwork
  # receipts. The specialized jobs match first, including their docs inputs.
  case "$path" in
    services/*|web/*|scripts/*|test/integration/*|supabase/*|analysis/sql/*|.github/workflows/*|\
    .github/actions/extended-failure-issue/action.yml|docs/*|CLAUDE.md|Taskfile.yml|docker-bake.hcl|output/article-covers/*|\
    output/news-heroes/*|.claude/skills/newsroom/*|vercel.json)
      matched=true
      ;;
  esac
  [[ $matched == true ]] || all_checks "A changed path is outside the reviewed map."
done < "$paths"

emit "$newsroom" "$extractor" "$chart" "$openapi"
