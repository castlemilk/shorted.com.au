package archive

import (
	"context"
	"errors"
	"os"
	"path/filepath"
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
		{name: "raw observation and artifact", point: CommitRaw, wantFirstMedia: 0, wantFinalDetails: 2, wantFinalRuns: 2, wantObservations: 2},
		{name: "metadata snapshot price relations", point: CommitExtraction, wantFirstMedia: 0, wantFinalDetails: 2, wantFinalRuns: 2, wantObservations: 2},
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
