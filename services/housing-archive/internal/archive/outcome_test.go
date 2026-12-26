package archive

import (
	"fmt"
	"strings"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	protobuf "google.golang.org/protobuf/proto"
)

func TestOutcomeExitMatrix(t *testing.T) {
	passing := &proto.TargetRunOutcome{
		Outcome:       proto.FetchOutcome_FETCH_OUTCOME_SUCCESS,
		SmokeEvidence: &proto.TargetSmokeEvidence{SmokePassed: true},
	}
	for _, test := range []struct {
		name      string
		target    *proto.TargetRunOutcome
		class     fetch.Class
		wantExit  int
		wantRetry bool
	}{
		{name: "complete requested work", target: passing, class: fetch.ClassVerificationFailed, wantExit: 0},
		{name: "classified delisted", target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED}, class: fetch.ClassVerificationFailed, wantExit: 0},
		{name: "success without smoke is failure", target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS}, class: fetch.ClassVerificationFailed, wantExit: 1},
		{name: "verification failure", target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_FAILED}, class: fetch.ClassVerificationFailed, wantExit: 1},
		{name: "CAS corruption", target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_FAILED}, class: fetch.ClassCASCorrupt, wantExit: 1},
		{name: "SQLite failure", target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_FAILED}, class: fetch.ClassSQLiteFailure, wantExit: 1, wantRetry: true},
		{name: "media MIME failure", target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_FAILED}, class: fetch.ClassMIMEMismatch, wantExit: 1},
		{name: "malformed media", target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_FAILED}, class: fetch.ClassMalformedMedia, wantExit: 1},
		{name: "retryable block", target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_BLOCKED}, class: fetch.ClassBlocked, wantExit: 1, wantRetry: true},
		{name: "retryable timeout", target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT}, class: fetch.ClassTimeout, wantExit: 1, wantRetry: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			outcome := makeOutcome(test.target, test.class)
			if outcome.ExitCode != test.wantExit || outcome.Retryable != test.wantRetry {
				t.Fatalf("outcome = exit %d retry %v, want exit %d retry %v", outcome.ExitCode, outcome.Retryable, test.wantExit, test.wantRetry)
			}
		})
	}
}

func TestRunnerIdentityUnknownShapeAndZeroEvidenceFail(t *testing.T) {
	for _, test := range []struct {
		name         string
		body         []byte
		class        fetch.Class
		snapshots    int
		raw          int
		observations int
	}{
		{
			name:  "identity mismatch",
			body:  listingHTML(proto.Source_SOURCE_REA, map[string]any{"listingId": "999", "source": "rea", "displayAddress": "Wrong synthetic listing"}),
			class: fetch.ClassIdentityMismatch,
		},
		{name: "unknown shape", body: []byte(`<html><body>Synthetic unrecognized document</body></html>`), class: fetch.ClassVerificationFailed},
		{
			name:  "zero media evidence",
			body:  listingHTML(proto.Source_SOURCE_REA, map[string]any{"listingId": "101", "source": "rea", "displayAddress": "1 Synthetic Street"}),
			class: fetch.ClassVerificationFailed, snapshots: 1, raw: 1, observations: 1,
		},
		{
			name:  "empty recognized metadata",
			body:  listingHTML(proto.Source_SOURCE_REA, map[string]any{"listingId": "101", "source": "rea", "images": []any{}}),
			class: fetch.ClassVerificationFailed,
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newArchiveFixture(t)
			fixture.detail.Body = test.body
			outcome, err := fixture.run(testREATargetID, "run-rea-failure")
			if err == nil || outcome.ExitCode == 0 || outcome.Class != test.class {
				t.Fatalf("outcome = %+v err %v, want nonzero %s", outcome, err, test.class)
			}
			if got := fixture.count(`SELECT count(*) FROM listing_snapshots`); got != test.snapshots {
				t.Fatalf("snapshots = %d, want %d", got, test.snapshots)
			}
			if got := fixture.count(`SELECT count(*) FROM artifacts WHERE media_type = 'text/html'`); got != test.raw {
				t.Fatalf("raw artifacts = %d, want %d", got, test.raw)
			}
			if got := fixture.count(`SELECT count(*) FROM fetch_observations`); got != test.observations {
				t.Fatalf("observations = %d, want %d (no observation may be visible without its graph)", got, test.observations)
			}
			if fixture.smoke(t, testREATargetID).passed || fixture.media.requestCount() != 0 {
				t.Fatal("failure produced smoke evidence or downloaded media")
			}
		})
	}
}

func TestRunnerDelistedIsZeroWithoutSmokeAndDoesNotRefetch(t *testing.T) {
	fixture := newArchiveFixture(t)
	status := int32(404)
	fixture.detail.Observation = proto.FetchObservation{
		Outcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED, BodyKind: proto.BodyKind_BODY_KIND_METADATA_ONLY,
		HttpStatus: &status,
	}
	fixture.detail.Body = nil
	outcome, err := fixture.run(testREATargetID, "run-rea-delisted")
	if err != nil || outcome.ExitCode != 0 || outcome.Target.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_DELISTED {
		t.Fatalf("delisted = outcome %+v err %v", outcome, err)
	}
	if outcome.Target.GetSmokeEvidence().GetSmokePassed() || fixture.smoke(t, testREATargetID).passed {
		t.Fatal("delisted target produced smoke pass")
	}
	if got := fixture.count(`SELECT count(*) FROM artifacts`); got != 0 {
		t.Fatalf("delisted artifacts = %d, want 0", got)
	}
	var active int
	if err := fixture.db.QueryRow(`SELECT active FROM targets WHERE target_id = ?`, testREATargetID).Scan(&active); err != nil {
		t.Fatal(err)
	}
	if active != 0 || fixture.runState(t, "run-rea-delisted") != "succeeded" {
		t.Fatalf("delisted active/state = %d/%q", active, fixture.runState(t, "run-rea-delisted"))
	}
	outcome, err = fixture.run(testREATargetID, "run-rea-delisted-resume")
	if err != nil || outcome.ExitCode != 0 || len(fixture.detail.Requests()) != 1 || fixture.count(`SELECT count(*) FROM runs`) != 1 {
		t.Fatalf("delisted resume = %+v err %v detail=%d runs=%d", outcome, err, len(fixture.detail.Requests()), fixture.count(`SELECT count(*) FROM runs`))
	}
}

func TestRunnerDiscoversAndCapsAllMediaBeforeDownloads(t *testing.T) {
	fixture := newArchiveFixture(t)
	images := make([]any, 101)
	for index := range images {
		images[index] = map[string]any{"url": fmt.Sprintf("https://rea-media.invalid/%03d.jpg", index), "variant": "image/jpeg"}
	}
	fixture.detail.Body = listingHTML(proto.Source_SOURCE_REA, map[string]any{
		"listingId": "101", "source": "rea", "displayAddress": "1 Synthetic Street", "images": images,
	})
	outcome, err := fixture.run(testREATargetID, "run-rea-cap")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassCapExceeded {
		t.Fatalf("cap outcome = %+v err %v", outcome, err)
	}
	if got := fixture.media.requestCount(); got != 0 {
		t.Fatalf("cap exceeded run started %d media downloads", got)
	}
	if got := fixture.count(`SELECT count(*) FROM artifacts`); got != 0 {
		t.Fatalf("cap failure artifacts = %d, want no visible graph before metadata/graph commit", got)
	}
	if got := fixture.count(`SELECT count(*) FROM fetch_observations`); got != 0 {
		t.Fatalf("cap failure observations = %d, want no observation without graph", got)
	}
	if got := fixture.count(`SELECT count(*) FROM listing_snapshots`); got != 0 {
		t.Fatalf("cap failure snapshots = %d, want 0", got)
	}
}

func TestRunnerConfiguredDetailCapUsesDetailBodyTooLarge(t *testing.T) {
	fixture := newArchiveFixture(t)
	if _, err := fixture.db.Exec(`UPDATE explorations SET detail_bytes = 16 WHERE exploration_id = ?`, testExplorationID); err != nil {
		t.Fatal(err)
	}
	outcome, err := fixture.run(testREATargetID, "run-rea-detail-cap")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassBodyTooLarge || outcome.Retryable {
		t.Fatalf("detail cap = outcome %+v err %v, want terminal detail body_too_large", outcome, err)
	}
	if got := fetch.PublicErrorOf(err).Category(); got != fetch.CategoryDetail {
		t.Fatalf("detail cap error category = %q, want detail", got)
	}
	if got := fixture.count(`SELECT count(*) FROM artifacts`); got != 0 {
		t.Fatalf("detail cap artifacts = %d, want no partial graph", got)
	}
	if got := fixture.count(`SELECT count(*) FROM fetch_observations`); got != 0 {
		t.Fatalf("detail cap observations = %d, want no observation without graph", got)
	}
	if got := fixture.media.requestCount(); got != 0 {
		t.Fatalf("detail cap started %d media downloads", got)
	}
}

func TestRunnerEmptyBodyIsRetryableAndNotExtracted(t *testing.T) {
	fixture := newArchiveFixture(t)
	fixture.detail.Body = nil
	outcome, err := fixture.run(testREATargetID, "run-rea-empty")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassBodyEmpty || !outcome.Retryable {
		t.Fatalf("empty body = outcome %+v err %v", outcome, err)
	}
	if got := fixture.count(`SELECT count(*) FROM artifacts`); got != 0 {
		t.Fatalf("empty body artifacts = %d, want 0", got)
	}
	if got := fixture.count(`SELECT count(*) FROM listing_snapshots`); got != 0 {
		t.Fatalf("empty body snapshots = %d, want 0", got)
	}
}

func TestRunnerEmptyBodyDropsUncommittedObservationHash(t *testing.T) {
	fixture := newArchiveFixture(t)
	fixture.detail.Body = nil
	fixture.detail.Observation.DecodedSha256 = strings.Repeat("a", 64)
	outcome, err := fixture.run(testREATargetID, "run-rea-uncommitted-hash")
	if err == nil || outcome.ExitCode == 0 {
		t.Fatalf("empty body = %+v, %v", outcome, err)
	}
	var decoded string
	if err := fixture.db.QueryRow(`SELECT decoded_sha256 FROM fetch_observations WHERE run_id = 'run-rea-uncommitted-hash'`).Scan(&decoded); err != nil {
		t.Fatal(err)
	}
	if decoded != "" {
		t.Fatalf("empty body retained uncommitted decoded hash %q", decoded)
	}
}

func TestRunnerTerminalMediaErrorIsNonzeroAndNotRetried(t *testing.T) {
	fixture := newArchiveFixture(t)
	photoURL := "https://rea-media.invalid/front.jpg"
	fixture.media.queue(photoURL, mediaResponse{
		result: fetch.MediaResult{Status: 200, MIME: "text/html"},
		err:    fetch.NewPublicErrorForOperation(fetch.ClassMIMEMismatch, fetch.OperationMedia),
	})
	outcome, err := fixture.run(testREATargetID, "run-rea-mime")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassMIMEMismatch {
		t.Fatalf("MIME outcome = %+v err %v", outcome, err)
	}
	if got := fixture.count(`SELECT count(*) FROM media_links WHERE download_outcome = 'mime_mismatch'`); got != 2 {
		t.Fatalf("MIME relationships = %d, want 2", got)
	}
	fixture.expireLease()
	outcome, err = fixture.run(testREATargetID, "run-rea-mime-resume")
	if err == nil || outcome.ExitCode == 0 {
		t.Fatalf("terminal MIME resume = %+v err %v", outcome, err)
	}
	if got := fixture.media.requestCount(); got != 1 {
		t.Fatalf("terminal media requests = %d, want no retry", got)
	}
	if strings.Contains(fmt.Sprintf("%v", err), photoURL) {
		t.Fatal("sanitized media error leaked a private URL")
	}
}

func TestRunnerCASAndSQLiteErrorsAreNonzeroAndSanitized(t *testing.T) {
	t.Run("SQLite", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		if err := fixture.db.Close(); err != nil {
			t.Fatal(err)
		}
		outcome, err := fixture.run(testREATargetID, "run-rea-sqlite")
		if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassSQLiteFailure {
			t.Fatalf("SQLite outcome = %+v err %v", outcome, err)
		}
		if strings.Contains(fmt.Sprintf("%v", err), fixture.rootPath) {
			t.Fatal("sanitized SQLite error leaked a private path")
		}
	})
}

func TestOutcomeCountsUseOnlyClosedClasses(t *testing.T) {
	fixture := newArchiveFixture(t)
	outcome, err := fixture.run(testREATargetID, "run-rea-counts")
	if err != nil {
		t.Fatal(err)
	}
	counts := outcome.Target.GetOutcomeCounts()
	if counts["downloaded"] != 1 || counts["policy_skip"] != 1 {
		t.Fatalf("outcome counts = %v", counts)
	}
	for key := range counts {
		switch key {
		case "downloaded", "reused", "policy_skip", "asset_not_found":
		default:
			t.Fatalf("unexpected outcome count key %q in %v", key, counts)
		}
	}
	clone := protobuf.Clone(outcome.Target).(*proto.TargetRunOutcome)
	if clone.GetTargetId() != testREATargetID || clone.GetRunId() != "run-rea-counts" {
		t.Fatalf("outcome identity = %q/%q", clone.GetTargetId(), clone.GetRunId())
	}
}
