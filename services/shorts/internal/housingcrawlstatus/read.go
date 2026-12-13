package housingcrawlstatus

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/housingcrawl"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/brandbrain"
)

const (
	brandBrainReadTimeout = 10 * time.Second
	crawlDBReadTimeout    = 5 * time.Second
	schedulerReadTimeout  = 10 * time.Second
)

var (
	closedName        = regexp.MustCompile(`^[a-z][a-z0-9_]{0,39}$`)
	versionPattern    = regexp.MustCompile(`^[0-9]{1,4}(?:\.[0-9]{1,4}){1,3}(?:-[A-Za-z0-9.]{1,24})?$`)
	crawlChromeStates = []string{"warm", "reachable", "unreachable", "unusable", "port_conflict", "unknown"}
	crawlDriverStates = []string{"ok", "installed", "missing", "unknown"}
)

// Read assembles one canonical answer from independently resolved sources. A
// failed read affects only its own section/source and never fabricates a
// successful empty section. now and ttl are supplied by the caller.
func Read(ctx context.Context, deps Dependencies, now time.Time, ttl time.Duration) Output {
	now = now.UTC()
	var wg sync.WaitGroup
	wg.Add(5)

	var rigResult rigsResult
	go func() {
		defer wg.Done()
		callCtx, cancel := context.WithTimeout(ctx, brandBrainReadTimeout)
		defer cancel()
		rigResult = readRigs(callCtx, deps.Rigs)
	}()
	var queueResult queueResult
	go func() {
		defer wg.Done()
		callCtx, cancel := context.WithTimeout(ctx, brandBrainReadTimeout)
		defer cancel()
		queueResult = readQueue(callCtx, deps.Queue)
	}()
	var catalogResult catalogResult
	go func() {
		defer wg.Done()
		callCtx, cancel := context.WithTimeout(ctx, crawlDBReadTimeout)
		defer cancel()
		catalogResult = readCatalog(callCtx, deps.Catalog, now, ttl)
	}()
	var ingestResult ingestResult
	go func() {
		defer wg.Done()
		callCtx, cancel := context.WithTimeout(ctx, crawlDBReadTimeout)
		defer cancel()
		ingestResult = readIngest(callCtx, deps.Ingest, now)
	}()
	var schedulesResult schedulesResult
	go func() {
		defer wg.Done()
		callCtx, cancel := context.WithTimeout(ctx, schedulerReadTimeout)
		defer cancel()
		schedulesResult = readSchedules(callCtx, deps.Scheduler)
	}()
	wg.Wait()

	out := Output{
		GeneratedAt: now.Format(time.RFC3339),
		Sources: []Source{
			rigResult.source,
			queueResult.source,
			shortedSource(catalogResult, ingestResult),
			schedulesResult.source,
		},
		Notes:     []string{},
		Rigs:      rigResult.rigs,
		Queue:     queueResult.queue,
		Coverage:  catalogResult.coverage,
		Ingest:    ingestResult.ingest,
		Schedules: schedulesResult.schedules,
	}
	out.Complete = true
	for _, source := range out.Sources {
		if source.Status != "available" {
			out.Complete = false
		}
	}
	out.Notes = append(out.Notes, rigResult.notes...)
	out.Notes = append(out.Notes, queueResult.notes...)
	out.Notes = append(out.Notes, catalogResult.notes...)
	out.Notes = append(out.Notes, ingestResult.notes...)
	out.Notes = append(out.Notes, schedulesResult.notes...)
	return out
}

type rigsResult struct {
	source Source
	rigs   []RigStatus
	notes  []string
}

func readRigs(ctx context.Context, reader RigReader) rigsResult {
	result := rigsResult{}
	if reader == nil {
		result.source = Source{Name: "brandbrain_rigs", Status: "unconfigured", Detail: "BRANDBRAIN_FLEET_OPS_TOKEN is unset: rig state is unavailable."}
		return result
	}
	list, err := reader.ListRigs(ctx)
	if err != nil || list == nil {
		result.source = Source{Name: "brandbrain_rigs", Status: "degraded", Detail: "The BrandBrain rig list could not be read."}
		result.notes = append(result.notes, "The BrandBrain rig list could not be read; rig state is absent from this answer.")
		return result
	}
	result.source = Source{Name: "brandbrain_rigs", Status: "available", Detail: "Rig list with BrandBrain's server clock."}
	result.rigs = make([]RigStatus, 0, len(list.Rigs))
	if list.ServerTime == nil {
		result.notes = append(result.notes, "The rig list carries no server_time, so no portal can be judged blocked or clear.")
	}
	for _, rig := range list.Rigs {
		status := ProjectRig(rig, list.ServerTime)
		result.rigs = append(result.rigs, status)
		if status.PortalsState == "unknown" {
			result.notes = append(result.notes, fmt.Sprintf("%s: reports no portal breakers, so its portal state is unknown, not clear.", status.RigID))
		}
		for _, portal := range status.Portals {
			if portal.Blocked != nil && *portal.Blocked {
				result.notes = append(result.notes, fmt.Sprintf("%s: %s portal blocked until %s.", status.RigID, portal.Source, portal.OpenUntil))
			}
		}
		if status.Alarm != nil {
			result.notes = append(result.notes, fmt.Sprintf("%s: the rig reports an alarm.", status.RigID))
		}
	}
	return result
}

type queueResult struct {
	source Source
	queue  *Queue
	notes  []string
}

func readQueue(ctx context.Context, reader QueueReader) queueResult {
	result := queueResult{}
	if reader == nil {
		result.source = Source{Name: "brandbrain_queue", Status: "unconfigured", Detail: "BRANDBRAIN_FLEET_OPS_TOKEN is unset: queue state is unavailable."}
		return result
	}
	page, err := reader.ListCrawlJobs(ctx, brandbrain.CrawlJobQuery{Kind: brandbrain.CrawlKind, Limit: 1})
	if err != nil || page == nil {
		result.source = Source{Name: "brandbrain_queue", Status: "degraded", Detail: "The housing queue summary could not be read."}
		result.notes = append(result.notes, "The BrandBrain queue summary could not be read; queue state is absent from this answer.")
		return result
	}
	queue := &Queue{Measure: "queue_rows", CurrentCatalog: false, ByStatusSource: []Count{}}
	for _, count := range page.Summary.ByStatusSource {
		queue.ByStatusSource = append(queue.ByStatusSource, Count{
			Status: knownJobStatus(count.Status), Source: closedValue(count.Source), Count: count.Count,
		})
	}
	result.source = Source{Name: "brandbrain_queue", Status: "available", Detail: "Authoritative housing-only queue summary counts."}
	result.queue = queue
	return result
}

type catalogResult struct {
	configured bool
	failed     bool
	coverage   *Coverage
	notes      []string
}

func readCatalog(ctx context.Context, reader CatalogReader, now time.Time, ttl time.Duration) catalogResult {
	if reader == nil {
		return catalogResult{}
	}
	result := catalogResult{configured: true}
	rows, err := reader.CrawlCatalogFreshness(ctx)
	if err != nil {
		result.failed = true
		result.notes = append(result.notes, "The Shorted catalog coverage read failed; coverage is absent from this answer.")
		return result
	}
	report := housingcrawl.ClassifyFreshness(rows, housingcrawl.FreshnessConfig{TTL: ttl}, now)
	coverage := &Coverage{
		ObservedAt:    now.Format(time.RFC3339),
		TTLHours:      ttl.Hours(),
		CatalogTotal:  report.Catalog,
		Observed:      report.Observed,
		NeverObserved: report.NeverObserved,
		Fresh:         report.Fresh,
		Stale:         report.Stale,
		ByState:       []StateCoverage{},
	}
	if report.Observed > 0 {
		coverage.FreshestAgeSeconds = durationSeconds(report.FreshestAge)
		coverage.MedianAgeSeconds = durationSeconds(report.MedianAge)
		coverage.OldestAgeSeconds = durationSeconds(report.OldestAge)
	} else {
		result.notes = append(result.notes, "Catalog coverage gap: no observed targets have persisted listing evidence.")
	}
	if report.NeverObserved > 0 && report.Observed > 0 {
		result.notes = append(result.notes, fmt.Sprintf("Catalog coverage gap: %d catalog target(s) have never been observed.", report.NeverObserved))
	}
	if report.Stale > 0 {
		result.notes = append(result.notes, fmt.Sprintf("Stale coverage: %d observed catalog target(s) are at or beyond the effective TTL.", report.Stale))
	}
	states := make([]string, 0, len(report.ByState))
	for state := range report.ByState {
		states = append(states, state)
	}
	sort.Strings(states)
	for _, state := range states {
		totals := report.ByState[state]
		coverage.ByState = append(coverage.ByState, StateCoverage{
			State: state, CatalogTotal: totals.Catalog, Observed: totals.Observed,
			NeverObserved: totals.NeverObserved, Fresh: totals.Fresh, Stale: totals.Stale,
		})
	}
	result.coverage = coverage
	return result
}

type ingestResult struct {
	configured bool
	failed     bool
	ingest     *Ingest
	notes      []string
}

func readIngest(ctx context.Context, reader IngestReader, now time.Time) ingestResult {
	if reader == nil {
		return ingestResult{}
	}
	result := ingestResult{configured: true}
	ingest := &Ingest{}
	successes := 0
	fail := func(note string) {
		result.failed = true
		result.notes = append(result.notes, note)
	}

	open, soon, expired, err := reader.CrawlDispatchStatus(ctx)
	if err != nil {
		fail("The Shorted dispatch counts could not be read; dispatch counts are unknown.")
	} else {
		successes++
		ingest.DispatchOpen = int64Ptr(open)
		ingest.DispatchExpiringWithin24h = int64Ptr(soon)
		ingest.DispatchExpired = int64Ptr(expired)
	}

	for _, window := range []struct {
		since time.Time
		dst   *[]ReceiptCount
		name  string
	}{
		{since: now.Add(-time.Hour), dst: &ingest.ReceiptsLastHour, name: "1h"},
		{since: now.Add(-24 * time.Hour), dst: &ingest.ReceiptsLast24h, name: "24h"},
	} {
		groups, err := reader.ReceiptGroups(ctx, window.since)
		if err != nil {
			fail("The Shorted " + window.name + " receipt counts could not be read; that receipt window is unknown.")
			continue
		}
		successes++
		*window.dst = aggregateReceipts(groups)
	}

	reasons, err := reader.QuarantineReasons(ctx, now.Add(-24*time.Hour))
	if err != nil {
		fail("The Shorted 24h quarantine counts could not be read; quarantine evidence is unknown.")
	} else {
		successes++
		ingest.QuarantineLast24h = []QuarantineOut{}
		for _, reason := range reasons {
			ingest.QuarantineLast24h = append(ingest.QuarantineLast24h, QuarantineOut{Reason: closedValue(reason.Reason), Count: reason.Count})
		}
	}

	latest, ok, err := reader.CrawlLatestAcceptedReceipt(ctx)
	if err != nil {
		fail("The latest accepted receipt timestamp could not be read; latest accepted ingest is unknown.")
	} else {
		successes++
		if ok {
			ingest.LatestAcceptedReceiptAt = stringPtr(latest.UTC().Format(time.RFC3339))
		}
	}

	watermark, updated, ok, err := reader.FinalizeWatermark(ctx)
	if err != nil {
		fail("The finalizer cursor could not be read; finalizer timestamps are unknown.")
	} else {
		successes++
		if ok {
			ingest.FinalizeWatermark = stringPtr(watermark.UTC().Format(time.RFC3339))
			ingest.FinalizeUpdatedAt = stringPtr(updated.UTC().Format(time.RFC3339))
		}
	}
	if successes > 0 {
		result.ingest = ingest
	}
	return result
}

func shortedSource(catalog catalogResult, ingest ingestResult) Source {
	source := Source{Name: "shorted_db", Detail: "Listing-derived catalog coverage and persisted ingest/finalization evidence."}
	switch {
	case !catalog.configured && !ingest.configured:
		source.Status = "unconfigured"
		source.Detail = "The housing crawl status store is not wired on this deployment."
	case catalog.failed || ingest.failed || !catalog.configured || !ingest.configured:
		source.Status = "degraded"
		source.Detail = "Part of the Shorted catalog or ingest view is unavailable; affected fields are null."
	default:
		source.Status = "available"
	}
	return source
}

type schedulesResult struct {
	source    Source
	schedules []Schedule
	notes     []string
}

func readSchedules(ctx context.Context, reader SchedulerReader) schedulesResult {
	result := schedulesResult{}
	if reader == nil {
		result.source = Source{Name: "house_price_collector_schedules", Status: "unconfigured", Detail: "The job monitor is not wired on this deployment."}
		return result
	}
	schedules, err := reader.CrawlSchedules(ctx)
	if err != nil {
		result.source = Source{Name: "house_price_collector_schedules", Status: "degraded", Detail: "The job monitor could not read the server schedules."}
		result.notes = append(result.notes, "The house-price-collector schedules could not be read; schedules are absent from this answer.")
		return result
	}
	result.source = Source{Name: "house_price_collector_schedules", Status: "available", Detail: "Actual scheduler triggers of the house-price-collector job."}
	result.schedules = make([]Schedule, 0, len(schedules))
	for _, schedule := range schedules {
		result.schedules = append(result.schedules, Schedule{
			Name: schedule.Name, State: closedValue(strings.ToLower(schedule.State)), ScheduleHuman: schedule.ScheduleHuman,
			LastAttemptAt: schedule.LastAttemptAt, LastStatus: closedValue(schedule.LastStatus),
		})
	}
	return result
}

// ProjectRig projects one rig into the closed status shape. serverTime nil
// leaves portal blocked state unknown rather than clear.
func ProjectRig(rig brandbrain.Rig, serverTime *time.Time) RigStatus {
	out := RigStatus{
		RigID:           rig.ID,
		Version:         closedVersion(rig.Version),
		Liveness:        closedValue(rig.Liveness),
		LastHeartbeatAt: rfc3339(rig.LastHeartbeatAt),
		ServerTime:      rfc3339(serverTime),
		Portals:         []Portal{},
		PortalsState:    "unknown",
	}
	housing := rig.Resources.HousingCrawl
	if housing == nil {
		return out
	}
	out.State = closedValue(housing.State)
	if collector := housing.Collector; collector != nil {
		out.Collector = &Collector{Revision: closedValue(collector.Revision), Modified: collector.Modified, Drift: closedValue(collector.Drift)}
	}
	if housing.Env != nil {
		out.Env = RigEnv{Chrome: closedWord(housing.Env.Chrome, crawlChromeStates), Driver: closedWord(housing.Env.Driver, crawlDriverStates)}
	}
	if drain, ok := housing.Jobs["drain"]; ok {
		enabled := drain.Enabled
		out.DrainEnabled = &enabled
		out.DrainHold = closedValue(drain.Held)
		out.DrainNextRunAt = rfc3339(drain.NextRunAt)
		out.DrainRetryAt = rfc3339(drain.RetryAt)
		if last := drain.Last; last != nil {
			out.LastDrain = &Drain{Outcome: closedValue(last.Outcome), ExitCode: last.ExitCode,
				FinishedAt: rfc3339(last.FinishedAt), DryRun: last.DryRun, Counts: last.Counts}
		}
	}
	alarms := map[string]string{}
	for job, drain := range housing.Jobs {
		if drain.Last != nil && closedValue(drain.Last.Alarm) != "" {
			alarms[closedValue(job)] = closedValue(drain.Last.Alarm)
		}
	}
	if len(alarms) > 0 {
		out.Alarm = alarms
	}
	if inFlight := housing.InFlight; inFlight != nil {
		out.InFlight = &InFlight{Job: closedValue(inFlight.Job), Phase: closedValue(inFlight.Phase), Round: inFlight.Round,
			LastProgressAt: rfc3339(inFlight.LastProgressAt)}
		if inFlight.Counts != nil {
			out.InFlight.Counts = *inFlight.Counts
		}
	}
	for _, portal := range housing.Portals {
		status, blocked := PortalStatus(portal, serverTime)
		out.Portals = append(out.Portals, Portal{
			Source: closedValue(portal.Source), State: closedValue(portal.State), Status: status, Blocked: blocked,
			ConsecutiveBlocked: portal.ConsecutiveBlocked, BackoffSeconds: portal.BackoffS,
			OpenUntil: rfc3339(portal.OpenUntil), UpdatedAt: rfc3339(portal.UpdatedAt),
		})
	}
	if len(out.Portals) > 0 {
		out.PortalsState = "reported"
	}
	out.Ingest = RigIngest{Probe: closedValue(housing.Ingest.Probe), LastOKAt: rfc3339(housing.Ingest.LastOKAt),
		LastErrorCode: closedValue(housing.Ingest.LastErrorCode)}
	return out
}

// PortalStatus judges a breaker against BrandBrain's server clock. An open
// breaker with a deadline but no clock is unknown_clock, never clear.
func PortalStatus(portal brandbrain.Portal, now *time.Time) (string, *bool) {
	falseValue, trueValue := false, true
	state := closedValue(portal.State)
	if portal.State != "open" {
		return state, &falseValue
	}
	if portal.OpenUntil == nil {
		return "open_without_deadline", &falseValue
	}
	if now == nil {
		return "unknown_clock", nil
	}
	if portal.OpenUntil.After(*now) {
		return "blocked", &trueValue
	}
	return "cooldown_over_probing_next", &falseValue
}

// aggregateReceipts folds suburb-level persisted receipt groups by portal and
// status. It never derives receipt classes from jobs or dispatch rows.
func aggregateReceipts(groups []ReceiptGroup) []ReceiptCount {
	type key struct{ source, status string }
	sums := map[key]int64{}
	for _, group := range groups {
		sums[key{closedValue(group.Source), receiptStatusName(group.AppliedStatus)}] += group.Count
	}
	out := []ReceiptCount{}
	for key, count := range sums {
		out = append(out, ReceiptCount{Source: key.source, AppliedStatus: key.status, Count: count})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Source != out[j].Source {
			return out[i].Source < out[j].Source
		}
		return out[i].AppliedStatus < out[j].AppliedStatus
	})
	return out
}

func knownJobStatus(status string) string {
	switch status {
	case "pending", "in_progress", "succeeded", "failed":
		return status
	default:
		return "other"
	}
}

func receiptStatusName(status string) string {
	return closedValue(strings.ToLower(strings.TrimPrefix(status, "SWEEP_STATUS_")))
}

func closedValue(value string) string {
	if closedName.MatchString(value) {
		return value
	}
	return ""
}

func closedWord(value string, words []string) string {
	if value == "" {
		return ""
	}
	if slices.Contains(words, value) {
		return value
	}
	return "unknown"
}

func closedVersion(version string) string {
	if versionPattern.MatchString(version) {
		return version
	}
	return ""
}

func rfc3339(value *time.Time) string {
	if value == nil || value.IsZero() {
		return ""
	}
	return value.UTC().Format(time.RFC3339)
}

func durationSeconds(value time.Duration) *int64 {
	seconds := int64(value / time.Second)
	return &seconds
}

func int64Ptr(value int64) *int64    { return &value }
func stringPtr(value string) *string { return &value }
