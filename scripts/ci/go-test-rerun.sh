#!/usr/bin/env bash
# Run from the module directory. GO_TEST_REPORT optionally names a JSON report.
set -eu
exec python3 "$(dirname "$0")/go-test-rerun.py" "$@"
