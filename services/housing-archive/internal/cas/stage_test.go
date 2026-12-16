package cas

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestStageCommitStagedIsAtomicAndDurable(t *testing.T) {
	fixture := newStoreFixture(t, 1<<20)
	rawRequest := fixture.request()
	metadataRequest := fixture.request()
	metadataRequest.SafeExt = "json"
	metadataRequest.MediaType = "application/json"
	raw, err := fixture.store.Stage(context.Background(), bytes.NewReader([]byte("<html>synthetic raw</html>")), rawRequest)
	if err != nil {
		t.Fatalf("stage raw: %v", err)
	}
	metadata, err := fixture.store.Stage(context.Background(), bytes.NewReader([]byte(`{"display_address":"Synthetic"}`)), metadataRequest)
	if err != nil {
		t.Fatalf("stage metadata: %v", err)
	}
	if got := fixture.artifactCount(); got != 0 {
		t.Fatalf("staged artifacts visible before graph commit = %d", got)
	}
	if got := fixture.reservationCount(); got != 0 {
		t.Fatalf("staged reservations = %d, want no leaked completed-stage reservations", got)
	}
	for _, staged := range []*StagedPut{raw, metadata} {
		if staged.Result().SHA256 == "" {
			t.Fatal("staged result has no content identity")
		}
		if _, err := os.Stat(filepath.Join(fixture.rootPath, filepath.FromSlash(staged.Result().RelativePath))); err != nil {
			t.Fatalf("staged CAS object is not durable: %v", err)
		}
	}

	injected := errors.New("injected graph rollback")
	if err := fixture.store.CommitStaged(context.Background(), []*StagedPut{raw, metadata}, func(_ context.Context, _ *sql.Tx, results []Result) error {
		if len(results) != 2 || results[0] != raw.Result() || results[1] != metadata.Result() {
			t.Fatalf("graph results = %+v", results)
		}
		return injected
	}); !errors.Is(err, injected) {
		t.Fatalf("graph rollback error = %v, want injected error", err)
	}
	if got := fixture.artifactCount(); got != 0 {
		t.Fatalf("rolled-back graph exposed %d artifact rows", got)
	}
	for _, staged := range []*StagedPut{raw, metadata} {
		if _, err := os.Stat(filepath.Join(fixture.rootPath, filepath.FromSlash(staged.Result().RelativePath))); err != nil {
			t.Fatalf("rolled-back graph removed durable CAS object: %v", err)
		}
	}
	if err := fixture.store.CommitStaged(context.Background(), []*StagedPut{raw, metadata}, func(context.Context, *sql.Tx, []Result) error {
		return nil
	}); err != nil {
		t.Fatalf("commit durable staged graph: %v", err)
	}
	if got := fixture.artifactCount(); got != 2 {
		t.Fatalf("committed graph artifacts = %d, want raw and metadata in one batch", got)
	}
	if got := fixture.reservationCount(); got != 0 {
		t.Fatalf("graph reservations = %d, want 0", got)
	}
}

func TestCommitStagedChecksCombinedExplorationAllowance(t *testing.T) {
	fixture := newStoreFixture(t, 10)
	request := fixture.request()
	raw, err := fixture.store.Stage(context.Background(), bytes.NewReader([]byte("123456")), request)
	if err != nil {
		t.Fatal(err)
	}
	metadataRequest := request
	metadataRequest.SafeExt = "json"
	metadataRequest.MediaType = "application/json"
	metadata, err := fixture.store.Stage(context.Background(), bytes.NewReader([]byte("12345")), metadataRequest)
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.store.CommitStaged(context.Background(), []*StagedPut{raw, metadata}, func(context.Context, *sql.Tx, []Result) error {
		return nil
	}); !errors.Is(err, ErrAllowanceExceeded) {
		t.Fatalf("combined staged charge error = %v, want exploration allowance error", err)
	}
	if got := fixture.artifactCount(); got != 0 {
		t.Fatalf("over-cap batch exposed %d artifacts", got)
	}
}

func (fixture *storeFixture) artifactCount() int {
	fixture.t.Helper()
	var count int
	if err := fixture.db.QueryRow(`SELECT count(*) FROM artifacts`).Scan(&count); err != nil {
		fixture.t.Fatal(err)
	}
	return count
}
