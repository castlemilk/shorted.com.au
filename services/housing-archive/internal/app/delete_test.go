package app

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	"github.com/klauspost/compress/zstd"
	_ "unsafe"
)

//go:linkname openAppDeleteTestRoot github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs.openRoot
func openAppDeleteTestRoot(root, expected string) (*privatefs.Root, error)

func TestDeleteDryRunPrintsCountsOnlyAndDoesNotApply(t *testing.T) {
	t.Parallel()

	deps := panicDependencies()
	calls := 0
	deps.Delete = func(_ context.Context, request DeleteRequest) (DeleteSummary, error) {
		calls++
		want := DeleteRequest{Source: "rea", ListingID: "synthetic-listing", Apply: false}
		if request != want {
			t.Fatalf("Delete request = %#v, want %#v", request, want)
		}
		return DeleteSummary{Targets: 1, Observations: 3, Artifacts: 2}, nil
	}
	var output bytes.Buffer
	deps.Writer = &output

	args := []string{"delete", "--source", "rea", "--listing-id", "synthetic-listing"}
	if code := Run(context.Background(), args, deps); code != 0 {
		t.Fatalf("Run() code = %d, output = %q", code, output.String())
	}
	if calls != 1 {
		t.Fatalf("Delete calls = %d, want 1", calls)
	}
	if got, want := output.String(), "targets=1 observations=3 artifacts=2\n"; got != want {
		t.Fatalf("dry-run output = %q, want %q", got, want)
	}
	if strings.Contains(output.String(), "synthetic-listing") || strings.Contains(output.String(), "rea") {
		t.Fatalf("dry-run output leaked private selection fields: %q", output.String())
	}
}

func TestDeleteApplyAndBrowserFailureReturnClosedCountsOnlyResult(t *testing.T) {
	t.Parallel()

	t.Run("apply", func(t *testing.T) {
		deps := panicDependencies()
		deps.Delete = func(_ context.Context, request DeleteRequest) (DeleteSummary, error) {
			if !request.Apply {
				t.Fatal("--apply was not forwarded")
			}
			return DeleteSummary{Targets: 1, Observations: 1, Artifacts: 1}, nil
		}
		var output bytes.Buffer
		deps.Writer = &output
		args := []string{"delete", "--source", "domain", "--listing-id", "synthetic-domain", "--apply"}
		if code := Run(context.Background(), args, deps); code != 0 {
			t.Fatalf("Run() code = %d, output = %q", code, output.String())
		}
		if got := output.String(); got != "targets=1 observations=1 artifacts=1\n" {
			t.Fatalf("applied output = %q", got)
		}
	})

	t.Run("browser cleanup failure after archive deletion", func(t *testing.T) {
		deps := panicDependencies()
		archiveDeleted := false
		deps.Delete = func(context.Context, DeleteRequest) (DeleteSummary, error) {
			// The dependency has committed archive deletion before its synthetic
			// browser cleanup fails. Run must not attempt a restoration.
			archiveDeleted = true
			return DeleteSummary{Targets: 1}, errors.New("synthetic browser cleanup failed")
		}
		var output bytes.Buffer
		deps.Writer = &output
		args := []string{"delete", "--source", "domain", "--listing-id", "must-not-be-printed", "--apply"}
		if code := Run(context.Background(), args, deps); code != 1 {
			t.Fatalf("Run() code = %d, output = %q; want operation failure 1", code, output.String())
		}
		if !archiveDeleted {
			t.Fatal("synthetic archive deletion was rolled back or never reached")
		}
		if output.String() != "class=operation_failed\n" || strings.Contains(output.String(), "must-not-be-printed") {
			t.Fatalf("failure output = %q", output.String())
		}
	})
}

func TestDeleteCLIUsesConcreteArchiveAndPurgeDependencies(t *testing.T) {
	for _, test := range []struct {
		name           string
		args           []string
		wantTargets    int
		wantPurgeCalls int
	}{
		{name: "dry run", args: []string{"delete", "--source", "rea", "--listing-id", "synthetic-cli-listing"}, wantTargets: 1, wantPurgeCalls: 0},
		{name: "applied", args: []string{"delete", "--source", "rea", "--listing-id", "synthetic-cli-listing", "--apply"}, wantTargets: 0, wantPurgeCalls: 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			root, db, _ := newAppDeleteCLIFixture(t)
			purgeFactoryCalls := 0
			lockFactoryCalls := 0
			var purgeRequests []browser.DedicatedPurgeRequest
			dependencies := deleteDependencies{
				openRoot:    func() (*privatefs.Root, error) { return root, nil },
				openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
				closeRoot:   func(*privatefs.Root) error { return nil },
				closeLedger: func(*ledger.DB) error { return nil },
				newLock: func() ledger.DeleteExclusion {
					lockFactoryCalls++
					return &appDeleteCLILock{}
				},
				newPurge: func() dedicatedPurgeFunc {
					purgeFactoryCalls++
					return func(_ context.Context, request browser.DedicatedPurgeRequest) (browser.DedicatedPurgeSummary, error) {
						purgeRequests = append(purgeRequests, request)
						return browser.DedicatedPurgeSummary{}, nil
					}
				},
			}
			var output bytes.Buffer
			code := Run(context.Background(), test.args, Dependencies{
				Delete: func(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
					return newDeleteWithDependencies(ctx, request, dependencies)
				},
				Writer: &output,
			})
			if code != 0 {
				t.Fatalf("Run() code = %d, output = %q", code, output.String())
			}
			if output.String() != "targets=1 observations=0 artifacts=0\n" {
				t.Fatalf("CLI output = %q", output.String())
			}
			if purgeFactoryCalls != test.wantPurgeCalls || len(purgeRequests) != test.wantPurgeCalls {
				t.Fatalf("purge factory/calls = %d/%d, want %d", purgeFactoryCalls, len(purgeRequests), test.wantPurgeCalls)
			}
			if test.wantPurgeCalls == 0 && lockFactoryCalls != 0 {
				t.Fatalf("dry-run constructed %d archive/browser locks", lockFactoryCalls)
			}
			var targets int
			if err := db.QueryRow(`SELECT count(*) FROM targets`).Scan(&targets); err != nil {
				t.Fatal(err)
			}
			if targets != test.wantTargets {
				t.Fatalf("targets after CLI = %d, want %d", targets, test.wantTargets)
			}
			if test.wantPurgeCalls == 1 {
				request := purgeRequests[0]
				if len(request.SourceHosts) != 1 || len(request.CDNHosts) != 1 || request.CDNHosts[0] != "cdn.invalid" || request.Lock == nil {
					t.Fatalf("purge request hosts/lock = %+v/%v/%v", request.SourceHosts, request.CDNHosts, request.Lock)
				}
			}
		})
	}
}

func TestDeleteCLIBrowserFailureRetriesPendingBrowserWithoutManifest(t *testing.T) {
	root, db, _ := newAppDeleteCLIFixture(t)
	purgeFactoryCalls := 0
	purgeCalls := 0
	dependencies := deleteDependencies{
		openRoot:    func() (*privatefs.Root, error) { return root, nil },
		openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
		closeRoot:   func(*privatefs.Root) error { return nil },
		closeLedger: func(*ledger.DB) error { return nil },
		newLock:     func() ledger.DeleteExclusion { return &appDeleteCLILock{} },
		newPurge: func() dedicatedPurgeFunc {
			purgeFactoryCalls++
			return func(context.Context, browser.DedicatedPurgeRequest) (browser.DedicatedPurgeSummary, error) {
				purgeCalls++
				if purgeCalls == 1 {
					return browser.DedicatedPurgeSummary{}, errors.New("synthetic browser purge failure")
				}
				return browser.DedicatedPurgeSummary{}, nil
			}
		},
	}
	args := []string{"delete", "--source", "rea", "--listing-id", "synthetic-cli-listing", "--apply"}
	run := func() (int, string) {
		var output bytes.Buffer
		code := Run(context.Background(), args, Dependencies{
			Delete: func(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
				return newDeleteWithDependencies(ctx, request, dependencies)
			},
			Writer: &output,
		})
		return code, output.String()
	}

	if code, output := run(); code != 1 || output != "class=operation_failed\n" {
		t.Fatalf("first browser failure = code %d output %q", code, output)
	}
	var stage string
	if err := db.QueryRow(`SELECT stage FROM deletion_recovery WHERE source = 'rea' AND listing_id = 'synthetic-cli-listing'`).Scan(&stage); err != nil {
		t.Fatal(err)
	}
	if stage != "pending_browser" {
		t.Fatalf("stage after browser failure = %q, want pending_browser", stage)
	}
	if code, output := run(); code != 0 || output != "targets=1 observations=0 artifacts=0\n" {
		t.Fatalf("browser retry = code %d output %q", code, output)
	}
	if purgeFactoryCalls != 2 || purgeCalls != 2 {
		t.Fatalf("purge factory/calls after retry = %d/%d, want 2/2", purgeFactoryCalls, purgeCalls)
	}
	var recoveryRows int
	if err := db.QueryRow(`SELECT count(*) FROM deletion_recovery`).Scan(&recoveryRows); err != nil {
		t.Fatal(err)
	}
	if recoveryRows != 0 {
		t.Fatalf("recovery rows after browser retry = %d, want zero", recoveryRows)
	}
	if code, output := run(); code != 1 || output != "class=operation_failed\n" {
		t.Fatalf("fully completed repeated delete = code %d output %q", code, output)
	}
	if purgeFactoryCalls != 2 || purgeCalls != 2 {
		t.Fatalf("not-found triggered broad purge: factory/calls %d/%d", purgeFactoryCalls, purgeCalls)
	}
}

func TestDeleteCLICleansStagedDetailOrphanAndRetriesBrowserPurge(t *testing.T) {
	root, db, rootPath := newAppDeleteCLIFixture(t)
	// This is the durable, file-only shape left when raw detail staging succeeds
	// and extraction rolls back before any artifact relationship commits.
	orphanPath := writeAppDeleteCASOrphan(t, rootPath, []byte("staged raw detail before extraction failure"))
	purgeCalls := 0
	dependencies := deleteDependencies{
		openRoot:    func() (*privatefs.Root, error) { return root, nil },
		openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
		closeRoot:   func(*privatefs.Root) error { return nil },
		closeLedger: func(*ledger.DB) error { return nil },
		newLock:     func() ledger.DeleteExclusion { return &appDeleteCLILock{} },
		newPurge: func() dedicatedPurgeFunc {
			return func(context.Context, browser.DedicatedPurgeRequest) (browser.DedicatedPurgeSummary, error) {
				purgeCalls++
				if purgeCalls == 1 {
					return browser.DedicatedPurgeSummary{}, errors.New("synthetic purge interruption")
				}
				return browser.DedicatedPurgeSummary{}, nil
			}
		},
	}
	run := func() int {
		return Run(context.Background(), []string{"delete", "--source", "rea", "--listing-id", "synthetic-cli-listing", "--apply"}, Dependencies{
			Delete: func(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
				return newDeleteWithDependencies(ctx, request, dependencies)
			},
		})
	}
	if code := run(); code != 1 {
		t.Fatalf("first delete code = %d, want browser purge failure", code)
	}
	if purgeCalls != 1 {
		t.Fatalf("confirmed orphan prevented archive completion: purge calls = %d", purgeCalls)
	}
	if _, err := os.Lstat(orphanPath); !os.IsNotExist(err) {
		t.Fatalf("confirmed staged-detail orphan survives cleanup: %v", err)
	}
	var stage string
	if err := db.QueryRow(`SELECT stage FROM deletion_recovery`).Scan(&stage); err != nil {
		t.Fatal(err)
	}
	if stage != "pending_browser" {
		t.Fatalf("stage after purge interruption = %q, want pending_browser", stage)
	}
	if code := run(); code != 0 {
		t.Fatalf("browser purge retry code = %d, want success", code)
	}
	if purgeCalls != 2 {
		t.Fatalf("purge calls after retry = %d, want 2", purgeCalls)
	}
}

func TestDeleteCLIOrphanCleanupRechecksActiveAttempt(t *testing.T) {
	root, db, rootPath := newAppDeleteCLIFixture(t)
	orphanPath := writeAppDeleteCASOrphan(t, rootPath, []byte("active attempt staged raw detail"))
	if _, err := db.Exec(`INSERT INTO runs (
		run_id, exploration_id, target_id, owner_id, fencing_token, pid,
		process_start_unix_ns, boot_id, heartbeat_at_unix_ms, expires_at_unix_ms,
		state, created_at_unix_ms
	) VALUES ('synthetic-active-run', 'synthetic-cli-exploration', 'synthetic-cli-target',
		'synthetic-active-owner', 1, 1, 1, 'synthetic-boot', 1, 2, 'running', 1)`); err != nil {
		t.Fatal(err)
	}
	purgeCalls := 0
	dependencies := deleteDependencies{
		openRoot:    func() (*privatefs.Root, error) { return root, nil },
		openLedger:  func(*privatefs.Root) (*ledger.DB, error) { return db, nil },
		closeRoot:   func(*privatefs.Root) error { return nil },
		closeLedger: func(*ledger.DB) error { return nil },
		newLock:     func() ledger.DeleteExclusion { return &appDeleteCLILock{} },
		newPurge: func() dedicatedPurgeFunc {
			return func(context.Context, browser.DedicatedPurgeRequest) (browser.DedicatedPurgeSummary, error) {
				purgeCalls++
				return browser.DedicatedPurgeSummary{}, nil
			}
		},
	}
	run := func() int {
		return Run(context.Background(), []string{"delete", "--source", "rea", "--listing-id", "synthetic-cli-listing", "--apply"}, Dependencies{
			Delete: func(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
				return newDeleteWithDependencies(ctx, request, dependencies)
			},
		})
	}
	if code := run(); code != 1 {
		t.Fatalf("delete with active attempt code = %d, want fenced refusal", code)
	}
	if _, err := os.Lstat(orphanPath); err != nil {
		t.Fatalf("active-owner file was deleted: %v", err)
	}
	if purgeCalls != 0 {
		t.Fatal("active attempt advanced to browser purge")
	}
	if _, err := db.Exec(`DELETE FROM runs WHERE run_id = 'synthetic-active-run'`); err != nil {
		t.Fatal(err)
	}
	if code := run(); code != 0 {
		t.Fatalf("retry after active attempt completed code = %d, want success", code)
	}
	if _, err := os.Lstat(orphanPath); !os.IsNotExist(err) {
		t.Fatalf("inactive confirmed orphan survives retry: %v", err)
	}
	if purgeCalls != 1 {
		t.Fatalf("purge calls after fenced retry = %d, want 1", purgeCalls)
	}
}

func writeAppDeleteCASOrphan(t *testing.T, rootPath string, decoded []byte) string {
	t.Helper()
	digestBytes := sha256.Sum256(decoded)
	digest := hex.EncodeToString(digestBytes[:])
	relative := filepath.Join("objects", "sha256", digest[:2], digest[2:4], digest+".html.zst")
	absolute := filepath.Join(rootPath, relative)
	if err := os.MkdirAll(filepath.Dir(absolute), 0o700); err != nil {
		t.Fatal(err)
	}
	var compressed bytes.Buffer
	encoder, err := zstd.NewWriter(&compressed, zstd.WithEncoderConcurrency(1))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := encoder.Write(decoded); err != nil {
		t.Fatal(err)
	}
	if err := encoder.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(absolute, compressed.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	return absolute
}

type appDeleteCLILock struct{ acquired bool }

func (lock *appDeleteCLILock) Acquire(context.Context) error { lock.acquired = true; return nil }
func (lock *appDeleteCLILock) Release() error                { lock.acquired = false; return nil }

func newAppDeleteCLIFixture(t *testing.T) (*privatefs.Root, *ledger.DB, string) {
	t.Helper()
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "synthetic-cli-archive")
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	root, err := openAppDeleteTestRoot(rootPath, rootPath)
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
	if _, err := db.Exec(`INSERT INTO explorations (
		exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects, navigation_timeout_ms,
		invocation_timeout_ms, media_bytes, max_discovered_entries, exploration_bytes, created_at_unix_ms
	) VALUES ('synthetic-cli-exploration', '["cdn.invalid"]', 10485760, 5, 120000, 3600000, 26214400, 100, 524288000, 1)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO targets (
		target_id, source, listing_id, requested_url, canonical_url, active,
		expect_photos, expect_floorplan, media_hosts_json
	) VALUES ('synthetic-cli-target', 'rea', 'synthetic-cli-listing', 'https://source.invalid/detail',
		'https://source.invalid/canonical', 1, 0, 0, '["cdn.invalid"]')`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO exploration_targets (
		exploration_id, target_id, photos_expected, floorplan_expected
	) VALUES ('synthetic-cli-exploration', 'synthetic-cli-target', 0, 0)`); err != nil {
		t.Fatal(err)
	}
	return root, db, rootPath
}
