#!/usr/bin/env bash
# Fast, reproducible local verification for git hooks and manual checks.
#
# Modes:
#   staged | pre-commit  gofmt, golangci-lint (new issues) and eslint on staged files
#   fast               deterministic unit/build checks, no service boot
#   full | pre-push    fast checks + lint + testcontainers integration when Docker is available
#   integration        testcontainers integration only

set -euo pipefail

MODE="${1:-fast}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" --no-use 2>/dev/null || true
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/go/bin:$PATH"

if [ -f "$REPO_ROOT/.nvmrc" ] && command -v nvm >/dev/null 2>&1; then
  nvm use --silent >/dev/null || true
fi

export NEXT_TELEMETRY_DISABLED="${NEXT_TELEMETRY_DISABLED:-1}"
export SKIP_ENV_VALIDATION="${SKIP_ENV_VALIDATION:-1}"
export SKIP_STATIC_GENERATION=1
export SKIP_VERSION_BUMP=1
export SKIP_CACHE_WARM=1
# Verify the published modules, including from a checkout without the optional stealth sibling.
export GOWORK=off
export GOMAXPROCS="${GOMAXPROCS:-4}"
export GOTOOLCHAIN="${GOTOOLCHAIN:-local}"
LOCAL_VERIFY_DOCKER_TIMEOUT="${LOCAL_VERIFY_DOCKER_TIMEOUT:-8}"

LOCAL_VERIFY_API_ORIGIN="${LOCAL_VERIFY_API_ORIGIN:-http://127.0.0.1:65535}"
if [ "${LOCAL_VERIFY_ALLOW_EXTERNAL:-0}" = "1" ]; then
  export SHORTS_SERVICE_ENDPOINT="${SHORTS_SERVICE_ENDPOINT:-$LOCAL_VERIFY_API_ORIGIN}"
  export NEXT_PUBLIC_SHORTS_SERVICE_ENDPOINT="${NEXT_PUBLIC_SHORTS_SERVICE_ENDPOINT:-$LOCAL_VERIFY_API_ORIGIN}"
  export NEXT_PUBLIC_API_URL="${NEXT_PUBLIC_API_URL:-$LOCAL_VERIFY_API_ORIGIN}"
  export SHORTS_API_URL="${SHORTS_API_URL:-$LOCAL_VERIFY_API_ORIGIN}"
  export MARKET_DATA_API_URL="${MARKET_DATA_API_URL:-$LOCAL_VERIFY_API_ORIGIN}"
  export MARKET_DATA_URL="${MARKET_DATA_URL:-$LOCAL_VERIFY_API_ORIGIN}"
  export NEXT_PUBLIC_MARKET_DATA_API_URL="${NEXT_PUBLIC_MARKET_DATA_API_URL:-$LOCAL_VERIFY_API_ORIGIN}"
  export NEXT_PUBLIC_MARKET_DATA_URL="${NEXT_PUBLIC_MARKET_DATA_URL:-$LOCAL_VERIFY_API_ORIGIN}"
else
  export SHORTS_SERVICE_ENDPOINT="$LOCAL_VERIFY_API_ORIGIN"
  export NEXT_PUBLIC_SHORTS_SERVICE_ENDPOINT="$LOCAL_VERIFY_API_ORIGIN"
  export NEXT_PUBLIC_API_URL="$LOCAL_VERIFY_API_ORIGIN"
  export SHORTS_API_URL="$LOCAL_VERIFY_API_ORIGIN"
  export MARKET_DATA_API_URL="$LOCAL_VERIFY_API_ORIGIN"
  export MARKET_DATA_URL="$LOCAL_VERIFY_API_ORIGIN"
  export NEXT_PUBLIC_MARKET_DATA_API_URL="$LOCAL_VERIFY_API_ORIGIN"
  export NEXT_PUBLIC_MARKET_DATA_URL="$LOCAL_VERIFY_API_ORIGIN"
fi
export REDIS_URL=""
export KV_REST_API_URL=""
export KV_REST_API_TOKEN=""
export UPSTASH_REDIS_REST_URL=""
export UPSTASH_REDIS_REST_TOKEN=""
export CACHE_WARM_SECRET=""

cd "$REPO_ROOT"

# ── Node: pin it once, then keep it pinned in every step ──────────────────
#
# The PATH export above puts /opt/homebrew/bin first, and run_shell below runs
# each step in a LOGIN shell (bash -lc), which re-reads the profile and rebuilds
# PATH. Between them, Homebrew's node won every step even after nvm had selected
# the pinned version: on 2026-09-11 the gate was building on Node 26 while
# .nvmrc still pinned 24. Node 26 removed buffer.SlowBuffer — so the frontend build
# died in buffer-equal-constant-time (jsonwebtoken's dependency) with
# "Cannot read properties of undefined (reading 'prototype')". Nothing said the
# Node version was wrong; it looked like a broken package.
#
# Resolve the node the repo pins (nvm above, mise as the fallback), refuse to
# continue on any other major, and hand its directory to run_shell so the login
# profile cannot swap it back.
REQUIRED_NODE_MAJOR="$(tr -dc '0-9.' < "$REPO_ROOT/.nvmrc" 2>/dev/null | cut -d. -f1)"

node_major() {
  node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo none
}

if [ -n "$REQUIRED_NODE_MAJOR" ] && [ "$(node_major)" != "$REQUIRED_NODE_MAJOR" ] \
  && command -v mise >/dev/null 2>&1; then
  mise_node="$(mise which node 2>/dev/null || true)"
  if [ -n "$mise_node" ]; then
    export PATH="$(dirname "$mise_node"):$PATH"
  fi
fi

if [ -n "$REQUIRED_NODE_MAJOR" ] && [ "$(node_major)" != "$REQUIRED_NODE_MAJOR" ]; then
  printf "local-verify: .nvmrc pins Node %s but the resolved node is %s (%s).\n" \
    "$REQUIRED_NODE_MAJOR" "$(node --version 2>/dev/null || echo missing)" "$(command -v node || echo none)" >&2
  printf "Install it with nvm or mise; this gate will not verify on a different major.\n" >&2
  exit 1
fi

LOCAL_VERIFY_NODE_BIN="$(dirname "$(command -v node)")"

section() {
  printf "\n==> %s\n" "$1"
}

format_duration() {
  local duration="$1"
  printf "%dm%02ds" "$((duration / 60))" "$((duration % 60))"
}

run() {
  local label="$1"
  shift
  local started="$SECONDS"
  local rc

  section "$label"
  set +e
  "$@"
  rc=$?
  set -e

  local duration=$((SECONDS - started))
  if [ "$rc" -eq 0 ]; then
    printf "==> %s complete (%s)\n" "$label" "$(format_duration "$duration")"
  else
    printf "==> %s failed after %s (exit %s)\n" "$label" "$(format_duration "$duration")" "$rc"
  fi

  return "$rc"
}

run_shell() {
  local label="$1"
  shift
  # The login shell rebuilds PATH from the profile; put the pinned node back in
  # front AFTER it has run. $LOCAL_VERIFY_NODE_BIN expands here, \$PATH in the child.
  run "$label" bash -lc "export PATH=\"$LOCAL_VERIFY_NODE_BIN:\$PATH\"; $*"
}

run_with_timeout() {
  local timeout_seconds="$1"
  shift
  local pid elapsed

  "$@" &
  pid=$!
  elapsed=0

  while kill -0 "$pid" 2>/dev/null; do
    if [ "$elapsed" -ge "$timeout_seconds" ]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      return 124
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done

  wait "$pid"
}

docker_available() {
  command -v docker >/dev/null 2>&1 &&
    run_with_timeout "$LOCAL_VERIFY_DOCKER_TIMEOUT" docker info >/dev/null 2>&1
}

ensure_node_deps() {
  if [ ! -d "$REPO_ROOT/node_modules/yaml" ]; then
    run "Install root verifier dependencies" \
      npm install --ignore-scripts --prefer-offline --no-audit --no-fund
  fi

  if [ ! -d "$REPO_ROOT/web/node_modules" ]; then
    run "Install frontend dependencies" \
      npm --prefix web ci --prefer-offline --no-audit --no-fund
  fi
}

run_static_checks() {
  ensure_node_deps
  run "Git whitespace/conflict check" git diff --check
  # Skip the ~2m local buf regeneration when no proto/OpenAPI inputs changed;
  # CI and direct `node --test scripts/tests/openapi-drift.test.mjs` still run it.
  LOCAL_VERIFY_SKIP_UNCHANGED_OPENAPI="${LOCAL_VERIFY_SKIP_UNCHANGED_OPENAPI:-1}" \
    run "Workflow/script guard tests" npm run test:workflow
  run "Release pipeline guard tests" npm run test:release-pipeline
}

run_backend_unit_tests() {
  run_shell "Backend unit tests (short mode)" "cd services && go test ./... -short"
}

run_frontend_unit_tests() {
  local workers="${LOCAL_VERIFY_JEST_WORKERS:-50%}"
  run_shell "Frontend unit tests" "cd web && npm test -- --maxWorkers=${workers}"
}

run_frontend_build() {
  run_shell "Frontend build (backend-free static generation)" \
    "cd web && SKIP_STATIC_GENERATION=1 SKIP_VERSION_BUMP=1 SKIP_CACHE_WARM=1 SHORTED_DISABLE_CONNECT_FETCH_CACHE=true npm run build"
}

run_lint() {
  ensure_node_deps
  run "Frontend lint" make lint-frontend
  run "Backend lint" make lint-backend
}

run_testcontainers_integration() {
  if ! docker_available; then
    if [ "${LOCAL_VERIFY_REQUIRE_DOCKER:-0}" = "1" ]; then
      echo "Docker is required for testcontainers integration but is not available."
      exit 1
    fi
    echo "Docker is not available; testcontainers integration not run."
    echo "Set LOCAL_VERIFY_REQUIRE_DOCKER=1 to make this a hard failure."
    return 0
  fi

  run "Testcontainers integration" make test-integration-local
  run "Strategy parity container suite" make -C services test-strategy-parity
  run "Strategy reader container suite" make -C services test-pgsource-pg
  run "Strategy daily snapshot container suite" make -C services test-strategies-daily-pg
  run "Strategy snapshot API container suite" make -C services test-strategy-snapshot-pg
  run "Strategy backtest container suite" make -C services test-strategies-backtest-pg
  run "Key-metrics container suite" make -C services test-keymetrics-pg
}

run_fast() {
  run_static_checks
  run_backend_unit_tests
  run_frontend_unit_tests
  run_frontend_build

  if [ "${LOCAL_VERIFY_INTEGRATION:-0}" = "1" ]; then
    run_testcontainers_integration
  fi
}

# Seconds, not minutes: only what the commit stages. The unit tests and
# build moved to `fast` (and pre-push), where they already ran.
run_staged() {
  local staged go_files web_files
  staged="$(git -C "$REPO_ROOT" diff --cached --name-only --diff-filter=ACMR)"
  go_files="$(grep -E '^services/.*\.go$' <<<"$staged" || true)"
  web_files="$(grep -E '^web/.*\.(ts|tsx|js|jsx|mjs)$' <<<"$staged" | sed 's|^web/||' || true)"

  if [ -n "$go_files" ]; then
    # Fail only on files this commit un-formats: some were never gofmt'd, and
    # touching one shouldn't force reformatting it.
    local f unformatted=""
    while read -r f; do
      if [ -n "$(git -C "$REPO_ROOT" show ":$f" | gofmt -l)" ] &&
        { ! git -C "$REPO_ROOT" cat-file -e "HEAD:$f" 2>/dev/null ||
          [ -z "$(git -C "$REPO_ROOT" show "HEAD:$f" | gofmt -l)" ]; }; then
        unformatted="$unformatted$f"$'\n'
      fi
    done <<<"$go_files"
    if [ -n "$unformatted" ]; then
      printf 'gofmt needed (run gofmt -w):\n%s' "$unformatted"; exit 1
    fi
    if command -v golangci-lint >/dev/null 2>&1; then
      # Scope pre-commit lint to only the Go package directories touched by this
      # commit (grouped by module) so commits finish in seconds instead of
      # scanning the entire services tree at concurrency 1. Full `./...` lint
      # still runs in pre-push and CI.
      local mod rel_dir pkg_args
      for mod in services/jobs services/asx-discovery services/market-data-sync services; do
        pkg_args=""
        while read -r f; do
          case "$mod" in
            services)
              case "$f" in
                services/jobs/*|services/asx-discovery/*|services/market-data-sync/*) continue ;;
              esac
              rel_dir="$(dirname "${f#services/}")"
              ;;
            *)
              case "$f" in
                "$mod"/*) rel_dir="$(dirname "${f#"$mod"/}")" ;;
                *) continue ;;
              esac
              ;;
          esac
          [ "$rel_dir" = "." ] && rel_dir="." || rel_dir="./$rel_dir"
          case " $pkg_args " in
            *" $rel_dir "*) ;;
            *) pkg_args="${pkg_args:+$pkg_args }$rel_dir" ;;
          esac
        done <<<"$go_files"
        if [ -n "$pkg_args" ]; then
          run_shell "Backend lint ($mod staged packages)" \
            "cd $mod && golangci-lint run --allow-parallel-runners --concurrency ${GOMAXPROCS:-4} --timeout 300s --new-from-rev=HEAD $pkg_args"
        fi
      done
    fi
  fi

  if [ -n "$web_files" ] && [ -d "$REPO_ROOT/web/node_modules" ]; then
    run_shell "Frontend lint (staged files)" \
      "cd web && xargs npx eslint --cache --cache-location node_modules/.cache/eslint/ <<<'$web_files'"
  fi
}

run_full() {
  run_lint
  run_fast

  if [ "${LOCAL_VERIFY_INTEGRATION:-auto}" != "0" ]; then
    run_testcontainers_integration
  fi
}

case "$MODE" in
  staged | pre-commit)
    run_staged
    ;;
  fast)
    run_fast
    ;;
  full | pre-push)
    run_full
    ;;
  integration | testcontainers)
    run_testcontainers_integration
    ;;
  *)
    echo "Usage: $0 [staged|pre-commit|fast|full|pre-push|integration]"
    exit 64
    ;;
esac

section "Local verification complete"
