package archive

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

func TestResumeAfterEveryDurableCommitPoint(t *testing.T) {
	for _, test := range []struct {
		name             string
		point            CommitPoint
		wantFirstMedia   int
		wantFinalDetails int
		wantFinalRuns    int
		wantObservations int
	}{
		{name: "raw CAS durable", point: CommitRaw, wantFirstMedia: 0, wantFinalDetails: 2, wantFinalRuns: 2, wantObservations: 1},
		{name: "metadata CAS durable", point: CommitMetadata, wantFirstMedia: 0, wantFinalDetails: 2, wantFinalRuns: 2, wantObservations: 1},
		{name: "atomic observation graph", point: CommitExtraction, wantFirstMedia: 0, wantFinalDetails: 2, wantFinalRuns: 2, wantObservations: 2},
		{name: "downloaded media", point: CommitMedia, wantFirstMedia: 1, wantFinalDetails: 2, wantFinalRuns: 2, wantObservations: 2},
		{name: "fenced smoke evidence", point: CommitEvidence, wantFirstMedia: 1, wantFinalDetails: 1, wantFinalRuns: 1, wantObservations: 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newArchiveFixture(t)
			injected := false
			fixture.runner.AfterCommit = func(point CommitPoint) error {
				if point == test.point && !injected {
					injected = true
					return errSyntheticCrash
				}
				return nil
			}
			if _, err := fixture.run(testREATargetID, "run-rea-1"); !errors.Is(err, errSyntheticCrash) {
				t.Fatalf("first run error = %v, want injected crash after %s", err, test.point)
			}
			if !injected || fixture.media.requestCount() != test.wantFirstMedia {
				t.Fatalf("injected=%v first media=%d, want %d", injected, fixture.media.requestCount(), test.wantFirstMedia)
			}
			firstObservations := fixture.count(`SELECT count(*) FROM fetch_observations`)
			fixture.runner.AfterCommit = nil
			fixture.expireLease()
			outcome, err := fixture.run(testREATargetID, "run-rea-2")
			if err != nil || outcome.ExitCode != 0 {
				t.Fatalf("resume after %s = outcome %+v err %v", test.point, outcome, err)
			}
			if got := len(fixture.detail.Requests()); got != test.wantFinalDetails {
				t.Fatalf("detail requests after %s = %d, want %d", test.point, got, test.wantFinalDetails)
			}
			if got := fixture.media.requestCount(); got != 1 {
				t.Fatalf("media requests after %s = %d, want one total (completed assets are not refetched)", test.point, got)
			}
			if got := fixture.count(`SELECT count(*) FROM runs`); got != test.wantFinalRuns {
				t.Fatalf("runs after %s = %d, want %d", test.point, got, test.wantFinalRuns)
			}
			if got := fixture.count(`SELECT count(*) FROM fetch_observations`); got != test.wantObservations || got < firstObservations {
				t.Fatalf("observations after %s = %d (before %d), want immutable count %d", test.point, got, firstObservations, test.wantObservations)
			}
			if test.point == CommitMedia {
				if got := fixture.count(`SELECT count(*) FROM media_links ml
					JOIN fetch_observations fo ON fo.observation_id = ml.detail_observation_id
					WHERE fo.run_id = 'run-rea-2' AND ml.target_id = ? AND ml.download_outcome = 'reused'`, testREATargetID); got != 2 {
					t.Fatalf("new observation reused-artifact links = %d, want both duplicate photo links", got)
				}
			}
			if !fixture.smoke(t, testREATargetID).passed {
				t.Fatal("resumed target did not retain passing evidence")
			}
		})
	}
}

func TestRunnerRawMetadataCASPrecedeOneAtomicGraphTransaction(t *testing.T) {
	for _, test := range []struct {
		name               string
		point              CommitPoint
		wantObjectsAtCrash int
		wantGraphAtCrash   bool
	}{
		{name: "raw durable before metadata", point: CommitRaw, wantObjectsAtCrash: 1},
		{name: "raw and metadata durable before graph", point: CommitMetadata, wantObjectsAtCrash: 2},
		{name: "complete graph committed atomically", point: CommitExtraction, wantObjectsAtCrash: 2, wantGraphAtCrash: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newArchiveFixture(t)
			fixture.runner.AfterCommit = func(point CommitPoint) error {
				if point == test.point {
					return errSyntheticCrash
				}
				return nil
			}
			if _, err := fixture.run(testREATargetID, "run-rea-atomic-1"); !errors.Is(err, errSyntheticCrash) {
				t.Fatalf("first run = %v, want crash at %s", err, test.point)
			}
			if got := countCASObjects(t, fixture.rootPath); got != test.wantObjectsAtCrash {
				t.Fatalf("durable CAS objects at %s = %d, want %d", test.point, got, test.wantObjectsAtCrash)
			}
			artifacts := fixture.count(`SELECT count(*) FROM artifacts`)
			observations := fixture.count(`SELECT count(*) FROM fetch_observations`)
			snapshots := fixture.count(`SELECT count(*) FROM listing_snapshots`)
			prices := fixture.count(`SELECT count(*) FROM asking_price_observations`)
			relations := fixture.count(`SELECT count(*) FROM property_relations`)
			if test.wantGraphAtCrash {
				if artifacts != 2 || observations != 1 || snapshots != 1 || prices != 1 || relations != 1 {
					t.Fatalf("complete graph visibility = artifacts=%d observations=%d snapshots=%d prices=%d relations=%d", artifacts, observations, snapshots, prices, relations)
				}
			} else if artifacts != 0 || observations != 0 || snapshots != 0 || prices != 0 || relations != 0 {
				t.Fatalf("partial graph visible at %s = artifacts=%d observations=%d snapshots=%d prices=%d relations=%d", test.point, artifacts, observations, snapshots, prices, relations)
			}
			fixture.runner.AfterCommit = nil
			fixture.expireLease()
			outcome, err := fixture.run(testREATargetID, "run-rea-atomic-2")
			if err != nil || outcome.ExitCode != 0 {
				t.Fatalf("resume at %s = %+v, %v", test.point, outcome, err)
			}
			if got := len(fixture.detail.Requests()); got != 2 {
				t.Fatalf("detail requests at %s = %d, want one resume", test.point, got)
			}
			if got := countCASObjects(t, fixture.rootPath); got != 3 {
				t.Fatalf("objects after resume at %s = %d, want deduplicated raw+metadata+one photo", test.point, got)
			}
			wantObservations := 1
			if test.wantGraphAtCrash {
				wantObservations = 2
			}
			if got := fixture.count(`SELECT count(*) FROM fetch_observations`); got != wantObservations {
				t.Fatalf("observations after resume at %s = %d, want %d", test.point, got, wantObservations)
			}
		})
	}
}

func countCASObjects(t *testing.T, root string) int {
	t.Helper()
	count := 0
	if err := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".zst") {
			count++
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return count
}

func TestResumeTerminalAssetNotFoundAndPolicySkipDoNotRetry(t *testing.T) {
	fixture := newArchiveFixture(t)
	photoURL := "https://rea-media.invalid/front.jpg"
	fixture.media.queue(photoURL, mediaResponse{
		result: fetch.MediaResult{Status: 404, MIME: "image/jpeg"},
		err:    fetch.NewPublicErrorForOperation(fetch.ClassHTTPStatus, fetch.OperationMedia),
	})
	injected := false
	fixture.runner.AfterCommit = func(point CommitPoint) error {
		if point == CommitMedia && !injected {
			injected = true
			return errSyntheticCrash
		}
		return nil
	}
	if _, err := fixture.run(testREATargetID, "run-rea-notfound"); !errors.Is(err, errSyntheticCrash) {
		t.Fatalf("first run = %v, want crash after terminal asset state", err)
	}
	if got := fixture.count(`SELECT count(*) FROM media_links WHERE download_outcome = 'asset_not_found'`); got != 2 {
		t.Fatalf("terminal not-found relationships = %d, want both duplicate links", got)
	}
	fixture.runner.AfterCommit = nil
	fixture.expireLease()
	outcome, err := fixture.run(testREATargetID, "run-rea-terminal-resume")
	if err != nil || outcome.ExitCode != 0 {
		t.Fatalf("terminal resume = %+v, %v", outcome, err)
	}
	if got := fixture.media.requestCount(); got != 1 {
		t.Fatalf("terminal media requests = %d, want no retry", got)
	}
	if got := outcome.Target.GetOutcomeCounts()["asset_not_found"]; got != 1 {
		t.Fatalf("sanitized asset_not_found count = %d, want one unique asset", got)
	}
	if got := outcome.Target.GetOutcomeCounts()["policy_skip"]; got != 1 {
		t.Fatalf("sanitized policy_skip count = %d, want one", got)
	}
}

func TestResumeRetriesBlockedAndTimedOutMedia(t *testing.T) {
	for _, class := range []fetch.Class{fetch.ClassBlocked, fetch.ClassTimeout} {
		t.Run(string(class), func(t *testing.T) {
			fixture := newArchiveFixture(t)
			photoURL := "https://rea-media.invalid/front.jpg"
			fixture.media.queue(photoURL, mediaResponse{
				result: fetch.MediaResult{Status: 503, MIME: "image/jpeg"},
				err:    fetch.NewPublicErrorForOperation(class, fetch.OperationMedia),
			})
			outcome, err := fixture.run(testREATargetID, "run-rea-retryable")
			if err == nil || outcome.ExitCode == 0 || outcome.Class != class || !outcome.Retryable {
				t.Fatalf("retryable media failure = outcome %+v err %v", outcome, err)
			}
			if got := fixture.count(`SELECT count(*) FROM media_links WHERE download_outcome = ?`, string(class)); got != 2 {
				t.Fatalf("immutable %s relationships = %d, want two", class, got)
			}
			fixture.expireLease()
			outcome, err = fixture.run(testREATargetID, "run-rea-after-retryable")
			if err != nil || outcome.ExitCode != 0 {
				t.Fatalf("retry after %s = %+v, %v", class, outcome, err)
			}
			if got := fixture.media.requestCount(); got != 2 {
				t.Fatalf("media requests = %d, want exactly one retry", got)
			}
			if got := fixture.count(`SELECT count(*) FROM fetch_observations`); got != 2 {
				t.Fatalf("observations = %d, want two immutable attempts", got)
			}
		})
	}
}

func TestResumeRetriesBlockedAndTimedOutDetail(t *testing.T) {
	for _, class := range []fetch.Class{fetch.ClassBlocked, fetch.ClassTimeout} {
		t.Run(string(class), func(t *testing.T) {
			fixture := newArchiveFixture(t)
			fixture.detail.Err = fetch.NewPublicError(class)
			outcome, err := fixture.run(testREATargetID, "run-rea-detail-error")
			if err == nil || outcome.ExitCode == 0 || outcome.Class != class || !outcome.Retryable {
				t.Fatalf("detail %s = outcome %+v err %v", class, outcome, err)
			}
			if got := fixture.count(`SELECT count(*) FROM fetch_observations WHERE outcome = ?`, string(class)); got != 1 {
				t.Fatalf("detail observations = %d, want one %s record", got, class)
			}
			fixture.detail.Err = nil
			fixture.expireLease()
			outcome, err = fixture.run(testREATargetID, "run-rea-detail-success")
			if err != nil || outcome.ExitCode != 0 || len(fixture.detail.Requests()) != 2 {
				t.Fatalf("detail retry = outcome %+v err %v requests %d", outcome, err, len(fixture.detail.Requests()))
			}
		})
	}
}

func TestRunnerStaleOwnerCannotContinueAfterFence(t *testing.T) {
	fixture := newArchiveFixture(t)
	fenced := false
	fixture.runner.AfterCommit = func(point CommitPoint) error {
		if point != CommitExtraction || fenced {
			return nil
		}
		fenced = true
		fixture.expireLease()
		_, err := fixture.lease.Acquire(context.Background(), testExplorationID, testDomainTargetID, "run-domain-new-owner")
		return err
	}
	outcome, err := fixture.run(testREATargetID, "run-rea-stale")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassFenced {
		t.Fatalf("stale run = outcome %+v err %v", outcome, err)
	}
	if !fenced || fixture.runState(t, "run-rea-stale") != "interrupted" {
		t.Fatalf("fenced=%v old state=%q", fenced, fixture.runState(t, "run-rea-stale"))
	}
	if got := fixture.media.requestCount(); got != 0 {
		t.Fatalf("stale owner performed %d media downloads", got)
	}
	if got := fixture.count(`SELECT count(*) FROM media_links WHERE target_id = ?`, testREATargetID); got != 0 {
		t.Fatalf("stale owner committed %d media links", got)
	}
	if fixture.smoke(t, testREATargetID).passed {
		t.Fatal("stale owner committed smoke evidence")
	}
	var owner ledger.Owner
	if err := fixture.db.QueryRow(`SELECT owner_id, fencing_token, pid, process_start_unix_ns, boot_id FROM runs WHERE run_id = 'run-rea-stale'`).
		Scan(&owner.ID, &owner.FencingToken, &owner.PID, &owner.ProcessStart, &owner.BootID); err != nil {
		t.Fatal(err)
	}
	if err := ledger.Fail(context.Background(), fixture.db, "run-rea-stale", owner, fixture.now.UnixMilli()); !errors.Is(err, ledger.ErrFenced) {
		t.Fatalf("direct stale finalization error = %v, want ErrFenced", err)
	}
}

func TestResumeValidatesKnownArtifactWithoutNetwork(t *testing.T) {
	fixture := newArchiveFixture(t)
	fixture.runner.AfterCommit = func(point CommitPoint) error {
		if point == CommitMedia {
			return errSyntheticCrash
		}
		return nil
	}
	if _, err := fixture.run(testREATargetID, "run-rea-cas"); !errors.Is(err, errSyntheticCrash) {
		t.Fatalf("first run = %v", err)
	}
	var relative string
	if err := fixture.db.QueryRow(`SELECT relative_path FROM artifacts WHERE media_type = 'image/jpeg'`).Scan(&relative); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(fixture.rootPath, relative), []byte("synthetic corruption"), 0o600); err != nil {
		t.Fatal(err)
	}
	fixture.runner.AfterCommit = nil
	fixture.expireLease()
	outcome, err := fixture.run(testREATargetID, "run-rea-corrupt")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassCASCorrupt {
		t.Fatalf("corrupt known artifact = outcome %+v err %v", outcome, err)
	}
	if got := fixture.media.requestCount(); got != 1 {
		t.Fatalf("corrupt known artifact caused network retry: requests=%d", got)
	}
	if fixture.smoke(t, testREATargetID).passed {
		t.Fatal("corrupt artifact produced smoke evidence")
	}
}

func TestRunnerIndependentStoreErrorsCannotBecomeAssetNotFound(t *testing.T) {
	for _, test := range []struct {
		name     string
		trigger  string
		response mediaResponse
	}{
		{
			name: "404 with independent reservation failure",
			trigger: `CREATE TRIGGER fail_media_reservation BEFORE INSERT ON byte_reservations
				BEGIN SELECT RAISE(ABORT, 'independent reservation failure'); END`,
			response: mediaResponse{
				result: fetch.MediaResult{Status: 404, MIME: "image/jpeg"},
				err:    fetch.NewPublicErrorForOperation(fetch.ClassHTTPStatus, fetch.OperationMedia),
			},
		},
		{
			name: "404 with independent artifact SQLite failure",
			trigger: `CREATE TRIGGER fail_media_artifact BEFORE INSERT ON artifacts
				WHEN NEW.media_type = 'image/jpeg' BEGIN SELECT RAISE(ABORT, 'independent artifact failure'); END`,
			response: mediaResponse{
				body: []byte("synthetic error entity"), unboundedStream: true,
				result: fetch.MediaResult{Status: 404, MIME: "image/jpeg", ContentEncoding: "identity"},
			},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newArchiveFixture(t)
			triggerName := "fail_media_reservation"
			if strings.Contains(test.trigger, "fail_media_artifact") {
				triggerName = "fail_media_artifact"
			}
			fixture.runner.AfterCommit = func(point CommitPoint) error {
				if point != CommitExtraction {
					return nil
				}
				_, err := fixture.db.Exec(test.trigger)
				return err
			}
			photoURL := "https://rea-media.invalid/front.jpg"
			fixture.media.queue(photoURL, test.response)
			outcome, err := fixture.run(testREATargetID, "run-rea-independent-store")
			if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassSQLiteFailure {
				t.Fatalf("independent store failure = outcome %+v err %v, want nonzero SQLite failure", outcome, err)
			}
			if got := fixture.count(`SELECT count(*) FROM media_links WHERE download_outcome = 'asset_not_found'`); got != 0 {
				t.Fatalf("independent store error created %d terminal not-found links", got)
			}
			if got := fixture.count(`SELECT count(*) FROM target_media_state WHERE download_outcome = 'asset_not_found'`); got != 0 {
				t.Fatalf("independent store error created %d terminal not-found states", got)
			}
			if fixture.smoke(t, testREATargetID).passed || fixture.runState(t, "run-rea-independent-store") != "failed" {
				t.Fatal("independent store error became success or did not finalize an ordinary failed attempt")
			}
			if _, err := fixture.db.Exec(`DROP TRIGGER ` + triggerName); err != nil {
				t.Fatal(err)
			}
			fixture.runner.AfterCommit = nil
			fixture.expireLease()
			outcome, err = fixture.run(testREATargetID, "run-rea-independent-store-retry")
			if err != nil || outcome.ExitCode != 0 {
				t.Fatalf("retry after clearing independent failure = %+v, %v", outcome, err)
			}
			if got := fixture.media.requestCount(); got != 2 {
				t.Fatalf("media requests = %d, want one clean retry", got)
			}
		})
	}
}

func TestRunnerReservationCleanupFailureRecoversWithoutAllowanceLeak(t *testing.T) {
	fixture := newArchiveFixture(t)
	fixture.runner.AfterCommit = func(point CommitPoint) error {
		if point != CommitExtraction {
			return nil
		}
		_, err := fixture.db.Exec(`CREATE TRIGGER fail_reservation_cleanup BEFORE DELETE ON byte_reservations
			BEGIN SELECT RAISE(ABORT, 'injected reservation cleanup failure'); END`)
		return err
	}
	photoURL := "https://rea-media.invalid/front.jpg"
	fixture.media.queue(photoURL, mediaResponse{
		result: fetch.MediaResult{Status: 404, MIME: "image/jpeg"},
		err:    fetch.NewPublicErrorForOperation(fetch.ClassHTTPStatus, fetch.OperationMedia),
	})
	outcome, err := fixture.run(testREATargetID, "run-rea-cleanup-failure")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassSQLiteFailure || !outcome.Retryable {
		t.Fatalf("cleanup failure = outcome %+v err %v, want retryable storage failure", outcome, err)
	}
	if got := fixture.runState(t, "run-rea-cleanup-failure"); got != "running" {
		t.Fatalf("cleanup-failed run state = %q, want running for lease recovery", got)
	}
	if got := fixture.count(`SELECT count(*) FROM byte_reservations WHERE run_id = 'run-rea-cleanup-failure'`); got != 1 {
		t.Fatalf("cleanup-failed reservations = %d, want exact old reservation retained", got)
	}
	if got := fixture.count(`SELECT count(*) FROM media_links WHERE download_outcome = 'asset_not_found'`); got != 0 {
		t.Fatalf("cleanup failure created %d false not-found links", got)
	}
	var committedBefore int64
	if err := fixture.db.QueryRow(`SELECT COALESCE(sum(original_size_bytes), 0) FROM exploration_artifacts WHERE exploration_id = ?`, testExplorationID).Scan(&committedBefore); err != nil {
		t.Fatal(err)
	}

	// A live cleanup-failed owner still protects its reservation from takeover.
	if _, err := fixture.lease.Acquire(context.Background(), testExplorationID, testDomainTargetID, "run-domain-live-blocked"); !errors.Is(err, ledger.ErrLeaseHeld) {
		t.Fatalf("live cleanup-failed owner acquisition = %v, want ErrLeaseHeld", err)
	}
	if _, err := fixture.db.Exec(`DROP TRIGGER fail_reservation_cleanup`); err != nil {
		t.Fatal(err)
	}
	fixture.runner.AfterCommit = nil
	fixture.expireLease()
	outcome, err = fixture.run(testREATargetID, "run-rea-cleanup-recovered")
	if err != nil || outcome.ExitCode != 0 {
		t.Fatalf("recovered cleanup-failed run = %+v, %v", outcome, err)
	}
	if got := fixture.runState(t, "run-rea-cleanup-failure"); got != "interrupted" {
		t.Fatalf("recovered old run state = %q, want interrupted", got)
	}
	if got := fixture.count(`SELECT count(*) FROM byte_reservations`); got != 0 {
		t.Fatalf("reservations after recovery = %d, want exact old reservation released and none leaked", got)
	}
	var committedAfter int64
	if err := fixture.db.QueryRow(`SELECT COALESCE(sum(original_size_bytes), 0) FROM exploration_artifacts WHERE exploration_id = ?`, testExplorationID).Scan(&committedAfter); err != nil {
		t.Fatal(err)
	}
	mediaCharge := int64(len([]byte("synthetic-jpeg-entity")))
	if committedAfter-committedBefore != mediaCharge {
		t.Fatalf("recovery media charge = %d, want exactly %d without double charge", committedAfter-committedBefore, mediaCharge)
	}
}

func TestRunnerUnknownLengthStreamedOversizeIsTerminalAndDoesNotRefetch(t *testing.T) {
	fixture := newArchiveFixture(t)
	if _, err := fixture.db.Exec(`UPDATE explorations SET media_bytes = 32 WHERE exploration_id = ?`, testExplorationID); err != nil {
		t.Fatal(err)
	}
	photoURL := "https://rea-media.invalid/front.jpg"
	fixture.media.queue(photoURL, mediaResponse{
		body: bytes.Repeat([]byte{0x5a}, 33), unboundedStream: true,
		result: fetch.MediaResult{Status: 200, MIME: "image/jpeg", ContentEncoding: "identity"},
	})
	outcome, err := fixture.run(testREATargetID, "run-rea-stream-oversize")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassOversize {
		t.Fatalf("streamed oversize = outcome %+v err %v, want classified oversize", outcome, err)
	}
	if got := fixture.count(`SELECT count(*) FROM media_links WHERE download_outcome = 'oversize'`); got != 2 {
		t.Fatalf("oversize relationships = %d, want both duplicate links", got)
	}
	if got := fixture.count(`SELECT count(*) FROM target_media_state WHERE target_id = ? AND download_outcome = 'oversize'`, testREATargetID); got != 1 {
		t.Fatalf("oversize target state = %d, want one stable asset", got)
	}
	if got := fixture.count(`SELECT count(*) FROM artifacts WHERE media_type = 'image/jpeg'`); got != 0 {
		t.Fatalf("oversize artifacts = %d, want no committed media artifact", got)
	}
	fixture.expireLease()
	outcome, err = fixture.run(testREATargetID, "run-rea-stream-oversize-resume")
	if err == nil || outcome.ExitCode == 0 {
		t.Fatalf("terminal oversize resume = %+v, %v", outcome, err)
	}
	if got := fixture.media.requestCount(); got != 1 {
		t.Fatalf("terminal oversize refetched: media requests=%d", got)
	}
}

func TestRunnerExplorationCapRemainsDistinctFromPerFileOversize(t *testing.T) {
	fixture := newArchiveFixture(t)
	fixture.runner.AfterCommit = func(point CommitPoint) error {
		if point != CommitExtraction {
			return nil
		}
		_, err := fixture.db.Exec(`UPDATE explorations SET exploration_bytes = (
			SELECT COALESCE(sum(original_size_bytes), 0) FROM exploration_artifacts WHERE exploration_id = ?
		) WHERE exploration_id = ?`, testExplorationID, testExplorationID)
		return err
	}
	outcome, err := fixture.run(testREATargetID, "run-rea-exploration-cap")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassCapExceeded {
		t.Fatalf("exploration cap = outcome %+v err %v, want cap_exceeded", outcome, err)
	}
	if got := fixture.count(`SELECT count(*) FROM media_links WHERE download_outcome = 'oversize'`); got != 0 {
		t.Fatalf("exploration cap was mislabeled as per-file oversize in %d links", got)
	}
}

func TestCompletedObservationGraphRemainsImmutableAcrossRepeatedResume(t *testing.T) {
	fixture := newArchiveFixture(t)
	if outcome, err := fixture.run(testREATargetID, "run-rea-once"); err != nil || outcome.ExitCode != 0 {
		t.Fatalf("first run = %+v, %v", outcome, err)
	}
	before := map[string]int{
		"observations": fixture.count(`SELECT count(*) FROM fetch_observations`),
		"snapshots":    fixture.count(`SELECT count(*) FROM listing_snapshots`),
		"links":        fixture.count(`SELECT count(*) FROM media_links`),
		"runs":         fixture.count(`SELECT count(*) FROM runs`),
	}
	for index := 0; index < 3; index++ {
		outcome, err := fixture.run(testREATargetID, "run-rea-repeat-"+string(rune('a'+index)))
		if err != nil || outcome.ExitCode != 0 || outcome.Target.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_SUCCESS {
			t.Fatalf("repeat %d = %+v, %v", index, outcome, err)
		}
	}
	for name, query := range map[string]string{
		"observations": `SELECT count(*) FROM fetch_observations`,
		"snapshots":    `SELECT count(*) FROM listing_snapshots`,
		"links":        `SELECT count(*) FROM media_links`,
		"runs":         `SELECT count(*) FROM runs`,
	} {
		if got := fixture.count(query); got != before[name] {
			t.Fatalf("%s changed after completed resumes: before=%d after=%d", name, before[name], got)
		}
	}
}
