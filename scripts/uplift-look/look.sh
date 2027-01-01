#!/usr/bin/env bash
# Builds the site as it stands, with made-up figures and web-ui-uplift on (STEP=build), and
# photographs it in real browsers (STEP=shoot). Everything runs on the runner over loopback:
# nothing is published.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; web="$here/../../web"; out="${LOOK_OUT:-$here/out}"
mkdir -p "$out"; cd "$web"
export SKIP_ENV_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1 NEXTAUTH_URL=http://localhost:3020 AUTH_TRUST_HOST=true
export NEXTAUTH_SECRET="${NEXTAUTH_SECRET:-$(node -p 'crypto.randomUUID()')}"
export SHORTS_SERVICE_ENDPOINT=http://localhost:9092 SHORTS_API_URL=http://localhost:9092 NEXT_PUBLIC_API_URL=http://localhost:9092 NEXT_PUBLIC_EDGE_API_URL=http://localhost:9092 MARKET_DATA_API_URL=http://localhost:9092 NEXT_PUBLIC_MARKET_DATA_API_URL=http://localhost:9092
export SHORTED_LEAN_BUILD=1 CHAT_SERVICE_INTERNAL_URL=http://localhost:9092 INTERNAL_SERVICE_SECRET="${INTERNAL_SERVICE_SECRET:-$(node -p 'crypto.randomUUID()')}"
pids=(); trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
node_modules/.bin/esbuild "$here/entry.ts" --bundle --format=esm --platform=node --outfile="$here/gen.mjs" --log-level=error
node "$here/api.mjs" & pids+=($!)
node "$here/flaggr.mjs" & pids+=($!)
if [ "${STEP:-build}" = build ]; then
  # Member pages read made-up documents from memory, never the real database.
  cp "$here/sample-db.ts" "src/@/lib/firebase-admin-db.ts"
  free -m || true; df -h . || true
  NODE_OPTIONS=--max-old-space-size=6144 node_modules/.bin/next build --no-lint > "$out/build.log" 2>&1 || { tail -c 3000 "$out/build.log"; free -m; exit 1; }
  tail -4 "$out/build.log"; du -sh .next node_modules || true
  # The build Macs' shared disk is short: keep only what the server reads.
  rm -rf .next/cache .next/standalone "$HOME/.npm/_cacache"
  find .next -name "*.map" -delete; du -sh .next; df -h . | tail -1; exit
fi
if [ -n "${ROUGH:-}" ]; then
  # Whole journeys on bad data: one server for each kind, each on its own copy of the build.
  export LOOK_TMP="$out/../tmp"; n=0; mkdir -p "$LOOK_TMP"
  for mode in good fail slow empty long partial; do "$here/rough.sh" $mode $((3101 + n)) $((9201 + n)) & pids+=($!); n=$((n + 1)); done
  node "$here/journeys.mjs" "$out"; exit
fi
if [ -n "${DAYS:-}" ]; then
  # The home page on several days, each on a server of its own, and the page that visitors get now.
  export LOOK_TMP="$out/../tmp"; n=0; mkdir -p "$LOOK_TMP"
  for mode in good other quiet broken fail; do "$here/rough.sh" $mode $((3101 + n)) $((9201 + n)) & pids+=($!); n=$((n + 1)); done
  node_modules/.bin/next start -p 3021 > "$out/server-today.log" 2>&1 & pids+=($!)
  node "$here/atlas.mjs" "$out"; exit
fi
FLAGGR_API_KEY=stand-in FLAGGR_SERVICE_ID=stand-in FLAGGR_API_URL=http://localhost:9093 FLAGGR_ENVIRONMENT=production \
  node_modules/.bin/next start -p 3020 > "$out/server.log" 2>&1 & pids+=($!)
node -e '
(async () => { for (let i = 0; i < 90; i++) {
  const page = await fetch("http://localhost:3020/about").then((r) => r.text(), () => "");
  if (/class="[^"]*sh-root/.test(page)) return;
  await new Promise((r) => setTimeout(r, 1000));
} console.log("the redesign is not showing"); process.exit(1); })()'
[ -n "${SKIP_SHOOT:-}" ] || { for part in ${LOOK:-pages.mjs}; do node "$here/$part" "$out" || true; done; }
if [ -n "${TODAY:-}" ]; then
  # The same build with no flag service: what every visitor gets now.
  node_modules/.bin/next start -p 3021 > "$out/server-today.log" 2>&1 & pids+=($!)
  for _ in $(seq 60); do curl -sf -o /dev/null http://localhost:3021/about && break; sleep 1; done
  LOOK_SITE=http://localhost:3021 LOOK_NAME=today- node "$here/steady.mjs" "$out"
fi
