#!/usr/bin/env bash
# Install the pinned Go toolchain outside the shared runner tool cache.
set -euo pipefail
case "$GO_VERSION" in
  1.27.4) ;; # Keep the archive checksums below in sync with this pin.
  *) echo "No release-test Go checksums for $GO_VERSION" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64) arch=amd64; archive_sha=7226736c2339719cda28fbf3a54d71aa63bcefe376e98cef00034268dab24840 ;;
  aarch64|arm64) arch=arm64; archive_sha=3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92 ;;
  *) echo "Unsupported Go architecture: $(uname -m)" >&2; exit 1 ;;
esac
install_dir="$(mktemp -d "${RUNNER_TEMP}/release-go.XXXXXX")"
archive="${install_dir}/go.tar.gz"
curl -fsSL --retry 3 --max-time 120 \
  "https://go.dev/dl/go${GO_VERSION}.linux-${arch}.tar.gz" -o "$archive"
printf '%s  %s\n' "$archive_sha" "$archive" | sha256sum --check --status
tar -xzf "$archive" -C "$install_dir"
rm "$archive"
go_root="${install_dir}/go"
GOROOT="$go_root" GOTOOLCHAIN=local "$go_root/bin/go" version
GOROOT="$go_root" GOTOOLCHAIN=local "$go_root/bin/go" list html crypto/aes net/rpc
printf '%s\n' "$go_root/bin" >> "$GITHUB_PATH"
printf 'GOROOT=%s\n' "$go_root" >> "$GITHUB_ENV"
