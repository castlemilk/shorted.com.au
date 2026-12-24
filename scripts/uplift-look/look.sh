#!/usr/bin/env bash
# Builds the site as it stands, with made-up figures and web-ui-uplift on, and photographs it in
# real browsers. Everything runs inside one container over loopback: nothing is published.
# PARTS=build,serve,shoot picks steps; the workflow runs all of them.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; web="$here/../../web"; out="${LOOK_OUT:-$here/out}"
mkdir -p "$out"; cd "$web"
export SKIP_ENV_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1 NEXTAUTH_URL=http://localhost:3020 AUTH_TRUST_HOST=true
export NEXTAUTH_SECRET="${NEXTAUTH_SECRET:-$(node -p 'crypto.randomUUID()')}"
export SHORTS_SERVICE_ENDPOINT=http://localhost:9092 SHORTS_API_URL=http://localhost:9092 NEXT_PUBLIC_API_URL=http://localhost:9092 MARKET_DATA_API_URL=http://localhost:9092 NEXT_PUBLIC_MARKET_DATA_API_URL=http://localhost:9092
export SHORTED_LEAN_BUILD=1
if [ -z "${SKIP_INSTALL:-}" ]; then
  npm ci --legacy-peer-deps
  node scripts/playwright.mjs install --with-deps chromium $([[ "${PART:-phone}" == *phone* ]] && echo webkit)
fi
pids=(); trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
node_modules/.bin/esbuild "$here/entry.ts" --bundle --format=esm --platform=node --outfile="$here/gen.mjs" --log-level=error
node "$here/api.mjs" & pids+=($!)
node "$here/flaggr.mjs" & pids+=($!)
if [ -z "${SKIP_BUILD:-}" ]; then
  NODE_OPTIONS=--max-old-space-size=2560 node_modules/.bin/next build --no-lint > "$out/build.log" 2>&1 || { tail -60 "$out/build.log"; exit 1; }
fi
FLAGGR_API_KEY=stand-in FLAGGR_SERVICE_ID=stand-in FLAGGR_API_URL=http://localhost:9093 FLAGGR_ENVIRONMENT=production \
  node_modules/.bin/next start -p 3020 > "$out/server.log" 2>&1 & pids+=($!)
node -e '
(async () => { for (let i = 0; i < 90; i++) {
  const page = await fetch("http://localhost:3020/about").then((r) => r.text(), () => "");
  if (/class="[^"]*sh-root/.test(page)) return;
  await new Promise((r) => setTimeout(r, 1000));
} console.log("the redesign is not showing"); process.exit(1); })()'
[ -n "${SKIP_SHOOT:-}" ] || node "$here/shoot.mjs" "$out"
