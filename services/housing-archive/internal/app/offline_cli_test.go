package app

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/archive"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/cas"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/testfixture"
)

type offlineCLIInspector struct{}

func (offlineCLIInspector) InspectProcess(_ context.Context, pid int) (browser.ProcessIdentity, bool, error) {
	return browser.ProcessIdentity{PID: pid, ProcessStart: 1, BootID: "synthetic-offline-cli-boot"}, true, nil
}

type offlineCLILock struct{}

func (offlineCLILock) Acquire(context.Context) error { return nil }
func (offlineCLILock) Release() error                { return nil }

type offlineCLILiveRunner struct {
	runner        *archive.Runner
	explorationID string
	targetID      string
	runID         string
}

func (runner *offlineCLILiveRunner) Run(ctx context.Context) error {
	_, err := runner.runner.Run(ctx, runner.explorationID, runner.targetID, runner.runID)
	return err
}

func (runner *offlineCLILiveRunner) RunID() string { return runner.runID }

func TestConcreteCLISeedRunIDsPartialAndFinalVerification(t *testing.T) {
	document := productionSelectionDocument(t)
	selectionPath := filepath.Join(t.TempDir(), "selection.json")
	if err := os.WriteFile(selectionPath, selectionJSONBytes(t, document), 0o600); err != nil {
		t.Fatal(err)
	}
	selectionFile, err := os.Open(selectionPath)
	if err != nil {
		t.Fatal(err)
	}
	exploration, err := ParseSelection(selectionFile)
	if err != nil {
		t.Fatal(err)
	}
	if err := selectionFile.Close(); err != nil {
		t.Fatal(err)
	}
	root, db := newStatusTestLedger(t)

	seedDeps := seedDependencies{
		openRoot:    func() (*privatefs.Root, error) { return root, nil },
		openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
		closeRoot:   func(*privatefs.Root) error { return nil },
		closeLedger: func(*ledger.DB) error { return nil },
	}
	verifyDeps := verifyDependencies{
		openRoot:    func() (*privatefs.Root, error) { return root, nil },
		openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
		closeRoot:   func(*privatefs.Root) error { return nil },
		closeLedger: func(*ledger.DB) error { return nil },
		newLock:     func() archive.WriterExclusion { return offlineCLILock{} },
	}
	statusDeps := statusDependencies{
		openRoot:    func() (*privatefs.Root, error) { return root, nil },
		openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
		closeRoot:   func(*privatefs.Root) error { return nil },
		closeLedger: func(*ledger.DB) error { return nil },
		freeSpace:   func(*privatefs.Root) (int64, error) { return 1, nil },
	}
	dependencies := Dependencies{
		Seed: func(ctx context.Context, request SelectionRequest) error {
			return newSeedWithDependencies(ctx, request, seedDeps)
		},
		Verify: func(ctx context.Context, request VerifyRequest) error {
			return newVerifyWithDependencies(ctx, request, verifyDeps)
		},
		Status: func(ctx context.Context, explorationID string) (StatusSummary, error) {
			return newStatusWithDependencies(ctx, explorationID, statusDeps)
		},
	}
	dependencies.NewLive = func(_ context.Context, request LiveRequest) (LiveRunner, error) {
		return newOfflineCLILiveRunner(db, root, exploration, request), nil
	}
	runCLI := func(args ...string) (int, string) {
		var output bytes.Buffer
		dependencies.Writer = &output
		code := Run(context.Background(), args, dependencies)
		return code, output.String()
	}
	requireCLI := func(wantCode int, args ...string) string {
		t.Helper()
		code, output := runCLI(args...)
		if code != wantCode {
			t.Fatalf("CLI %v code = %d, want %d; output %q", args, code, wantCode, output)
		}
		return output
	}

	requireCLI(0, "seed", "--selection", selectionPath)
	if err := db.Checkpoint(context.Background()); err != nil {
		t.Fatal(err)
	}
	requireCLI(0, "verify", "--exploration-id", exploration.GetExplorationId(), "--mode", "partial")
	firstOutput := requireCLI(0, "run", "--live", "--exploration-id", exploration.GetExplorationId(), "--target-id", "synthetic-rea-001")
	secondOutput := requireCLI(0, "run", "--live", "--exploration-id", exploration.GetExplorationId(), "--target-id", "synthetic-domain-001")
	const firstRunID = "first-offline-run-id"
	const secondRunID = "second-offline-run-id"
	if firstOutput != "run_id="+firstRunID+"\n" || secondOutput != "run_id="+secondRunID+"\n" {
		t.Fatalf("successful run IDs = %q / %q", firstOutput, secondOutput)
	}
	statusOutput := requireCLI(0, "status", "--exploration-id", exploration.GetExplorationId())
	for _, expected := range []string{
		"member.1.smoke_run_id=" + firstRunID,
		"member.1.smoke_sequence=1",
		"member.2.smoke_run_id=" + secondRunID,
		"member.2.smoke_sequence=2",
	} {
		if !strings.Contains(statusOutput, expected+"\n") {
			t.Fatalf("status output %q lacks %q", statusOutput, expected)
		}
	}
	if err := db.Checkpoint(context.Background()); err != nil {
		t.Fatal(err)
	}
	requireCLI(0, "verify", "--exploration-id", exploration.GetExplorationId(), "--mode", "partial")
	requireCLI(0, "verify", "--exploration-id", exploration.GetExplorationId(), "--run-id", secondRunID, "--mode", "final", "--finalize")
	if err := db.Checkpoint(context.Background()); err != nil {
		t.Fatal(err)
	}
	requireCLI(0, "verify", "--exploration-id", exploration.GetExplorationId(), "--run-id", secondRunID, "--mode", "final")
	var finalizations int
	if err := db.QueryRow(`SELECT count(*) FROM run_finalizations WHERE exploration_id = ? AND final_run_id = ?`,
		exploration.GetExplorationId(), secondRunID).Scan(&finalizations); err != nil {
		t.Fatal(err)
	}
	if finalizations != 1 {
		t.Fatalf("finalization rows = %d, want second-run binding", finalizations)
	}
}

func newOfflineCLILiveRunner(db *ledger.DB, root *privatefs.Root, exploration *proto.Exploration, request LiveRequest) LiveRunner {
	var target *proto.ArchiveTarget
	for _, candidate := range exploration.GetTargets() {
		if candidate.GetTargetId() == request.TargetID {
			target = candidate
		}
	}
	runID := "first-offline-run-id"
	if target.GetSource() == proto.Source_SOURCE_DOMAIN {
		runID = "second-offline-run-id"
	}
	now := time.Unix(1_700_000_000, 0)
	lease := &ledger.Lease{
		DB: db, Now: func() time.Time { return now }, HeartbeatInterval: time.Second, Expiry: 10 * time.Second,
		Random: bytes.NewReader(bytes.Repeat([]byte{0x42}, 4096)), Inspector: offlineCLIInspector{}, PID: 101,
	}
	runner := &archive.Runner{
		DB: db,
		Store: &cas.Store{
			Root: root, DB: db, Now: func() time.Time { return now },
			Random: bytes.NewReader(bytes.Repeat([]byte{0x24}, 65536)),
		},
		Detail: &testfixture.DetailFetcher{Body: offlineCLIDetailBody(target)},
		Media:  &testfixture.MediaFetcher{Body: []byte("synthetic-jpeg-entity")},
		Lease:  lease,
		Now:    func() time.Time { return now },
	}
	return &offlineCLILiveRunner{runner: runner, explorationID: request.ExplorationID, targetID: request.TargetID, runID: runID}
}

func offlineCLIDetailBody(target *proto.ArchiveTarget) []byte {
	listing := map[string]any{
		"listingId": target.GetListingId(), "source": strings.ToLower(strings.TrimPrefix(target.GetSource().String(), "SOURCE_")),
		"displayAddress": "1 Synthetic Offline CLI Street", "addressKey": target.GetAddressKey(),
		"price": "$1,000,000",
		"images": []any{map[string]any{
			"url": "https://" + target.GetMediaHosts()[0] + "/front.jpg", "variant": "image/jpeg",
		}},
	}
	if target.GetExpectFloorplan() {
		listing["floorplans"] = []any{map[string]any{
			"url": "https://" + target.GetMediaHosts()[0] + "/floor.jpg", "variant": "image/jpeg",
		}}
	}
	encoded, err := json.Marshal(listing)
	if err != nil {
		panic(err)
	}
	if target.GetSource() == proto.Source_SOURCE_DOMAIN {
		return append([]byte(`<html><script id="__NEXT_DATA__">`), append(encoded, []byte(`</script></html>`)...)...)
	}
	return append([]byte(`<html><script>window.__PRERENDERED_STATE__ = `), append(encoded, []byte(`</script></html>`)...)...)
}
