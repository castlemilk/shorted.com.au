# Housing collector deploy

The residential consumer-portal schedules are retired. Their old shell entry
points now stop before reading configuration, taking a lock, or starting a
collector or browser. Remove existing portal launchd schedules to stop repeated
invocations. A rig running staged scripts needs those copies refreshed before
they get this behavior.

The open-data collector runs in `official` mode. The dedicated NSW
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
