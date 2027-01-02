#!/usr/bin/env bash
# One server per kind of bad data, each on its own copy of the finished build so that nothing it
# saves reaches another. rough.sh MODE PORT API_PORT; needs look.sh's build. Stops with its parent.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; web="$(cd "$here/../../web" && pwd)"; mode=$1 port=$2 api=$3
dir="${LOOK_TMP:-/tmp}/rough-$mode"; mkdir -p "$dir"
# Other days' articles: one with a long name and no cover, and a day with nothing new to read.
if [ "$mode" = other ] || [ "$mode" = quiet ]; then
  rm -rf "$dir/_blogs"; cp -R "$web/_blogs" "$dir/_blogs"; find "$dir/_blogs" -name "*.mdx" -exec perl -pi -e 's/^date: .*/date: "2026-03-01"/' {} +
  [ "$mode" = quiet ] || printf -- '---\ntitle: "What it really means when a company’s short position climbs for nine weeks while its share price keeps rising and nobody says why"\nexcerpt: "One."\ncoverImage: ""\ndate: "%s"\nauthor:\n  name: "Ben Ebsworth"\n  picture: ""\ncategory: analysis\n---\n\nText.\n' "$(date -u +%F)" > "$dir/_blogs/a-long-one.mdx"
fi
for item in "$web"/* "$web"/.env*; do name=$(basename "$item"); [ -e "$dir/$name" ] || [ ! -e "$item" ] || ln -s "$item" "$dir/$name"; done
[ -d "$dir/.next" ] || cp -R "$web/.next" "$dir/.next"
# Pages made during the build had good data: drop them, so each is made again from the bad.
find "$dir/.next/server/app/uplift" "$dir/.next/server/app" -maxdepth 9 -type f \( -name "*.html" -o -name "*.rsc" -o -name "*.meta" -o -name "*.body" \) -path "*uplift*" -delete
# The build wrote the stand-in's address into its rewrites, headers and browser code.
grep -rlF "localhost:9092" "$dir/.next" | xargs perl -pi -e "s/localhost:9092/localhost:$api/g" || true
export SKIP_ENV_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1 NEXTAUTH_URL=http://localhost:$port AUTH_TRUST_HOST=true
for v in SHORTS_SERVICE_ENDPOINT SHORTS_API_URL MARKET_DATA_API_URL CHAT_SERVICE_INTERNAL_URL; do export $v=http://localhost:$api; done
pids=(); trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT INT TERM
case $mode in good|other|quiet|broken) bad= ;; *) bad=$mode ;; esac
LOOK_DAY=$mode LOOK_MODE=$bad LOOK_API_PORT=$api node "$here/api.mjs" & pids+=($!)
cd "$dir"
FLAGGR_API_KEY=stand-in FLAGGR_SERVICE_ID=stand-in FLAGGR_API_URL=http://localhost:9093 FLAGGR_ENVIRONMENT=production node "$web/node_modules/next/dist/bin/next" start -p "$port" > "$dir/server.log" 2>&1 & pids+=($!)
wait
