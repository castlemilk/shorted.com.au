package ledger_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/archive"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	"github.com/klauspost/compress/zstd"
	_ "unsafe"
)

//go:linkname openDeleteTestRoot github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs.openRoot
func openDeleteTestRoot(root, expected string) (*privatefs.Root, error)

const (
	deleteExplorationID = "synthetic-delete-exploration"
	deleteREARunID      = "run-rea-first"
	deleteDomainRunID   = "run-domain-second"
)

type deleteTestLock struct {
	acquired int
	released int
}

func (lock *deleteTestLock) Acquire(context.Context) error {
	lock.acquired++
	return nil
}

func (lock *deleteTestLock) Release() error {
	lock.released++
	return nil
}

type deleteFixture struct {
	rootPath  string
	root      *privatefs.Root
	db        *ledger.DB
	artifacts map[string]string
}

func TestDeleteDryRunIsInertAndCountsExactTarget(t *testing.T) {
	fixture := newDeleteFixture(t)
	lock := &deleteTestLock{}
	verifyCalls := 0
	request := ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: lock, Source: "rea", ListingID: "synthetic-rea-listing", Apply: false,
		Verify: func(context.Context) error { verifyCalls++; return nil },
	}
	beforeManifest := readDeleteMarker(t, fixture, "manifests/"+deleteDomainRunID+".protojson.zst")
	beforeDone := readDeleteMarker(t, fixture, "runs/"+deleteDomainRunID+".done")
	assertDeleteFinalVerification(t, fixture)

	summary, err := ledger.Delete(context.Background(), request)
	if err != nil {
		t.Fatalf("dry-run Delete: %v", err)
	}
	if summary.Targets != 1 || summary.Observations != 1 || summary.Artifacts != 1 {
		t.Fatalf("dry-run summary = %+v, want one target/observation/target-only artifact", summary)
	}
	if lock.acquired != 0 || lock.released != 0 || verifyCalls != 0 {
		t.Fatalf("dry-run acquired lock or verified mutation: lock %d/%d verify %d", lock.acquired, lock.released, verifyCalls)
	}
	if got := fixture.count(`SELECT count(*) FROM targets`); got != 2 {
		t.Fatalf("dry-run targets = %d, want 2", got)
	}
	if got := fixture.count(`SELECT count(*) FROM fetch_observations`); got != 2 {
		t.Fatalf("dry-run observations = %d, want 2", got)
	}
	if got := fixture.count(`SELECT count(*) FROM artifacts`); got != 3 {
		t.Fatalf("dry-run artifacts = %d, want 3", got)
	}
	if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 1 {
		t.Fatalf("dry-run finalizations = %d, want 1", got)
	}
	if !bytes.Equal(beforeManifest, readDeleteMarker(t, fixture, "manifests/"+deleteDomainRunID+".protojson.zst")) ||
		!bytes.Equal(beforeDone, readDeleteMarker(t, fixture, "runs/"+deleteDomainRunID+".done")) {
		t.Fatal("dry-run changed completion markers")
	}
	for _, digest := range fixture.artifacts {
		if _, err := os.Stat(filepath.Join(fixture.rootPath, filepath.FromSlash(digest))); err != nil {
			t.Fatalf("dry-run removed object %q: %v", digest, err)
		}
	}
	assertDeleteFinalVerification(t, fixture)

	otherSource, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Source: "domain", ListingID: "synthetic-rea-listing", Apply: false,
	})
	if !errors.Is(err, ledger.ErrDeleteTargetNotFound) || otherSource.Targets != 0 || otherSource.Observations != 0 || otherSource.Artifacts != 0 {
		t.Fatalf("different-source dry run = %+v, %v; want distinct not-found", otherSource, err)
	}
}

func TestDeleteAppliedMissingTargetIsNotComplete(t *testing.T) {
	fixture := newDeleteFixture(t)
	verifyCalls := 0
	summary, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "domain", ListingID: "synthetic-rea-listing", Apply: true,
		Verify: func(context.Context) error { verifyCalls++; return nil },
	})
	if !errors.Is(err, ledger.ErrDeleteTargetNotFound) || summary.Targets != 0 || verifyCalls != 0 {
		t.Fatalf("missing applied delete = %+v, %v, verify %d; want not-found without verification", summary, err, verifyCalls)
	}
	if got := fixture.count(`SELECT count(*) FROM targets`); got != 2 {
		t.Fatalf("missing-target refusal changed targets to %d", got)
	}
	assertDeleteFinalVerification(t, fixture)
}

func TestTakedownEitherContributorClearsFinalizationAndPreservesSharedArtifacts(t *testing.T) {
	for _, test := range []struct {
		name          string
		source        string
		listingID     string
		deletedTarget string
		deletedOnly   string
		survivingOnly string
		survivingRun  string
	}{
		{name: "first contributor", source: "rea", listingID: "synthetic-rea-listing", deletedTarget: "target-rea", deletedOnly: "rea", survivingOnly: "domain", survivingRun: deleteDomainRunID},
		{name: "second and final contributor", source: "domain", listingID: "synthetic-domain-listing", deletedTarget: "target-domain", deletedOnly: "domain", survivingOnly: "rea", survivingRun: deleteREARunID},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newDeleteFixture(t)
			if _, err := fixture.db.Exec(`PRAGMA secure_delete = OFF`); err != nil {
				t.Fatal(err)
			}
			lock := &deleteTestLock{}
			verifyCalls := 0
			summary, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
				Root: fixture.root, DB: fixture.db, Lock: lock, Source: test.source, ListingID: test.listingID, Apply: true,
				Verify: func(ctx context.Context) error {
					verifyCalls++
					if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 0 {
						return fmt.Errorf("verification ran with %d finalizations", got)
					}
					if _, err := os.Lstat(filepath.Join(fixture.rootPath, "runs", deleteDomainRunID+".done")); !os.IsNotExist(err) {
						return fmt.Errorf("verification ran with stale done marker: %v", err)
					}
					_, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
					return err
				},
			})
			if err != nil {
				t.Fatalf("applied Delete: %v", err)
			}
			if summary.Targets != 1 || summary.Observations != 1 || summary.Artifacts != 1 {
				t.Fatalf("applied summary = %+v, want 1/1/1", summary)
			}
			if lock.acquired != 1 || lock.released != 1 || verifyCalls != 1 {
				t.Fatalf("lock/verification = %d/%d/%d, want 1/1/1", lock.acquired, lock.released, verifyCalls)
			}
			for _, table := range []string{"targets", "exploration_targets", "runs", "fetch_observations", "listing_snapshots", "media_links", "target_media_state"} {
				if got := fixture.count(`SELECT count(*) FROM `+table+` WHERE target_id = ?`, test.deletedTarget); got != 0 {
					t.Errorf("%s rows for deleted target = %d, want zero", table, got)
				}
			}
			if got := fixture.count(`SELECT count(*) FROM asking_price_observations p JOIN listing_snapshots s ON s.snapshot_id = p.snapshot_id`); got != 1 {
				t.Errorf("surviving asking prices = %d, want 1", got)
			}
			if got := fixture.count(`SELECT count(*) FROM property_relations`); got != 1 {
				t.Errorf("surviving property relations = %d, want 1", got)
			}
			if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 0 {
				t.Errorf("affected run finalizations = %d, want zero", got)
			}
			var explorationRevision, runRevision, sequence int
			var smokeRun string
			if err := fixture.db.QueryRow(`SELECT completion_revision FROM explorations WHERE exploration_id = ?`, deleteExplorationID).Scan(&explorationRevision); err != nil {
				t.Fatal(err)
			}
			if err := fixture.db.QueryRow(`SELECT completion_revision FROM runs WHERE run_id = ?`, test.survivingRun).Scan(&runRevision); err != nil {
				t.Fatal(err)
			}
			if err := fixture.db.QueryRow(`SELECT smoke_sequence, smoke_run_id FROM exploration_targets WHERE exploration_id = ?`, deleteExplorationID).Scan(&sequence, &smokeRun); err != nil {
				t.Fatal(err)
			}
			if explorationRevision != 0 || runRevision != 0 || sequence != 1 || smokeRun != test.survivingRun {
				t.Fatalf("surviving completion = exploration %d run %d sequence %d smoke %q", explorationRevision, runRevision, sequence, smokeRun)
			}
			if got := fixture.count(`SELECT count(*) FROM artifacts`); got != 2 {
				t.Errorf("artifacts after deletion = %d, want shared plus surviving target-only", got)
			}
			if got := fixture.count(`SELECT count(*) FROM exploration_artifacts`); got != 2 {
				t.Errorf("exploration artifact accounting = %d, want 2", got)
			}
			assertDeleteObjectPresent(t, fixture, "shared", true)
			assertDeleteObjectPresent(t, fixture, test.survivingOnly, true)
			assertDeleteObjectPresent(t, fixture, test.deletedOnly, false)
			for _, relative := range []string{"manifests/" + deleteDomainRunID + ".protojson.zst", "runs/" + deleteDomainRunID + ".done"} {
				if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(relative))); !os.IsNotExist(err) {
					t.Errorf("affected marker %q survives: %v", relative, err)
				}
			}
			if _, err := archive.Verify(context.Background(), archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial}); err != nil {
				t.Fatalf("post-takedown partial verification: %v", err)
			}
			assertDeleteSecureCheckpoint(t, fixture)
		})
	}
}

func TestTakedownCrashRetryRecoversPersistedCleanup(t *testing.T) {
	for _, contributor := range []struct {
		name, source, listingID, deletedTarget, deletedOnly, survivingOnly string
	}{
		{name: "first", source: "rea", listingID: "synthetic-rea-listing", deletedTarget: "target-rea", deletedOnly: "rea", survivingOnly: "domain"},
		{name: "second", source: "domain", listingID: "synthetic-domain-listing", deletedTarget: "target-domain", deletedOnly: "domain", survivingOnly: "rea"},
	} {
		for _, boundary := range []string{"sqlite-commit", "object-unlink"} {
			t.Run(contributor.name+"/"+boundary, func(t *testing.T) {
				fixture := newDeleteFixture(t)
				boom := errors.New("synthetic interruption")
				verifyCalls := 0
				request := ledger.DeleteRequest{
					Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: contributor.source, ListingID: contributor.listingID, Apply: true,
					Verify: func(context.Context) error { verifyCalls++; return nil },
				}
				if boundary == "sqlite-commit" {
					request.AfterSQLiteCommit = func() error { return boom }
				} else {
					request.AfterObjectUnlink = func() error { return boom }
				}
				_, err := ledger.Delete(context.Background(), request)
				if !errors.Is(err, boom) {
					t.Fatalf("Delete interruption error = %v, want synthetic boundary", err)
				}
				if verifyCalls != 0 {
					t.Fatal("interrupted deletion ran final verification")
				}
				if got := fixture.count(`SELECT count(*) FROM targets WHERE target_id = ?`, contributor.deletedTarget); got != 0 {
					t.Fatal("SQLite deletion was not committed at crash boundary")
				}
				if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 0 {
					t.Fatal("crash left finalized state demanding a marker")
				}
				assertDeleteObjectPresent(t, fixture, "shared", true)
				assertDeleteObjectPresent(t, fixture, contributor.deletedOnly, boundary != "object-unlink")
				if _, err := archive.Verify(context.Background(), archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial}); err == nil {
					t.Fatal("partial verification ignored stale crash-boundary markers")
				}

				retryVerify := 0
				summary, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
					Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: contributor.source, ListingID: contributor.listingID, Apply: true,
					Verify: func(ctx context.Context) error {
						retryVerify++
						_, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
						return err
					},
				})
				if err != nil {
					t.Fatalf("retry Delete recovery: %v", err)
				}
				if summary.Targets != 1 || summary.Artifacts != map[string]int{"sqlite-commit": 1, "object-unlink": 0}[boundary] || retryVerify != 1 {
					t.Fatalf("retry summary/verification = %+v/%d", summary, retryVerify)
				}
				assertDeleteObjectPresent(t, fixture, "shared", true)
				assertDeleteObjectPresent(t, fixture, contributor.survivingOnly, true)
				assertDeleteObjectPresent(t, fixture, contributor.deletedOnly, false)
				for _, relative := range []string{"manifests/" + deleteDomainRunID + ".protojson.zst", "runs/" + deleteDomainRunID + ".done"} {
					if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(relative))); !os.IsNotExist(err) {
						t.Fatalf("retry left affected marker %q: %v", relative, err)
					}
				}
				if _, err := archive.Verify(context.Background(), archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial}); err != nil {
					t.Fatalf("partial verification after retry recovery: %v", err)
				}
				assertDeleteSecureCheckpoint(t, fixture)
				if err := ledger.CompleteDeleteRecovery(context.Background(), fixture.db, &deleteTestLock{}, contributor.source, contributor.listingID, func(ctx context.Context) error {
					_, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
					return err
				}); err != nil {
					t.Fatalf("complete recovered browser stage: %v", err)
				}

				_, err = ledger.Delete(context.Background(), ledger.DeleteRequest{
					Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: contributor.source, ListingID: contributor.listingID, Apply: true,
					Verify: func(context.Context) error { return nil },
				})
				if !errors.Is(err, ledger.ErrDeleteTargetNotFound) {
					t.Fatalf("completed retry outcome = %v, want distinct not-found", err)
				}
			})
		}
	}
}

func TestTakedownPreFinalManifestDiscoveryRecoversFirstContributorDeletion(t *testing.T) {
	fixture := newDeleteFixture(t)
	// Simulate a crash after manifest publication but before its finalization row
	// and done marker. The first contributor's run ID alone cannot name this file.
	if _, err := fixture.db.Exec(`DELETE FROM run_finalizations`); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`UPDATE explorations SET completion_revision = 0`); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`UPDATE runs SET completion_revision = 0`); err != nil {
		t.Fatal(err)
	}
	manifestRelative := "manifests/" + deleteDomainRunID + ".protojson.zst"
	if err := os.Remove(filepath.Join(fixture.rootPath, "runs", deleteDomainRunID+".done")); err != nil {
		t.Fatal(err)
	}
	boom := errors.New("synthetic pre-final takedown interruption")
	if _, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
		Verify: func(context.Context) error { return nil }, AfterSQLiteCommit: func() error { return boom },
	}); !errors.Is(err, boom) {
		t.Fatalf("initial pre-final deletion = %v, want interruption", err)
	}
	if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(manifestRelative))); err != nil {
		t.Fatalf("crash boundary unexpectedly removed manifest before retry: %v", err)
	}

	summary, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
		Verify: func(ctx context.Context) error {
			_, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
			return err
		},
	})
	if err != nil {
		t.Fatalf("pre-final manifest recovery retry: %v", err)
	}
	if summary.Targets != 1 {
		t.Fatalf("pre-final recovery summary = %+v", summary)
	}
	if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(manifestRelative))); !os.IsNotExist(err) {
		t.Fatalf("stale pre-final manifest survives retry: %v", err)
	}
	if stage := deleteRecoveryStage(t, fixture); stage != "pending_browser" {
		t.Fatalf("pre-final recovery stage = %q, want pending_browser", stage)
	}
	if _, err := archive.Verify(context.Background(), archive.VerifyRequest{
		Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial,
	}); err != nil {
		t.Fatalf("partial verification after pre-final recovery: %v", err)
	}
	if err := ledger.CompleteDeleteRecovery(context.Background(), fixture.db, &deleteTestLock{}, "rea", "synthetic-rea-listing", func(ctx context.Context) error {
		_, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
		return err
	}); err != nil {
		t.Fatalf("complete pre-final browser recovery: %v", err)
	}
}

func TestTakedownUnfinalizedCrashRetryUsesDurableRecoveryWithoutManifest(t *testing.T) {
	for _, boundary := range []string{"sqlite-commit", "object-unlink"} {
		t.Run(boundary, func(t *testing.T) {
			fixture := newUnfinalizedDeleteFixture(t)
			boom := errors.New("synthetic unfinalized interruption")
			request := ledger.DeleteRequest{
				Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
				Verify: func(context.Context) error { return nil },
			}
			if boundary == "sqlite-commit" {
				request.AfterSQLiteCommit = func() error { return boom }
			} else {
				request.AfterObjectUnlink = func() error { return boom }
			}
			if _, err := ledger.Delete(context.Background(), request); !errors.Is(err, boom) {
				t.Fatalf("unfinalized interruption = %v, want boundary", err)
			}
			if stage := deleteRecoveryStage(t, fixture); stage != "pending_archive" {
				t.Fatalf("recovery stage after crash = %q, want pending_archive", stage)
			}
			if _, err := os.Lstat(filepath.Join(fixture.rootPath, "manifests", deleteDomainRunID+".protojson.zst")); !os.IsNotExist(err) {
				t.Fatalf("unfinalized fixture unexpectedly has a manifest: %v", err)
			}

			summary, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
				Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
				Verify: func(ctx context.Context) error {
					_, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
					return err
				},
			})
			if err != nil {
				t.Fatalf("manifest-independent retry: %v", err)
			}
			if summary.Targets != 1 || summary.Artifacts != map[string]int{"sqlite-commit": 1, "object-unlink": 0}[boundary] {
				t.Fatalf("unfinalized retry summary = %+v", summary)
			}
			if stage := deleteRecoveryStage(t, fixture); stage != "pending_browser" {
				t.Fatalf("recovery stage after archive retry = %q, want pending_browser", stage)
			}
			assertDeleteObjectPresent(t, fixture, "shared", true)
			assertDeleteObjectPresent(t, fixture, "domain", true)
			assertDeleteObjectPresent(t, fixture, "rea", false)
			if _, err := archive.Verify(context.Background(), archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial}); err != nil {
				t.Fatalf("partial verification after unfinalized retry: %v", err)
			}

			if err := ledger.CompleteDeleteRecovery(context.Background(), fixture.db, &deleteTestLock{}, "rea", "synthetic-rea-listing", func(ctx context.Context) error {
				_, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
				return err
			}); err != nil {
				t.Fatalf("complete browser recovery: %v", err)
			}
			if got := fixture.count(`SELECT count(*) FROM deletion_recovery`); got != 0 {
				t.Fatalf("completed recovery rows = %d, want zero", got)
			}
			_, err = ledger.Delete(context.Background(), ledger.DeleteRequest{
				Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
				Verify: func(context.Context) error { return nil },
			})
			if !errors.Is(err, ledger.ErrDeleteTargetNotFound) {
				t.Fatalf("repeated fully completed delete = %v, want not-found", err)
			}
		})
	}
}

func TestDeleteRecoveryPersistsEveryCandidateBeforeUnlink(t *testing.T) {
	for _, boundary := range []string{"artifact-commit", "between-unlinks"} {
		t.Run(boundary, func(t *testing.T) {
			fixture := newUnfinalizedDeleteFixture(t)
			addDeleteExtraTargetArtifact(t, fixture)
			boom := errors.New("synthetic durable artifact interruption")
			request := ledger.DeleteRequest{
				Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
				Verify: func(context.Context) error { return nil },
			}
			if boundary == "artifact-commit" {
				request.AfterArtifactCommit = func() error { return boom }
			} else {
				request.AfterEachObjectUnlink = func(count int) error {
					if count == 1 {
						return boom
					}
					return nil
				}
			}
			if _, err := ledger.Delete(context.Background(), request); !errors.Is(err, boom) {
				t.Fatalf("Delete artifact interruption = %v, want boundary", err)
			}
			if stage := deleteRecoveryStage(t, fixture); stage != "pending_archive" {
				t.Fatalf("artifact interruption stage = %q", stage)
			}
			if got := fixture.count(`SELECT count(*) FROM deletion_recovery_artifacts WHERE target_id = 'target-rea'`); got != 2 {
				t.Fatalf("durable artifact candidates = %d, want both private objects", got)
			}
			wantRemaining := 2
			if boundary == "between-unlinks" {
				wantRemaining = 1
			}
			if got := deleteTargetObjectFilesPresent(fixture, "rea", "rea-extra"); got != wantRemaining {
				t.Fatalf("private object files after %s = %d, want %d", boundary, got, wantRemaining)
			}

			_, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
				Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
				Verify: func(ctx context.Context) error {
					report, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
					if err == nil && report.Orphans != 0 {
						t.Fatalf("retry advanced with %d orphan objects", report.Orphans)
					}
					return err
				},
			})
			if err != nil {
				t.Fatalf("durable artifact retry: %v", err)
			}
			assertDeleteObjectPresent(t, fixture, "shared", true)
			assertDeleteObjectPresent(t, fixture, "domain", true)
			assertDeleteObjectPresent(t, fixture, "rea", false)
			assertDeleteObjectPresent(t, fixture, "rea-extra", false)
			if stage := deleteRecoveryStage(t, fixture); stage != "pending_browser" {
				t.Fatalf("artifact retry stage = %q, want pending_browser", stage)
			}
			if err := ledger.CompleteDeleteRecovery(context.Background(), fixture.db, &deleteTestLock{}, "rea", "synthetic-rea-listing", func(ctx context.Context) error {
				_, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
				return err
			}); err != nil {
				t.Fatalf("complete durable artifact recovery: %v", err)
			}
			if got := fixture.count(`SELECT count(*) FROM deletion_recovery_artifacts`); got != 0 {
				t.Fatalf("completed recovery artifact rows = %d, want cascade cleanup", got)
			}
		})
	}
}

func TestDeleteRecoveryStaleFenceCannotUnlinkDurableArtifacts(t *testing.T) {
	fixture := newUnfinalizedDeleteFixture(t)
	addDeleteExtraTargetArtifact(t, fixture)
	boom := errors.New("leave durable artifact candidates")
	if _, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
		Verify: func(context.Context) error { return nil }, AfterArtifactCommit: func() error { return boom },
	}); !errors.Is(err, boom) {
		t.Fatalf("artifact-commit interruption = %v", err)
	}
	if _, err := fixture.db.Exec(`UPDATE explorations SET fencing_revision = 0 WHERE exploration_id = ?`, deleteExplorationID); err != nil {
		t.Fatal(err)
	}
	if _, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
		Verify: func(context.Context) error { return nil },
	}); !errors.Is(err, ledger.ErrFenced) {
		t.Fatalf("stale durable artifact retry = %v, want ErrFenced", err)
	}
	if got := deleteTargetObjectFilesPresent(fixture, "rea", "rea-extra"); got != 2 {
		t.Fatalf("stale fence unlinked private objects: %d remain, want 2", got)
	}
	if stage := deleteRecoveryStage(t, fixture); stage != "pending_archive" {
		t.Fatalf("stale fence advanced artifact recovery to %q", stage)
	}
}

func TestDeleteRecoveryStaleFenceCannotAdvanceOrDelete(t *testing.T) {
	fixture := newDeleteFixture(t)
	boom := errors.New("leave pending archive")
	if _, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
		Verify: func(context.Context) error { return nil }, AfterSQLiteCommit: func() error { return boom },
	}); !errors.Is(err, boom) {
		t.Fatalf("initial crash = %v", err)
	}
	if _, err := fixture.db.Exec(`UPDATE explorations SET fencing_revision = 0 WHERE exploration_id = ?`, deleteExplorationID); err != nil {
		t.Fatal(err)
	}
	if _, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
		Verify: func(context.Context) error { return nil },
	}); !errors.Is(err, ledger.ErrFenced) {
		t.Fatalf("stale recovery retry = %v, want ErrFenced", err)
	}
	if stage := deleteRecoveryStage(t, fixture); stage != "pending_archive" {
		t.Fatalf("stale fence advanced recovery to %q", stage)
	}
	if _, err := fixture.db.Exec(`UPDATE explorations SET fencing_revision = 2 WHERE exploration_id = ?`, deleteExplorationID); err != nil {
		t.Fatal(err)
	}
	if _, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
		Verify: func(ctx context.Context) error {
			_, err := archive.Verify(ctx, archive.VerifyRequest{Root: fixture.root, ExplorationID: deleteExplorationID, Mode: archive.VerifyPartial})
			return err
		},
	}); err != nil {
		t.Fatalf("fenced retry after revision repair: %v", err)
	}
	if stage := deleteRecoveryStage(t, fixture); stage != "pending_browser" {
		t.Fatalf("archive retry stage = %q", stage)
	}
	if _, err := fixture.db.Exec(`UPDATE explorations SET fencing_revision = 0 WHERE exploration_id = ?`, deleteExplorationID); err != nil {
		t.Fatal(err)
	}
	if err := ledger.CompleteDeleteRecovery(context.Background(), fixture.db, &deleteTestLock{}, "rea", "synthetic-rea-listing", func(context.Context) error { return nil }); !errors.Is(err, ledger.ErrFenced) {
		t.Fatalf("stale browser completion = %v, want ErrFenced", err)
	}
	if stage := deleteRecoveryStage(t, fixture); stage != "pending_browser" {
		t.Fatalf("stale fence deleted or advanced browser recovery to %q", stage)
	}
}

func TestDeleteApplyRequiresPartialVerifierBeforeMutation(t *testing.T) {
	fixture := newDeleteFixture(t)
	_, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: &deleteTestLock{}, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
	})
	if err == nil {
		t.Fatal("applied Delete succeeded without an archive partial verifier")
	}
	if got := fixture.count(`SELECT count(*) FROM targets`); got != 2 {
		t.Fatalf("targets after missing-verifier refusal = %d, want unchanged 2", got)
	}
	if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 1 {
		t.Fatalf("finalizations after missing-verifier refusal = %d, want unchanged 1", got)
	}
	for _, key := range []string{"shared", "rea", "domain"} {
		assertDeleteObjectPresent(t, fixture, key, true)
	}
	assertDeleteFinalVerification(t, fixture)
}

func TestDeleteRejectsStaleFenceBeforeMutation(t *testing.T) {
	fixture := newDeleteFixture(t)
	if _, err := fixture.db.Exec(`UPDATE explorations SET fencing_revision = 0 WHERE exploration_id = ?`, deleteExplorationID); err != nil {
		t.Fatal(err)
	}
	lock := &deleteTestLock{}
	_, err := ledger.Delete(context.Background(), ledger.DeleteRequest{
		Root: fixture.root, DB: fixture.db, Lock: lock, Source: "rea", ListingID: "synthetic-rea-listing", Apply: true,
	})
	if !errors.Is(err, ledger.ErrFenced) {
		t.Fatalf("Delete stale fence error = %v, want ErrFenced", err)
	}
	if lock.acquired != 1 || lock.released != 1 {
		t.Fatalf("stale-fence lock acquire/release = %d/%d", lock.acquired, lock.released)
	}
	if got := fixture.count(`SELECT count(*) FROM targets`); got != 2 {
		t.Fatalf("stale-fence targets = %d, want unchanged 2", got)
	}
	if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 1 {
		t.Fatalf("stale-fence finalizations = %d, want unchanged 1", got)
	}
	if got := fixture.count(`SELECT count(*) FROM deletion_recovery`); got != 0 {
		t.Fatalf("stale-fence recovery rows = %d, want unchanged zero", got)
	}
	for _, key := range []string{"shared", "rea", "domain"} {
		assertDeleteObjectPresent(t, fixture, key, true)
	}
}

func newDeleteFixture(t *testing.T) *deleteFixture {
	t.Helper()
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "synthetic-private-archive")
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	root, err := openDeleteTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	db, err := ledger.Open(root)
	if err != nil {
		_ = root.Close()
		t.Fatal(err)
	}
	fixture := &deleteFixture{rootPath: rootPath, root: root, db: db, artifacts: make(map[string]string)}
	t.Cleanup(func() {
		_ = db.Close()
		_ = root.Close()
	})
	fixture.artifacts["shared"] = writeDeleteArtifact(t, rootPath, []byte("shared synthetic detail"), "html")
	fixture.artifacts["rea"] = writeDeleteArtifact(t, rootPath, []byte("REA-only synthetic metadata"), "json")
	fixture.artifacts["domain"] = writeDeleteArtifact(t, rootPath, []byte("Domain-only synthetic metadata"), "json")

	if _, err := db.Exec(`INSERT INTO explorations (
		exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects, navigation_timeout_ms,
		invocation_timeout_ms, media_bytes, max_discovered_entries, exploration_bytes, created_at_unix_ms
	) VALUES (?, '["cdn.invalid"]', 10485760, 5, 120000, 3600000, 26214400, 100, 524288000, 1)`, deleteExplorationID); err != nil {
		t.Fatal(err)
	}
	for _, target := range []struct {
		id, source, listing string
		floorplan           bool
	}{
		{id: "target-rea", source: "rea", listing: "synthetic-rea-listing", floorplan: false},
		{id: "target-domain", source: "domain", listing: "synthetic-domain-listing", floorplan: true},
	} {
		if _, err := db.Exec(`INSERT INTO targets (
			target_id, source, listing_id, requested_url, canonical_url, active,
			expect_photos, expect_floorplan, media_hosts_json
		) VALUES (?, ?, ?, 'https://source.invalid/detail', 'https://source.invalid/canonical', 1, 1, ?, '["cdn.invalid"]')`,
			target.id, target.source, target.listing, target.floorplan); err != nil {
			t.Fatal(err)
		}
	}
	for _, member := range []struct {
		target, run string
		sequence    int
		floorplan   bool
	}{
		{target: "target-rea", run: deleteREARunID, sequence: 1, floorplan: false},
		{target: "target-domain", run: deleteDomainRunID, sequence: 2, floorplan: true},
	} {
		if _, err := db.Exec(`INSERT INTO exploration_targets (
			exploration_id, target_id, smoke_run_id, smoke_sequence, exact_identity, non_empty_body,
			non_empty_metadata, media_discovery, photos_expected, photos_satisfied, floorplan_expected,
			floorplan_satisfied, required_assets_terminal, smoke_passed
		) VALUES (?, ?, NULL, ?, 1, 1, 1, 'complete', 1, 1, ?, ?, 1, 1)`,
			deleteExplorationID, member.target, member.sequence, member.sequence == 2, member.floorplan); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO runs (
			run_id, exploration_id, target_id, owner_id, fencing_token, pid, process_start_unix_ns,
			boot_id, heartbeat_at_unix_ms, expires_at_unix_ms, state, created_at_unix_ms, finished_at_unix_ms
		) VALUES (?, ?, ?, ?, ?, 42, 1, 'synthetic-boot', 1, 1, 'succeeded', ?, 2)`,
			member.run, deleteExplorationID, member.target, "owner-"+member.run, member.sequence, member.sequence); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`UPDATE exploration_targets SET smoke_run_id = ? WHERE exploration_id = ? AND target_id = ?`,
			member.run, deleteExplorationID, member.target); err != nil {
			t.Fatal(err)
		}
	}
	for key, relative := range fixture.artifacts {
		var original, compressed int64
		digest := filepath.Base(relative)
		info, err := os.Stat(filepath.Join(rootPath, filepath.FromSlash(relative)))
		if err != nil {
			t.Fatal(err)
		}
		compressed = info.Size()
		switch key {
		case "shared":
			original = int64(len("shared synthetic detail"))
		case "rea":
			original = int64(len("REA-only synthetic metadata"))
		case "domain":
			original = int64(len("Domain-only synthetic metadata"))
		}
		digest = digest[:64]
		if _, err := db.Exec(`INSERT INTO artifacts (
			sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
		) VALUES (?, 'application/octet-stream', ?, ?, 'zstd', ?)`, digest, original, compressed, relative); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO exploration_artifacts (
			exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
		) VALUES (?, ?, ?, ?)`, deleteExplorationID, digest, original, compressed); err != nil {
			t.Fatal(err)
		}
	}
	sharedDigest := deleteDigest(fixture.artifacts["shared"])
	for _, target := range []struct {
		id, run, source, listing, metadata string
	}{
		{id: "target-rea", run: deleteREARunID, source: "rea", listing: "synthetic-rea-listing", metadata: "rea"},
		{id: "target-domain", run: deleteDomainRunID, source: "domain", listing: "synthetic-domain-listing", metadata: "domain"},
	} {
		observation := "observation-" + target.source
		snapshot := "snapshot-" + target.source
		if _, err := db.Exec(`INSERT INTO fetch_observations (
			observation_id, run_id, target_id, request_correlation_id, requested_url, final_url,
			started_at_unix_ms, finished_at_unix_ms, http_status, outcome, body_kind,
			cdp_base64_encoded, cdp_from_cache, decoded_sha256
		) VALUES (?, ?, ?, 'synthetic-correlation', 'https://source.invalid/detail', 'https://source.invalid/detail',
			1, 2, 200, 'success', 'http_entity', 0, 0, ?)`, observation, target.run, target.id, sharedDigest); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO detail_observation_artifacts (
			detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256
		) VALUES (?, ?, ?, ?)`, observation, target.id, sharedDigest, deleteDigest(fixture.artifacts[target.metadata])); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO listing_snapshots (
			snapshot_id, target_id, source, listing_id, parser_version, detail_observation_id,
			raw_body_artifact_sha256, metadata_artifact_sha256, media_discovery, observed_at_unix_ms
		) VALUES (?, ?, ?, ?, 'synthetic-parser', ?, ?, ?, 'complete', 2)`,
			snapshot, target.id, target.source, target.listing, observation, sharedDigest, deleteDigest(fixture.artifacts[target.metadata])); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO asking_price_observations (
			snapshot_id, observed_at_unix_ms, kind, single
		) VALUES (?, 2, 'fixed', 100)`, snapshot); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO property_relations (
			snapshot_id, source, listing_id, address_key, profile_url, ambiguous, exact, building
		) VALUES (?, ?, ?, 'synthetic-address', '', 0, 1, 0)`, snapshot, target.source, target.listing); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO media_links (
			detail_observation_id, target_id, media_key, kind, ordinal, original_url,
			artifact_sha256, download_outcome
		) VALUES (?, ?, 'synthetic-photo', 'photo', 0, 'https://cdn.invalid/photo.jpg', ?, 'downloaded')`,
			observation, target.id, sharedDigest); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO target_media_state (
			target_id, media_key, artifact_sha256, download_outcome, latest_observation_id, updated_at_unix_ms
		) VALUES (?, 'synthetic-photo', ?, 'downloaded', ?, 2)`, target.id, sharedDigest, observation); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := archive.Finalize(context.Background(), archive.FinalizeRequest{
		Root: root, DB: db, Lock: &deleteTestLock{}, ExplorationID: deleteExplorationID, RunID: deleteDomainRunID,
	}); err != nil {
		t.Fatalf("finalize synthetic second contributor: %v", err)
	}
	return fixture
}

func writeDeleteArtifact(t *testing.T, rootPath string, decoded []byte, extension string) string {
	t.Helper()
	digestBytes := sha256.Sum256(decoded)
	digest := hex.EncodeToString(digestBytes[:])
	relative := "objects/sha256/" + digest[:2] + "/" + digest[2:4] + "/" + digest + "." + extension + ".zst"
	absolute := filepath.Join(rootPath, filepath.FromSlash(relative))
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
	return relative
}

func deleteDigest(relative string) string {
	return filepath.Base(relative)[:64]
}

func (fixture *deleteFixture) count(query string, args ...any) int {
	var count int
	if err := fixture.db.QueryRow(query, args...).Scan(&count); err != nil {
		panic(err)
	}
	return count
}

func assertDeleteObjectPresent(t *testing.T, fixture *deleteFixture, key string, want bool) {
	t.Helper()
	relative := fixture.artifacts[key]
	_, statErr := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(relative)))
	if want && statErr != nil {
		t.Fatalf("artifact %q missing: %v", key, statErr)
	}
	if !want && !os.IsNotExist(statErr) {
		t.Fatalf("artifact %q survives: %v", key, statErr)
	}
	var rows int
	if err := fixture.db.QueryRow(`SELECT count(*) FROM artifacts WHERE sha256 = ?`, deleteDigest(relative)).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if want && rows != 1 || !want && rows != 0 {
		t.Fatalf("artifact %q ledger rows = %d, want presence %v", key, rows, want)
	}
}

func assertDeleteFinalVerification(t *testing.T, fixture *deleteFixture) {
	t.Helper()
	if _, err := archive.Verify(context.Background(), archive.VerifyRequest{
		Root: fixture.root, ExplorationID: deleteExplorationID, RunID: deleteDomainRunID, Mode: archive.VerifyFinal,
	}); err != nil {
		t.Fatalf("final verification: %v", err)
	}
}

func assertDeleteSecureCheckpoint(t *testing.T, fixture *deleteFixture) {
	t.Helper()
	var secureDelete int
	if err := fixture.db.QueryRow(`PRAGMA secure_delete`).Scan(&secureDelete); err != nil {
		t.Fatal(err)
	}
	if secureDelete != 1 {
		t.Fatalf("secure_delete = %d, want ON", secureDelete)
	}
	info, err := os.Stat(filepath.Join(fixture.rootPath, "ledger.sqlite-wal"))
	if err == nil && info.Size() != 0 {
		t.Fatalf("WAL size = %d after takedown, want truncated zero", info.Size())
	}
	if err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	// This test proves SQLite secure-delete and WAL truncation only. It makes no
	// APFS physical-erasure claim.
}

func addDeleteExtraTargetArtifact(t *testing.T, fixture *deleteFixture) {
	t.Helper()
	decoded := []byte("second REA-only private object")
	fixture.artifacts["rea-extra"] = writeDeleteArtifact(t, fixture.rootPath, decoded, "json")
	relative := fixture.artifacts["rea-extra"]
	digest := deleteDigest(relative)
	info, err := os.Stat(filepath.Join(fixture.rootPath, filepath.FromSlash(relative)))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`INSERT INTO artifacts (
		sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
	) VALUES (?, 'application/json', ?, ?, 'zstd', ?)`, digest, len(decoded), info.Size(), relative); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`INSERT INTO exploration_artifacts (
		exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
	) VALUES (?, ?, ?, ?)`, deleteExplorationID, digest, len(decoded), info.Size()); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`INSERT INTO media_links (
		detail_observation_id, target_id, media_key, kind, ordinal, original_url,
		artifact_sha256, download_outcome
	) VALUES ('observation-rea', 'target-rea', 'synthetic-extra', 'photo', 0,
		'https://cdn.invalid/extra.jpg', ?, 'downloaded')`, digest); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`INSERT INTO target_media_state (
		target_id, media_key, artifact_sha256, download_outcome, latest_observation_id, updated_at_unix_ms
	) VALUES ('target-rea', 'synthetic-extra', ?, 'downloaded', 'observation-rea', 2)`, digest); err != nil {
		t.Fatal(err)
	}
}

func deleteTargetObjectFilesPresent(fixture *deleteFixture, keys ...string) int {
	present := 0
	for _, key := range keys {
		if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(fixture.artifacts[key]))); err == nil {
			present++
		}
	}
	return present
}

func newUnfinalizedDeleteFixture(t *testing.T) *deleteFixture {
	t.Helper()
	fixture := newDeleteFixture(t)
	if _, err := fixture.db.Exec(`DELETE FROM run_finalizations`); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`UPDATE explorations SET completion_revision = 0`); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`UPDATE runs SET completion_revision = 0`); err != nil {
		t.Fatal(err)
	}
	for _, relative := range []string{"manifests/" + deleteDomainRunID + ".protojson.zst", "runs/" + deleteDomainRunID + ".done"} {
		if err := os.Remove(filepath.Join(fixture.rootPath, filepath.FromSlash(relative))); err != nil {
			t.Fatal(err)
		}
	}
	return fixture
}

func deleteRecoveryStage(t *testing.T, fixture *deleteFixture) string {
	t.Helper()
	var stage string
	if err := fixture.db.QueryRow(`SELECT stage FROM deletion_recovery WHERE source = 'rea' AND listing_id = 'synthetic-rea-listing'`).Scan(&stage); err != nil {
		t.Fatal(err)
	}
	return stage
}

func readDeleteMarker(t *testing.T, fixture *deleteFixture, relative string) []byte {
	t.Helper()
	contents, err := os.ReadFile(filepath.Join(fixture.rootPath, filepath.FromSlash(relative)))
	if err != nil {
		t.Fatal(err)
	}
	return contents
}
