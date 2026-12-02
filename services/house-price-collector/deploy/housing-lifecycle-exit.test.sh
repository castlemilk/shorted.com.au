#!/usr/bin/env bash
set -uo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/housing-lifecycle-exit.XXXXXX")"
trap 'rm -rf "$TMP_ROOT"' EXIT

FAKE_COLLECTOR="$TMP_ROOT/fake-collector"
FAKE_HOME="$TMP_ROOT/home"
mkdir -p "$FAKE_HOME"

apply_fake() {
	local agent_rc="$1"
	local enqueue_rc="${2:-0}"
	cat >"$FAKE_COLLECTOR" <<EOF
#!/usr/bin/env bash
case "\${2:-}" in
agent)
	echo "[agent] done: processed 0 job(s)"
	exit $agent_rc
	;;
enqueue)
	exit $enqueue_rc
	;;
freshness)
	exit 0
	;;
*)
	exit 0
	;;
esac
EOF
	chmod +x "$FAKE_COLLECTOR"
}

run_expect_rc() {
	local want="$1"
	shift
	set +e
	"$@"
	local got=$?
	set -e
	if [[ "$got" -ne "$want" ]]; then
		echo "FAIL: expected rc=$want, got rc=$got: $*" >&2
		return 1
	fi
}

test_common_preserves_fatal_zero_processed() {
	apply_fake 7 0
	run_expect_rc 7 bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=1
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$TMP_ROOT/common.log"
}

test_common_allows_legitimate_empty_success() {
	apply_fake 0 0
	run_expect_rc 0 bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=1
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$TMP_ROOT/common-empty.log"
}

test_common_preserves_generic_failure() {
	apply_fake 9 0
	run_expect_rc 9 bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=1
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$TMP_ROOT/common-generic.log"
}

# A re-warm (rc=3) is a routine Kasada outcome, not a fault. Returning it to the
# SCHEDULE means the run is over until the next launchd fire — and the delta job
# fires at 10:00 daily, so one re-warm costs a day. Measured 2026-09-10: the run
# stopped at 21 of 38 jobs against a 120-suburb cap, turning the designed ~4-day
# catalog rotation into weeks and holding 502 suburbs past the staleness alarm.
# So the drain must cool down and retry within the same invocation.
#
# Cooldown is forced to 0 here: the test asserts the RETRY, not the wait.
test_common_retries_after_rewarm_and_recovers() {
	local log="$TMP_ROOT/common-rewarm-recovers.log"
	local counter="$TMP_ROOT/rewarm-recovers.count"
	: >"$counter"
	# First round re-warms; the second finds the queue empty. A real run looks
	# exactly like this — the collector self-warms at the start of every round.
	cat >"$FAKE_COLLECTOR" <<EOF
#!/usr/bin/env bash
if [[ "\${2:-}" != agent ]]; then exit 0; fi
echo x >>"$counter"
if [[ "\$(/usr/bin/wc -l <"$counter" | /usr/bin/tr -d ' ')" == "1" ]]; then
	echo "[agent] done: processed 4 job(s)"
	exit 3
fi
echo "[agent] done: processed 6 job(s)"
echo "[agent] no more jobs"
exit 0
EOF
	chmod +x "$FAKE_COLLECTOR"
	run_expect_rc 0 bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=5
		CRAWL_REWARM_COOLDOWN_SEC=0
		CRAWL_REWARM_MAX_RETRIES=2
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$log" || return 1
	if [[ "$(/usr/bin/wc -l <"$counter" | /usr/bin/tr -d ' ')" -lt 2 ]]; then
		echo "FAIL: the drain gave up after the re-warm instead of retrying in-run" >&2
		return 1
	fi
	if ! /usr/bin/grep -q "cooling down" "$log"; then
		echo "FAIL: the re-warm retry is not visible in the log: $log" >&2
		return 1
	fi
}

# The budget is bounded on purpose: a portal that keeps blocking must not be
# hammered, and exhausting it still returns 3 so the exit contract, the health
# record and the alarm keep their meaning.
test_common_rewarm_retry_budget_is_bounded() {
	local log="$TMP_ROOT/common-rewarm-bounded.log"
	local counter="$TMP_ROOT/rewarm-bounded.count"
	: >"$counter"
	cat >"$FAKE_COLLECTOR" <<EOF
#!/usr/bin/env bash
if [[ "\${2:-}" != agent ]]; then exit 0; fi
echo x >>"$counter"
echo "[agent] done: processed 1 job(s)"
exit 3
EOF
	chmod +x "$FAKE_COLLECTOR"
	run_expect_rc 3 bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=10
		CRAWL_REWARM_COOLDOWN_SEC=0
		CRAWL_REWARM_MAX_RETRIES=2
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$log" || return 1
	local attempts
	attempts="$(/usr/bin/wc -l <"$counter" | /usr/bin/tr -d ' ')"
	if [[ "$attempts" -ne 3 ]]; then
		echo "FAIL: expected 1 attempt + 2 retries = 3, got $attempts" >&2
		return 1
	fi
	if ! /usr/bin/grep -q "retry budget is spent" "$log"; then
		echo "FAIL: the exhausted budget is not explained in the log: $log" >&2
		return 1
	fi
}

# Setting the budget to 0 restores the old hand-back-to-the-schedule behaviour,
# so the change can be switched off on the rig without a redeploy.
test_common_rewarm_retry_can_be_disabled() {
	local counter="$TMP_ROOT/rewarm-disabled.count"
	: >"$counter"
	cat >"$FAKE_COLLECTOR" <<EOF
#!/usr/bin/env bash
if [[ "\${2:-}" != agent ]]; then exit 0; fi
echo x >>"$counter"
echo "[agent] done: processed 1 job(s)"
exit 3
EOF
	chmod +x "$FAKE_COLLECTOR"
	run_expect_rc 3 bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=10
		CRAWL_REWARM_COOLDOWN_SEC=0
		CRAWL_REWARM_MAX_RETRIES=0
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$TMP_ROOT/common-rewarm-off.log" || return 1
	if [[ "$(/usr/bin/wc -l <"$counter" | /usr/bin/tr -d ' ')" -ne 1 ]]; then
		echo "FAIL: budget 0 must not retry" >&2
		return 1
	fi
}

# A fake collector for the drain's revalidation contract. Each `-mode agent`
# round records "agent:<its CRAWL_REVALIDATE_DEFER>", logs the deferred marker
# when its plan says it wrote data, and exits with its planned code; `-mode
# revalidate` records "revalidate" and exits $3 (default 0).
#   $1 = calls file, $2 = one "<wrote 0|1>:<rc>[:last]" per round, comma-separated
apply_revalidate_fake() {
	local calls="$1" plan="$2" revalidate_rc="${3:-0}"
	cat >"$FAKE_COLLECTOR" <<EOF
#!/usr/bin/env bash
case "\${2:-}" in
agent)
	echo "agent:\${CRAWL_REVALIDATE_DEFER:-unset}" >>"$calls"
	n="\$(/usr/bin/grep -c '^agent:' "$calls")"
	IFS=: read -r wrote rc last <<<"\$(echo "$plan" | /usr/bin/tr ',' '\n' | /usr/bin/sed -n "\${n}p")"
	if [[ "\$wrote" == 1 ]]; then echo "[revalidate:agent] deferred to the drain: it pings once for the whole drain"; fi
	echo "[agent] done: processed 3 job(s)"
	if [[ "\${last:-}" == last ]]; then echo "[agent] no more jobs"; fi
	exit "\$rc"
	;;
revalidate)
	echo revalidate >>"$calls"
	exit $revalidate_rc
	;;
*)
	exit 0
	;;
esac
EOF
	chmod +x "$FAKE_COLLECTOR"
}

# drain_calls_after <calls file> <log> <want rc> [VAR=value ...] runs one drain
# with the given settings and prints the recorded calls on one line.
drain_calls_after() {
	local calls="$1" log="$2" want="$3"
	shift 3
	run_expect_rc "$want" env "$@" bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=5
		CRAWL_REWARM_COOLDOWN_SEC=0
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$log" || return 1
	/usr/bin/tr '\n' ' ' <"$calls"
}

expect_calls() {
	local got="$1" want="$2" why="$3"
	if [[ "$got" != "$want" ]]; then
		echo "FAIL: $why: want '$want', got '$got'" >&2
		return 1
	fi
}

# Each round that wrote data used to ping /api/revalidate itself, and one ping
# purges /price-drops, /housing and every suburb page. Measured 2026-10-21: two
# /price-drops GETs 20 minutes apart both rendered from a purge (44s, Age 0).
# Rounds defer (CRAWL_REVALIDATE_DEFER=1) and the drain pings once, at the end.
test_common_revalidates_once_per_drain() {
	local calls="$TMP_ROOT/revalidate-once.calls" got
	: >"$calls"
	apply_revalidate_fake "$calls" "1:0,1:0,1:0:last"
	got="$(drain_calls_after "$calls" "$TMP_ROOT/revalidate-once.log" 0)" || return 1
	expect_calls "$got" "agent:1 agent:1 agent:1 revalidate " "three deferring rounds, then one ping"
}

# A round that wrote data and then ended the drain (a re-warm, with the retry
# budget off) still gets its ping, and the drain keeps the round's exit code.
test_common_revalidates_when_a_round_ends_the_drain() {
	local calls="$TMP_ROOT/revalidate-ends.calls" got
	: >"$calls"
	apply_revalidate_fake "$calls" "1:3"
	got="$(drain_calls_after "$calls" "$TMP_ROOT/revalidate-ends.log" 3 CRAWL_REWARM_MAX_RETRIES=0)" || return 1
	expect_calls "$got" "agent:1 revalidate " "a round that wrote data before the re-warm"
}

test_common_does_not_revalidate_without_writes() {
	local calls="$TMP_ROOT/revalidate-none.calls" got
	: >"$calls"
	apply_revalidate_fake "$calls" "0:0,0:0:last"
	got="$(drain_calls_after "$calls" "$TMP_ROOT/revalidate-none.log" 0)" || return 1
	expect_calls "$got" "agent:1 agent:1 " "no round wrote data, so nothing to bust"
}

# The ping is best-effort: a failure is logged and never becomes the result.
test_common_revalidate_failure_keeps_the_drain_result() {
	local calls="$TMP_ROOT/revalidate-fails.calls" log="$TMP_ROOT/revalidate-fails.log" got
	: >"$calls"
	apply_revalidate_fake "$calls" "1:0:last" 1
	got="$(drain_calls_after "$calls" "$log" 0)" || return 1
	expect_calls "$got" "agent:1 revalidate " "one ping, even when it fails" || return 1
	if ! /usr/bin/grep -q "revalidate exited 1" "$log"; then
		echo "FAIL: the failed ping is not visible in the log: $log" >&2
		return 1
	fi
}

# A long drain still busts as it goes, at most once per interval. At 0 every
# deferring round pings at once, and the end of the drain owes nothing more.
test_common_revalidates_at_most_once_per_interval() {
	local calls="$TMP_ROOT/revalidate-interval.calls" got
	: >"$calls"
	apply_revalidate_fake "$calls" "1:0,1:0:last"
	got="$(drain_calls_after "$calls" "$TMP_ROOT/revalidate-interval.log" 0 CRAWL_REVALIDATE_INTERVAL_SEC=0)" || return 1
	expect_calls "$got" "agent:1 revalidate agent:1 revalidate " "an elapsed interval pings within the drain"
}

# rc=8 is the "crawl environment broken" signal (a missing Playwright driver).
# The generic failure path propagates the code correctly, but the LOG LINE is the
# artefact a human actually reads during an outage — in the 2026-08-13 stoppage a
# misleading one ("Chrome unusable") cost two days and 500/500 stale suburbs. So
# rc=8 must name the driver and the reinstall command, not a generic failure.
test_common_names_the_driver_fix_on_broken_env() {
	local log="$TMP_ROOT/common-brokenenv.log"
	apply_fake 8 0
	run_expect_rc 8 bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=1
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$log" || return 1
	if ! /usr/bin/grep -qi "driver" "$log"; then
		echo "FAIL: rc=8 drain log does not mention the driver: $log" >&2
		return 1
	fi
	if ! /usr/bin/grep -q "install-driver" "$log"; then
		echo "FAIL: rc=8 drain log does not carry the reinstall command: $log" >&2
		return 1
	fi
	# The other rc=8 cause is a CDP port another process holds. The line must name it, so the
	# operator does not go looking for a driver problem that is not there.
	if ! /usr/bin/grep -q "CDP port held by another process" "$log"; then
		echo "FAIL: rc=8 drain log does not name the held CDP port: $log" >&2
		return 1
	fi
	if /usr/bin/grep -qi "chrome unusable" "$log"; then
		echo "FAIL: rc=8 drain log still blames Chrome: $log" >&2
		return 1
	fi
}

# These are the actual scheduled entry points, including files that can
# still exist as stable copies on a rig running an old launchd schedule.
test_retired_wrappers_are_inert() {
	local retired_home="$TMP_ROOT/retired-home"
	local called="$TMP_ROOT/retired-touched"
	local profile="$retired_home/.shorted-housing-crawl-chrome"
	local lock="$retired_home/.shorted-housing-crawl.lockdir"
	local wrapper output
	mkdir -p "$profile"
	printf 'keep\n' >"$profile/marker"
	cat >"$retired_home/.shorted-housing-crawl.env" <<EOF
: >"$called"
EOF
	cp "$retired_home/.shorted-housing-crawl.env" "$retired_home/.shorted-housing-property-resolve.env"
	cat >"$TMP_ROOT/retired-child" <<EOF
#!/bin/bash
: >"$called"
exit 0
EOF
	chmod +x "$TMP_ROOT/retired-child"

	for wrapper in agent crawl delta full rescan property property-resolve; do
		output="$TMP_ROOT/retired-$wrapper.out"
		run_expect_rc 8 env -i PATH=/usr/bin:/bin HOME="$retired_home" \
			DATABASE_URL=postgresql://example.invalid/test \
			CRAWL_CDP_URL=http://127.0.0.1:9222 \
			HOUSING_CRAWL_BIN="$TMP_ROOT/retired-child" \
			HOUSING_CRAWL_CHROME_BIN="$TMP_ROOT/retired-child" \
			HOUSING_CRAWL_CHROME_PROFILE="$profile" \
			HOUSING_CRAWL_ENV="$retired_home/.shorted-housing-crawl.env" \
			HOUSING_CRAWL_LOG="$TMP_ROOT/retired-$wrapper.log" \
			HC_LOCK_DIR="$lock" HOUSING_CRAWL_LOCKDIR="$lock" \
			/bin/bash "$DIR/run-housing-$wrapper.sh" >"$output" 2>&1 || return 1
		if [[ "$(cat "$output")" != *"Residential portal collection is retired."* ||
			-e "$called" || -e "$lock" || -e "$TMP_ROOT/retired-$wrapper.log" ||
			"$(ls -A "$profile")" != marker || "$(cat "$profile/marker")" != keep ]]; then
			echo "FAIL: retired $wrapper touched runtime state or omitted the refusal" >&2
			return 1
		fi
	done
}

# The dedicated public NSW collector must still run with a synthetic input.
test_official_nsw_wrapper_invokes_only_vg_nsw() {
	local modefile="$TMP_ROOT/official-nsw-mode"
	cat >"$TMP_ROOT/official-collector" <<EOF
#!/bin/bash
printf '%s\n' "\$*" >"$modefile"
EOF
	chmod +x "$TMP_ROOT/official-collector"
	run_expect_rc 0 env -i PATH=/usr/bin:/bin HOME="$FAKE_HOME" \
		DATABASE_URL=postgresql://example.invalid/test \
		HOUSING_VG_BIN="$TMP_ROOT/official-collector" HOUSING_VG_LOG="$TMP_ROOT/official-nsw.log" \
		/bin/bash "$DIR/run-housing-vg-nsw.sh" || return 1
	[[ "$(cat "$modefile")" == "-mode vg-nsw" ]]
}

# hc_alert must reach BOTH channels: the macOS notification (existing hc_notify)
# and, when a webhook is configured, an HTTP POST. Faked by shadowing curl and
# osascript on PATH — no network, no real notification.
make_fake_tools() {
	FAKE_TOOLS="$TMP_ROOT/tools"
	mkdir -p "$FAKE_TOOLS"
	cat >"$FAKE_TOOLS/curl" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$@" >>"$TMP_ROOT/curl-args.txt"
exit 0
EOF
	chmod +x "$FAKE_TOOLS/curl"
}

test_hc_alert_posts_webhook_when_configured() {
	make_fake_tools
	rm -f "$TMP_ROOT/curl-args.txt"
	run_expect_rc 0 bash -c '
		set -uo pipefail
		PATH="$4:$PATH"
		source "$1/housing-crawl-common.sh"
		LOG="$3"
		CRAWL_ALERT_WEBHOOK="https://hooks.example.invalid/T000/B000"
		hc_alert "test alert message"
	' _ "$DIR" unused "$TMP_ROOT/alert.log" "$FAKE_TOOLS" || return 1
	if ! /usr/bin/grep -q "test alert message" "$TMP_ROOT/curl-args.txt"; then
		echo "FAIL: hc_alert did not POST the message to the webhook" >&2
		return 1
	fi
	if ! /usr/bin/grep -q "hooks.example.invalid" "$TMP_ROOT/curl-args.txt"; then
		echo "FAIL: hc_alert did not target CRAWL_ALERT_WEBHOOK" >&2
		return 1
	fi
}

test_hc_alert_escapes_json_quotes() {
	make_fake_tools
	rm -f "$TMP_ROOT/curl-args.txt"
	run_expect_rc 0 bash -c '
		set -uo pipefail
		PATH="$4:$PATH"
		source "$1/housing-crawl-common.sh"
		LOG="$3"
		CRAWL_ALERT_WEBHOOK="https://hooks.example.invalid/x"
		hc_alert "rc=8: reinstall with \"install-driver\""
	' _ "$DIR" unused "$TMP_ROOT/alert-esc.log" "$FAKE_TOOLS" || return 1
	if ! /usr/bin/grep -q '\\"install-driver\\"' "$TMP_ROOT/curl-args.txt"; then
		echo "FAIL: hc_alert did not JSON-escape double quotes" >&2
		return 1
	fi
}

test_hc_alert_noops_without_webhook() {
	make_fake_tools
	rm -f "$TMP_ROOT/curl-args.txt"
	run_expect_rc 0 bash -c '
		set -uo pipefail
		PATH="$4:$PATH"
		source "$1/housing-crawl-common.sh"
		LOG="$3"
		unset CRAWL_ALERT_WEBHOOK CRAWL_FRESHNESS_WEBHOOK 2>/dev/null || true
		hc_alert "should not be posted"
	' _ "$DIR" unused "$TMP_ROOT/alert-none.log" "$FAKE_TOOLS" || return 1
	if [[ -f "$TMP_ROOT/curl-args.txt" ]]; then
		echo "FAIL: hc_alert POSTed with no webhook configured" >&2
		return 1
	fi
}

# A DARK ALERT CHANNEL MUST ANNOUNCE THAT IT IS DARK. Verified 2026-08-18: the
# rig's ~/.shorted-housing-crawl.env holds ZERO webhook entries, so every
# hc_alert since it was written degraded silently to a macOS notification — the
# exact miss-able channel hc_alert was built to replace. The degradation must be
# a loud, named log line so the log an operator IS reading says why no page came.
test_hc_alert_warns_loudly_when_no_webhook_configured() {
	make_fake_tools
	local log="$TMP_ROOT/alert-nowebhook-warn.log"
	rm -f "$log"
	run_expect_rc 0 bash -c '
		set -uo pipefail
		PATH="$4:$PATH"
		source "$1/housing-crawl-common.sh"
		LOG="$3"
		unset CRAWL_ALERT_WEBHOOK CRAWL_FRESHNESS_WEBHOOK 2>/dev/null || true
		hc_alert "the thing broke"
	' _ "$DIR" unused "$log" "$FAKE_TOOLS" || return 1
	if ! /usr/bin/grep -q "NO WEBHOOK CONFIGURED" "$log"; then
		echo "FAIL: hc_alert degraded to a desktop notification without saying so: $(cat "$log" 2>/dev/null)" >&2
		return 1
	fi
	if ! /usr/bin/grep -q "CRAWL_ALERT_WEBHOOK" "$log" || ! /usr/bin/grep -q "CRAWL_FRESHNESS_WEBHOOK" "$log"; then
		echo "FAIL: the no-webhook warning does not name the variables to set: $(cat "$log")" >&2
		return 1
	fi
	if ! /usr/bin/grep -q "the thing broke" "$log"; then
		echo "FAIL: the no-webhook warning does not carry the alert message: $(cat "$log")" >&2
		return 1
	fi
}

# ...and it must NOT cry wolf when alerting is actually wired up.
test_hc_alert_does_not_warn_when_webhook_configured() {
	make_fake_tools
	local log="$TMP_ROOT/alert-webhook-nowarn.log"
	rm -f "$log" "$TMP_ROOT/curl-args.txt"
	run_expect_rc 0 bash -c '
		set -uo pipefail
		PATH="$4:$PATH"
		source "$1/housing-crawl-common.sh"
		LOG="$3"
		CRAWL_ALERT_WEBHOOK="https://hooks.example.invalid/T000/B000"
		hc_alert "the thing broke"
	' _ "$DIR" unused "$log" "$FAKE_TOOLS" || return 1
	if [[ -f "$log" ]] && /usr/bin/grep -q "NO WEBHOOK CONFIGURED" "$log"; then
		echo "FAIL: hc_alert warned about a missing webhook while one was configured" >&2
		return 1
	fi
}

# The wait-for-agent gate must give up after its budget, alert, and still
# return 0 — the collector has its own on-401 token refresh, so a missing
# agent must degrade the run to "will probably 401 loudly", never block it.
test_hc_wait_for_agent_times_out_alerts_and_proceeds() {
	make_fake_tools
	rm -f "$TMP_ROOT/curl-args.txt"
	run_expect_rc 0 bash -c '
		set -uo pipefail
		PATH="$4:$PATH"
		source "$1/housing-crawl-common.sh"
		LOG="$3"
		CRAWL_ALERT_WEBHOOK="https://hooks.example.invalid/x"
		CRAWL_AGENT_WAIT_S=1
		BRANDBRAIN_DIAG_PORT_FILE="$2/nonexistent-diag-port"
		hc_wait_for_agent
	' _ "$DIR" "$TMP_ROOT" "$TMP_ROOT/wait.log" "$FAKE_TOOLS" || return 1
	if ! /usr/bin/grep -qi "agent control port" "$TMP_ROOT/curl-args.txt"; then
		echo "FAIL: agent-wait timeout did not alert" >&2
		return 1
	fi
}

# Every scheduled run must open by naming the binary's vcs.revision, so "which
# code is the rig actually running" is answered by the log an operator is
# already reading — not by remembering `go version -m`. Faked `go` on PATH.
test_provenance_logged_at_run_start() {
	FAKE_TOOLS="$TMP_ROOT/tools"
	mkdir -p "$FAKE_TOOLS"
	cat >"$FAKE_TOOLS/go" <<'EOF'
#!/usr/bin/env bash
printf '\tbuild\tvcs.revision=abcdef1234567890abcdef1234567890abcdef12\n'
printf '\tbuild\tvcs.time=2026-08-15T08:02:10Z\n'
EOF
	chmod +x "$FAKE_TOOLS/go"
	local log="$TMP_ROOT/provenance.log"
	run_expect_rc 0 bash -c '
		set -uo pipefail
		PATH="$4:$PATH"
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		hc_log_binary_provenance
	' _ "$DIR" "$FAKE_COLLECTOR" "$log" "$FAKE_TOOLS" || return 1
	if ! /usr/bin/grep -q "vcs.revision=abcdef123456" "$log"; then
		echo "FAIL: provenance line missing or unabbreviated in $log" >&2
		return 1
	fi
}

# The case the PATH-based test above cannot see: launchd runs the wrappers with
# a MINIMAL PATH (/usr/bin:/bin:/usr/sbin:/sbin) and the plists set no
# EnvironmentVariables, so `command -v go` FAILS on the only rig context that
# matters — Homebrew's go lives at /opt/homebrew/bin/go. Before the candidate
# probe, every scheduled run logged "unknown" and the provenance feature was
# dark. Pin it: no go on PATH, a go at a CANDIDATE location, revision logged.
#  Exit 10 (cancelled) stops the drain at once: no retry, and the rc is kept.
test_common_cancelled_round_stops_without_retry() {
	local counter="$TMP_ROOT/cancel.count"
	: >"$counter"
	cat >"$FAKE_COLLECTOR" <<EOF
#!/usr/bin/env bash
case "\${2:-}" in
agent)
	echo x >>"$counter"
	echo "[agent] done: processed 3 job(s)"
	exit 10
	;;
*)
	exit 0
	;;
esac
EOF
	chmod +x "$FAKE_COLLECTOR"
	run_expect_rc 10 bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=3
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$TMP_ROOT/common-cancel.log" || return 1
	if [[ "$(wc -l <"$counter" | tr -d ' ')" -ne 1 ]]; then
		echo "FAIL: a cancelled round was retried (rounds=$(wc -l <"$counter"))" >&2
		return 1
	fi
}

# Exit 12 (another drainer holds the lock) stops the drain and keeps the rc.
test_common_lock_held_round_stops_the_drain() {
	apply_fake 12 0
	run_expect_rc 12 bash -c '
		set -uo pipefail
		source "$1/housing-crawl-common.sh"
		# hc_alert also raises a desktop notification (osascript). Keep the test silent.
		hc_notify() { :; }
		BIN="$2"
		LOG="$3"
		CRAWL_DRAIN_MAX_ROUNDS=3
		hc_drain_until_empty
	' _ "$DIR" "$FAKE_COLLECTOR" "$TMP_ROOT/common-held.log"
}

test_provenance_found_without_go_on_path() {
	local candidate_dir="$TMP_ROOT/candidate-go-bin"
	mkdir -p "$candidate_dir"
	cat >"$candidate_dir/go" <<'EOF'
#!/bin/bash
printf '\tbuild\tvcs.revision=0f1e2d3c4b5a69788796a5b4c3d2e1f009f1e2d3\n'
EOF
	chmod +x "$candidate_dir/go"
	local log="$TMP_ROOT/provenance-nopath.log"
	run_expect_rc 0 env PATH="/usr/bin:/bin" HOUSING_GO_BIN="$candidate_dir/go" \
		/bin/bash -c '
			set -uo pipefail
			source "$1/housing-crawl-common.sh"
			BIN="$2"
			LOG="$3"
			hc_log_binary_provenance
		' _ "$DIR" "$FAKE_COLLECTOR" "$log" || return 1
	if /usr/bin/grep -q "vcs.revision=unknown" "$log"; then
		echo "FAIL: provenance logged 'unknown' with go at a candidate path (the launchd case): $log" >&2
		return 1
	fi
	if ! /usr/bin/grep -q "vcs.revision=0f1e2d3c4b5a" "$log"; then
		echo "FAIL: provenance did not resolve go from HOUSING_GO_BIN: $(cat "$log")" >&2
		return 1
	fi
}

failures=0
test_common_preserves_fatal_zero_processed || failures=$((failures + 1))
test_common_allows_legitimate_empty_success || failures=$((failures + 1))
test_common_preserves_generic_failure || failures=$((failures + 1))
test_common_names_the_driver_fix_on_broken_env || failures=$((failures + 1))
test_common_retries_after_rewarm_and_recovers || failures=$((failures + 1))
test_common_rewarm_retry_budget_is_bounded || failures=$((failures + 1))
test_common_rewarm_retry_can_be_disabled || failures=$((failures + 1))
test_common_revalidates_once_per_drain || failures=$((failures + 1))
test_common_revalidates_when_a_round_ends_the_drain || failures=$((failures + 1))
test_common_does_not_revalidate_without_writes || failures=$((failures + 1))
test_common_revalidate_failure_keeps_the_drain_result || failures=$((failures + 1))
test_common_revalidates_at_most_once_per_interval || failures=$((failures + 1))
test_retired_wrappers_are_inert || failures=$((failures + 1))
test_official_nsw_wrapper_invokes_only_vg_nsw || failures=$((failures + 1))
test_hc_alert_posts_webhook_when_configured || failures=$((failures + 1))
test_hc_alert_escapes_json_quotes || failures=$((failures + 1))
test_hc_alert_noops_without_webhook || failures=$((failures + 1))
test_hc_alert_warns_loudly_when_no_webhook_configured || failures=$((failures + 1))
test_hc_alert_does_not_warn_when_webhook_configured || failures=$((failures + 1))
test_hc_wait_for_agent_times_out_alerts_and_proceeds || failures=$((failures + 1))
test_provenance_logged_at_run_start || failures=$((failures + 1))
test_provenance_found_without_go_on_path || failures=$((failures + 1))
test_common_cancelled_round_stops_without_retry || failures=$((failures + 1))
test_common_lock_held_round_stops_the_drain || failures=$((failures + 1))

if ((failures > 0)); then
	echo "housing lifecycle exit regression: $failures failure(s)" >&2
	exit 1
fi
echo "housing lifecycle exit regression: PASS"
