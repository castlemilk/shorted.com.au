package housingcrawlstatus

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/castlemilk/shorted.com.au/services/pkg/housingcrawl"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/brandbrain"
)

var testNow = time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)

type fakeFleet struct {
	rigs       []brandbrain.Rig
	serverTime *time.Time
	rigErr     error
	queueErr   error
	summary    []brandbrain.StatusSourceCount
	jobs       []brandbrain.CrawlJob

	mu      sync.Mutex
	queries []brandbrain.CrawlJobQuery
}

func (f *fakeFleet) ListRigs(context.Context) (*brandbrain.RigList, error) {
	if f.rigErr != nil {
		return nil, f.rigErr
	}
	return &brandbrain.RigList{Rigs: f.rigs, ServerTime: f.serverTime}, nil
}

func (f *fakeFleet) ListCrawlJobs(_ context.Context, q brandbrain.CrawlJobQuery) (*brandbrain.CrawlJobsPage, error) {
	f.mu.Lock()
	f.queries = append(f.queries, q)
	f.mu.Unlock()
	if f.queueErr != nil {
		return nil, f.queueErr
	}
	return &brandbrain.CrawlJobsPage{
		Jobs:    f.jobs,
		Summary: brandbrain.CrawlJobSummary{ByStatusSource: f.summary},
	}, nil
}

type fakeCatalog struct {
	rows []housingcrawl.FreshnessRow
	err  error
}

func (f *fakeCatalog) CrawlCatalogFreshness(context.Context) ([]housingcrawl.FreshnessRow, error) {
	return f.rows, f.err
}

type fakeIngest struct {
	open, soon, expired int64
	dispatchErr         error
	latest              *time.Time
	latestErr           error
	groups1h            []ReceiptGroup
	groups24h           []ReceiptGroup
	receiptErr          error
	reasons             []QuarantineReason
	quarantineErr       error
	watermark           *time.Time
	finalizerUpdated    *time.Time
	finalizerErr        error
}

func (f *fakeIngest) CrawlDispatchStatus(context.Context) (int64, int64, int64, error) {
	return f.open, f.soon, f.expired, f.dispatchErr
}

func (f *fakeIngest) CrawlLatestAcceptedReceipt(context.Context) (time.Time, bool, error) {
	if f.latest == nil {
		return time.Time{}, false, f.latestErr
	}
	return *f.latest, true, f.latestErr
}

func (f *fakeIngest) ReceiptGroups(_ context.Context, since time.Time) ([]ReceiptGroup, error) {
	if f.receiptErr != nil {
		return nil, f.receiptErr
	}
	if since.Equal(testNow.Add(-time.Hour)) {
		return f.groups1h, nil
	}
	return f.groups24h, nil
}

func (f *fakeIngest) QuarantineReasons(context.Context, time.Time) ([]QuarantineReason, error) {
	return f.reasons, f.quarantineErr
}

func (f *fakeIngest) FinalizeWatermark(context.Context) (time.Time, time.Time, bool, error) {
	if f.watermark == nil || f.finalizerUpdated == nil {
		return time.Time{}, time.Time{}, false, f.finalizerErr
	}
	return *f.watermark, *f.finalizerUpdated, true, f.finalizerErr
}

type fakeScheduler struct {
	schedules []Schedule
	err       error
}

func (f *fakeScheduler) CrawlSchedules(context.Context) ([]Schedule, error) {
	return f.schedules, f.err
}

type fixture struct {
	fleet     *fakeFleet
	catalog   *fakeCatalog
	ingest    *fakeIngest
	scheduler *fakeScheduler
}

func (f fixture) dependencies() Dependencies {
	var deps Dependencies
	if f.fleet != nil {
		deps.Rigs = f.fleet
		deps.Queue = f.fleet
	}
	if f.catalog != nil {
		deps.Catalog = f.catalog
	}
	if f.ingest != nil {
		deps.Ingest = f.ingest
	}
	if f.scheduler != nil {
		deps.Scheduler = f.scheduler
	}
	return deps
}

func timePtr(t time.Time) *time.Time { return &t }

func coverageRows() []housingcrawl.FreshnessRow {
	return []housingcrawl.FreshnessRow{
		{Target: housingcrawl.Target{Suburb: "bondi", State: "NSW", Postcode: "2026"}, LastCrawled: timePtr(testNow.Add(-time.Hour))},
		{Target: housingcrawl.Target{Suburb: "manly", State: "NSW", Postcode: "2095"}, LastCrawled: timePtr(testNow.Add(-24 * time.Hour))},
		{Target: housingcrawl.Target{Suburb: "st-kilda", State: "VIC", Postcode: "3182"}, LastCrawled: timePtr(testNow.Add(-48 * time.Hour))},
		{Target: housingcrawl.Target{Suburb: "north-perth", State: "WA", Postcode: "6006"}},
	}
}

func availableFixture() fixture {
	latest := testNow.Add(-20 * time.Minute)
	watermark := testNow.Add(-2 * time.Hour)
	updated := testNow.Add(-30 * time.Minute)
	return fixture{
		fleet: &fakeFleet{
			serverTime: &testNow,
			rigs:       []brandbrain.Rig{{ID: "rig-1", Version: "1.2.3", Liveness: "online"}},
			summary: []brandbrain.StatusSourceCount{
				{Status: "pending", Source: "rea", Count: 2},
				{Status: "succeeded", Source: "domain", Count: 7},
			},
		},
		catalog: &fakeCatalog{rows: coverageRows()},
		ingest: &fakeIngest{
			open: 12, soon: 3, expired: 2, latest: &latest,
			groups1h: []ReceiptGroup{{Source: "rea", AppliedStatus: "SWEEP_STATUS_COMPLETE", Suburb: "bondi", Count: 2}},
			groups24h: []ReceiptGroup{
				{Source: "rea", AppliedStatus: "SWEEP_STATUS_COMPLETE", Suburb: "bondi", Count: 4},
				{Source: "rea", AppliedStatus: "SWEEP_STATUS_COMPLETE", Suburb: "manly", Count: 2},
				{Source: "domain", AppliedStatus: "SWEEP_STATUS_PARTIAL", Suburb: "st-kilda", Count: 1},
			},
			reasons:          []QuarantineReason{{Reason: "mass_delist", Count: 1}},
			watermark:        &watermark,
			finalizerUpdated: &updated,
		},
		scheduler: &fakeScheduler{schedules: []Schedule{{
			Name: "house-price-collector-enqueue-delta", State: "ENABLED", ScheduleHuman: "every 6 hours", LastStatus: "succeeded",
		}}},
	}
}

func sourceStates(out Output) map[string]string {
	states := make(map[string]string, len(out.Sources))
	for _, source := range out.Sources {
		states[source.Name] = source.Status
	}
	return states
}

func assertSource(t *testing.T, out Output, name, status string) {
	t.Helper()
	assert.Equal(t, status, sourceStates(out)[name], "source %s", name)
}

func assertCoverageReconciles(t *testing.T, coverage *Coverage) {
	t.Helper()
	require.NotNil(t, coverage)
	assert.Equal(t, coverage.CatalogTotal, coverage.Observed+coverage.NeverObserved)
	assert.Equal(t, coverage.Observed, coverage.Fresh+coverage.Stale)
	var catalog, observed, never, fresh, stale int
	for _, state := range coverage.ByState {
		assert.Equal(t, state.CatalogTotal, state.Observed+state.NeverObserved, "state %s", state.State)
		assert.Equal(t, state.Observed, state.Fresh+state.Stale, "state %s", state.State)
		catalog += state.CatalogTotal
		observed += state.Observed
		never += state.NeverObserved
		fresh += state.Fresh
		stale += state.Stale
	}
	assert.Equal(t, coverage.CatalogTotal, catalog)
	assert.Equal(t, coverage.Observed, observed)
	assert.Equal(t, coverage.NeverObserved, never)
	assert.Equal(t, coverage.Fresh, fresh)
	assert.Equal(t, coverage.Stale, stale)
}

func TestReadAllSourcesAvailable(t *testing.T) {
	f := availableFixture()
	out := Read(context.Background(), f.dependencies(), testNow, 30*time.Hour)

	assert.True(t, out.Complete)
	assert.Equal(t, testNow.Format(time.RFC3339), out.GeneratedAt)
	require.NotNil(t, out.Rigs)
	require.NotNil(t, out.Queue)
	require.NotNil(t, out.Coverage)
	require.NotNil(t, out.Ingest)
	require.NotNil(t, out.Schedules)
	assert.Equal(t, "queue_rows", out.Queue.Measure)
	assert.False(t, out.Queue.CurrentCatalog)
	assert.Len(t, out.Queue.ByStatusSource, 2)
	assert.Equal(t, float64(30), out.Coverage.TTLHours)
	assert.Equal(t, testNow.Format(time.RFC3339), out.Coverage.ObservedAt)

	assert.Equal(t, 4, out.Coverage.CatalogTotal)
	assert.Equal(t, 3, out.Coverage.Observed)
	assert.Equal(t, 1, out.Coverage.NeverObserved)
	assert.Equal(t, 2, out.Coverage.Fresh)
	assert.Equal(t, 1, out.Coverage.Stale, "the 24-hour row is fresh for this 30-hour fixture; the 48-hour row is stale")
	assert.Equal(t, int64(3600), *out.Coverage.FreshestAgeSeconds)
	assert.Equal(t, int64(86400), *out.Coverage.MedianAgeSeconds)
	assert.Equal(t, int64(172800), *out.Coverage.OldestAgeSeconds)
	assertCoverageReconciles(t, out.Coverage)

	require.NotNil(t, out.Ingest.DispatchOpen)
	require.NotNil(t, out.Ingest.DispatchExpiringWithin24h)
	require.NotNil(t, out.Ingest.DispatchExpired)
	assert.Equal(t, int64(12), *out.Ingest.DispatchOpen)
	assert.Equal(t, int64(3), *out.Ingest.DispatchExpiringWithin24h)
	assert.Equal(t, int64(2), *out.Ingest.DispatchExpired)
	require.NotNil(t, out.Ingest.LatestAcceptedReceiptAt)
	assert.Equal(t, testNow.Add(-20*time.Minute).Format(time.RFC3339), *out.Ingest.LatestAcceptedReceiptAt)
	require.NotNil(t, out.Ingest.FinalizeWatermark)
	require.NotNil(t, out.Ingest.FinalizeUpdatedAt)
	assert.Equal(t, testNow.Add(-2*time.Hour).Format(time.RFC3339), *out.Ingest.FinalizeWatermark)
	assert.Equal(t, testNow.Add(-30*time.Minute).Format(time.RFC3339), *out.Ingest.FinalizeUpdatedAt)
	require.Len(t, out.Ingest.ReceiptsLast24h, 2)
	assert.Equal(t, int64(6), out.Ingest.ReceiptsLast24h[1].Count)

	for _, source := range []string{"brandbrain_rigs", "brandbrain_queue", "shorted_db", "house_price_collector_schedules"} {
		assertSource(t, out, source, "available")
	}
	require.NotNil(t, f.fleet)
	f.fleet.mu.Lock()
	queries := append([]brandbrain.CrawlJobQuery(nil), f.fleet.queries...)
	f.fleet.mu.Unlock()
	require.Len(t, queries, 1)
	assert.Equal(t, "housing", queries[0].Kind)
	assert.Equal(t, 1, queries[0].Limit)
}

func TestReadBrandBrainFailuresAreIndependent(t *testing.T) {
	t.Run("rig success and queue failure", func(t *testing.T) {
		f := availableFixture()
		f.fleet.queueErr = errors.New("RAW_QUEUE_FAILURE with credential and https://portal.invalid")
		out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)

		assert.False(t, out.Complete)
		require.NotNil(t, out.Rigs)
		assert.Len(t, out.Rigs, 1)
		assert.Nil(t, out.Queue)
		assertSource(t, out, "brandbrain_rigs", "available")
		assertSource(t, out, "brandbrain_queue", "degraded")
		assert.NotNil(t, out.Coverage)
		assert.NotNil(t, out.Ingest)
		assertCanonicalJSON(t, out)
		raw, err := json.Marshal(out)
		require.NoError(t, err)
		assert.NotContains(t, string(raw), "RAW_QUEUE_FAILURE")
	})

	t.Run("rig failure and queue success", func(t *testing.T) {
		f := availableFixture()
		f.fleet.rigErr = errors.New("RAW_RIG_FAILURE")
		out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)

		assert.False(t, out.Complete)
		assert.Nil(t, out.Rigs)
		require.NotNil(t, out.Queue)
		assert.Len(t, out.Queue.ByStatusSource, 2)
		assertSource(t, out, "brandbrain_rigs", "degraded")
		assertSource(t, out, "brandbrain_queue", "available")
		assertCanonicalJSON(t, out)
		raw, err := json.Marshal(out)
		require.NoError(t, err)
		assert.NotContains(t, string(raw), "RAW_RIG_FAILURE")
	})
}

func TestReadMissingFleetLeavesShortedEvidenceAvailable(t *testing.T) {
	f := availableFixture()
	f.fleet = nil
	out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)

	assert.False(t, out.Complete)
	assert.Nil(t, out.Rigs)
	assert.Nil(t, out.Queue)
	assertSource(t, out, "brandbrain_rigs", "unconfigured")
	assertSource(t, out, "brandbrain_queue", "unconfigured")
	assertSource(t, out, "shorted_db", "available")
	assert.NotNil(t, out.Coverage)
	assert.NotNil(t, out.Ingest)
}

func TestReadCatalogFailureDoesNotSuppressIngest(t *testing.T) {
	f := availableFixture()
	f.catalog.err = errors.New("RAW_CATALOG_FAILURE")
	out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)

	assert.False(t, out.Complete)
	assert.Nil(t, out.Coverage)
	require.NotNil(t, out.Ingest)
	assert.Equal(t, int64(2), *out.Ingest.DispatchExpired)
	assertSource(t, out, "shorted_db", "degraded")
	assertCanonicalJSON(t, out)
	raw, err := json.Marshal(out)
	require.NoError(t, err)
	assert.NotContains(t, string(raw), "RAW_CATALOG_FAILURE")
}

func TestReadSchedulerFailureDoesNotSuppressOtherSections(t *testing.T) {
	f := availableFixture()
	f.scheduler.err = errors.New("RAW_SCHEDULER_FAILURE")
	out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)

	assert.False(t, out.Complete)
	assert.Nil(t, out.Schedules)
	assertSource(t, out, "house_price_collector_schedules", "degraded")
	assert.NotNil(t, out.Rigs)
	assert.NotNil(t, out.Queue)
	assert.NotNil(t, out.Coverage)
	assert.NotNil(t, out.Ingest)
	assertCanonicalJSON(t, out)
	raw, err := json.Marshal(out)
	require.NoError(t, err)
	assert.NotContains(t, string(raw), "RAW_SCHEDULER_FAILURE")
}

func TestReadDistinguishesEmptyAndFailedQueue(t *testing.T) {
	f := availableFixture()
	f.fleet.summary = []brandbrain.StatusSourceCount{}
	out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)
	require.NotNil(t, out.Queue)
	require.NotNil(t, out.Queue.ByStatusSource)
	assert.Empty(t, out.Queue.ByStatusSource)
	assert.Equal(t, "queue_rows", out.Queue.Measure)
	assert.False(t, out.Queue.CurrentCatalog)
	assertSource(t, out, "brandbrain_queue", "available")

	f.fleet.queueErr = errors.New("queue unavailable")
	out = Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)
	assert.Nil(t, out.Queue)
	assertSource(t, out, "brandbrain_queue", "degraded")
}

func TestReadNoObservedTargetsHasNullAgesAndCoverageGapNote(t *testing.T) {
	f := availableFixture()
	f.catalog.rows = []housingcrawl.FreshnessRow{
		{Target: housingcrawl.Target{State: "NSW"}},
		{Target: housingcrawl.Target{State: "VIC"}},
	}
	out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)

	require.NotNil(t, out.Coverage)
	assert.Zero(t, out.Coverage.Observed)
	assert.Equal(t, 2, out.Coverage.NeverObserved)
	assert.Nil(t, out.Coverage.FreshestAgeSeconds)
	assert.Nil(t, out.Coverage.MedianAgeSeconds)
	assert.Nil(t, out.Coverage.OldestAgeSeconds)
	assert.Contains(t, strings.ToLower(strings.Join(out.Notes, " ")), "coverage gap")
	assert.NotContains(t, strings.ToLower(strings.Join(out.Notes, " ")), "collector alarm")
	assertCoverageReconciles(t, out.Coverage)
}

func TestReadDoesNotUseQueueActivityAsCatalogFreshness(t *testing.T) {
	t.Run("fresh full coverage and empty queue", func(t *testing.T) {
		f := availableFixture()
		f.catalog.rows = []housingcrawl.FreshnessRow{
			{Target: housingcrawl.Target{State: "NSW"}, LastCrawled: timePtr(testNow.Add(-time.Hour))},
			{Target: housingcrawl.Target{State: "VIC"}, LastCrawled: timePtr(testNow.Add(-2 * time.Hour))},
		}
		f.fleet.summary = []brandbrain.StatusSourceCount{}
		out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)

		assert.True(t, out.Complete)
		assert.Equal(t, 2, out.Coverage.Fresh)
		assert.Zero(t, out.Coverage.Stale)
		assert.Empty(t, out.Queue.ByStatusSource)
		notes := strings.ToLower(strings.Join(out.Notes, " "))
		assert.NotContains(t, notes, "inactive queue")
		assert.NotContains(t, notes, "stale coverage")
		assertSource(t, out, "brandbrain_queue", "available")
		assertSource(t, out, "shorted_db", "available")
	})

	t.Run("busy queue and stale coverage", func(t *testing.T) {
		f := availableFixture()
		f.fleet.summary = []brandbrain.StatusSourceCount{{Status: "pending", Source: "rea", Count: 99}}
		out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)

		assert.Equal(t, 99, out.Queue.ByStatusSource[0].Count)
		assert.Positive(t, out.Coverage.Stale)
		assert.Contains(t, strings.ToLower(strings.Join(out.Notes, " ")), "stale coverage")
		assertSource(t, out, "shorted_db", "available")
	})
}

func TestReadStartsQueueIndependentlyOfBlockedRigRead(t *testing.T) {
	queueStarted := make(chan struct{})
	queue := &callbackQueue{read: func() (*brandbrain.CrawlJobsPage, error) {
		close(queueStarted)
		return &brandbrain.CrawlJobsPage{Summary: brandbrain.CrawlJobSummary{ByStatusSource: []brandbrain.StatusSourceCount{}}}, nil
	}}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	started := time.Now()
	out := Read(ctx, Dependencies{
		Rigs:  rigReaderFunc(func(ctx context.Context) (*brandbrain.RigList, error) { <-ctx.Done(); return nil, ctx.Err() }),
		Queue: queue,
	}, testNow, 24*time.Hour)

	assert.Less(t, time.Since(started), 2*time.Second)
	select {
	case <-queueStarted:
	default:
		t.Fatal("queue read was nested behind the blocked rig read")
	}
	assert.Nil(t, out.Rigs)
	require.NotNil(t, out.Queue)
	assertSource(t, out, "brandbrain_queue", "available")
}

type rigReaderFunc func(context.Context) (*brandbrain.RigList, error)

func (f rigReaderFunc) ListRigs(ctx context.Context) (*brandbrain.RigList, error) { return f(ctx) }

type callbackQueue struct {
	read func() (*brandbrain.CrawlJobsPage, error)
}

func (f *callbackQueue) ListCrawlJobs(context.Context, brandbrain.CrawlJobQuery) (*brandbrain.CrawlJobsPage, error) {
	return f.read()
}

func TestReadResponseJSONIsCountsOnlyAndSchemaClosed(t *testing.T) {
	f := availableFixture()
	dry := false
	modified := true
	progress := testNow.Add(-time.Minute)
	openUntil := testNow.Add(time.Hour)
	f.fleet.rigs = []brandbrain.Rig{{
		ID: "rig-1", Version: "1.2.3", Liveness: "online", LastHeartbeatAt: &testNow,
		Resources: brandbrain.RigResources{HousingCrawl: &brandbrain.HousingCrawl{
			State:     "running",
			Collector: &brandbrain.CollectorInfo{Revision: "abc123", Modified: &modified, Drift: "current"},
			Env:       &brandbrain.CrawlEnv{Chrome: "warm", Driver: "installed"},
			InFlight:  &brandbrain.InFlight{Job: "drain", Phase: "round", Round: 2, LastProgressAt: &progress, Counts: &brandbrain.Counts{Claimed: 2, Listings: 512}},
			Jobs:      map[string]brandbrain.DrainSched{"drain": {Enabled: true, Held: "circuit", Last: &brandbrain.DrainRun{Outcome: "complete", FinishedAt: &testNow, DryRun: &dry, Counts: brandbrain.Counts{Listings: 512}}}},
			Portals:   []brandbrain.Portal{{Source: "rea", State: "open", OpenUntil: &openUntil, ConsecutiveBlocked: 2, BackoffS: 60}},
			Ingest:    brandbrain.IngestInfo{Probe: "ok", LastOKAt: &testNow, LastErrorCode: "unavailable"},
		}},
	}}
	f.fleet.jobs = []brandbrain.CrawlJob{{
		ID: "job-not-returned", ErrorMessage: "RAW_JOB_ERROR 12 Smith Street $900k https://portal.invalid",
		ResultSummary: json.RawMessage(`{"property_listings":[{"display_address":"12 Smith Street","listing_url":"https://portal.invalid","price_display":"$900k"}],"credentials":"RAW_CREDENTIAL"}`),
	}}
	f.fleet.summary = append(f.fleet.summary, brandbrain.StatusSourceCount{Status: "RAW_QUEUE_STATUS", Source: "RAW_PORTAL_CONTENT", Count: 1})
	f.ingest.groups24h = append(f.ingest.groups24h,
		ReceiptGroup{Source: "rea", AppliedStatus: "SWEEP_STATUS_BLOCKED", Count: 2},
		ReceiptGroup{Source: "domain", AppliedStatus: "SWEEP_STATUS_PARTIAL", Count: 1})

	out := Read(context.Background(), f.dependencies(), testNow, 24*time.Hour)
	require.Equal(t, 512, out.Rigs[0].InFlight.Counts.Listings)
	require.NotNil(t, out.Rigs[0].LastDrain)
	assert.Equal(t, 512, out.Rigs[0].LastDrain.Counts.Listings)
	assertCanonicalJSON(t, out)

	raw, err := json.Marshal(out)
	require.NoError(t, err)
	text := string(raw)
	for _, leaked := range []string{
		"property_listings", "listing_rows", "display_address", "listing_url", "price_display", "addresses", "prices", "credentials",
		"12 Smith Street", "$900k", "portal.invalid", "RAW_CREDENTIAL", "RAW_JOB_ERROR", "RAW_QUEUE_STATUS", "RAW_PORTAL_CONTENT",
		"not_dispatched", "target_mismatch",
	} {
		assert.NotContains(t, text, leaked)
	}
	assert.Contains(t, text, `"listings":512`)
	for _, receipts := range [][]ReceiptCount{out.Ingest.ReceiptsLastHour, out.Ingest.ReceiptsLast24h} {
		for _, receipt := range receipts {
			assert.NotContains(t, []string{"not_dispatched", "target_mismatch", "dispatch_expired"}, receipt.AppliedStatus)
		}
	}
}

// The JSON tests deliberately use recursive shapes rather than banning substrings. Numeric
// counts such as counts.listings are valid; unexpected arrays, objects and raw fields are not.
type jsonKind int

const (
	jsonScalar jsonKind = iota
	jsonObject
	jsonArray
	jsonClosedMap
)

type jsonShape struct {
	kind   jsonKind
	fields map[string]jsonShape
	elem   *jsonShape
}

func scalar() jsonShape { return jsonShape{kind: jsonScalar} }
func object(fields map[string]jsonShape) jsonShape {
	return jsonShape{kind: jsonObject, fields: fields}
}
func arrayOf(elem jsonShape) jsonShape { return jsonShape{kind: jsonArray, elem: &elem} }
func closedMap() jsonShape             { return jsonShape{kind: jsonClosedMap} }

var countsShape = object(map[string]jsonShape{
	"claimed": scalar(), "succeeded": scalar(), "failed": scalar(), "deferred": scalar(), "blocked": scalar(), "listings": scalar(),
})

var canonicalResponseShape = object(map[string]jsonShape{
	"generated_at": scalar(), "complete": scalar(), "notes": arrayOf(scalar()),
	"sources": arrayOf(object(map[string]jsonShape{"name": scalar(), "status": scalar(), "detail": scalar()})),
	"rigs": arrayOf(object(map[string]jsonShape{
		"rig_id": scalar(), "version": scalar(), "liveness": scalar(), "last_heartbeat_at": scalar(), "server_time": scalar(),
		"state": scalar(), "collector": object(map[string]jsonShape{"revision": scalar(), "modified": scalar(), "drift": scalar()}),
		"env":           object(map[string]jsonShape{"chrome": scalar(), "driver": scalar()}),
		"drain_enabled": scalar(), "drain_hold": scalar(), "drain_next_run_at": scalar(), "drain_retry_at": scalar(),
		"last_drain": object(map[string]jsonShape{"outcome": scalar(), "exit_code": scalar(), "finished_at": scalar(), "dry_run": scalar(), "counts": countsShape}),
		"in_flight":  object(map[string]jsonShape{"job": scalar(), "phase": scalar(), "round": scalar(), "last_progress_at": scalar(), "counts": countsShape}),
		"portals": arrayOf(object(map[string]jsonShape{
			"source": scalar(), "state": scalar(), "status": scalar(), "blocked": scalar(), "consecutive_blocked": scalar(),
			"backoff_seconds": scalar(), "open_until": scalar(), "updated_at": scalar(),
		})),
		"portals_state": scalar(), "alarm": closedMap(),
		"ingest": object(map[string]jsonShape{"probe": scalar(), "last_ok_at": scalar(), "last_error_code": scalar()}),
	})),
	"queue": object(map[string]jsonShape{
		"measure": scalar(), "current_catalog": scalar(),
		"by_status_source": arrayOf(object(map[string]jsonShape{"status": scalar(), "source": scalar(), "count": scalar()})),
	}),
	"coverage": object(map[string]jsonShape{
		"observed_at": scalar(), "ttl_hours": scalar(), "catalog_total": scalar(), "observed": scalar(), "never_observed": scalar(),
		"fresh": scalar(), "stale": scalar(), "freshest_age_seconds": scalar(), "median_age_seconds": scalar(), "oldest_age_seconds": scalar(),
		"by_state": arrayOf(object(map[string]jsonShape{
			"state": scalar(), "catalog_total": scalar(), "observed": scalar(), "never_observed": scalar(), "fresh": scalar(), "stale": scalar(),
		})),
	}),
	"ingest": object(map[string]jsonShape{
		"dispatch_open": scalar(), "dispatch_expiring_within_24h": scalar(), "dispatch_expired": scalar(),
		"receipts_last_1h":           arrayOf(object(map[string]jsonShape{"source": scalar(), "applied_status": scalar(), "count": scalar()})),
		"receipts_last_24h":          arrayOf(object(map[string]jsonShape{"source": scalar(), "applied_status": scalar(), "count": scalar()})),
		"quarantine_last_24h":        arrayOf(object(map[string]jsonShape{"reason": scalar(), "count": scalar()})),
		"latest_accepted_receipt_at": scalar(), "finalize_watermark": scalar(), "finalize_updated_at": scalar(),
	}),
	"schedules": arrayOf(object(map[string]jsonShape{
		"name": scalar(), "state": scalar(), "schedule_human": scalar(), "last_attempt_at": scalar(), "last_status": scalar(),
	})),
})

func assertCanonicalJSON(t *testing.T, out Output) {
	t.Helper()
	raw, err := json.Marshal(out)
	require.NoError(t, err)
	var decoded any
	require.NoError(t, json.Unmarshal(raw, &decoded))
	assertJSONShape(t, decoded, canonicalResponseShape, "$")
}

func assertJSONShape(t *testing.T, value any, shape jsonShape, path string) {
	t.Helper()
	if value == nil {
		return
	}
	switch shape.kind {
	case jsonScalar:
		_, objectValue := value.(map[string]any)
		_, arrayValue := value.([]any)
		assert.False(t, objectValue || arrayValue, "%s must be scalar or null, got %T", path, value)
	case jsonObject:
		objectValue, ok := value.(map[string]any)
		require.True(t, ok, "%s must be an object or null, got %T", path, value)
		for key, child := range objectValue {
			childShape, allowed := shape.fields[key]
			if !assert.True(t, allowed, "%s contains unexpected key %q", path, key) {
				continue
			}
			assertJSONShape(t, child, childShape, path+"."+key)
		}
	case jsonArray:
		arrayValue, ok := value.([]any)
		require.True(t, ok, "%s must be an array or null, got %T", path, value)
		for _, child := range arrayValue {
			assertJSONShape(t, child, *shape.elem, path+"[]")
		}
	case jsonClosedMap:
		objectValue, ok := value.(map[string]any)
		require.True(t, ok, "%s must be a closed scalar map or null, got %T", path, value)
		for key, child := range objectValue {
			assertJSONShape(t, child, scalar(), path+"."+key)
		}
	}
}
