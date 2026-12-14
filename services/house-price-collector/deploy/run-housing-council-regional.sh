#!/bin/bash
# Local primary for ABS Data by Region. Shares its database receipt with Cloud Run.
set -euo pipefail
umask 077

args=()
case "${1:-}" in
    '') ;;
    --status) args=(-dry-run) ;;
    *) echo 'usage: run-housing-council-regional.sh [--status]' >&2; exit 2 ;;
esac
if [[ $# -gt 1 ]]; then exit 2; fi

config="${HOUSING_COUNCIL_ENV:-$HOME/.shorted-housing-council.env}"
if [[ ! -f "$config" || -L "$config" || ! -O "$config" || "$(/usr/bin/stat -f %Lp "$config")" != 600 ]]; then
    echo "council-regional: create a user-owned mode-0600 local database config" >&2
    exit 1
fi
set -a
# shellcheck source=/dev/null
source "$config"
set +a
if [[ -z "${DATABASE_URL:-}" ]]; then
    echo 'council-regional: DATABASE_URL missing' >&2
    exit 1
fi
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
bin="${HOUSING_COUNCIL_BIN:-$HOME/bin/house-price-collector-council}"
if [[ ! -x "$bin" ]]; then
    echo 'council-regional: reviewed collector binary missing' >&2
    exit 1
fi
exec "$bin" -mode council-regional-local ${args[@]+"${args[@]}"}
