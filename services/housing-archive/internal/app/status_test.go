package app

import (
	"bytes"
	"context"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
)

const statusTestExploration = "synthetic-status-exploration-private"

func TestStatusAggregatesCountsOutcomesAndSpace(t *testing.T) {
	root, db := newStatusTestLedger(t)
	seedStatusTestData(t, db)

	summary, err := newStatusWithDependencies(context.Background(), statusTestExploration, statusDependencies{
		openRoot:    func() (*privatefs.Root, error) { return root, nil },
		openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
		closeRoot:   func(*privatefs.Root) error { return nil },
		closeLedger: func(*ledger.DB) error { return nil },
		freeSpace: func(*privatefs.Root) (int64, error) {
			return 987654321, nil
		},
	})
	if err != nil {
		t.Fatalf("newStatusWithDependencies() error = %v", err)
	}

	want := StatusSummary{
		Explorations:    1,
		Targets:         2,
		Runs:            3,
		Artifacts:       2,
		OriginalBytes:   1500,
		CompressedBytes: 600,
		RemainingBytes:  8200,
		FreeBytes:       987654321,
		Members: []StatusMember{
			{SmokeRunID: "synthetic-run-a", SmokeSequence: 1},
			{SmokeRunID: "synthetic-run-b", SmokeSequence: 2},
		},
		Outcomes: map[string]int{
			"fetch_blocked":     1,
			"fetch_success":     2,
			"media_downloaded":  2,
			"media_policy_skip": 1,
			"run_failed":        1,
			"run_running":       1,
			"run_succeeded":     1,
		},
	}
	if !reflect.DeepEqual(summary, want) {
		t.Fatalf("status summary = %#v, want %#v", summary, want)
	}
}

func TestNoPrivateOutput(t *testing.T) {
	root, db := newStatusTestLedger(t)
	seedStatusTestData(t, db)

	summary, err := newStatusWithDependencies(context.Background(), statusTestExploration, statusDependencies{
		openRoot:    func() (*privatefs.Root, error) { return root, nil },
		openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
		closeRoot:   func(*privatefs.Root) error { return nil },
		closeLedger: func(*ledger.DB) error { return nil },
		freeSpace:   func(*privatefs.Root) (int64, error) { return 987654321, nil },
	})
	if err != nil {
		t.Fatalf("newStatusWithDependencies() error = %v", err)
	}
	var output bytes.Buffer
	if err := formatStatusSummary(&output, summary); err != nil {
		t.Fatalf("formatStatusSummary() error = %v", err)
	}

	want := "explorations=1 targets=2 runs=3 artifacts=2 original_bytes=1500 compressed_bytes=600 remaining_bytes=8200 free_bytes=987654321\n" +
		"member.1.smoke_run_id=synthetic-run-a\n" +
		"member.1.smoke_sequence=1\n" +
		"member.2.smoke_run_id=synthetic-run-b\n" +
		"member.2.smoke_sequence=2\n" +
		"outcome.fetch_blocked=1\n" +
		"outcome.fetch_success=2\n" +
		"outcome.media_downloaded=2\n" +
		"outcome.media_policy_skip=1\n" +
		"outcome.run_failed=1\n" +
		"outcome.run_running=1\n" +
		"outcome.run_succeeded=1\n"
	if output.String() != want {
		t.Fatalf("status output = %q, want %q", output.String(), want)
	}
	for _, private := range []string{
		statusTestExploration,
		"synthetic-target-private-a",
		"synthetic-target-private-b",
		"synthetic-listing-private-a",
		"synthetic-listing-private-b",
		"synthetic-address-private",
		"synthetic.portal.invalid",
		"synthetic-request-correlation-private",
		"objects/synthetic-private-path",
		"synthetic-credential-private",
	} {
		if strings.Contains(output.String(), private) {
			t.Errorf("status output contains private value %q", private)
		}
	}
	countPattern := regexp.MustCompile(`^(?:explorations|targets|runs|artifacts|original_bytes|compressed_bytes|remaining_bytes|free_bytes)=[0-9]+$`)
	outcomePattern := regexp.MustCompile(`^outcome\.[a-z0-9_]+=[0-9]+$`)
	memberPattern := regexp.MustCompile(`^member\.[12]\.smoke_(?:run_id=[A-Za-z0-9_-]+|sequence=[12])$`)
	for _, line := range strings.Split(strings.TrimSuffix(output.String(), "\n"), "\n") {
		if strings.Contains(line, " ") {
			for _, field := range strings.Fields(line) {
				if !countPattern.MatchString(field) {
					t.Errorf("status header contains a non-count field: %q", field)
				}
			}
			continue
		}
		if !outcomePattern.MatchString(line) && !memberPattern.MatchString(line) {
			t.Errorf("status line is not a closed member/count field: %q", line)
		}
	}
}

func TestStatusRejectsUnknownExplorationWithoutReadingFreeSpace(t *testing.T) {
	root, db := newStatusTestLedger(t)
	freeSpaceCalls := 0
	_, err := newStatusWithDependencies(context.Background(), "synthetic-unknown-exploration", statusDependencies{
		openRoot:    func() (*privatefs.Root, error) { return root, nil },
		openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
		closeRoot:   func(*privatefs.Root) error { return nil },
		closeLedger: func(*ledger.DB) error { return nil },
		freeSpace: func(*privatefs.Root) (int64, error) {
			freeSpaceCalls++
			return 1, nil
		},
	})
	if err == nil {
		t.Fatal("newStatusWithDependencies() succeeded for an unknown exploration")
	}
	if strings.Contains(err.Error(), "synthetic-unknown-exploration") {
		t.Fatalf("status error contains exploration identity: %v", err)
	}
	if freeSpaceCalls != 0 {
		t.Fatalf("free-space calls = %d, want zero", freeSpaceCalls)
	}
}

func TestStatusFreeSpaceUsesPinnedRoot(t *testing.T) {
	root, _ := newStatusTestLedger(t)
	free, err := statusFreeSpace(root)
	if err != nil {
		t.Fatalf("statusFreeSpace() error = %v", err)
	}
	if free <= 0 {
		t.Fatalf("statusFreeSpace() = %d, want a positive synthetic filesystem count", free)
	}
}

func newStatusTestLedger(t *testing.T) (*privatefs.Root, *ledger.DB) {
	t.Helper()
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "archive")
	root, err := openLiveTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	db, err := ledger.Open(root)
	if err != nil {
		_ = root.Close()
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = db.Close()
		_ = root.Close()
	})
	return root, db
}

func seedStatusTestData(t *testing.T, db *ledger.DB) {
	t.Helper()
	ctx := context.Background()
	mustStatusExec(t, db, ctx, `INSERT INTO explorations (
		exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects,
		navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
		exploration_bytes, created_at_unix_ms
	) VALUES (?, '[]', 1, 1, 1, 1, 1, 1, 10000, 1)`, statusTestExploration)
	mustStatusExec(t, db, ctx, `INSERT INTO explorations (
		exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects,
		navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
		exploration_bytes, created_at_unix_ms
	) VALUES ('synthetic-other-exploration', '[]', 1, 1, 1, 1, 1, 1, 999999, 1)`)

	for _, target := range []struct {
		id          string
		source      string
		listing     string
		exploration string
	}{
		{id: "synthetic-target-private-a", source: "rea", listing: "synthetic-listing-private-a", exploration: statusTestExploration},
		{id: "synthetic-target-private-b", source: "domain", listing: "synthetic-listing-private-b", exploration: statusTestExploration},
		{id: "synthetic-target-other", source: "rea", listing: "synthetic-listing-other", exploration: "synthetic-other-exploration"},
	} {
		mustStatusExec(t, db, ctx, `INSERT INTO targets (
			target_id, source, listing_id, address_key, requested_url, canonical_url,
			active, identity_warning, expect_photos, expect_floorplan
		) VALUES (?, ?, ?, 'synthetic-address-private',
			'https://synthetic.portal.invalid/listing/private',
			'https://synthetic.portal.invalid/listing/private', 1,
			'synthetic-credential-private', 1, 0)`, target.id, target.source, target.listing)
		mustStatusExec(t, db, ctx, `INSERT INTO exploration_targets (
			exploration_id, target_id, photos_expected
		) VALUES (?, ?, 1)`, target.exploration, target.id)
	}

	for _, run := range []struct {
		id          string
		exploration string
		target      string
		token       int
		state       string
	}{
		{id: "synthetic-run-a", exploration: statusTestExploration, target: "synthetic-target-private-a", token: 1, state: "succeeded"},
		{id: "synthetic-run-b", exploration: statusTestExploration, target: "synthetic-target-private-b", token: 2, state: "failed"},
		{id: "synthetic-run-c", exploration: statusTestExploration, target: "synthetic-target-private-a", token: 3, state: "running"},
		{id: "synthetic-run-other", exploration: "synthetic-other-exploration", target: "synthetic-target-other", token: 1, state: "succeeded"},
	} {
		mustStatusExec(t, db, ctx, `INSERT INTO runs (
			run_id, exploration_id, target_id, owner_id, fencing_token, pid,
			process_start_unix_ns, boot_id, heartbeat_at_unix_ms, expires_at_unix_ms,
			state, created_at_unix_ms
		) VALUES (?, ?, ?, 'synthetic-owner', ?, 1, 1, 'synthetic-boot', 1, 2, ?, 1)`,
			run.id, run.exploration, run.target, run.token, run.state)
	}

	for _, member := range []struct {
		target   string
		run      string
		sequence int
	}{
		{target: "synthetic-target-private-a", run: "synthetic-run-a", sequence: 1},
		{target: "synthetic-target-private-b", run: "synthetic-run-b", sequence: 2},
	} {
		mustStatusExec(t, db, ctx, `UPDATE exploration_targets SET smoke_run_id = ?, smoke_sequence = ?
			WHERE exploration_id = ? AND target_id = ?`, member.run, member.sequence, statusTestExploration, member.target)
	}

	for _, observation := range []struct {
		id      string
		run     string
		target  string
		outcome string
	}{
		{id: "synthetic-observation-a", run: "synthetic-run-a", target: "synthetic-target-private-a", outcome: "success"},
		{id: "synthetic-observation-b", run: "synthetic-run-b", target: "synthetic-target-private-b", outcome: "blocked"},
		{id: "synthetic-observation-c", run: "synthetic-run-c", target: "synthetic-target-private-a", outcome: "success"},
	} {
		mustStatusExec(t, db, ctx, `INSERT INTO fetch_observations (
			observation_id, run_id, target_id, request_correlation_id, requested_url, final_url,
			started_at_unix_ms, finished_at_unix_ms, outcome, body_kind,
			cdp_base64_encoded, cdp_from_cache
		) VALUES (?, ?, ?, 'synthetic-request-correlation-private',
			'https://synthetic.portal.invalid/listing/private',
			'https://synthetic.portal.invalid/listing/private', 1, 1, ?, 'unknown', 0, 0)`,
			observation.id, observation.run, observation.target, observation.outcome)
	}

	for _, artifact := range []struct {
		hash        string
		original    int
		compressed  int
		exploration string
	}{
		{hash: strings.Repeat("a", 64), original: 1000, compressed: 400, exploration: statusTestExploration},
		{hash: strings.Repeat("b", 64), original: 500, compressed: 200, exploration: statusTestExploration},
		{hash: strings.Repeat("c", 64), original: 9000, compressed: 8000, exploration: "synthetic-other-exploration"},
	} {
		mustStatusExec(t, db, ctx, `INSERT INTO artifacts (
			sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
		) VALUES (?, 'application/json', ?, ?, 'zstd', ?)`,
			artifact.hash, artifact.original, artifact.compressed, "objects/synthetic-private-path-"+artifact.hash[:1])
		mustStatusExec(t, db, ctx, `INSERT INTO exploration_artifacts (
			exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
		) VALUES (?, ?, ?, ?)`, artifact.exploration, artifact.hash, artifact.original, artifact.compressed)
	}

	for _, media := range []struct {
		key     string
		outcome string
	}{
		{key: "synthetic-media-a", outcome: "downloaded"},
		{key: "synthetic-media-b", outcome: "downloaded"},
		{key: "synthetic-media-c", outcome: "policy_skip"},
	} {
		mustStatusExec(t, db, ctx, `INSERT INTO media_links (
			detail_observation_id, target_id, media_key, kind, ordinal, original_url, download_outcome
		) VALUES ('synthetic-observation-a', 'synthetic-target-private-a', ?, 'document', 0,
			'https://synthetic.media.invalid/object', ?)`, media.key, media.outcome)
	}
	mustStatusExec(t, db, ctx, `INSERT INTO byte_reservations (
		reservation_id, exploration_id, run_id, owner_id, fencing_token, reserved_bytes, created_at_unix_ms
	) VALUES ('synthetic-reservation', ?, 'synthetic-run-c', 'synthetic-owner', 3, 300, 1)`, statusTestExploration)
	mustStatusExec(t, db, ctx, `INSERT INTO byte_reservations (
		reservation_id, exploration_id, run_id, owner_id, fencing_token, reserved_bytes, created_at_unix_ms
	) VALUES ('synthetic-reservation-other', 'synthetic-other-exploration', 'synthetic-run-other',
		'synthetic-owner', 1, 7000, 1)`)
}

func mustStatusExec(t *testing.T, db *ledger.DB, ctx context.Context, query string, args ...any) {
	t.Helper()
	if _, err := db.ExecContext(ctx, query, args...); err != nil {
		t.Fatalf("synthetic status setup: %v", err)
	}
}
