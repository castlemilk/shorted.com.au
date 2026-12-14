package shorts

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/shorts/internal/jobmonitor"
	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

func hoursAgo(now time.Time, h float64) *time.Time {
	t := now.Add(-time.Duration(h * float64(time.Hour)))
	return &t
}

// TestCrawlRunHealth exercises the status+staleness → Health derivation, including
// the DEAD-RIG path (a last-"ok" run whose finished_at has gone silent past the
// dead horizon must escalate warning → critical).
func TestCrawlRunHealth(t *testing.T) {
	now := time.Date(2026, 7, 23, 3, 0, 0, 0, time.UTC)
	cases := []struct {
		name     string
		status   string
		runType  string
		finished *time.Time
		want     jobmonitor.Health
	}{
		{"ok fresh delta", "ok", "delta", hoursAgo(now, 2), jobmonitor.HealthOK},
		{"ok stale delta (>30h)", "ok", "delta", hoursAgo(now, 40), jobmonitor.HealthWarning},
		{"ok DEAD delta (>60h)", "ok", "delta", hoursAgo(now, 70), jobmonitor.HealthCritical},
		{"ok fresh full (10d)", "ok", "full", hoursAgo(now, 10*24), jobmonitor.HealthOK},
		{"ok stale full (>16d)", "ok", "full", hoursAgo(now, 18*24), jobmonitor.HealthWarning},
		{"ok DEAD full (>32d)", "ok", "full", hoursAgo(now, 40*24), jobmonitor.HealthCritical},
		{"error → critical", "error", "delta", hoursAgo(now, 1), jobmonitor.HealthCritical},
		{"blocked → critical", "blocked", "delta", hoursAgo(now, 1), jobmonitor.HealthCritical},
		{"rewarm fresh → warning", "rewarm", "delta", hoursAgo(now, 1), jobmonitor.HealthWarning},
		{"partial fresh → warning", "partial", "delta", hoursAgo(now, 1), jobmonitor.HealthWarning},
		{"rewarm DEAD → critical", "rewarm", "delta", hoursAgo(now, 70), jobmonitor.HealthCritical},
		{"empty status → unknown", "", "delta", hoursAgo(now, 1), jobmonitor.HealthUnknown},
		{"nil finish, ok → unknown (no completed run)", "ok", "delta", nil, jobmonitor.HealthUnknown},
		{"agent 24h fresh", "ok", "agent", hoursAgo(now, 24), jobmonitor.HealthOK},
		{"agent 50h stale (>48h)", "ok", "agent", hoursAgo(now, 50), jobmonitor.HealthWarning},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := crawlRunHealth(c.status, c.runType, c.finished, now)
			if got != c.want {
				t.Fatalf("crawlRunHealth(%q,%q,age) = %q, want %q", c.status, c.runType, got, c.want)
			}
		})
	}
}

func TestCrawlLastRunStatus(t *testing.T) {
	cases := map[string]string{
		"ok": "succeeded", "partial": "succeeded", "rewarm": "succeeded",
		"error": "failed", "blocked": "failed", "": "unknown", "weird": "unknown",
	}
	for in, want := range cases {
		if got := crawlLastRunStatus(in); got != want {
			t.Errorf("crawlLastRunStatus(%q) = %q, want %q", in, got, want)
		}
	}
}

// TestCrawlRunToJobStatus verifies the record → dashboard-JobStatus mapping.
func TestCrawlRunToJobStatus(t *testing.T) {
	now := time.Date(2026, 7, 23, 3, 0, 0, 0, time.UTC)
	fin := hoursAgo(now, 2)
	start := hoursAgo(now, 3) // 1h run
	fresh := 12.0
	rec := &shortsstore.CrawlRunStatus{
		RunType:              "delta",
		Host:                 "mac-mini-1",
		StartedAt:            start,
		FinishedAt:           fin,
		Status:               "ok",
		SuburbsSelected:      20,
		SuburbsDone:          18,
		ListingsTouched:      340,
		EventsWritten:        12,
		BlockedCount:         0,
		FreshnessOldestHours: &fresh,
		Detail:               "18/20 suburbs done, 340 listings, 12 events, 0 blocked sweep(s)",
	}

	js := crawlRunToJobStatus(rec, now)

	if js.Name != "housing-crawl-delta-mac-mini-1" {
		t.Errorf("Name = %q", js.Name)
	}
	if js.DisplayName != "Housing Crawl — Delta" {
		t.Errorf("DisplayName = %q", js.DisplayName)
	}
	if js.Category != "Housing crawl" {
		t.Errorf("Category = %q", js.Category)
	}
	if js.Type != "rig" {
		t.Errorf("Type = %q, want rig", js.Type)
	}
	if js.LastRunStatus != "succeeded" {
		t.Errorf("LastRunStatus = %q, want succeeded", js.LastRunStatus)
	}
	if js.Health != jobmonitor.HealthOK {
		t.Errorf("Health = %q, want ok", js.Health)
	}
	if js.LastRunAt != fin.UTC().Format(time.RFC3339) {
		t.Errorf("LastRunAt = %q", js.LastRunAt)
	}
	if js.LastSuccessAt != fin.UTC().Format(time.RFC3339) {
		t.Errorf("LastSuccessAt = %q, want the fresh successful finish", js.LastSuccessAt)
	}
	if js.DurationSeconds < 3599 || js.DurationSeconds > 3601 {
		t.Errorf("DurationSeconds = %v, want ~3600", js.DurationSeconds)
	}
	if !strings.Contains(js.Message, "18/20 suburbs") ||
		!strings.Contains(js.Message, "freshness 12h") ||
		!strings.Contains(js.Message, "rig mac-mini-1") {
		t.Errorf("Message missing parts: %q", js.Message)
	}
	if js.ScheduleHuman == "" {
		t.Errorf("ScheduleHuman should be set for a rig")
	}
}

func TestCrawlRunToJobStatus_OKWithoutFinishIsUnknown(t *testing.T) {
	now := time.Date(2026, 12, 5, 3, 0, 0, 0, time.UTC)
	js := crawlRunToJobStatus(&shortsstore.CrawlRunStatus{
		RunType: "agent",
		Host:    "rig-1",
		Status:  "ok",
	}, now)

	if js.Health != jobmonitor.HealthUnknown {
		t.Errorf("Health = %q, want unknown", js.Health)
	}
	if js.LastRunStatus != "unknown" {
		t.Errorf("LastRunStatus = %q, want unknown", js.LastRunStatus)
	}
	if js.LastRunAt != "" || js.LastSuccessAt != "" {
		t.Errorf("finish timestamps = %q / %q, want no run or success timestamp", js.LastRunAt, js.LastSuccessAt)
	}
}

func TestCrawlRunToJobStatus_FailedMapsToNoSuccess(t *testing.T) {
	now := time.Date(2026, 7, 23, 3, 0, 0, 0, time.UTC)
	rec := &shortsstore.CrawlRunStatus{
		RunType: "full", Host: "rig2", FinishedAt: hoursAgo(now, 1),
		Status: "blocked", Detail: "blocked/poisoned sweep(s)",
	}
	js := crawlRunToJobStatus(rec, now)
	if js.Health != jobmonitor.HealthCritical {
		t.Errorf("Health = %q, want critical", js.Health)
	}
	if js.LastRunStatus != "failed" {
		t.Errorf("LastRunStatus = %q, want failed", js.LastRunStatus)
	}
	if js.LastSuccessAt != "" {
		t.Errorf("LastSuccessAt = %q, want empty for a blocked run", js.LastSuccessAt)
	}
}

// TestCrawlRunStatusesToJobs checks the slice mapper is nil-safe.
func TestCrawlRunStatusesToJobs(t *testing.T) {
	now := time.Now().UTC()
	recs := []*shortsstore.CrawlRunStatus{
		{RunType: "delta", Host: "a", Status: "ok", FinishedAt: &now},
		nil,
		{RunType: "full", Host: "b", Status: "ok", FinishedAt: &now},
	}
	jobs := crawlRunStatusesToJobs(recs, now)
	if len(jobs) != 2 {
		t.Fatalf("got %d jobs, want 2 (nil skipped)", len(jobs))
	}
	for _, j := range jobs {
		if j.Type != "rig" || j.Category != "Housing crawl" {
			t.Errorf("unexpected job: %+v", j)
		}
	}
}

func TestCrawlGenericOperationLabelsAndCadence(t *testing.T) {
	now := time.Date(2026, 12, 5, 3, 0, 0, 0, time.UTC)
	jobs := crawlRunStatusesToJobs([]*shortsstore.CrawlRunStatus{
		{RunType: "delta", Host: "server", Status: "ok", FinishedAt: &now},
		{RunType: "full", Host: "server", Status: "ok", FinishedAt: &now},
		{RunType: "agent", Host: "rig-1", Status: "ok", FinishedAt: &now},
	}, now)
	if len(jobs) != 3 {
		t.Fatalf("got %d jobs, want 3", len(jobs))
	}

	for _, job := range jobs[:2] {
		if !strings.Contains(job.DisplayName, "server enqueue") || strings.Contains(strings.ToLower(job.DisplayName), "drain") {
			t.Errorf("server operation label = %q, want an enqueue rather than a drain", job.DisplayName)
		}
		if job.Type != "scheduler" {
			t.Errorf("server operation type = %q, want scheduler", job.Type)
		}
	}
	agent := jobs[2]
	if agent.DisplayName != "Housing Crawl — Agent (rig drain)" || agent.Type != "rig" {
		t.Errorf("agent operation = %q / %q, want an agent rig drain", agent.DisplayName, agent.Type)
	}
	if agent.ScheduleHuman != "Fleet/server managed" || strings.Contains(strings.ToLower(agent.ScheduleHuman), "launchd") {
		t.Errorf("agent cadence = %q, want fleet/server managed without a static launchd cadence", agent.ScheduleHuman)
	}
}

func TestCrawlScheduleCutover(t *testing.T) {
	before := time.Date(2026, 10, 29, 0, 0, 0, 0, time.UTC)
	after := before.Add(48 * time.Hour)
	recs := []*shortsstore.CrawlRunStatus{
		{RunType: "delta", Host: "old", FinishedAt: &before, Status: "error"},
		{RunType: "delta", Host: "restarted", FinishedAt: &after},
		{RunType: "full", Host: "old", FinishedAt: &before},
		{RunType: "agent", Host: "old", FinishedAt: &before},
		{RunType: "delta", Host: "server", FinishedAt: &after, Status: "error"},
	}
	jobs := crawlRunStatusesToJobs(recs, after)
	for i, job := range jobs {
		if job.Retired != (i == 0) {
			t.Errorf("%s retired = %v", job.Name, job.Retired)
		}
	}
	if jobs[0].LastRunStatus != "failed" || jobs[0].Health != jobmonitor.HealthOK || jobs[4].Health != jobmonitor.HealthCritical || jobs[4].Type != "scheduler" {
		t.Errorf("legacy and replacement outcomes: %+v / %+v", jobs[0], jobs[4])
	}
}

type crawlJobStatusErrorStore struct{ ShortsStore }

func (crawlJobStatusErrorStore) GetCrawlRunStatuses() ([]*shortsstore.CrawlRunStatus, error) {
	return nil, errors.New("private database detail")
}

func TestCrawlJobStatusesReturnsReadFailure(t *testing.T) {
	s := &ShortsServer{store: crawlJobStatusErrorStore{}}
	jobs, err := s.crawlJobStatuses()
	if err == nil {
		t.Fatal("crawlJobStatuses() error = nil, want the store read failure")
	}
	if jobs != nil {
		t.Fatalf("crawlJobStatuses() jobs = %+v, want none after a failed read", jobs)
	}
}

func TestCrawlReadFailureMarksAdminJobsResponseIncomplete(t *testing.T) {
	existing := []jobmonitor.JobStatus{{
		Name: "existing-gcp-job", DisplayName: "Existing GCP job", Health: jobmonitor.HealthOK,
	}}
	response := newAdminJobsResponse(existing, nil, true, errors.New("private database detail"))

	if !response.Incomplete {
		t.Error("Incomplete = false, want true when crawl health cannot be read")
	}
	if !response.Stale {
		t.Error("Stale = false, want the existing GCP stale state retained")
	}
	if len(response.Jobs) != 1 || response.Jobs[0].Name != "existing-gcp-job" {
		t.Fatalf("Jobs = %+v, want the other job rows retained", response.Jobs)
	}
	wantNote := "Housing crawl status could not be read; its job rows are unavailable."
	if len(response.Notes) != 1 || response.Notes[0] != wantNote {
		t.Fatalf("Notes = %q, want [%q]", response.Notes, wantNote)
	}

	encoded, err := json.Marshal(response)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(encoded), "private database detail") {
		t.Fatalf("response exposed the raw store error: %s", encoded)
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(encoded, &fields); err != nil {
		t.Fatal(err)
	}
	for name := range fields {
		switch name {
		case "jobs", "stale", "incomplete", "notes":
		default:
			t.Errorf("unexpected response field %q", name)
		}
	}
}

func TestCrawlSuccessfulReadLeavesAdminJobsResponseComplete(t *testing.T) {
	existing := []jobmonitor.JobStatus{{Name: "existing-gcp-job"}}
	crawl := []jobmonitor.JobStatus{{Name: "housing-crawl-agent-rig-1"}}
	response := newAdminJobsResponse(existing, crawl, false, nil)

	if response.Incomplete || response.Stale || len(response.Notes) != 0 {
		t.Fatalf("response health = %+v, want complete, fresh and without notes", response)
	}
	if len(response.Jobs) != 2 || response.Jobs[0].Name != "existing-gcp-job" || response.Jobs[1].Name != "housing-crawl-agent-rig-1" {
		t.Fatalf("Jobs = %+v, want existing and crawl rows in order", response.Jobs)
	}
}
