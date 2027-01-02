// Package shortdatasync is the `shorted short-data-sync` job — the ASIC
// short-position pipeline that the `shorts-data-sync` Cloud Run Job runs
// (docs/jobs-consolidation-plan.md Phase 3, item 9). It began as the Python→Go
// port of services/daily-sync/deprecated/comprehensive_daily_sync.py; that tree
// (and its never-deployed sibling services/short-data-sync) was deleted in the
// cleanup slice, so parity notes below are provenance, not a live comparison.
//
// It owns the ASIC pipeline end to end:
//
//	ASIC index JSON → per-day CSV download → parse → upsert into "shorts"
//	→ data-health report → refresh_all_materialized_views()
//	→ frontend revalidation ping → optional Algolia trigger
//	→ one sync_status row for the admin jobs dashboard.
//
//	-days N          how far back to look when the shorts table is empty (SYNC_DAYS_SHORTS)
//	-reconcile-days N re-check the last N published dates against ASIC and write
//	                 what is missing or changed (SYNC_RECONCILE_DAYS, default 20)
//	-reconcile-rotation K also re-check a rotating 1/K of the whole archive, so
//	                 every date is re-verified every K days (SYNC_RECONCILE_ROTATION,
//	                 default 28; 0 disables) — see reconcile.go
//	-reconcile-from D / -reconcile-to D  reconcile an explicit date range instead
//	                 (the one-off repair of history)
//	-batch-size N    recorded into sync_status.checkpoint_batch_size (SYNC_BATCH_SIZE)
//	-sync-algolia    trigger the Algolia index sync after a successful run (SYNC_ALGOLIA)
//	-dry-run         run the whole pipeline, write NOTHING
//	-shadow          -dry-run plus a machine-readable JSON summary on stdout
//	-stocks CODES    per-stock validation report (requires -shadow)
//	-validate-days N validation window: the last N PUBLISHED ASIC dates,
//	                 ignoring what is already ingested (requires -stocks)
//	-poll            the cheap intraday probe (flag only, no env): ingest only
//	                 what ASIC published after MAX("DATE"), with no reconcile
//	                 pass and, when nothing is new, no writes at all — see runPoll
//
// Every flag except -poll defaults from the env var in parentheses, so the
// deployed env-only contract keeps working untouched and a flag wins when both
// are set (the `shorted news` RUN_MODE → -run-mode convention).
//
// # Two schedules: the daily run and the intraday poll
//
// ASIC publishes each day's file at 11:30 Australia/Sydney (measured
// 2026-10-01..06 from the CSVs' Last-Modified: 00:30 UTC in AEDT, 01:30 UTC in
// AEST). The daily run fires at 10:00 UTC, about 9.5 hours later, and stays the
// backstop and the ONLY run that reconciles. A Cloud Scheduler job runs `-poll`
// just after ASIC's 11:30 Sydney posting (11:32, 11:37, 11:47) and then hourly
// to 15:15 on weekdays, as a fallback for a late file: a poll that
// finds nothing costs one LastShortsDate SELECT and one index fetch, and leaves
// no sync_status row behind, so twenty empty polls a day do not bury the admin
// jobs dashboard.
//
// # Reuse decision: prices and key metrics are NOT here
//
// The Python script did three unrelated things in one process: the ASIC shorts
// ingest, a yfinance/Alpha-Vantage stock_prices sweep (checkpointed in batches
// of 500, which is why the job had an 8h timeout, 5 retries and an exit-code-2
// "partial" protocol), and a yfinance key-metrics refresh of
// "company-metadata".key_metrics.
//
// The price sweep is ALREADY ported: `shorted market-data serve|sync` (Phase 2c)
// owns stock_prices, with the same Yahoo-then-Alpha provider chain, its own
// gap detector, failure tracker and checkpoint store. Porting it a second time
// here would put two schedules on one table with two different resume
// protocols. So this job is deliberately shorts-only, which also retires the
// batch/retry machinery: with no per-stock loop there is no partial state, so
// the run either completes (exit 0) or fails (exit 1) — the exit-2 retry
// protocol is gone.
//
// The key-metrics refresh is NOT ported here either (it is a yfinance scrape
// of company metadata, not the ASIC pipeline). It is `shorted key-metrics`
// (services/jobs/internal/jobs/keymetrics), a VKE CronJob: the shorts API's
// SyncKeyMetrics RPC is retired and no longer writes key_metrics.
//
// # Preserved landmines
//
//   - The MV refresh sends `SET statement_timeout = 0` and
//     refresh_all_materialized_views() as ONE simple-protocol command, so the
//     disarm provably applies to the refresh even through the transaction
//     pooler (see store.go).
//   - sync_status resume keys on CLOUD_RUN_EXECUTION, never the calendar date
//     (PR #231; see recorder.go).
//   - The revalidation ping fires only when rows actually changed, and never
//     fails the run.
package shortdatasync

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/castlemilk/shorted.com.au/services/jobs/internal/platform"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/runner"
	"github.com/castlemilk/shorted.com.au/services/pkg/asxcalendar"
)

// maxConns keeps the pool tiny: this job is a single writer against the
// Supabase pooler.
const maxConns = 2

// defaults mirror the deployed image's ENV defaults.
const (
	defaultSyncDays  = 7
	defaultBatchSize = 500
)

// The VALIDATION window (`-stocks` runs only). See validationScan.
const (
	// defaultValidateDays is how many of the most recent PUBLISHED ASIC dates a
	// validation run re-parses when the operator does not say. A trading week
	// is enough to show a pattern and small enough to finish in seconds.
	defaultValidateDays = 7
	// maxValidateDays caps it. A validation is a diagnostic read by a human in
	// a console table; beyond a month it is a backfill audit, and the run's
	// download volume stops being trivial.
	maxValidateDays = 30
)

// The RECONCILE window (every live run). See reconcile.go.
const (
	// defaultReconcileDays is how many of the most recent published ASIC dates
	// every run re-checks for missing rows. Twenty business days is about four
	// weeks: a date one bad run damages is retried by each of the next twenty,
	// for twenty ~45KB downloads and twenty small SELECTs a day.
	defaultReconcileDays = 20
	// maxReconcileDays caps the rolling window. Reaching further back is what
	// the rotation (routinely) and -reconcile-from (on demand) are for.
	maxReconcileDays = 750
	// defaultReconcileRotation re-verifies every date in the archive once every
	// 28 days, at ~1/28 of it (~150 files) per daily run.
	defaultReconcileRotation = 28
	// maxReconcileRotation keeps a slice from shrinking to nothing useful.
	maxReconcileRotation = 365
)

// config is the parsed flag set, threaded explicitly (package-level flag vars
// would leak across subcommands).
type config struct {
	days        int
	batchSize   int
	syncAlgolia bool
	dryRun      bool
	shadow      bool
	// stocks is the validated, normalised `-stocks` code list (nil when unset).
	// Only ever populated alongside shadow — see parseConfig.
	stocks []string
	// validateDays is the VALIDATION window: how many of the most recent
	// published ASIC dates a `-stocks` run re-parses. Read on that path ONLY —
	// a sync and a plain `-shadow` parity run never consult it.
	validateDays int
	// reconcileDays is the RECONCILE window: how many of the most recent
	// published dates at or before the run's starting MAX("DATE") are
	// re-checked against ASIC. Live and dry runs only; 0 disables.
	reconcileDays int
	// reconcileRotation adds a rotating 1/K slice of the whole archive to every
	// run's reconcile window; 0 disables.
	reconcileRotation int
	// reconcileFrom/reconcileTo, when set, REPLACE both windows with an explicit
	// range (the one-off repair). Zero when unset.
	reconcileFrom, reconcileTo time.Time
	// poll selects runPoll: probe for files newer than MAX("DATE"), ingest
	// only those, never reconcile. Flag only — see parseConfig.
	poll bool
	// grossOnly runs only the ASX T+1 Daily Gross Short Sales ingest (no ASIC T+4 sync).
	grossOnly bool
	// skipGross skips the best-effort ASX T+1 gross short sales sync in finishRun.
	skipGross bool
	// asxGrossURL overrides DefaultASXGrossShortSalesURL (for tests or operators).
	asxGrossURL string
}

// Job returns the `shorted short-data-sync` subcommand.
func Job() runner.Job {
	return runner.Func{
		JobName: "short-data-sync",
		Desc:    "ingest ASIC daily short positions into shorts, refresh MVs, bust the frontend cache (-poll: the cheap intraday probe)",
		DryRun:  true,
		Fn:      Run,
	}
}

// Run executes the ASIC shorts sync.
func Run(ctx context.Context, args []string) error {
	cfg, err := parseConfig(ctx, args)
	if err != nil {
		return err
	}
	warnUnsupportedEnv()

	client := &http.Client{}
	now := time.Now().UTC()

	log.Printf("🚀 SHORT DATA SYNC — starting (days=%d dry-run=%v shadow=%v poll=%v algolia=%v stocks=%v)",
		cfg.days, cfg.dryRun, cfg.shadow, cfg.poll, cfg.syncAlgolia, cfg.stocks)

	pool, err := platform.ConnectFromEnv(ctx, platform.WithMaxConns(maxConns))
	if err != nil {
		return err
	}
	defer pool.Close()
	store := &pgStore{db: pool}

	if cfg.shadow {
		summary, err := runShadow(ctx, cfg, store, client, now)
		if err != nil {
			return err
		}
		if len(cfg.stocks) > 0 {
			// The DURABLE copy: gs://<bucket>/validations/<execution>.json is
			// what the admin console reads. Fail-soft — the run still succeeds
			// if the upload does not, and says so in the summary below.
			publishValidationArtifact(ctx, cfg, &summary, gcsObjectWriter{},
				validationBucket(), os.Getenv("CLOUD_RUN_EXECUTION"))
			// One compact, prefixed line, kept for the operator who is already
			// looking at the logs. Emitted AFTER the upload so it carries the
			// artifact's address (or its failure).
			return summary.writeValidationLine(os.Stdout)
		}
		// Plain shadow: the parity path. No object, no GCS client, no network
		// call beyond the ASIC fetch — see artifact.go.
		return summary.writeJSON(os.Stdout)
	}
	if cfg.grossOnly {
		_, _, err := syncASXGrossShortSales(ctx, store.db, client, cfg.asxGrossURL, cfg.dryRun)
		return err
	}
	if cfg.poll {
		return runPoll(ctx, cfg, store, client, now)
	}
	return runSync(ctx, cfg, store, client, now)
}

// syncASXGrossShortSales fetches ASX's T+1 daily gross short sales report and
// upserts it into public.asx_gross_short_sales. Dry runs fetch and parse
// without writing to Postgres.
func syncASXGrossShortSales(ctx context.Context, db database, client *http.Client, url string, dryRun bool) (time.Time, int, error) {
	if strings.TrimSpace(url) == "" {
		url = DefaultASXGrossShortSalesURL
	}
	reportDate, rows, err := FetchASXGrossShortSales(ctx, client, url)
	if err != nil {
		return time.Time{}, 0, err
	}
	if dryRun {
		log.Printf("[dry-run] ASX T+1 gross short sales: parsed %d rows for %s (not written)",
			len(rows), reportDate.Format("2006-01-02"))
		return reportDate, len(rows), nil
	}
	written, err := upsertASXGrossShortSales(ctx, db, rows)
	if err != nil {
		return reportDate, written, err
	}
	log.Printf("✅ ASX T+1 gross short sales: %d rows upserted for %s",
		written, reportDate.Format("2006-01-02"))
	return reportDate, written, nil
}

// parseConfig parses flags, defaulting each from its env var.
func parseConfig(ctx context.Context, args []string) (config, error) {
	globals := runner.FromContext(ctx)

	fs := flag.NewFlagSet("short-data-sync", flag.ContinueOnError)
	cfg := config{}
	fs.IntVar(&cfg.days, "days", platform.GetEnvInt("SYNC_DAYS_SHORTS", defaultSyncDays),
		"Days of ASIC files to look back when the shorts table is empty (env SYNC_DAYS_SHORTS)")
	fs.IntVar(&cfg.batchSize, "batch-size", platform.GetEnvInt("SYNC_BATCH_SIZE", defaultBatchSize),
		"Recorded into sync_status.checkpoint_batch_size for dashboard continuity (env SYNC_BATCH_SIZE)")
	fs.BoolVar(&cfg.syncAlgolia, "sync-algolia", platform.GetEnvBool("SYNC_ALGOLIA", false),
		"Trigger the Algolia index sync after a successful run (env SYNC_ALGOLIA)")
	fs.BoolVar(&cfg.dryRun, "dry-run", globals.DryRun,
		"Download and parse everything, write nothing (no DB, no Algolia, no revalidation)")
	fs.BoolVar(&cfg.shadow, "shadow", false,
		"Implies -dry-run and prints a JSON parity summary on stdout")
	stocks := fs.String("stocks", "",
		"Comma-separated ASX product codes (max 20) to produce a per-stock validation report for; requires -shadow")
	fs.IntVar(&cfg.validateDays, "validate-days", defaultValidateDays,
		fmt.Sprintf("VALIDATION ONLY (requires -stocks): how many of the most recent PUBLISHED ASIC dates to re-parse, ignoring what is already ingested (1-%d)", maxValidateDays))
	fs.IntVar(&cfg.reconcileDays, "reconcile-days", platform.GetEnvInt("SYNC_RECONCILE_DAYS", defaultReconcileDays),
		fmt.Sprintf("Re-check the last N PUBLISHED ASIC dates already ingested and write whatever is missing or changed (0-%d, 0 disables; env SYNC_RECONCILE_DAYS)", maxReconcileDays))
	fs.IntVar(&cfg.reconcileRotation, "reconcile-rotation", platform.GetEnvInt("SYNC_RECONCILE_ROTATION", defaultReconcileRotation),
		fmt.Sprintf("Also re-check a rotating 1/K of the whole archive each run, so every date is re-verified every K days (0-%d, 0 disables; env SYNC_RECONCILE_ROTATION)", maxReconcileRotation))
	reconcileFrom := fs.String("reconcile-from", "",
		"Reconcile every published date from this one (YYYY-MM-DD) instead of the rolling windows — the one-off repair of history")
	reconcileTo := fs.String("reconcile-to", "",
		"With -reconcile-from: stop at this date (YYYY-MM-DD) instead of the latest ingested one")
	// Deliberately NOT defaulted from an env var. The job's env is shared by
	// every execution, so a SYNC_POLL=true left in it would silently turn the
	// daily backstop into a poll and switch the reconcile pass off for good.
	// The poll scheduler passes the flag as a per-execution arg override.
	fs.BoolVar(&cfg.poll, "poll", false,
		"Intraday probe: ingest only files ASIC published after MAX(\"DATE\"); no reconcile, and no sync_status row when nothing is new")
	fs.BoolVar(&cfg.grossOnly, "gross-only", false,
		"Ingest only the ASX T+1 Daily Gross Short Sales report (skips ASIC T+4 sync)")
	fs.BoolVar(&cfg.skipGross, "skip-gross", false,
		"Skip the best-effort ASX T+1 Daily Gross Short Sales sync at the end of live runs")
	fs.StringVar(&cfg.asxGrossURL, "asx-gross-url", strings.TrimSpace(os.Getenv("ASX_GROSS_SHORT_SALES_URL")),
		"Licensed ASX T+1 Daily Gross Short Sales report URL (defaults to ASX_GROSS_SHORT_SALES_URL; empty disables best-effort T+1 sync in live runs)")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return config{}, runner.ErrUsage
		}
		return config{}, err
	}
	if fs.NArg() > 0 {
		return config{}, fmt.Errorf("unexpected argument %q", fs.Arg(0))
	}
	if cfg.days < 1 {
		return config{}, fmt.Errorf("invalid -days %d (want >= 1)", cfg.days)
	}
	if cfg.validateDays < 1 || cfg.validateDays > maxValidateDays {
		return config{}, fmt.Errorf("invalid -validate-days %d (want 1-%d)", cfg.validateDays, maxValidateDays)
	}
	if cfg.reconcileDays < 0 || cfg.reconcileDays > maxReconcileDays {
		return config{}, fmt.Errorf("invalid -reconcile-days %d (want 0-%d; 0 disables the recent window)", cfg.reconcileDays, maxReconcileDays)
	}
	if cfg.reconcileRotation < 0 || cfg.reconcileRotation > maxReconcileRotation {
		return config{}, fmt.Errorf("invalid -reconcile-rotation %d (want 0-%d; 0 disables the rotation)", cfg.reconcileRotation, maxReconcileRotation)
	}
	if raw := strings.TrimSpace(*reconcileFrom); raw != "" {
		d, err := time.Parse("2006-01-02", raw)
		if err != nil {
			return config{}, fmt.Errorf("invalid -reconcile-from %q (want YYYY-MM-DD)", raw)
		}
		cfg.reconcileFrom = d
	}
	if raw := strings.TrimSpace(*reconcileTo); raw != "" {
		if cfg.reconcileFrom.IsZero() {
			return config{}, fmt.Errorf("-reconcile-to requires -reconcile-from")
		}
		d, err := time.Parse("2006-01-02", raw)
		if err != nil {
			return config{}, fmt.Errorf("invalid -reconcile-to %q (want YYYY-MM-DD)", raw)
		}
		if d.Before(cfg.reconcileFrom) {
			return config{}, fmt.Errorf("-reconcile-to %s is before -reconcile-from %s", raw, cfg.reconcileFrom.Format("2006-01-02"))
		}
		cfg.reconcileTo = d
	}
	if cfg.shadow {
		cfg.dryRun = true
	}
	validateDaysSet := false
	var reconcileFlags []string
	fs.Visit(func(f *flag.Flag) {
		switch f.Name {
		case "validate-days":
			validateDaysSet = true
		case "reconcile-days", "reconcile-rotation", "reconcile-from", "reconcile-to":
			reconcileFlags = append(reconcileFlags, "-"+f.Name)
		}
	})
	if cfg.poll {
		// Refused, not ignored: each of these asks for work a poll exists to
		// skip. -dry-run is allowed (probe and parse, write nothing).
		var bad []string
		if cfg.shadow {
			bad = append(bad, "-shadow")
		}
		if strings.TrimSpace(*stocks) != "" {
			bad = append(bad, "-stocks")
		}
		if validateDaysSet {
			bad = append(bad, "-validate-days")
		}
		bad = append(bad, reconcileFlags...)
		if len(bad) > 0 {
			return config{}, fmt.Errorf("%s cannot be combined with -poll: a poll only ingests files newer than the table and leaves reconcile to the daily run (use -poll -dry-run to preview)", strings.Join(bad, " "))
		}
	}
	if cfg.shadow && len(reconcileFlags) > 0 {
		// Refused, not ignored: a shadow run is the pinned parity path and
		// never reconciles. Only the FLAGS are refused — SYNC_RECONCILE_* in
		// the job's env must not break the admin console's -shadow runs, which
		// inherit it.
		return config{}, fmt.Errorf("%s has no effect on a -shadow run; preview a repair with -dry-run instead", strings.Join(reconcileFlags, " "))
	}
	if !cfg.reconcileFrom.IsZero() {
		for _, name := range reconcileFlags {
			if name == "-reconcile-days" || name == "-reconcile-rotation" {
				// A range REPLACES the rolling windows; setting both would
				// silently ignore one of them.
				return config{}, fmt.Errorf("%s has no effect with -reconcile-from, which replaces the rolling windows", name)
			}
		}
	}
	if raw := strings.TrimSpace(*stocks); raw != "" {
		// A SCOPED LIVE RUN IS REFUSED, on purpose. `-stocks` narrows what the
		// report talks about; it does NOT narrow what the pipeline writes. A
		// live run with -stocks would still upsert every row in every file while
		// printing a report about three of them — the most misleading possible
		// combination. So the flag is only legal in shadow mode, where nothing
		// is written at all.
		if !cfg.shadow {
			return config{}, fmt.Errorf("-stocks requires -shadow: a per-stock report is a read-only validation, and -stocks does NOT scope the writes a live run performs")
		}
		codes, err := parseStockCodes(raw)
		if err != nil {
			return config{}, err
		}
		cfg.stocks = codes
	} else if validateDaysSet {
		// Refused rather than ignored. `-validate-days` moves the VALIDATION
		// window only; on a sync or a plain `-shadow` parity run it does
		// nothing at all, and silently doing nothing is how an operator ends up
		// trusting a number that was never used.
		return config{}, fmt.Errorf("-validate-days requires -stocks: it widens the validation window only, and has no effect on a sync or on a plain -shadow parity run")
	}
	return cfg, nil
}

// unsupportedEnv are the deployed job's price/metric knobs. This job does not
// read them; warning loudly beats silently ignoring a variable an operator set
// expecting an effect.
var unsupportedEnv = []string{
	"SYNC_DAYS_STOCK_PRICES",
	"SYNC_KEY_METRICS",
	"ALPHA_VANTAGE_API_KEY",
	"MAX_STOCK_FAILURE_RETRIES",
}

func warnUnsupportedEnv() {
	for _, key := range unsupportedEnv {
		if os.Getenv(key) != "" {
			log.Printf("⚠️  %s is set but ignored: `shorted short-data-sync` does not sync prices or key metrics (see the package doc)", key)
		}
	}
}

// beginRun opens a write run's bookkeeping: the stuck-run cleanup and the
// sync_status row. A dry run opens neither and gets a nil recorder.
func beginRun(ctx context.Context, cfg config, store *pgStore) (*recorder, error) {
	if cfg.dryRun {
		return nil, nil
	}
	if n, err := store.CleanupStuckRuns(ctx); err != nil {
		// Never fatal: an unclean dashboard must not stop an ingest.
		log.Printf("⚠️  could not clean up stuck runs: %v", err)
	} else if n > 0 {
		log.Printf("🧹 Cleaned up %d stuck job(s) from previous runs", n)
	}

	existing, err := store.findResumableRun(ctx, os.Getenv("CLOUD_RUN_EXECUTION"))
	if err != nil {
		return nil, err
	}
	rec := newRecorder(store, existing)
	if err := rec.Start(ctx, 0, cfg.batchSize, existing != ""); err != nil {
		return nil, err
	}
	return rec, nil
}

// runSync is the write path.
func runSync(ctx context.Context, cfg config, store *pgStore, client *http.Client, now time.Time) error {
	rec, err := beginRun(ctx, cfg, store)
	if err != nil {
		return err
	}

	fail := func(err error) error {
		if rec != nil {
			rec.Fail(ctx, truncateBytes([]byte(err.Error()), 1000))
		}
		return err
	}

	// Read BEFORE the forward window writes anything: the reconcile pass owns
	// every published date up to here, the forward window every date after.
	reconcileUpTo, haveData, err := store.LastShortsDate(ctx)
	if err != nil {
		return fail(err)
	}

	// What this run writes, for the revalidation ping. An initial load writes
	// every stock on every date in its window: nothing narrow to name.
	changes := &changeSet{}
	if !haveData {
		changes.markBroad()
	}

	recordCount, err := syncShorts(ctx, cfg, store, client, now, nil, changes)
	var noIndex *indexUnavailableError
	if errors.As(err, &noIndex) {
		// Nothing was synced, but the tail still runs so the health report and
		// MV refresh happen as before; sync_status records the failure truthfully
		// instead of marking the run completed.
		outErr := fmt.Errorf("could not read the ASIC file list, so no short data was synced: %w", noIndex.err)
		finishRun(ctx, cfg, store, client, rec, 0, changes, outErr)
		return outErr
	}
	if err != nil {
		return fail(err)
	}
	log.Printf("✅ Shorts update complete: %d total records updated", recordCount)

	// An empty table is an initial load: the forward window just wrote all of
	// it, so there is nothing behind it to reconcile.
	if haveData {
		rep, err := reconcileRecent(ctx, cfg, store, client, reconcileUpTo, truncateDay(now))
		if err != nil {
			return fail(err)
		}
		recordCount += rep.RowsWritten
		changes.merge(rep.changed)
	}

	freshErr := checkFreshness(ctx, store, now)
	finishRun(ctx, cfg, store, client, rec, recordCount, changes, freshErr)
	return freshErr
}

// indexUnavailableError is a sync that could not read the ASIC index. The
// daily run fails on it; a poll and a shadow run treat it as "no files".
type indexUnavailableError struct{ err error }

func (e *indexUnavailableError) Error() string { return "asic index unavailable: " + e.err.Error() }
func (e *indexUnavailableError) Unwrap() error { return e.err }

// maxTradingDaysBehind is how far the newest ingested date may trail today, in
// ASX trading days, before the daily run fails. ASIC publishes four trading
// days after the trading day (T+4); six leaves two trading days of slack and
// matches .github/workflows/shorts-data-freshness.mjs (STALE_TRADING_DAYS = 6).
const maxTradingDaysBehind = 6

// tradingDaysBetween counts the ASX trading days strictly after from, up to and
// including to. It is 0 when to is not after from.
func tradingDaysBetween(from, to time.Time) int {
	n := 0
	for d := truncateDay(from).AddDate(0, 0, 1); !d.After(truncateDay(to)); d = d.AddDate(0, 0, 1) {
		if asxcalendar.IsTradingDay(d) {
			n++
		}
	}
	return n
}

// checkFreshness fails the daily run when the newest short data is older than
// ASIC's publishing lag can explain, whatever the cause. It is the backstop
// for a sync that "succeeds" without writing anything.
func checkFreshness(ctx context.Context, store *pgStore, now time.Time) error {
	last, haveData, err := store.LastShortsDate(ctx)
	if err != nil || !haveData {
		return nil
	}
	return staleError(last, now)
}

// staleError is checkFreshness's decision as a pure function.
func staleError(last, now time.Time) error {
	if behind := tradingDaysBetween(last, now); behind > maxTradingDaysBehind {
		return fmt.Errorf("short data is stale: the newest date is %s, %d trading days ago (at most %d is expected)",
			last.Format("2006-01-02"), behind, maxTradingDaysBehind)
	}
	return nil
}

// finishRun is every write run's tail, shared by runSync and runPoll: the
// health report, then (live runs only) the MV refresh, the revalidation ping
// when rows changed, the optional Algolia trigger and the sync_status
// finalization. When runErr is non-nil (for example a freshness breach or an
// unavailable ASIC index), sync_status is marked failed with the error message
// so the admin dashboard reflects the real run outcome.
func finishRun(ctx context.Context, cfg config, store *pgStore, client *http.Client, rec *recorder, recordCount int, changes *changeSet, runErr error) {
	logHealth(ctx, store)

	if cfg.dryRun {
		log.Printf("[dry-run] skipping MV refresh, revalidation and Algolia; nothing was written")
		return
	}

	log.Printf("🔄 REFRESHING MATERIALIZED VIEWS")
	store.RefreshMaterializedViews(ctx)

	// Best-effort ASX T+1 Daily Gross Short Sales ingest alongside live ASIC runs
	// when an explicit licensed feed URL is configured via ASX_GROSS_SHORT_SALES_URL
	// or -asx-gross-url. Never fails the primary ASIC T+4 sync.
	if !cfg.skipGross && strings.TrimSpace(cfg.asxGrossURL) != "" {
		grossCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		if _, _, err := syncASXGrossShortSales(grossCtx, store.db, client, cfg.asxGrossURL, false); err != nil {
			log.Printf("⚠️  ASX T+1 gross short sales sync failed (non-fatal): %v", err)
		}
		cancel()
	}

	// Event-driven ISR bust, only when data actually changed. Best-effort by
	// construction: nothing here can fail the run. Immediately follow with a
	// warm-cache pass so invalidated shorts hubs re-prime before crawlers hit
	// cold renders after the 11:35 AEDT ASIC update.
	if recordCount > 0 {
		pingRevalidation(changes, platform.PingRevalidateOK)
		platform.PingWarmCache("short-data-sync", "shorts")
	} else {
		log.Printf("No new shorts records; skipping cache revalidation.")
	}

	if cfg.syncAlgolia {
		triggerAlgoliaSync(ctx, client)
	} else {
		log.Printf("🔍 Algolia sync not enabled, skipping")
	}

	finalizeSyncStatus(ctx, rec, recordCount, runErr)
}

func finalizeSyncStatus(ctx context.Context, rec *recorder, recordCount int, runErr error) {
	if rec == nil {
		return
	}
	rec.shortsRecordsUpdated = recordCount
	if runErr != nil {
		rec.Fail(ctx, truncateBytes([]byte(runErr.Error()), 1000))
		return
	}
	if err := rec.Complete(ctx, true); err != nil {
		// The data is committed; a status-write failure must not fail the run
		// (the Python logged and exited cleanly here too).
		log.Printf("⚠️  %v", err)
	}
}

// errPollEmptyTable is a poll against a table with no rows. A poll's window
// is "after MAX(DATE)", which does not exist yet; the initial load (and its
// -days look-back) belongs to a plain sync.
var errPollEmptyTable = errors.New("-poll needs an ingested shorts table (it only fetches files newer than MAX(\"DATE\")); run a plain sync first")

// pollPlan is the poll's whole decision as a pure function: given the ASIC
// index, the latest ingested date and today, which files are new. It reuses
// the sync's own window (syncFileWindow, selectFiles) so a poll and the daily
// run can never disagree about what "new" means. A nil result means there is
// nothing to do.
func pollPlan(index []asicFile, days int, today, lastDate time.Time) (files []asicFile, cutoffDate time.Time) {
	cutoffDate, upToDate := syncFileWindow(days, today, lastDate, true)
	if upToDate {
		return nil, cutoffDate
	}
	files = selectFiles(index, yyyymmdd(cutoffDate))
	if len(files) == 0 {
		return nil, cutoffDate
	}
	return files, cutoffDate
}

// runPoll is the `-poll` path: the cheap intraday probe that closes the gap
// between ASIC publishing (11:30 Sydney) and the daily run (10:00 UTC).
//
// It PROBES first and does nothing else when the probe finds nothing: no
// stuck-run cleanup, no sync_status row, no reconcile, no MV refresh, no
// revalidation, no Algolia. When ASIC has published files after MAX("DATE"),
// it ingests exactly those through the same processFiles a sync uses and runs
// the same tail (finishRun) — but never the reconcile pass, which stays with
// the daily run so the ~170 archive downloads happen once a day, not twenty
// times.
func runPoll(ctx context.Context, cfg config, store *pgStore, client *http.Client, now time.Time) error {
	today := truncateDay(now)
	lastDate, haveData, err := store.LastShortsDate(ctx)
	if err != nil {
		return err
	}
	if !haveData {
		return errPollEmptyTable
	}
	last := lastDate.Format("2006-01-02")
	log.Printf("🔭 POLL: last ingested shorts date %s; probing the ASIC index for anything newer", last)

	cutoffDate, upToDate := syncFileWindow(cfg.days, today, lastDate, true)
	if upToDate {
		log.Printf("📭 Poll: the table already holds today's date (%s); nothing to do", last)
		return nil
	}
	files, err := discoverSyncFiles(ctx, client, asicIndexURL, asicBaseURL, cutoffDate, today, true)
	if err != nil {
		// The sync's tolerance: an unreachable source is "no files" on a poll,
		// not a failed run. The next poll (minutes later near publication, an
		// hour in the tail) or the daily run will try again.
		log.Printf("❌ Poll: failed to discover ASIC files: %v; nothing to do", err)
		return nil
	}
	if len(files) == 0 {
		log.Printf("📭 Poll: ASIC has published nothing after %s; nothing to do", last)
		return nil
	}
	log.Printf("📬 Poll: ASIC has published %d file(s) after %s; ingesting them (reconcile stays with the daily run)", len(files), last)

	rec, err := beginRun(ctx, cfg, store)
	if err != nil {
		return err
	}
	changes := &changeSet{}
	recordCount, err := processFiles(ctx, cfg, store, client, files, cutoffDate, nil, modePoll, changes)
	if err != nil {
		if rec != nil {
			rec.Fail(ctx, truncateBytes([]byte(err.Error()), 1000))
		}
		return err
	}
	log.Printf("✅ Shorts update complete: %d total records updated", recordCount)
	log.Printf("⏭️  Poll: skipping the reconcile pass; the daily run owns it")

	finishRun(ctx, cfg, store, client, rec, recordCount, changes, nil)
	return nil
}

// runShadow runs the full read path and returns the parity summary. It opens no
// write path at all: no sync_status row, no upsert, no MV refresh, no ping.
func runShadow(ctx context.Context, cfg config, store *pgStore, client *http.Client, now time.Time) (shadowSummary, error) {
	sum := newShadowSummary(now, cfg.days)
	if len(cfg.stocks) > 0 {
		sum.stockFilter = codeSet(cfg.stocks)
	}
	if _, err := syncShorts(ctx, cfg, store, client, now, &sum, nil); err != nil {
		var noIndex *indexUnavailableError
		if !errors.As(err, &noIndex) {
			return sum, err
		}
		// A shadow run reports what it saw; no index is "no files" here.
	}
	if len(cfg.stocks) > 0 {
		// The one extra read a validation run performs: the CURRENT rows for the
		// requested codes over the same window the files covered. Read-only, and
		// bounded by (<=20 codes x window), so it cannot become a table scan.
		current, err := store.RowsForCodes(ctx, cfg.stocks, sum.cutoff)
		if err != nil {
			return sum, err
		}
		report := buildStocksReport(cfg.stocks, sum.stockFiles, current)
		sum.Stocks = &report
	}
	// Recorded here (not inside the file loop) so an early return — "already up
	// to date", an index failure, no files — still reports the suppressed side
	// effects rather than leaving them at their zero values.
	sum.WouldRefreshMVs = true
	sum.WouldRecordStatus = true
	sum.WouldSyncAlgolia = cfg.syncAlgolia
	sum.WouldRevalidate = sum.RowsParsed > 0
	sum.Checksum = checksumRows(sum.rows)
	return sum, nil
}

// validationMode reports whether this run is a `-stocks` validation, which is
// the ONLY path that departs from the sync's window. Both halves are required:
// `-stocks` cannot be set without `-shadow` (parseConfig), and a summary is
// only threaded through on a shadow run.
func validationMode(cfg config, sum *shadowSummary) bool {
	return sum != nil && len(cfg.stocks) > 0
}

// syncFileWindow is the SYNC's window decision — the one a live run, a
// `-dry-run` and a plain `-shadow` parity run all share, and the one a
// validation run deliberately does not use.
//
// It returns the inclusive lower bound files are selected from, and whether the
// table already holds today's data (in which case the run short-circuits and
// the returned bound is only the fallback window a summary records).
//
// Extracted so the parity contract is pinned by a test that needs no network
// and no database: TestSyncFileWindowIsCutoffBased.
func syncFileWindow(days int, today, lastDate time.Time, haveData bool) (cutoffDate time.Time, upToDate bool) {
	cutoffDate = today.AddDate(0, 0, -days)
	if !haveData {
		return cutoffDate, false
	}
	if !lastDate.Before(today) {
		return cutoffDate, true
	}
	return lastDate.AddDate(0, 0, 1), false
}

// syncShorts is the single implementation behind the live, dry and shadow
// paths — the write is the only branch, so a shadow run exercises exactly the
// code a real run does.
//
// Semantics carried over from update_shorts_data():
//   - MAX("DATE") decides the window; a table already holding today's date
//     short-circuits with 0 records;
//   - otherwise files from (last date + 1 day) onwards, or the last `days` days
//     on an empty table;
//   - files are processed in ASIC index order (newest first);
//   - a file that 404s or fails to parse is warned about and skipped, and the
//     rest of the run continues.
//
// A `-stocks` VALIDATION run is the one exception, and it forks before any of
// that: its window is the last N published ASIC dates, independent of what is
// ingested. See validationScan for why. Everything below this fork — the sync,
// the dry run and the plain `-shadow` parity run — is untouched.
func syncShorts(ctx context.Context, cfg config, store *pgStore, client *http.Client, now time.Time, sum *shadowSummary, changes *changeSet) (int, error) {
	today := truncateDay(now)

	lastDate, haveData, err := store.LastShortsDate(ctx)
	if err != nil {
		return 0, err
	}
	if validationMode(cfg, sum) {
		return validationScan(ctx, cfg, store, client, today, lastDate, haveData, sum)
	}
	cutoffDate, upToDate := syncFileWindow(cfg.days, today, lastDate, haveData)
	if haveData {
		log.Printf("   Last ingested shorts date: %s", lastDate.Format("2006-01-02"))
		if upToDate {
			log.Printf("   ✓ Already up to date!")
			if sum != nil {
				sum.LastShortsDate = lastDate.Format("2006-01-02")
				sum.AlreadyUpToDate = true
				// Still record a window: a shadow run that short-circuits must
				// not leave `cutoff` at the zero time, which would turn the
				// comparison SELECT into a full-history scan.
				sum.cutoff = cutoffDate
			}
			return 0, nil
		}
	} else {
		log.Printf("   No existing shorts data - initial load")
	}
	cutoff := yyyymmdd(cutoffDate)

	if sum != nil {
		if haveData {
			sum.LastShortsDate = lastDate.Format("2006-01-02")
		}
		sum.CutoffDate = cutoff
		sum.cutoff = cutoffDate
	}

	files, err := discoverSyncFiles(ctx, client, asicIndexURL, asicBaseURL, cutoffDate, today, haveData)
	if err != nil {
		return 0, err
	}
	log.Printf("📊 Found %d shorts data files to process", len(files))
	if sum != nil {
		sum.FilesSelected = len(files)
	}
	if len(files) == 0 {
		log.Printf("⚠️  No shorts data files to process")
		return 0, nil
	}
	return processFiles(ctx, cfg, store, client, files, cutoffDate, sum, modeDaily, changes)
}

// discoverSyncFiles selects every ASIC CSV in [cutoffDate, today] by combining
// short-selling-data.json with direct trading-day CSV HEAD probes.
//
// When the JSON index lags behind published CSVs (as observed in late Dec 2026)
// or returns 403/5xx, the direct probe still discovers newly published trading
// days. Only when the index fails AND direct probing either cannot be used
// (initial load on an empty table) or encounters non-404 HTTP/network errors
// does this return indexUnavailableError.
func discoverSyncFiles(
	ctx context.Context,
	client *http.Client,
	indexURL, baseURL string,
	cutoffDate, today time.Time,
	haveData bool,
) ([]asicFile, error) {
	cutoff := yyyymmdd(cutoffDate)
	index, indexErr := fetchIndexAt(ctx, client, indexURL)
	var files []asicFile
	if indexErr != nil {
		log.Printf("⚠️  Failed to fetch ASIC file list (%v); falling back to direct trading-day CSV probe", indexErr)
	} else {
		files = selectFiles(index, cutoff)
	}

	probed, probeErr := probeMissingTradingDays(ctx, client, baseURL, cutoffDate, today, files)
	if len(probed) > 0 {
		names := make([]string, len(probed))
		for i, f := range probed {
			names[i] = f.fileName()
		}
		if indexErr != nil {
			log.Printf("🔎 Direct ASIC CSV probe discovered %d published file(s) despite unavailable index: %s",
				len(probed), strings.Join(names, ", "))
		} else {
			log.Printf("🔎 ASIC index did not list %d published trading-day CSV(s) from %s; discovered directly: %s",
				len(probed), cutoffDate.Format("2006-01-02"), strings.Join(names, ", "))
		}
		return mergeProbedFiles(files, probed), nil
	}

	if indexErr != nil {
		if !haveData || probeErr != nil {
			log.Printf("❌ Failed to fetch ASIC file list (%v) and direct CSV probe could not recover (probeErr=%v)", indexErr, probeErr)
			return nil, &indexUnavailableError{err: indexErr}
		}
		log.Printf("⚠️  ASIC index unavailable (%v), but direct CSV probe confirmed no newer trading-day files yet", indexErr)
		return nil, nil
	}
	if probeErr != nil {
		log.Printf("⚠️  Direct ASIC CSV probe encountered an error (continuing with index entries): %v", probeErr)
	}
	return files, nil
}

// validationScan is the `-stocks` window, and the ONE place the pipeline
// deliberately ignores what is already ingested.
//
// # Why the sync's window is the wrong window for a diagnostic
//
// A sync processes (MAX("DATE") + 1 day → today), which is correct for an
// ingest and useless for a validation: on any day when ASIC has published
// nothing new — most days, by design, since the job runs daily and catches up —
// the window is EMPTY. Asked "does the pipeline work for BHP?", the report then
// answered `rows_parsed: 0, not_found: [BHP]`, which reads as a failure and is
// really just "there was nothing to do". A diagnostic that only produces a
// report on the days new data happens to exist is backwards.
//
// So a validation run re-parses the last N PUBLISHED ASIC dates regardless of
// the ingested cutoff. There is then always something to compare, and the
// expected outcome for a healthy pipeline is `unchanged` on every row: the file
// says 1.35%, the database says 1.35%, they agree. That is the positive signal
// the operator was asking for.
//
// # Why this cannot write anything
//
// It re-parses dates the database already holds, so it is worth being explicit:
// `-stocks` requires `-shadow` (parseConfig refuses otherwise), `-shadow`
// implies `-dry-run`, and this path reaches the write only through
// processFiles, whose upsert branch is unreachable while sum != nil — which
// validationMode requires. The DB is touched by two SELECTs and nothing else.
func validationScan(
	ctx context.Context,
	cfg config,
	store *pgStore,
	client *http.Client,
	today, lastDate time.Time,
	haveData bool,
	sum *shadowSummary,
) (int, error) {
	win := &validationWindow{Days: cfg.validateDays, Files: []string{}}
	sum.Validation = win

	if haveData {
		sum.LastShortsDate = lastDate.Format("2006-01-02")
		// RECORDED, NEVER ACTED ON. A sync short-circuits here; a validation
		// must not, or it reports nothing on exactly the days it is most likely
		// to be asked.
		sum.AlreadyUpToDate = !lastDate.Before(today)
		win.IgnoredCutoff = lastDate.AddDate(0, 0, 1).Format("2006-01-02")
		log.Printf("   Last ingested shorts date: %s (a sync would start at %s — IGNORED for validation)",
			sum.LastShortsDate, win.IgnoredCutoff)
	} else {
		log.Printf("   No existing shorts data — every row in the window will report as new")
	}
	// Provisional, so an early return never leaves the comparison SELECT's
	// lower bound at the zero time (which would make it a full-history scan).
	setValidationCutoff(sum, today.AddDate(0, 0, -cfg.validateDays))

	index, err := fetchIndex(ctx, client)
	if err != nil {
		// Fatal to the REPORT, not to the run: the same fail-soft posture as the
		// sync, but named as the problem it is rather than reported as an empty
		// window.
		log.Printf("❌ Failed to fetch ASIC file list: %v", err)
		win.Problem = fmt.Sprintf("no ASIC files could be scanned: the ASIC file index could not be fetched (%v)", err)
		sum.FilesFailed = append(sum.FilesFailed, shadowFileError{File: asicIndexURL, Error: err.Error()})
		return 0, nil
	}

	files := selectRecentFiles(index, cfg.validateDays)
	sum.FilesSelected = len(files)
	for _, f := range files {
		win.Files = append(win.Files, f.fileName())
	}
	if len(files) == 0 {
		win.Problem = "no ASIC files could be scanned: the ASIC file index is empty"
		log.Printf("⚠️  %s", win.Problem)
		return 0, nil
	}

	first, last, ok := windowBounds(files)
	if !ok {
		// Every selected entry carried an unparseable date. The files are still
		// worth downloading (parseFile derives the date itself and will say so),
		// but the window's lower bound has to come from the clock.
		first = today.AddDate(0, 0, -cfg.validateDays)
		last = today
	}
	win.From = first.Format("2006-01-02")
	win.To = last.Format("2006-01-02")
	setValidationCutoff(sum, first)
	log.Printf("🔎 VALIDATION: %d file(s) over the last %d published ASIC date(s), %s → %s",
		len(files), cfg.validateDays, win.From, win.To)

	return processFiles(ctx, cfg, store, client, files, first, sum, modeDaily, nil)
}

// setValidationCutoff records the window's lower bound in both the emitted
// contract and the (unexported) bound the comparison SELECTs use, so the two
// can never disagree.
func setValidationCutoff(sum *shadowSummary, from time.Time) {
	sum.cutoff = from
	sum.CutoffDate = yyyymmdd(from)
}

// processFiles downloads, parses and (on a write run) upserts the selected
// files. `cutoffDate` bounds the shadow run's existing-key read. `mode` is the
// run's name for each file (daily or poll), recorded in asic_report_ingests once
// the file's rows are written. Every file that wrote rows is added to
// `changes` (nil records nothing).
func processFiles(
	ctx context.Context,
	cfg config,
	store *pgStore,
	client *http.Client,
	files []asicFile,
	cutoffDate time.Time,
	sum *shadowSummary,
	mode string,
	changes *changeSet,
) (int, error) {
	var err error
	var existing map[string]struct{}
	seen := map[string]struct{}{}
	if sum != nil {
		existing, err = store.ExistingKeys(ctx, cutoffDate)
		if err != nil {
			return 0, err
		}
	}

	total := 0
	for i, f := range files {
		if err := ctx.Err(); err != nil {
			return total, err
		}
		name := f.fileName()
		log.Printf("[%d/%d] Processing %s", i+1, len(files), name)

		body, err := downloadFile(ctx, client, f.downloadURL())
		if err != nil {
			log.Printf("⚠️  Failed to download %s: %v", name, err)
			if sum != nil {
				sum.FilesFailed = append(sum.FilesFailed, shadowFileError{File: name, Error: err.Error()})
			}
			continue
		}
		rows, err := parseFile(name, body)
		if err != nil {
			log.Printf("⚠️  Failed to parse %s: %v", name, err)
			if sum != nil {
				sum.FilesFailed = append(sum.FilesFailed, shadowFileError{File: name, Error: err.Error()})
			}
			continue
		}

		if sum != nil {
			ins, upd, dup := classify(rows, existing, seen)
			date := ""
			if len(rows) > 0 {
				date = rows[0].Date.Format("2006-01-02")
			}
			sum.Dates = append(sum.Dates, shadowDate{
				Date:        date,
				File:        name,
				RowsParsed:  len(rows),
				WouldInsert: ins,
				WouldUpdate: upd,
				Checksum:    checksumRows(rows),
			})
			sum.FilesParsed++
			sum.RowsParsed += len(rows)
			sum.WouldInsert += ins
			sum.WouldUpdate += upd
			sum.DuplicateKey += dup
			sum.rows = append(sum.rows, rows...)
			if sum.stockFilter != nil {
				// Capture only the requested codes. The full row set already
				// lives in sum.rows for the checksum; this is the (tiny) slice
				// the per-stock diff is built from.
				// The file name is the authoritative observation date (parseFile
				// derives every row's date from it), and it is still correct for
				// a file that parsed to zero rows.
				obsDate, dateErr := dateFromFileName(name)
				if dateErr != nil && len(rows) > 0 {
					obsDate = truncateDay(rows[0].Date)
				}
				sum.stockFiles = append(sum.stockFiles, stockFileRows{
					Date: obsDate,
					File: name,
					Rows: filterRows(rows, sum.stockFilter),
				})
			}
			continue
		}

		if cfg.dryRun {
			log.Printf("  [dry-run] parsed %d records", len(rows))
			total += len(rows)
			continue
		}

		written, err := store.UpsertRows(ctx, rows)
		total += written
		// The file's date is the one parseFile already derived from its name, so this
		// cannot fail for a file that parsed.
		obsDate, dateErr := dateFromFileName(name)
		if written > 0 {
			if dateErr == nil {
				changes.add(obsDate, rows)
			} else {
				changes.markBroad()
			}
		}
		if err != nil {
			return total, err
		}
		log.Printf("  ✅ Inserted/Updated %d records", written)
		if dateErr == nil {
			recordIngest(ctx, store, name, obsDate, rows, mode, cfg.dryRun)
		}
	}

	if sum != nil {
		sortShadowDates(sum.Dates)
		return sum.RowsParsed, nil
	}
	return total, nil
}

// sortShadowDates orders the per-date breakdown oldest first so two summaries
// are directly comparable regardless of the index's ordering.
func sortShadowDates(dates []shadowDate) {
	for i := 1; i < len(dates); i++ {
		for j := i; j > 0 && dates[j].Date < dates[j-1].Date; j-- {
			dates[j], dates[j-1] = dates[j-1], dates[j]
		}
	}
}

// syncPaths are the newest-snapshot pages a sync expires by path. Their data
// reads carry the shorts-latest tag, which a narrow ping also expires.
var syncPaths = []string{"/", "/top", "/news", "/screener", "/industry", "/statistics", "/scans"}

// shortsChangeBody is the narrow ping's JSON body; the web route reads it in
// web/src/app/api/revalidate/shorts-change.ts.
type shortsChangeBody struct {
	Shorts shortsChange `json:"shorts"`
}

type shortsChange struct {
	Codes []string `json:"codes"`
	Dates []string `json:"dates"`
}

// narrowChunkCodes is how many stocks one narrow request names. A routine day
// (~800 stocks) is four requests. Each request's per-stock tags reach Vercel as
// one batch of revalidations, and Vercel documents no ceiling on a batch, so
// the batch is kept small; a failed request falls back to the broad one.
const narrowChunkCodes = 250

// pingRevalidation sends the run's cache bust. A narrow change set goes as
// chunks of narrowChunkCodes stocks; the first chunk also carries the
// newest-snapshot paths and the KV flush, and every chunk carries every date.
// If any chunk is refused or unreachable, the broad request follows, so a
// failed narrow bust can never leave a stock's page on old data for its whole
// window (a day for most tabs).
func pingRevalidation(changes *changeSet, ping func(platform.RevalidateRequest) bool) {
	reqs := revalidateRequests(changes)
	if len(reqs) == 1 && reqs[0].Body == nil {
		_, _, reason := changes.narrow()
		log.Printf("🔄 Revalidating every stock page (broad): %s", reason)
		ping(reqs[0])
		return
	}
	codes, dates, _ := changes.narrow()
	log.Printf("🔄 Revalidating %d stock(s) over %d date(s) in %d request(s): %s",
		len(codes), len(dates), len(reqs), strings.Join(dates, ", "))
	for i, req := range reqs {
		if !ping(req) {
			log.Printf("⚠️  Narrow revalidation request %d/%d failed; revalidating every stock page instead", i+1, len(reqs))
			ping(revalidateRequest(nil))
			return
		}
	}
}

// revalidateRequests is revalidateRequest split for sending: the broad request
// alone, or one narrow request per narrowChunkCodes stocks.
func revalidateRequests(changes *changeSet) []platform.RevalidateRequest {
	first := revalidateRequest(changes)
	body, ok := first.Body.(shortsChangeBody)
	if !ok || len(body.Shorts.Codes) <= narrowChunkCodes {
		return []platform.RevalidateRequest{first}
	}
	codes := body.Shorts.Codes
	total := (len(codes) + narrowChunkCodes - 1) / narrowChunkCodes
	reqs := make([]platform.RevalidateRequest, 0, total)
	for i := 0; i < len(codes); i += narrowChunkCodes {
		chunk := shortsChangeBody{Shorts: shortsChange{
			Codes: codes[i:min(i+narrowChunkCodes, len(codes))],
			Dates: body.Shorts.Dates,
		}}
		req := platform.RevalidateRequest{
			Reason: fmt.Sprintf("short-data-sync %d/%d", len(reqs)+1, total),
			Body:   chunk,
		}
		if i == 0 {
			req.Tag, req.Paths, req.Flush = first.Tag, first.Paths, first.Flush
		}
		reqs = append(reqs, req)
	}
	return reqs
}

// revalidateRequest is the cache-bust contract, sent with the
// X-Revalidate-Secret header (never a query parameter).
//
// NARROW, when the run can name what it wrote: tag=scan-results, the
// newest-snapshot paths, flush=shorts, and the change set as the body. The web
// route expires each written stock (stock:<CODE>), the newest-snapshot reads
// (shorts-latest) and each written date's market page and reports, and leaves
// every other stock's cached pages alone.
//
// BROAD otherwise (an initial load, a set past the ceilings): byte-identical to
// the Python's trigger_frontend_revalidation(), the same tag list, the same
// path list and flush=shorts. It expires every stock page, market date and
// report. Dropping a path or the flush from either contract silently strands an
// ISR surface on stale data for up to 24h.
func revalidateRequest(changes *changeSet) platform.RevalidateRequest {
	codes, dates, reason := changes.narrow()
	if reason != "" {
		return platform.RevalidateRequest{
			Reason: "short-data-sync",
			Tag:    "shorts-data,scan-results",
			Paths: []string{
				"/", "/top", "/news", "/screener", "/industry",
				"/shorts/[stockCode]", "/statistics", "/scans",
			},
			Flush: "shorts",
		}
	}
	return platform.RevalidateRequest{
		Reason: "short-data-sync",
		Tag:    "scan-results",
		Paths:  slices.Clone(syncPaths),
		Flush:  "shorts",
		Body:   shortsChangeBody{Shorts: shortsChange{Codes: codes, Dates: dates}},
	}
}

// logHealth prints check_data_health()'s block. Failures are logged and
// swallowed — it is a report, not a gate.
func logHealth(ctx context.Context, store *pgStore) {
	h, err := store.Health(ctx)
	if err != nil {
		log.Printf("⚠️ Could not run health check: %v", err)
		return
	}
	log.Printf("📋 DATA HEALTH CHECK")
	log.Printf("   Total stocks: %d", h.TotalStocks)
	log.Printf("   Complete (≥2000 records): %d", h.Complete)
	log.Printf("   Partial (500-2000): %d", h.Partial)
	log.Printf("   Incomplete (<500): %d", h.Incomplete)
	log.Printf("   Health score: %.1f%%", h.HealthScore)
	if len(h.StaleStocks) == 0 {
		log.Printf("   ✅ No stale data detected")
		return
	}
	log.Printf("   ⚠️ %d stocks with stale data:", len(h.StaleStocks))
	for i, st := range h.StaleStocks {
		if i >= 5 {
			break
		}
		log.Printf("      - %s: last data %s", st.StockCode, st.LastDate.Format("2006-01-02"))
	}
}
