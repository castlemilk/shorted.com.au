# Housing collector deploy

The residential consumer-portal schedules are retired. Their old shell entry
points now stop before reading configuration, taking a lock, or starting a
collector or browser. Remove existing portal launchd schedules to stop repeated
invocations. A rig running staged scripts needs those copies refreshed before
they get this behavior.

The open-data collector runs in `official` mode (`all` is an alias; scheduled as
`house-price-collector-monthly` on Omega-HA, 5th of month 16:00 UTC), which includes
VIC `vg_vic`. VIC discovers its
annual workbook from DataVic CKAN and fetches it with `stealthhttp`'s native engine
(plain Go HTTP 403s on `land.vic.gov.au`); `isVICCurrent()` skips the workbook
download once `house_price_ingest_runs.last_period` reaches the published year-end,
and `VIC_VPSR_FILE=/path/to/houses-by-suburb-YYYY-YYYY.xlsx` forces a local-file
ingest when an operator override is needed. The dedicated NSW
Valuer-General wrapper below remains available for the official PSI feed.

## NSW Valuer-General PSI (`-mode vg-nsw`)

The normal Cloud Run `official`/`all` schedule deliberately skips `vg_nsw` so it
does not repeatedly challenge the NSW site from datacenter egress. It still runs
the persisted-period freshness assertion: a missing `vg_nsw` source or a period
older than the configured 550-day horizon writes an error to
`house_price_ingest_runs` and exits non-zero. The dedicated `vg-nsw` mode fetches
only NSW PSI from an approved residential Mac, writes regions/facts/run status,
asserts NSW freshness, refreshes housing views after a successful ingest, and
propagates exit `1` on failure. Exit `9` means the ingest COMMITTED and the views
refreshed, but a fetched year kept its stale medians — it fetched under 50,000
sales, or pruning it would remove over 20% of its rows. Both point at a
truncated download or a parser regression: read the `WARNING prune held back` /
`upserted but NOT pruned` log lines (also stored in the run row's `detail`)
before re-running. The wrapper sends a distinct notification for it.

No Chrome or Playwright setup is needed for this source. Build the same collector
binary used by the crawl:

```bash
cd services
go build -o "$HOME/bin/house-price-collector" ./house-price-collector/
```

Create a dedicated machine-local env file (never commit it):

```bash
cat > "$HOME/.shorted-housing-vg.env" <<'ENV'
DATABASE_URL=postgresql://...  # prod Supabase transaction pooler, port 6543
# VG_NSW_TIMEOUT_MIN=240
# HOUSING_VG_BIN=/absolute/path/to/house-price-collector
# HOUSING_VG_LOG=/absolute/path/to/shorted-housing-vg-nsw.log
ENV
chmod 600 "$HOME/.shorted-housing-vg.env"
```

Run it manually first and check the propagated status/log:

```bash
cd services/house-price-collector/deploy
bash run-housing-vg-nsw.sh
echo "$?"  # 0 = ingested and fresh; 1 = fetch/persist/freshness failure
tail -100 "$HOME/Library/Logs/shorted-housing-vg-nsw.log"
```

Install the monthly launchd job (8th at 04:30 local):

```bash
cd services/house-price-collector/deploy
REPO="$(cd ../../.. && pwd)"
sed -e "s#__REPO__#$REPO#g" -e "s#__HOME__#$HOME#g" \
  com.shorted.housing-vg-nsw.plist.template \
  > "$HOME/Library/LaunchAgents/com.shorted.housing-vg-nsw.plist"
plutil -lint "$HOME/Library/LaunchAgents/com.shorted.housing-vg-nsw.plist"
launchctl unload "$HOME/Library/LaunchAgents/com.shorted.housing-vg-nsw.plist" 2>/dev/null
launchctl load "$HOME/Library/LaunchAgents/com.shorted.housing-vg-nsw.plist"
launchctl start com.shorted.housing-vg-nsw
```

After the first real run, verify persistence rather than relying only on the
process log:

```sql
SELECT count(*) AS rows, MAX(period) AS max_period, MAX(fetched_at) AS fetched_at
FROM house_prices WHERE source = 'vg_nsw';

SELECT source, last_period, last_fetched_at, rows_upserted, status, detail
FROM house_price_ingest_runs WHERE source = 'vg_nsw';
```

Do not schedule this mode on Cloud Run and do not add a challenge-bypass or
user-agent-only workaround. If the residential run is challenged, leave the
non-zero status/error row intact and investigate the official source manually.

### ABS Data by Region worker handoff

The Mac checks `abs_regional_lga` at 04:30 Melbourne time. Cloud Run checks the
same source at 13:15 using `-mode council-regional-backup`. The Mac gets the
first 24 hours of each UTC month. After that, a worker can pick up an unfinished
month on its next check. This feed covers council transfer medians, transfer
counts and financial-year dwelling approvals. The existing monthly Cloud Run
job continues to gather the other national, state and council feeds.

1. Build the reviewed checkout's collector into
   `~/bin/house-price-collector-council`. Provision the approved collector
   `DATABASE_URL` in the user-owned `~/.shorted-housing-council.env` (mode 0600).
2. Run `deploy/run-housing-council-regional.sh --status` from the collector's
   source directory. This checks the source receipt and persisted sale-price
   period in a read-only transaction, without fetching ABS.
3. Render `com.shorted.housing-council-regional.plist.template` with the stable
   checkout root and home directory, run `plutil -lint`, then load it in
   `gui/$(id -u)` on the designated Mac. The daily check runs at 04:30 local
   time and records at most one success per UTC calendar month. Check
   `~/Library/Logs/shorted-council-regional.err.log` for redacted receipts.
   `launchctl bootout gui/$(id -u)/com.shorted.housing-council-regional`
   disables this owner.

Each worker tries the same PostgreSQL transaction lock, reads the current
receipt, and contacts ABS only when the month is due. The owner commits the
facts and receipt together. A concurrent worker returns `busy`. A retry after
a successful commit returns `not_due`. If the owner disconnects before commit,
PostgreSQL releases the claim and rolls back the writes. A later attempt can
repeat the read from ABS.

The local, backup and manual council commands observe the monthly ABS window
from the 4th at 16:00 to the 6th at 16:00 UTC. They share a two-hour hold for
transient failures, at least 24 hours for HTTP 429 and at least seven days for
HTTP 401 or 403. A longer Retry-After extends the provider hold. A previously
recorded success satisfies that UTC month, including receipts from older
versions where the identity of the worker is unknown.

Run `python3 deploy/housing-worker-status.py` on the designated Mac for the
LaunchAgent, BrandBrain, the monthly schedule, the daily backup schedule and
the shared council receipt. The receipt reports `last_success`, the most recent
attempt's `last_worker`, and each scheduled worker's most recent commit in
`last_local_success` and `last_remote_success`. A Scheduler delivery or a
successful `not_due` check can occur without new facts.
