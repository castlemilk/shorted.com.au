#!/bin/sh
# The ONE compile of every Go binary the deploy ships. Usage, from `services`:
#
#   ./build-binaries.sh <out-dir>
#
# Two callers, one list, so they cannot drift:
#   - images.Dockerfile's `builder` stage (a laptop build, or any build without
#     prebuilt binaries);
#   - the deploy's build-images job, which runs this on the runner, where the
#     Go build cache is warm, and hands the result to Docker as the `prebuilt`
#     build context. Inside Docker the same compile started from an empty cache
#     on every deploy (about six and a half minutes on 2026-12-05).
#
# GOOS, GOARCH and CGO_ENABLED come from the caller's environment and default to
# what Cloud Run and the VKE nodes run: linux/amd64, no cgo.
#
# -trimpath and -buildvcs=false (see build below) keep the output a function of
# the sources and the toolchain alone: no checkout path and no commit id in the
# binary. The
# deploy fingerprints each image by its binary (scripts/ci/publish-images.py),
# so a binary that changed with every commit would defeat it.
set -eu

out="${1:?usage: build-binaries.sh <out-dir>}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
root="$(cd "$(dirname "$0")" && pwd)"
cd "$root"

export CGO_ENABLED="${CGO_ENABLED:-0}" GOOS="${GOOS:-linux}" GOARCH="${GOARCH:-amd64}"
export GOWORK=off

# -ldflags="-s -w" drops the symbol table and DWARF (stack traces and pprof
# still name functions, from the runtime's own tables): about a quarter off
# each binary, and every byte is uploaded over the deploy's line.
build() {
  go build -trimpath -buildvcs=false -ldflags="-s -w" "$@"
}

# Root-module binaries share one build cache pass.
build -o "$out/shorts-service" ./shorts/cmd/server
build -o "$out/chat-service" ./chat-service
build -o "$out/enrichment-processor" ./enrichment-processor
build -o "$out/house-price-collector" ./house-price-collector
build -o "$out/market-data" ./market-data
build -o "$out/weekly-report-generator" ./weekly-report-generator

# `jobs` is its own module.
(cd jobs && build -o "$out/shorted" ./cmd/shorted)

# asx-discovery and market-data-sync each build in a two-module workspace with
# the root (they import ./pkg), one workspace at a time so neither sees the
# other's dependency set. The workspace file lives outside the source tree.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
for module in asx-discovery market-data-sync; do
  rm -f "$work/go.work" "$work/go.work.sum"
  GOWORK="$work/go.work" go work init "$root" "$root/$module"
  (cd "$module" && GOWORK="$work/go.work" build -o "$out/$module" .)
done
