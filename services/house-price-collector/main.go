// house-price-collector ingests Australian house-price data from multiple tiers
// (ABS Data API backbone, RBA, state-government granular, and an optional
// supplementary crawl) into the house_prices fact store, then refreshes the
// housing materialized views. Run-mode is selected with -mode.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/jobruntime"
	"github.com/jackc/pgx/v5/pgxpool"
)

type officialJob struct {
	name string
	fn   func(context.Context) ([]Observation, error)
	// checkCurrent, when set, checks lightweight publisher metadata against the
	// persisted cursor before fetching the full payload. When true, the run
	// records status="ok" with the returned detail and skips redundant downloads.
	checkCurrent func(context.Context, *time.Time) (bool, string)
	// replace, when set, is asked after fn succeeds which slice the run is
	// authoritative for. A non-nil scope makes the write an upsert PLUS a prune
	// of that slice's unemitted rows, in one transaction (see replaceScope).
	replace func() *replaceScope
}

type officialJobIO struct {
	lockSource         func(context.Context, string) (func(), error)
	loadLastPeriod     func(context.Context, string) (*time.Time, error)
	upsertRegions      func(context.Context, []Observation) error
	upsertObservations func(context.Context, []Observation) (int, error)
	// replaceObservations is the authoritative write: upsert obs and prune the
	// scope's unemitted rows atomically. Used only when job.replace yields a scope.
	replaceObservations func(context.Context, []Observation, replaceScope) (replaceResult, error)
	updateRun           func(context.Context, string, *time.Time, int, string, string) error
}

func main() {
	if err := jobruntime.ApplyMemoryBudget(); err != nil {
		log.Print(err)
		os.Exit(2)
	}
	os.Exit(run())
}

// run executes the selected mode and returns a process exit code: 0 = ok;
// 1 = official-ingest, VG freshness, materialized-view finalization, or
// OPERATOR-INGEST failure (census, electorates, banners, amenities, elevation, hazards,
// planning, lga, erp-lga, census-lga, council-regional, building-approvals-lga,
// wikidata-lga, connectivity, funding, council-financials, crime, backfill-address
// — see ingestExit);
// 3 = re-warm the Chrome profile; 4 = Chrome/CDP unusable; 5 = REA session
// cold; 6 = crawl freshness alarm; 7 = agent infrastructure failed before
// any jobs completed (also used for enqueue/listings finalization failures);
// 8 = the crawl ENVIRONMENT is broken (Playwright driver missing) — an
// operator must reinstall it, no Chrome action or scheduler re-run will help;
// and 9 = a VG rig ingest committed but held back a year's prune
// (exitVGPruneHeldBack — thin download or a parser regression); for `-mode agent`
// 10 = cancelled (SIGTERM/SIGINT, events stream closed, or orphaned: finalized
// first) and 12 = another live drainer holds the single-drainer lock (crawl_lock.go).
// S-FETCH (-mode agent, CRAWL_SINK=ingest|shadow; crawl_ingest.go, crawl_sink.go):
// 13 = ingest auth refused (Unauthenticated after the one token re-fetch, or
// PermissionDenied); 14 = ingest unavailable after three attempts; 15 = ingest
// contract mismatch (ProbeAuth's min_contract_version is above ours, the server answers
// contract_too_old, or three sweeps in a row are rejected as invalid); 8 = the endpoint
// answers Unimplemented or NotFound; 7 = a workload token could not be minted or failed
// its shape check. A cancel (10) beats every one of these. Each of 13, 14, 15, 8 and 7
// ends the round after the job it arrived on is submitted. Per-job answers are NOT exits:
// each becomes the job's submit. dispatch_applied succeeds it. not_dispatched,
// dispatch_expired, target_mismatch, an invalid sweep, a reused idempotency key, a
// quarantined sweep and an oversize sweep fail it with no_retry (terminal in BrandBrain).
// A rate-limited push, an unauthenticated refusal and a round that ended before the push
// defer it, but only when nothing of the job may have been stored; otherwise it fails
// retryably and its next attempt gets new keys. An unknown CRAWL_SINK, ingest with
// DATABASE_URL set, a missing or unpinned SHORTED_INGEST_URL, ingest without an explicit
// CRAWL_DRY_RUN, or a gateway or remote-CDP fetch route refuses to start with exit 8.
// S2 (-mode cycle, crawl_cycle.go): 11 = hung, the cycle killed a child round that emitted no
// event for CRAWL_HUNG_AFTER (SIGTERM its process group, SIGKILL after CRAWL_HUNG_GRACE).
// 10 = cancelled by SIGTERM/SIGINT (a second signal kills the group at once). The cycle exits 0
// with outcome budget at -max-duration, unless a child returned something worse, and 2 for a bad
// -job or -max-duration. Its other codes are the ones the child rounds return (see above),
// stopped as the bash drain stopped them. A cycle refuses every sink but ingest with 8.
// CRAWL_SINK is read only by -mode agent and -mode cycle. -mode crawl is removed and exits 1.
// Keeping 8 distinct from 4 is deliberate: see crawl_env.go for the outage that
// bought that distinction. drop-index also returns 1 on a query or write
// failure (see runDropIndex in drop_index.go).
// Wrapping the body lets deferred cleanup run before exit.
func run() (code int) {
	profileDir := flag.String("profile-dir", "", "Create a new directory for CPU, heap, block and mutex profiles")
	mode := flag.String("mode", "all", "version | official | official-market | vg-nsw | vg-vic | listings | details | property | property-resolve | agent | cycle | enqueue | server-enqueue | server-property-resolve | crawl-finalize | freshness | purge | mcp | warmcheck | install-driver | backfill-address | census | seifa | electorates | banners | amenities | elevation | hazards | planning | lga | erp-lga | census-lga | council-regional | council-regional-local | council-regional-backup | building-approvals-lga | wikidata-lga | connectivity | funding | council-financials | crime | drop-index | refresh | revalidate | all")
	selection := flag.String("selection", "delta", "server-enqueue only: delta (demand-sized suburbs) | full (the whole catalog) | smoke (one suburb, at queue priority, for an end-to-end check; see -suburb and -run-id)")
	suburb := flag.String("suburb", "", "server-enqueue -selection smoke only: the catalog suburb slug to enqueue (empty = the stalest catalog suburb)")
	runID := flag.String("run-id", "", "server-enqueue -selection smoke only: the run id to write to the ledger, smoke-<UTC ts> with an optional -<8 hex> suffix (empty = generated)")
	dryRun := flag.Bool("dry-run", false, "server-enqueue: select and build the jobs, log the counts, send nothing and write nothing. cycle: child rounds push dry (the server rolls back) and the cycle runs one round. council-regional modes: database status only")
	limit := flag.Int("limit", 0, "server-enqueue only: post at most N selected targets (0 = no limit)")
	authCheck := flag.Bool("auth-check", false, "server-enqueue only: prove the ID token and BrandBrain's allowlist with a read, create no jobs, then exit")
	force := flag.Bool("force", false, "install-driver only: reinstall the driver even when it already verifies (default: a verified driver is a no-op)")
	job := flag.String("job", "", "cycle only: drain (rounds until the queue is empty) | repair (install-driver, warm Chrome, warmcheck) | preflight (read-only report, no lock, claims nothing)")
	maxDuration := flag.Duration("max-duration", defaultMaxDuration, "cycle only: stop starting rounds at this deadline and stop the running round (outcome budget, exit 0)")
	// Parse with ContinueOnError, so a bad flag can return instead of exiting. A -mode cycle
	// flag error still prints its one summary line (exit 8). Other modes exit 2, as before.
	flag.CommandLine.Init(os.Args[0], flag.ContinueOnError)
	if err := flag.CommandLine.Parse(os.Args[1:]); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return cycleFlagFailure(os.Args[1:], os.Stdout)
	}

	if *profileDir != "" {
		finish, err := jobruntime.StartProfiles(*profileDir)
		if err != nil {
			log.Print(err)
			return 1
		}
		defer func() {
			if err := finish(); err != nil {
				log.Print(err)
				if code == 0 {
					code = 1
				}
			}
		}()
	}

	// version needs no environment at all: it prints the build revision as one
	// JSON line, so dispatch it before anything else.
	if *mode == "version" {
		return runVersion(os.Stdout)
	}
	// install-driver needs no DB, no Chrome, no timeout plumbing — dispatch it
	// before everything so a rig with a broken environment can repair itself
	// with nothing but the binary.
	if *mode == "install-driver" {
		return runInstallDriver(*force)
	}
	// The drain's one cache bust (hc_drain_until_empty) for the rounds that
	// deferred theirs (revalidateAfterCrawlWrite). No DB either. Best-effort
	// like every ping, so it always exits 0 and the drain keeps its own code.
	if *mode == revalidateMode {
		pingCrawlRevalidate("drain")
		return 0
	}

	// -mode crawl is removed (S-FETCH). It sent search-page HTML to BrandBrain's
	// ExtractRealEstate, and no rig binary may do that. Refused before the environment
	// is read, so the removal cannot depend on DATABASE_URL being set.
	if *mode == "crawl" {
		log.Printf("[crawl] -mode crawl is removed: it sent page content to BrandBrain. Use -mode agent (the queue, with CRAWL_SINK).")
		return 1
	}
	// -mode cycle (S2) is the BrandBrain-spawned drain. It validates the ingest sink itself
	// (crawl_cycle.go refuses db, shadow and unset with exit 8), owns its own deadline and
	// never reads DATABASE_URL, so it is dispatched before the sink and database code below.
	if *mode == "cycle" {
		return runCycleMode(os.Stdout, *job, *dryRun, *maxDuration, os.Getenv, newCrawlEventsFromEnv())
	}
	// CRAWL_SINK is read ONLY by -mode agent (crawl_sink.go). Other modes ignore it, and
	// say so once, so a shared env file cannot break them. For -mode agent a refusal is
	// an environment fault (8), so the scheduler stops instead of retrying.
	if *mode != "agent" && os.Getenv(crawlSinkEnv) != "" {
		log.Printf("[sink] %s is read only by -mode agent; ignored for -mode %s", crawlSinkEnv, *mode)
	}
	sink, sinkRefusal := resolveCrawlSink(*mode, os.Getenv)
	if sinkRefusal != "" {
		log.Printf("[sink] refusing to start: %s", sinkRefusal)
		return exitSinkRefused
	}

	dbURL := os.Getenv("DATABASE_URL")
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(collectorTimeoutMinutes(*mode))*time.Minute)
	defer cancel()

	// Browser readiness starts only the owned headless process. It needs no
	// database peer and never makes a publisher request.
	if *mode == "warmcheck" {
		return runWarmCheck(ctx, nil)
	}

	// The ingest sink holds no database and opens no pool. runAgent gets nil, and its
	// ingest path never dereferences it (crawl_sink.go).
	if sink == crawlSinkIngest {
		return runAgent(ctx, nil)
	}
	if dbURL == "" {
		// -mode agent on the db sink with no database is an environment fault (8), not a
		// crash: the scheduler stops and the operator fixes the env file. Other modes keep
		// their behaviour.
		if *mode == "agent" {
			log.Printf("[agent] FATAL: DATABASE_URL is required for CRAWL_SINK=db (or set CRAWL_SINK=ingest with SHORTED_INGEST_URL)")
			return exitSinkRefused
		}
		log.Fatal("DATABASE_URL is required")
	}

	worker, regionalMode := regionalWorkerForMode(*mode)
	pool, err := connect(ctx, dbURL)
	if err != nil {
		if regionalMode {
			return regionalOutcome("database_configuration_invalid")
		}
		log.Fatalf("db connect: %v", err)
	}
	defer pool.Close()

	switch *mode {
	case "official-market":
		jobs := marketOfficialJobs()
		exitCode := runOfficialMarket(ctx, jobs,
			func(ctx context.Context, source officialJob) bool { return runOfficialJob(ctx, pool, source) },
			func(context.Context) error { return refreshWithViews(pool, refreshHousingMVChecked) },
		)
		if assertOfficialVGFreshness(ctx, pool, freshnessPoliciesForOfficialJobs(jobs, vgFreshnessPolicies)) != 0 {
			return 1
		}
		return exitCode
	case "official", "abs", "all":
		jobs := scheduledOfficialJobs()
		total, failures := runOfficial(ctx, pool, jobs)
		// Council (LGA) sources write lga_series, not house_prices, so they run
		// beside the official jobs rather than through them — but count toward
		// the same failure budget and alarm through the same freshness check.
		councilTotal, councilFailures := runScheduledCouncil(ctx, pool, scheduledCouncilJobs())
		total, failures = total+councilTotal, failures+councilFailures
		vgFreshnessExitCode := assertOfficialVGFreshness(
			ctx,
			pool,
			freshnessPoliciesForOfficialJobs(jobs, vgFreshnessPolicies),
		)
		councilFreshnessExitCode := assertCouncilFreshness(ctx, pool)
		refreshErr := refresh(ctx, pool)
		maxFailures := envInt("HOUSING_OFFICIAL_MAX_FAILURES", total-1)
		if officialLifecycleFatal(total, failures, maxFailures, refreshErr) || vgFreshnessExitCode != 0 || councilFreshnessExitCode != 0 {
			if officialRunFatal(total, failures, maxFailures) {
				log.Printf("official ingest failed policy: %d/%d sources failed (maximum %d)", failures, total, boundedOfficialMaxFailures(total, maxFailures))
			}
			return 1
		}
	case "vg-nsw":
		// NSW Valuer-General PSI is Cloudflare-challenged from Cloud Run and must
		// run from approved residential egress. This dedicated mode is used by the
		// macOS wrapper in deploy/ and returns non-zero on any ingest, freshness,
		// or refresh failure so launchd cannot report a silent success.
		return runNSWVG(ctx, pool)
	case "vg-vic":
		// Same rationale as vg-nsw: land.vic.gov.au Cloudflare-challenges
		// datacenter egress, so the scheduled Cloud Run run records a 403 and the
		// VIC medians go stale. This mode runs the one source from a residential
		// rig and propagates ingest/freshness/refresh failures as a non-zero exit.
		return runVICVG(ctx, pool)
	case "listings":
		// Supplementary property-LISTING crawl — opt-in only, never part of the
		// scheduled run. Sweeps portal search-results pages for individual for-sale
		// listings, diffs asking prices across runs into price-drop events, and
		// refreshes mv_suburb_price_drops. Same residential-rig posture as -mode crawl
		// (headed host-Chrome over CDP); dry-run defaults ON. Self-refreshes internally
		// and returns 7 if materialized-view finalization fails.
		return runListings(ctx, pool)
	case "details":
		// Supplementary listing DETAIL-page crawl — opt-in only, never part of the
		// scheduled run. Visits each active listing's own detail page to close the
		// per-portal SRP gap (REA has no geo/land/type; Domain has no agency/agents)
		// and detect delists (a dead ad 404s / redirects to a search page). Same
		// residential-rig posture as -mode listings (headed host-Chrome over CDP);
		// dry-run defaults ON. Returns the exit code directly (0 ok, 3 re-warm).
		return runDetails(ctx, pool)
	case "property":
		// Supplementary address-seeded VALUATION crawl — opt-in only, never part of
		// the scheduled run. property.com.au is REA Group's per-address research
		// portal (AVM estimate + sales history + attributes + year built); this pass
		// enriches our EXISTING address corpus (seeded from distinct property_listings
		// addresses, keyed by the same address_key) rather than sweeping the market.
		// Same residential-rig posture as -mode details (headed host-Chrome over CDP,
		// Kasada+Akamai stub-guard); dry-run defaults ON. Returns the exit code
		// directly (0 ok, 3 re-warm).
		return runProperty(ctx, pool)
	case "property-resolve":
		// BANK the property.com.au profile URL for each address WITHOUT reading the
		// profile. Resolution reads realestate.com.au's public address autocomplete
		// (small JSON, no Kasada), so unlike -mode property this needs no host
		// Chrome and no residential rig — which is what lets the link inventory be
		// completed now and the Kasada-walled profile crawl catch up later.
		// DRY-RUN by default.
		return runPropertyResolve(ctx, pool)
	case "agent":
		// Poll the brandbrain-native crawl queue for suburbs to crawl, run the
		// existing per-suburb listings sweep (residential host-Chrome over CDP),
		// and report a counts-only summary back. Residential-rig only; missing
		// BrandBrain URL/token-or-control infrastructure exits 7.
		// runAgent returns the process exit code directly: 0 ok, 3 re-warm needed,
		// 4 fetcher init failed (wedged/cold Chrome — the runner hard-recovers),
		// 7 agent infrastructure or finalizer failed.
		return runAgent(ctx, pool)
	case "enqueue":
		// Post suburbs to the brandbrain crawl queue so pollers (-mode agent) have
		// work to claim. Requires BRANDBRAIN_AGENT_URL + _TOKEN. CRAWL_ENQUEUE_SELECTION
		// picks the set: "all" (default, whole catalog) or "delta" (demand-right-sizing
		// — only never-crawled/stale/churny suburbs, ranked + capped; see crawl_delta.go).
		if err := runEnqueue(ctx, pool); err != nil {
			log.Printf("[enqueue] fatal: %v", err)
			return enqueueExitCode(err)
		}
	case "server-enqueue":
		// S-SRV: the server's enqueue. Posts the suburbs to BrandBrain's queue with a
		// Google ID token from this job's service account, and writes one
		// crawl_dispatch row per target so the ingest accepts the sweep. -selection
		// picks delta (demand-sized, as -mode enqueue does) or full (the catalog).
		return runServerEnqueue(ctx, pool, serverEnqueueOpts{
			Selection: *selection,
			DryRun:    *dryRun,
			Limit:     *limit,
			AuthCheck: *authCheck,
			Suburb:    *suburb,
			RunID:     *runID,
		})
	case "server-property-resolve":
		// S-SRV: property-resolve on the schedule. A blocked autocomplete is a logged
		// back-off (exit 0), not a retry into the same endpoint. See crawl_server.go.
		return runServerPropertyResolve(ctx, pool)
	case "crawl-finalize":
		// Finalize new ingest or refresh rolling views when their last refresh is due.
		return runCrawlFinalize(pool)
	case "freshness":
		// READ-ONLY staleness guard: report per-suburb crawl freshness across the
		// catalog and ALARM (non-zero exit 6 + optional CRAWL_FRESHNESS_WEBHOOK POST)
		// when the oldest covered suburb crosses CRAWL_FRESHNESS_ALARM_HOURS — the
		// check that catches the board silently going stale. See crawl_freshness.go.
		return runFreshness(ctx, pool)
	case "purge":
		// Invalidate stale queue entries via the brandbrain purge endpoint, for
		// cleaning up after a job-shape/schema refactor (e.g. clearing legacy
		// source='both' jobs after the per-source split). DRY-RUN by default;
		// criteria via PURGE_SOURCE/KIND/TIER/STATUSES + PURGE_DRY_RUN=false.
		runPurge(ctx, pool)
	case "mcp":
		// Stdio MCP server exposing the brandbrain crawl queue as tools
		// (crawl_status / crawl_purge / crawl_enqueue) so queue monitoring +
		// cleaning is a single tool call. Registered in Claude Code; reuses the
		// agent client's local-agent token auto-refresh. See crawl_mcp.go.
		runMCP(ctx, pool)
	case "backfill-address":
		// ONE-TIME pass (operator-run, not part of any scheduled mode): derive
		// address_key for every existing property_listings row and propagate it
		// onto property_price_events, so pre-feature listings become per-address
		// queryable too. Idempotent — safe to re-run. See crawl_backfill_address.go.
		return ingestExit(runBackfillAddress(ctx, pool))
	case "census":
		// ABS 2021 Census GCP SAL demographics — boundary-anchored suburb rows.
		// The state baselines and similarity features (000139) read them.
		return ingestExit(afterSuburbReferenceIngest(ctx, pool, runCensus(ctx, pool)))
	case "seifa":
		// ABS 2021 SEIFA by SAL — annual, operator-run, and deliberately excluded
		// from the monthly "all" lifecycle.
		if err := runSEIFA(ctx, pool); err != nil {
			log.Printf("[seifa] ingest error: %v", err)
			return 1
		}
	case "electorates":
		// AEC federal electoral representation, spatially joined per suburb.
		return ingestExit(runElectorates(ctx, pool))
	case "banners":
		// Per-suburb banner archetype classification, precomputed offline and
		// upserted into suburb_demographics (banner_archetype/banner_bg_key).
		return ingestExit(runBanners(ctx, pool))
	case "amenities":
		// Per-suburb amenity/lifestyle metrics, spatially joined offline
		// (web/scripts/geo/join-amenities.mjs) and upserted into suburb_amenities.
		// The similarity features (000139) read amenity density and coast distance.
		return ingestExit(afterSuburbReferenceIngest(ctx, pool, runAmenities(ctx, pool)))
	case "elevation":
		// GA national DEM-S terrain statistics are an expensive offline
		// recompute and deliberately excluded from the scheduled "all" mode.
		return ingestExit(runElevation(ctx, pool))
	case "hazards":
		// Per-suburb hazard exposure (DEA water observations, statutory flood
		// planning + bushfire-prone overlays), computed offline by
		// web/scripts/geo/hazards/ and loaded from the committed artifact.
		return ingestExit(runHazards(ctx, pool))
	case "planning":
		// Per-suburb planning layer (zoning-family mix, heritage share + item
		// count, NSW development standards, instruments), computed offline by
		// web/scripts/geo/planning/ and loaded from the embedded artifact.
		return ingestExit(runPlanning(ctx, pool))
	case "lga":
		// Council/LGA dimension + suburb→council bridge (ABS mesh-block allocation,
		// web/scripts/geo/join-lga-mb.py).
		return ingestExit(runLGA(ctx, pool))
	case "erp-lga":
		// ABS ERP by council (+ its components) → lga.population + lga_series.
		return ingestExit(runERPLGA(ctx, pool))
	case "census-lga":
		// ABS Census 2021 council medians, tenure and SEIFA 2021 deciles → lga.
		return ingestExit(runCensusLGA(ctx, pool))
	case "council-regional-local", "council-regional", "council-regional-backup":
		return runCouncilRegional(ctx, pool, worker, *dryRun)
	case "building-approvals-lga":
		// ABS monthly dwelling approvals by council → lga_series.
		return ingestExit(runBuildingApprovalsLGA(ctx, pool))
	case "wikidata-lga":
		// Council QID + official website from the committed Wikidata (CC0)
		// snapshot; WIKIDATA_REFRESH=true re-queries and rewrites it first.
		return ingestExit(runWikidataLGA(ctx, pool))
	case "connectivity":
		// Dominant NBN access technology per suburb (centroid→footprint join).
		return ingestExit(runConnectivity(ctx, pool))
	case "funding":
		// Federal Financial Assistance Grants per council → lga dimension.
		return ingestExit(runFAGs(ctx, pool))
	case "council-financials":
		// VIC LGPRF per-council financials (rates, surplus, asset renewal) → lga.
		return ingestExit(runVICFinancials(ctx, pool))
	case "crime":
		// Licence-clean suburb crime pipeline: ABS CVS scaler + ABS ERP
		// denominator + state police open data (Phase 1 = NSW/BOCSAR),
		// population-weighted percentile-ranked per crime type. Operator-run,
		// yearly; DRY-RUN by default. Refreshes the housing MVs internally on write.
		return ingestExit(runCrime(ctx, pool))
	case "drop-index":
		from := time.Now().UTC().AddDate(0, 0, -1)
		if v := os.Getenv("DROP_INDEX_FROM"); v != "" {
			parsed, perr := time.Parse("2006-01-02", v)
			if perr != nil {
				log.Fatalf("DROP_INDEX_FROM %q: %v", v, perr)
			}
			from = parsed
		}
		return runDropIndex(ctx, pool, from, time.Now().UTC())
	case "refresh":
		if refresh(ctx, pool) != nil {
			return 1
		}
	default:
		log.Fatalf("unknown -mode %q (want official|official-market|vg-nsw|vg-vic|crawl|listings|details|property|property-resolve|agent|enqueue|freshness|warmcheck|backfill-address|census|seifa|electorates|banners|amenities|elevation|hazards|planning|lga|erp-lga|census-lga|council-regional|council-regional-local|council-regional-backup|building-approvals-lga|wikidata-lga|connectivity|funding|council-financials|crime|drop-index|refresh|all)", *mode)
	}
	return 0
}

// ingestExit maps an operator-mode ingest result to a process exit code.
//
// These modes used to log the error and return normally, so the process exited
// 0 and Cloud Run, launchd and every alerting path downstream read a failed run
// as a healthy one. That is how `-mode census` ran for its entire life without
// ever succeeding in Cloud Run — censusGeoDir() resolves to a repo-relative path
// that is absent from the container image, the ingest failed on every scheduled
// run, and nothing ever said so. `-mode seifa` and `-mode vg-nsw` already
// propagated failure; this brings the rest of the operator modes in line.
//
// See docs/feature/housing/handover-2026-08-27.md ("Make a failed ingest fail
// loudly"). The error is logged at the point of failure by the run* function
// itself, which also records the failure in sync_status, so this only has to
// carry the exit code.
func ingestExit(err error) int {
	if err != nil {
		return 1
	}
	return 0
}

func regionalWorkerForMode(mode string) (regionalWorker, bool) {
	switch mode {
	case "council-regional-local":
		return regionalWorkerLocal, true
	case "council-regional":
		return regionalWorkerManual, true
	case "council-regional-backup":
		return regionalWorkerBackup, true
	default:
		return "", false
	}
}

// collectorTimeoutMinutes keeps the residential NSW operator knob separate from
// crawl pacing while preserving CRAWL_TIMEOUT_MIN for all existing modes.
func collectorTimeoutMinutes(mode string) int {
	if _, ok := regionalWorkerForMode(mode); ok {
		return 5
	}
	if mode == "vg-nsw" {
		return envInt("VG_NSW_TIMEOUT_MIN", 240)
	}

	// Configurable overall deadline. The slow, paced live-crawl modes (a full
	// queue drain walks many suburbs at 8-20s page jitter, ~2-3 min per suburb)
	// default far higher than the quick official/refresh runs: callers that set
	// no CRAWL_TIMEOUT_MIN — the bundled macOS agent's Auto-crawl among them —
	// were getting the 15-min default and self-aborting a healthy batch a few
	// suburbs in, killing the in-flight suburb's writes with it. A multi-week
	// drop-index backfill writes a row per suburb per day and was self-aborting
	// on the 15-minute default for the same reason.
	defaultTimeoutMin := 15
	switch mode {
	case "agent", "listings", "crawl", "details", "property", "property-resolve", "crime", "drop-index",
		// S-SRV: a 700-address property-resolve runs ~23 min, so the 15-min default would cut it
		// short. The enqueue and finalize modes get the same window.
		"server-property-resolve", "server-enqueue", "crawl-finalize":
		defaultTimeoutMin = 240
	}
	return envInt("CRAWL_TIMEOUT_MIN", defaultTimeoutMin)
}

// runVICFinancials fetches the VIC LGPRF full council data set and attaches each
// council's latest-year financials to the lga dimension.
func runVICFinancials(ctx context.Context, pool *pgxpool.Pool) error {
	rows, year, err := ingestVICCouncilFinancials(ctx)
	if err != nil {
		log.Printf("[council-financials] ingest error: %v", err)
		_ = updateRun(ctx, pool, vicFinSource, nil, 0, "error", err.Error())
		return err
	}
	n, err := applyVICFinancials(ctx, pool, rows)
	if err != nil {
		log.Printf("[council-financials] apply error after %d: %v", n, err)
		_ = updateRun(ctx, pool, vicFinSource, nil, n, "error", err.Error())
		return err
	}
	log.Printf("[council-financials] matched %d/%d VIC councils to LGPRF %s financials", n, len(rows), year)
	_ = updateRun(ctx, pool, vicFinSource, nil, n, "ok", "")
	return nil
}

// runFAGs fetches the federal FAG workbook, matches every council-year onto
// the lga dimension, and writes the full history (lga_series) plus the latest
// year (lga.fed_fag_*). It fails — rather than half-writing — when so few
// councils match that the name normaliser, not the data, is what broke.
func runFAGs(ctx context.Context, pool *pgxpool.Pool) error {
	fail := func(n int, err error) error {
		log.Printf("[funding] error after %d rows: %v", n, err)
		_ = updateRun(ctx, pool, fagSource, nil, n, "error", err.Error())
		return err
	}
	rows, err := ingestFAGs(ctx)
	if err != nil {
		return fail(0, err)
	}
	ix, err := loadLGAIndex(ctx, pool)
	if err != nil {
		return fail(0, err)
	}
	res, err := matchFAGs(rows, ix.byName())
	if err != nil {
		return fail(0, err)
	}
	n, err := applyFAGs(ctx, pool, res)
	if err != nil {
		return fail(n, err)
	}
	log.Printf("[funding] wrote %d council-years of FAG history (%d councils)", n, len(res.Latest))
	return recordLGARun(ctx, pool, fagSource, latestSeriesPeriod(res.Series), n, nil)
}

// runConnectivity loads the precomputed per-suburb NBN tech and upserts it into
// suburb_connectivity, recording the run cursor under "nbn_footprint".
func runConnectivity(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := ingestConnectivity()
	if err != nil {
		log.Printf("[connectivity] ingest error: %v", err)
		_ = updateRun(ctx, pool, "nbn_footprint", nil, 0, "error", err.Error())
		return err
	}
	n, err := upsertConnectivity(ctx, pool, rows)
	if err != nil {
		log.Printf("[connectivity] upsert error after %d: %v", n, err)
		_ = updateRun(ctx, pool, "nbn_footprint", nil, n, "error", err.Error())
		return err
	}
	log.Printf("[connectivity] upserted %d", n)
	_ = updateRun(ctx, pool, "nbn_footprint", nil, n, "ok", "")
	return nil
}

// runLGA loads the precomputed council dimension + suburb→council bridge
// (lga + suburb_lga), mints slugs for councils that have none, and records the
// run cursor under "abs_lga". Population is not touched: it is ABS ERP, owned by
// -mode erp-lga.
func runLGA(ctx context.Context, pool *pgxpool.Pool) error {
	lgas, subs, err := ingestLGA()
	if err != nil {
		log.Printf("[lga] ingest error: %v", err)
		_ = updateRun(ctx, pool, "abs_lga", nil, 0, "error", err.Error())
		return err
	}
	nl, err := upsertLGADimension(ctx, pool, lgas)
	if err != nil {
		log.Printf("[lga] dimension upsert error after %d: %v", nl, err)
		_ = updateRun(ctx, pool, "abs_lga", nil, nl, "error", err.Error())
		return err
	}
	minted, err := assignLGASlugs(ctx, pool, lgas)
	if err != nil {
		log.Printf("[lga] slug minting error after %d: %v", minted, err)
		_ = updateRun(ctx, pool, "abs_lga", nil, nl, "error", err.Error())
		return err
	}
	ns, removed, err := replaceSuburbLGA(ctx, pool, subs)
	if err != nil {
		log.Printf("[lga] bridge replace error after %d: %v", ns, err)
		_ = updateRun(ctx, pool, "abs_lga", nil, ns, "error", err.Error())
		return err
	}
	log.Printf("[lga] upserted %d councils (%d new slugs) + %d suburb links (%d stale links removed)", nl, minted, ns, removed)
	_ = updateRun(ctx, pool, "abs_lga", nil, ns, "ok", "")
	return nil
}

// runAmenities loads the precomputed per-suburb amenity metrics and upserts
// them into suburb_amenities, recording the run cursor under "local_amenities".
func runAmenities(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := ingestAmenities()
	if err != nil {
		log.Printf("[amenities] ingest error: %v", err)
		_ = updateRun(ctx, pool, "local_amenities", nil, 0, "error", err.Error())
		return err
	}
	n, err := upsertAmenities(ctx, pool, rows)
	if err != nil {
		log.Printf("[amenities] upsert error after %d: %v", n, err)
		_ = updateRun(ctx, pool, "local_amenities", nil, n, "error", err.Error())
		return err
	}
	log.Printf("[amenities] upserted %d", n)
	_ = updateRun(ctx, pool, "local_amenities", nil, n, "ok", "")
	return nil
}

// runElevation loads the offline GA DEM-S zonal-statistics artifact and
// updates existing SAL rows. It never downloads or processes a raster.
func runElevation(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := ingestElevation()
	if err != nil {
		log.Printf("[elevation] ingest error: %v", err)
		_ = updateRun(ctx, pool, elevationSource, nil, 0, "error", err.Error())
		return err
	}
	updated, err := upsertElevation(ctx, pool, rows)
	if err != nil {
		log.Printf("[elevation] update error after %d: %v", updated, err)
		_ = updateRun(ctx, pool, elevationSource, nil, updated, "error", err.Error())
		return err
	}
	log.Printf("[elevation] updated %d/%d suburbs (source=%s licence=%s url=%s)",
		updated, len(rows), elevationSource, elevationLicence, elevationDatasetURL)
	_ = updateRun(ctx, pool, elevationSource, nil, updated, "ok", "")
	return nil
}

// runHazards loads the offline hazard-exposure artifact into
// suburb_hazard_exposure. It never fetches a source or touches a raster.
func runHazards(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := ingestHazards()
	if err != nil {
		log.Printf("[hazards] ingest error: %v", err)
		_ = updateRun(ctx, pool, hazardsWaterSource, nil, 0, "error", err.Error())
		return err
	}
	updated, err := upsertHazards(ctx, pool, rows)
	if err != nil {
		log.Printf("[hazards] upsert error after %d: %v", updated, err)
		_ = updateRun(ctx, pool, hazardsWaterSource, nil, updated, "error", err.Error())
		return err
	}
	// Per-state coverage in the run log, so a load that silently lost a
	// state's statutory layer (or regressed NSW flood nulls to zeros) shows.
	log.Printf("[hazards] upserted %d/%d suburbs; per state (rows flood/bushfire non-null): %s",
		updated, len(rows), hazardCoverageSummary(rows))
	_ = updateRun(ctx, pool, hazardsWaterSource, nil, updated, "ok", "")
	return nil
}

// runPlanning loads the offline planning artifact into suburb_planning. It
// never fetches a source or touches geometry.
func runPlanning(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := ingestPlanning()
	if err != nil {
		log.Printf("[planning] ingest error: %v", err)
		_ = updateRun(ctx, pool, planningCursor, nil, 0, "error", err.Error())
		return err
	}
	updated, err := upsertPlanning(ctx, pool, rows)
	if err != nil {
		log.Printf("[planning] upsert error after %d: %v", updated, err)
		_ = updateRun(ctx, pool, planningCursor, nil, updated, "error", err.Error())
		return err
	}
	log.Printf("[planning] upserted %d/%d suburbs", updated, len(rows))
	_ = updateRun(ctx, pool, planningCursor, nil, updated, "ok", "")
	return nil
}

// runElectorates loads the precomputed suburb→division join + division roll-up
// and upserts each suburb's federal representation into suburb_demographics.
func runElectorates(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := ingestElectorates()
	if err != nil {
		log.Printf("[electorates] ingest error: %v", err)
		_ = updateRun(ctx, pool, "aec_federal", nil, 0, "error", err.Error())
		return err
	}
	n, err := upsertElectorates(ctx, pool, rows)
	if err != nil {
		log.Printf("[electorates] upsert error after %d: %v", n, err)
		_ = updateRun(ctx, pool, "aec_federal", nil, n, "error", err.Error())
		return err
	}
	log.Printf("[electorates] upserted %d", n)
	_ = updateRun(ctx, pool, "aec_federal", nil, n, "ok", "")
	return nil
}

// runBanners loads the committed suburb archetype map and upserts each
// suburb's banner_archetype (+ seeds banner_bg_key) into suburb_demographics.
func runBanners(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := ingestBanners()
	if err != nil {
		log.Printf("[banners] ingest error: %v", err)
		_ = updateRun(ctx, pool, "suburb_archetypes", nil, 0, "error", err.Error())
		return err
	}
	n, err := upsertBanners(ctx, pool, rows)
	if err != nil {
		log.Printf("[banners] upsert error after %d: %v", n, err)
		_ = updateRun(ctx, pool, "suburb_archetypes", nil, n, "error", err.Error())
		return err
	}
	log.Printf("[banners] upserted %d", n)
	_ = updateRun(ctx, pool, "suburb_archetypes", nil, n, "ok", "")
	return nil
}

// refresh deliberately ignores the caller's context — see below — but keeps the
// parameter so every call site reads like the rest of the pipeline.
func refresh(_ context.Context, pool *pgxpool.Pool) error {
	return refreshWithViews(pool, refreshHousingMV)
}

func refreshWithViews(pool *pgxpool.Pool, refreshViews func(context.Context, *pgxpool.Pool) error) error {
	// Finalize on a DETACHED context (not the caller's run deadline): this links
	// + refreshes writes that already committed, and `-mode crawl` shares the
	// same long-deadline class as agent/listings — a deadline firing mid-crawl
	// must not kill the MV refresh for data that's already in.
	ctx, cancel := context.WithTimeout(context.Background(), finalizeTimeout)
	defer cancel()
	// Link any newly-ingested suburb regions to their ABS sal_code first, so the
	// suburb map (which reads house_prices via the sal_code bridge) paints without
	// a manual backfill step.
	if n, err := linkSuburbSalCodes(ctx, pool); err != nil {
		log.Printf("suburb sal_code link failed: %v", err)
	} else {
		log.Printf("linked %d suburb region(s) to sal_code", n)
	}
	if err := refreshViews(ctx, pool); err != nil {
		log.Printf("mv refresh failed: %v", err)
		return err
	}
	log.Println("refreshed mv_housing_headline")
	// After the housing views and the sal_code links above: the suburb
	// reference views read both (mv_suburb_latest_price is keyed by sal_code).
	// A failure here still fails the run, but only after the cache bust below,
	// which the housing views just earned.
	refErr := refreshSuburbReferenceViews(ctx, pool)
	if refErr != nil {
		log.Printf("suburb reference view refresh failed: %v", refErr)
	}
	// An official refresh changed sold prices, growth or reference data → bust
	// the web tier's housing caches now, including the `housing` tag that every
	// state and suburb page reads through the state index. This is the tag's one
	// sender (TestOnlyRefreshSendsTheHousingTag); crawl writes use
	// pingCrawlRevalidate. Best-effort, never fails the run.
	pingRevalidate("refresh")
	return refErr
}

// scheduledOfficialJobs contains sources safe to run from the Cloud Run job.
// NSW PSI is intentionally absent: its Cloudflare challenge only clears from the
// residential rig, which invokes the dedicated -mode vg-nsw path below.
func scheduledOfficialJobs() []officialJob {
	return append(marketOfficialJobs(), officialJob{name: vicSource, fn: ingestVICSuburbMedians, checkCurrent: isVICCurrent})
}

// marketOfficialJobs is the bounded weekly set of published ABS, RBA and SA feeds.
func marketOfficialJobs() []officialJob {
	inputs := newOfficialABSInputs(fetchABSCSV)
	return []officialJob{
		{name: "abs_res_dwell_st", fn: inputs.ingestRESDWELLST},
		{name: "abs_res_dwell", fn: ingestRESDWELL},
		{name: "abs_rppi", fn: ingestRPPI},
		{name: "abs_lend_housing", fn: ingestLENDHOUSING},
		{name: "abs_derived_index", fn: inputs.ingestDerivedPriceIndex},
		{name: "rba", fn: ingestRBADebtToIncome},
		{name: "rba_f6_rates", fn: ingestRBAMortgageRates},
		{name: "rba_cash_rate", fn: ingestRBACashRate},
		{name: "rba_housing_credit", fn: ingestRBAHousingCredit},
		{name: "rba_balance_sheet", fn: ingestRBAHouseholdBalanceSheet},
		{name: "abs_wpi", fn: inputs.ingestWPI},
		{name: "abs_cpi_rents", fn: ingestCPIRents},
		{name: "abs_price_to_income", fn: inputs.ingestPriceToIncome},
		{name: "vg_sa", fn: ingestSAMetroMedians},
	}
}

func freshnessPoliciesForOfficialJobs(jobs []officialJob, policies []vgFreshnessPolicy) []vgFreshnessPolicy {
	attempted := make(map[string]struct{}, len(jobs))
	for _, job := range jobs {
		attempted[job.name] = struct{}{}
	}

	applicable := make([]vgFreshnessPolicy, 0, len(policies))
	for _, policy := range policies {
		if _, ok := attempted[policy.source]; ok {
			applicable = append(applicable, policy)
		}
	}
	return applicable
}

// runOfficial pulls each Cloud-Run-safe official source, upserts regions + facts,
// and records the run cursor. Only attempted jobs contribute to total, and an
// attempted job contributes one failure when its shared runner returns false.
func runOfficial(ctx context.Context, pool *pgxpool.Pool, jobs []officialJob) (total, failures int) {
	return len(jobs), runOfficialSources(ctx, jobs, func(ctx context.Context, source officialJob) bool {
		return runOfficialJob(ctx, pool, source)
	})
}

func runOfficialSources(ctx context.Context, jobs []officialJob, runSource func(context.Context, officialJob) bool) (failures int) {
	for _, job := range jobs {
		if !runSource(ctx, job) {
			failures++
		}
	}
	return failures
}

func runOfficialMarket(ctx context.Context, jobs []officialJob, runSource func(context.Context, officialJob) bool, refreshViews func(context.Context) error) int {
	failures := runOfficialSources(ctx, jobs, runSource)
	refreshErr := refreshViews(ctx)
	if officialRunFatal(len(jobs), failures, 0) {
		log.Printf("official market ingest failed: %d/%d sources failed", failures, len(jobs))
		return 1
	}
	if refreshErr != nil {
		return 1
	}
	return 0
}

// runOfficialJob runs the shared fetch -> region -> fact -> cursor pipeline for
// one official source. The bool is used by source-specific rig modes that must
// propagate failures, while the scheduled multi-source job can continue onward.
func runOfficialJob(ctx context.Context, pool *pgxpool.Pool, job officialJob) bool {
	ok, _ := runOfficialJobReporting(ctx, pool, job)
	return ok
}

// runOfficialJobReporting is runOfficialJob plus the years an authoritative
// write left unpruned (see replaceResult.HeldBack), for the VG rig's exit code.
func runOfficialJobReporting(ctx context.Context, pool *pgxpool.Pool, job officialJob) (bool, []string) {
	return runOfficialJobOutcome(ctx, job, officialJobIO{
		lockSource: func(ctx context.Context, source string) (func(), error) {
			return lockOfficialJobSource(ctx, pool, source)
		},
		loadLastPeriod: func(ctx context.Context, source string) (*time.Time, error) {
			return loadRunLastPeriod(ctx, pool, source)
		},
		upsertRegions: func(ctx context.Context, obs []Observation) error {
			return upsertRegions(ctx, pool, obs)
		},
		upsertObservations: func(ctx context.Context, obs []Observation) (int, error) {
			return upsertObservations(ctx, pool, obs)
		},
		replaceObservations: func(ctx context.Context, obs []Observation, scope replaceScope) (replaceResult, error) {
			return replaceObservations(ctx, pool, obs, scope)
		},
		updateRun: func(ctx context.Context, source string, lastPeriod *time.Time, rows int, status, detail string) error {
			return updateRun(ctx, pool, source, lastPeriod, rows, status, detail)
		},
	})
}

func runOfficialJobWith(ctx context.Context, job officialJob, io officialJobIO) bool {
	ok, _ := runOfficialJobOutcome(ctx, job, io)
	return ok
}

// runOfficialJobOutcome is the pipeline itself. heldBack is non-empty only on a
// successful authoritative write that kept some year's stale rows: the data is
// committed and the cursor advances, but the caller must still surface it.
func runOfficialJobOutcome(ctx context.Context, job officialJob, io officialJobIO) (ok bool, heldBack []string) {
	unlock, err := io.lockSource(ctx, job.name)
	if err != nil {
		log.Printf("[%s] acquire source lock: %v", job.name, err)
		return false, nil
	}
	defer unlock()

	persistedPeriod, err := io.loadLastPeriod(ctx, job.name)
	if err != nil {
		log.Printf("[%s] load persisted cursor: %v", job.name, err)
		return false, nil
	}

	if job.checkCurrent != nil {
		if current, detail := job.checkCurrent(ctx, persistedPeriod); current {
			log.Printf("[%s] %s; skipping download", job.name, detail)
			if err := io.updateRun(ctx, job.name, persistedPeriod, 0, "ok", detail); err != nil {
				log.Printf("[%s] persist up-to-date run cursor: %v", job.name, err)
				return false, nil
			}
			return true, nil
		}
	}

	obs, err := job.fn(ctx)
	if err != nil {
		log.Printf("[%s] fetch error: %v", job.name, err)
		_ = io.updateRun(ctx, job.name, persistedPeriod, 0, "error", err.Error())
		return false, nil
	}
	if len(obs) == 0 {
		log.Printf("[%s] no observations returned", job.name)
		_ = io.updateRun(ctx, job.name, persistedPeriod, 0, "error", "no observations")
		return false, nil
	}
	last := latestPeriod(obs)
	if persistedPeriod != nil && last != nil && last.Before(*persistedPeriod) {
		detail := fmt.Sprintf(
			"latest period regressed from %s to %s",
			fmtPeriod(persistedPeriod), fmtPeriod(last),
		)
		log.Printf("[%s] %s", job.name, detail)
		_ = io.updateRun(ctx, job.name, persistedPeriod, 0, "error", detail)
		return false, nil
	}
	if err := io.upsertRegions(ctx, obs); err != nil {
		log.Printf("[%s] region upsert error: %v", job.name, err)
		_ = io.updateRun(ctx, job.name, persistedPeriod, 0, "error", err.Error())
		return false, nil
	}
	var scope *replaceScope
	if job.replace != nil {
		scope = job.replace()
	}
	var (
		n   int
		res replaceResult
	)
	if scope != nil {
		res, err = io.replaceObservations(ctx, obs, *scope)
		n = res.Upserted
	} else {
		n, err = io.upsertObservations(ctx, obs)
	}
	if err != nil {
		// A replace is one transaction: on error nothing was written, so the
		// recorded row count is 0 rather than the rolled-back batch's.
		if scope != nil {
			n = 0
		}
		log.Printf("[%s] fact upsert error after %d: %v", job.name, n, err)
		_ = io.updateRun(ctx, job.name, persistedPeriod, n, "error", err.Error())
		return false, nil
	}
	detail := ""
	if scope != nil {
		log.Printf("[%s] pruned %d unemitted row(s) across authoritative years %v", job.name, res.Pruned, scope.Years)
		if len(res.HeldBack) > 0 {
			// Status stays "ok": the upsert committed and the cursor is real.
			// The detail is the durable trace; the exit code is the alert.
			detail = "prune held back — " + strings.Join(res.HeldBack, "; ")
			log.Printf("[%s] LOUD: %s", job.name, detail)
		}
	}
	if err := io.updateRun(ctx, job.name, last, n, "ok", detail); err != nil {
		log.Printf("[%s] persist successful run cursor: %v", job.name, err)
		return false, nil
	}
	log.Printf("[%s] upserted %d observations (latest %s)", job.name, n, fmtPeriod(last))
	return true, res.HeldBack
}

// exitVGPruneHeldBack is the VG rig's exit when the ingest COMMITTED but some
// fetched year kept its stale rows: a thin download (nswReplaceMinSales) or a
// prune over replaceMaxPruneShare. Both mean the parser or the download
// probably regressed. Logging it and exiting 0 is the housing collector's
// recurring silent-failure shape, so the rig exits non-zero and the wrapper
// alerts. Distinct from 1 because the data IS written and the views refreshed;
// the fix is to read the log, not to re-run.
const exitVGPruneHeldBack = 9

// runNSWVGRig keeps the source-specific exit/refresh contract independently
// testable without requiring a database or live NSW download. ingest reports
// success and any years an authoritative write held back.
func runNSWVGRig(ingest func() (bool, []string), assertFreshness func() int, refreshViews func()) int {
	ok, heldBack := ingest()
	if !ok {
		return 1
	}
	freshnessExitCode := assertFreshness()
	refreshViews()
	if freshnessExitCode != 0 {
		return 1
	}
	if len(heldBack) > 0 {
		return exitVGPruneHeldBack
	}
	return 0
}

// runVGRig is the shared residential-rig path for a single Valuer-General
// source: ingest it, assert its own freshness policy, refresh the views, and
// return a non-zero exit code if either the ingest or the freshness gate failed
// (1), or the ingest committed but held back a year's prune
// (exitVGPruneHeldBack) — so launchd cannot report a silent success.
func runVGRig(ctx context.Context, pool *pgxpool.Pool, job officialJob) int {
	var policies []vgFreshnessPolicy
	for _, policy := range vgFreshnessPolicies {
		if policy.source == job.name {
			policies = append(policies, policy)
		}
	}
	var refreshErr error
	exitCode := runNSWVGRig(
		func() (bool, []string) {
			return runOfficialJobReporting(ctx, pool, job)
		},
		func() int {
			return assertOfficialVGFreshness(ctx, pool, policies)
		},
		func() {
			refreshErr = refresh(ctx, pool)
		},
	)
	if refreshErr != nil {
		return 1
	}
	return exitCode
}

func runNSWVG(ctx context.Context, pool *pgxpool.Pool) int {
	return runVGRig(ctx, pool, newNSWVGJob())
}

// runVICVG is the VIC counterpart. land.vic.gov.au is Cloudflare-challenged from
// datacenter egress — the scheduled Cloud Run job has recorded
// `fetch VIC xlsx: unexpected status: 403` and left prod frozen at 2024-12-31 —
// so, like NSW, it needs a residential rig. Measured from one: listing page
// 149ms, workbook 63ms, 8,739 suburb-year observations parsed in 275ms.
func runVICVG(ctx context.Context, pool *pgxpool.Pool) int {
	return runVGRig(ctx, pool, officialJob{name: vicSource, fn: ingestVICSuburbMedians, checkCurrent: isVICCurrent})
}

func boundedOfficialMaxFailures(total, configured int) int {
	if total <= 0 || configured < 0 {
		return 0
	}
	if configured >= total {
		return total - 1
	}
	return configured
}

// officialRunFatal is the pure lifecycle decision shared by configured and
// default policy. The bound ensures even an oversized setting cannot make a
// total upstream failure look successful.
func officialRunFatal(total, failures, maxFailures int) bool {
	if total <= 0 {
		return true
	}
	return failures > boundedOfficialMaxFailures(total, maxFailures)
}

func officialLifecycleFatal(total, failures, maxFailures int, refreshErr error) bool {
	return refreshErr != nil || officialRunFatal(total, failures, maxFailures)
}

func enqueueExitCode(err error) int {
	if err != nil {
		return 7
	}
	return 0
}

func latestPeriod(obs []Observation) *time.Time {
	var last *time.Time
	for i := range obs {
		if last == nil || obs[i].Period.After(*last) {
			p := obs[i].Period
			last = &p
		}
	}
	return last
}

func fmtPeriod(t *time.Time) string {
	if t == nil {
		return "n/a"
	}
	return t.Format("2006-01-02")
}

// runCensus ingests ABS 2021 Census suburb demographics and upserts them into
// suburb_demographics, recording the run cursor under "abs_census".
func runCensus(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := ingestCensus(ctx)
	if err != nil {
		log.Printf("[census] ingest error: %v", err)
		_ = updateRun(ctx, pool, "abs_census", nil, 0, "error", err.Error())
		return err
	}
	n, err := upsertDemographics(ctx, pool, rows)
	if err != nil {
		log.Printf("[census] upsert error after %d: %v", n, err)
		_ = updateRun(ctx, pool, "abs_census", nil, n, "error", err.Error())
		return err
	}
	log.Printf("[census] upserted %d", n)
	_ = updateRun(ctx, pool, "abs_census", nil, n, "ok", "")
	return nil
}
