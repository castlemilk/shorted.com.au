// Package archive coordinates one fenced, resumable target acquisition.
package archive

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/cas"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/extract"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

// CommitPoint identifies a durable boundary after which a caller may inject a
// synthetic process interruption. Production callers normally leave AfterCommit
// nil. The runner does not close a run as failed after such an interruption.
type CommitPoint string

const (
	CommitRaw         CommitPoint = "raw"
	CommitMetadata    CommitPoint = "metadata"
	CommitExtraction  CommitPoint = "extraction"
	CommitMedia       CommitPoint = "media"
	CommitEvidence    CommitPoint = "evidence"
	CommitObservation CommitPoint = "observation"
	CommitDelisted    CommitPoint = "delisted"
)

// Runner binds one target to synthetic or live acquisition adapters. The owner
// argument to Run is the durable run ID; lease ownership and fencing identity
// are generated and checked independently by ledger.Lease.
type Runner struct {
	DB     *ledger.DB
	Store  *cas.Store
	Detail fetch.DetailFetcher
	Media  fetch.MediaFetcher
	Lease  *ledger.Lease
	Now    func() time.Time

	AfterCommit func(CommitPoint) error
}

type attemptFailure struct {
	class fetch.Class
	cause error
}

func (failure *attemptFailure) Error() string { return string(failure.class) }
func (failure *attemptFailure) Unwrap() error { return failure.cause }

type commitInterruption struct{ cause error }

func (interruption *commitInterruption) Error() string { return "commit interruption" }
func (interruption *commitInterruption) Unwrap() error { return interruption.cause }

// Run loads exactly one durable member and either returns its completed result
// or creates one newly fenced run. It never enumerates the other member. The
// only pair-wide read is the aggregate sequence count inside ledger.Complete.
func (runner *Runner) Run(ctx context.Context, explorationID, targetID, owner string) (Outcome, error) {
	member, err := loadTargetMember(ctx, runner.DB, explorationID, targetID)
	if err != nil {
		return runner.failureWithoutRun(targetID, owner, err)
	}
	if member.smoke.GetSmokePassed() {
		target := &proto.TargetRunOutcome{
			TargetId: targetID, RunId: member.smoke.GetSmokeRunId(), Outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS,
			SmokeEvidence: member.smoke, OutcomeCounts: map[string]uint64{},
		}
		return makeOutcome(target, fetch.ClassVerificationFailed), nil
	}
	if member.delisted {
		target := &proto.TargetRunOutcome{TargetId: targetID, RunId: member.delistedRunID, Outcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED, OutcomeCounts: map[string]uint64{}}
		return makeOutcome(target, fetch.ClassVerificationFailed), nil
	}
	if explorationID == "" || targetID == "" || owner == "" || runner.Lease == nil || runner.Store == nil || runner.Detail == nil || runner.Media == nil {
		outcome := makeOutcome(failedTarget(targetID, owner, fetch.ClassVerificationFailed, nil), fetch.ClassVerificationFailed)
		return outcome, outcomeError(outcome)
	}
	leaseOwner, err := runner.Lease.Acquire(ctx, explorationID, targetID, owner)
	if err != nil {
		return runner.failureWithoutRun(targetID, owner, err)
	}

	invocation := time.Duration(member.caps.GetInvocationTimeoutMs()) * time.Millisecond
	if invocation <= 0 {
		invocation = fetch.InvocationTimeout
	}
	runContext, cancelInvocation := context.WithTimeout(ctx, invocation)
	defer cancelInvocation()
	stopHeartbeat := runner.startHeartbeat(runContext, owner, leaseOwner)
	outcome, attemptErr := runner.execute(runContext, member, owner, leaseOwner)
	stopHeartbeat()
	var interruption *commitInterruption
	if errors.As(attemptErr, &interruption) {
		return Outcome{}, interruption.cause
	}
	if attemptErr != nil {
		class := classifyAttemptError(attemptErr)
		outcome = makeOutcome(failedTarget(targetID, owner, class, nil), class)
	}
	// A failed reservation release remains owned by this running lease. Leaving
	// the attempt recoverable lets a newer fenced acquisition interrupt it and
	// release exactly that reservation; marking it failed would strand the hold.
	if outcome.ExitCode != 0 && !errors.Is(attemptErr, cas.ErrReservationCleanup) {
		if err := ledger.Fail(context.Background(), runner.DB, owner, leaseOwner, runner.now().UnixMilli()); err != nil {
			class := classifyAttemptError(err)
			outcome = makeOutcome(failedTarget(targetID, owner, class, nil), class)
		}
	}
	return outcome, outcomeError(outcome)
}

func (runner *Runner) execute(ctx context.Context, member targetMember, runID string, owner ledger.Owner) (Outcome, error) {
	target := member.target
	started := runner.now().UnixMilli()
	requestID := runID + ":detail"
	capture, fetchErr := runner.fetchDetail(ctx, member, fetch.DetailRequest{
		RunID: runID, TargetID: target.GetTargetId(), RequestID: requestID, URL: target.GetRequestedUrl(),
	})
	observation := &capture.Observation
	prepareObservation(observation, target, runID, requestID, started, runner.now().UnixMilli())
	if observation.HttpStatus != nil {
		outcome, class, successful := fetch.ClassifyDetailHTTPStatus(observation.GetHttpStatus())
		if !successful {
			observation.Outcome = outcome
			observation.BodyKind = proto.BodyKind_BODY_KIND_UNKNOWN
			observation.DecodedSha256 = ""
			if outcome != proto.FetchOutcome_FETCH_OUTCOME_DELISTED {
				observation.ErrorClass = string(class)
				if fetchErr == nil {
					fetchErr = fetch.NewPublicError(class)
				}
			} else {
				observation.ErrorClass = ""
			}
		}
	}
	if capture.Body != nil && (fetchErr != nil || observation.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_SUCCESS || observation.GetBodyKind() != proto.BodyKind_BODY_KIND_HTTP_ENTITY) {
		_ = capture.Body.Close()
		capture.Body = nil
	}
	if observation.GetOutcome() == proto.FetchOutcome_FETCH_OUTCOME_DELISTED {
		observation.DecodedSha256 = ""
		if err := extract.ValidateExactIdentity(target, observation); err != nil {
			class := fetch.ClassIdentityMismatch
			observation.Outcome = proto.FetchOutcome_FETCH_OUTCOME_IDENTITY_MISMATCH
			observation.BodyKind = proto.BodyKind_BODY_KIND_UNKNOWN
			observation.ErrorClass = string(class)
			if commitErr := ledger.CommitObservation(ctx, runner.DB, runID, owner, observation); commitErr != nil {
				return Outcome{}, commitErr
			}
			if err := runner.after(CommitObservation); err != nil {
				return Outcome{}, err
			}
			return Outcome{}, &attemptFailure{class: class, cause: err}
		}
		if err := ledger.CommitDelisted(ctx, runner.DB, member.explorationID, runID, owner, observation, runner.now().UnixMilli()); err != nil {
			return Outcome{}, err
		}
		if err := runner.after(CommitDelisted); err != nil {
			return Outcome{}, err
		}
		targetOutcome := &proto.TargetRunOutcome{TargetId: target.GetTargetId(), RunId: runID, Outcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED, OutcomeCounts: map[string]uint64{}}
		return makeOutcome(targetOutcome, fetch.ClassVerificationFailed), nil
	}
	if fetchErr != nil || observation.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_SUCCESS {
		var class fetch.Class
		if fetchErr != nil {
			class = fetch.PublicErrorOf(fetchErr).Class()
		} else {
			class = classForFetchOutcome(observation.GetOutcome())
		}
		observation.Outcome = failedTarget(target.GetTargetId(), runID, class, nil).GetOutcome()
		observation.ErrorClass = string(class)
		observation.DecodedSha256 = ""
		if observation.GetBodyKind() == proto.BodyKind_BODY_KIND_UNSPECIFIED {
			observation.BodyKind = proto.BodyKind_BODY_KIND_UNKNOWN
		}
		if err := ledger.CommitObservation(ctx, runner.DB, runID, owner, observation); err != nil {
			return Outcome{}, err
		}
		if err := runner.after(CommitObservation); err != nil {
			return Outcome{}, err
		}
		return Outcome{}, &attemptFailure{class: class, cause: fetchErr}
	}
	if observation.GetBodyKind() != proto.BodyKind_BODY_KIND_HTTP_ENTITY || capture.Body == nil {
		class := fetch.ClassBodyUnavailable
		observation.Outcome = proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE
		observation.ErrorClass = string(class)
		observation.DecodedSha256 = ""
		if err := ledger.CommitObservation(ctx, runner.DB, runID, owner, observation); err != nil {
			return Outcome{}, err
		}
		if err := runner.after(CommitObservation); err != nil {
			return Outcome{}, err
		}
		return Outcome{}, &attemptFailure{class: class}
	}

	var body bytes.Buffer
	if err := fetch.ReadDetail(ctx, capture.Body, &body); err != nil {
		class := fetch.PublicErrorOf(err).Class()
		observation.Outcome = failedTarget(target.GetTargetId(), runID, class, nil).GetOutcome()
		observation.ErrorClass = string(class)
		observation.DecodedSha256 = ""
		if commitErr := ledger.CommitObservation(ctx, runner.DB, runID, owner, observation); commitErr != nil {
			return Outcome{}, commitErr
		}
		if err := runner.after(CommitObservation); err != nil {
			return Outcome{}, err
		}
		return Outcome{}, &attemptFailure{class: class, cause: err}
	}
	if body.Len() == 0 {
		class := fetch.ClassBodyEmpty
		observation.Outcome = proto.FetchOutcome_FETCH_OUTCOME_BODY_EMPTY
		observation.ErrorClass = string(class)
		observation.DecodedSha256 = ""
		if err := ledger.CommitObservation(ctx, runner.DB, runID, owner, observation); err != nil {
			return Outcome{}, err
		}
		if err := runner.after(CommitObservation); err != nil {
			return Outcome{}, err
		}
		return Outcome{}, &attemptFailure{class: class}
	}

	// Both source objects become durable before any observation graph is visible.
	// The decoded hash is needed by fail-closed extraction, but is only persisted
	// later by CommitStaged together with both artifacts and the complete graph.
	rawStaged, err := runner.Store.Stage(ctx, bytes.NewReader(body.Bytes()), cas.PutRequest{
		ExplorationID: member.explorationID, RunID: runID, SafeExt: "html", MediaType: "text/html",
		Owner: owner, Limit: member.caps.GetDetailBytes(),
	})
	if err != nil {
		return Outcome{}, detailStagingError(err)
	}
	observation.DecodedSha256 = rawStaged.Result().SHA256
	observation.Outcome = proto.FetchOutcome_FETCH_OUTCOME_SUCCESS
	observation.BodyKind = proto.BodyKind_BODY_KIND_HTTP_ENTITY
	if err := runner.after(CommitRaw); err != nil {
		return Outcome{}, err
	}

	detail, err := extract.ParseDetail(target, observation, body.Bytes())
	if err != nil {
		return Outcome{}, err
	}
	if err := extract.DiscoverMedia(&detail, target); err != nil {
		return Outcome{}, err
	}
	if uint32(len(detail.Media)) > member.caps.GetMaxDiscoveredEntries() {
		return Outcome{}, &attemptFailure{class: fetch.ClassCapExceeded, cause: extract.ErrMediaEntryCap}
	}
	if len(detail.MetadataJSON) == 0 {
		return Outcome{}, &attemptFailure{class: fetch.ClassVerificationFailed, cause: extract.ErrMetadataEmpty}
	}
	metadataStaged, err := runner.Store.Stage(ctx, bytes.NewReader(detail.MetadataJSON), cas.PutRequest{
		ExplorationID: member.explorationID, RunID: runID, SafeExt: "json", MediaType: "application/json",
		Owner: owner, Limit: member.caps.GetDetailBytes(),
	})
	if err != nil {
		return Outcome{}, detailStagingError(err)
	}
	if err := runner.after(CommitMetadata); err != nil {
		return Outcome{}, err
	}
	// This is the sole visible detail-graph transaction: observation, raw and
	// metadata artifacts, snapshot, price and relations all commit or roll back.
	err = runner.Store.CommitStaged(ctx, []*cas.StagedPut{rawStaged, metadataStaged}, func(commitContext context.Context, tx *sql.Tx, results []cas.Result) error {
		observation.DecodedSha256 = results[0].SHA256
		detail.Snapshot.MetadataArtifactSha256 = results[1].SHA256
		if err := ledger.InsertObservation(commitContext, tx, observation); err != nil {
			return err
		}
		return ledger.InsertExtraction(commitContext, tx, results[0].SHA256, results[1].SHA256, detail.Snapshot, detail.Price, detail.Relations)
	})
	if err != nil {
		return Outcome{}, err
	}
	if err := runner.after(CommitExtraction); err != nil {
		return Outcome{}, err
	}
	if detail.Discovery != proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE {
		return Outcome{}, &attemptFailure{class: fetch.ClassMediaDiscoveryUncertain, cause: extract.ErrMediaUnavailable}
	}
	if err := runner.processDiscoveredMedia(ctx, member, runID, owner, &detail); err != nil {
		return Outcome{}, err
	}

	evidence := extract.BuildSmokeEvidence(target, &detail, true, len(body.Bytes()) != 0, len(detail.MetadataJSON) != 0)
	evidence.SmokeRunId = runID
	counts := mediaOutcomeCounts(detail.Media)
	targetOutcome := &proto.TargetRunOutcome{
		TargetId: target.GetTargetId(), RunId: runID, Outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS,
		OutcomeCounts: counts, SmokeEvidence: evidence,
	}
	if !evidence.GetSmokePassed() {
		return Outcome{}, &attemptFailure{class: fetch.ClassVerificationFailed}
	}
	if err := ledger.Complete(ctx, runner.DB, member.explorationID, runID, owner, evidence, runner.now().UnixMilli()); err != nil {
		return Outcome{}, err
	}
	if err := runner.after(CommitEvidence); err != nil {
		return Outcome{}, err
	}
	return makeOutcome(targetOutcome, fetch.ClassVerificationFailed), nil
}

func (runner *Runner) fetchDetail(ctx context.Context, member targetMember, request fetch.DetailRequest) (fetch.DetailCapture, error) {
	timeout := time.Duration(member.caps.GetNavigationTimeoutMs()) * time.Millisecond
	if timeout <= 0 {
		timeout = fetch.NavigationTimeout
	}
	navigationContext, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	return runner.Detail.FetchDetail(navigationContext, request)
}

func prepareObservation(observation *proto.FetchObservation, target *proto.ArchiveTarget, runID, requestID string, started, finished int64) {
	if observation.GetObservationId() == "" {
		observation.ObservationId = requestID
	}
	observation.RunId = runID
	observation.TargetId = target.GetTargetId()
	if observation.GetRequestCorrelationId() == "" {
		observation.RequestCorrelationId = requestID
	}
	if observation.GetRequestedUrl() == "" {
		observation.RequestedUrl = target.GetRequestedUrl()
	}
	if observation.GetFinalUrl() == "" {
		observation.FinalUrl = target.GetRequestedUrl()
	}
	if observation.GetStartedAtUnixMs() == 0 {
		observation.StartedAtUnixMs = started
	}
	if observation.GetFinishedAtUnixMs() == 0 {
		observation.FinishedAtUnixMs = finished
	}
	if observation.GetFinishedAtUnixMs() < observation.GetStartedAtUnixMs() {
		observation.FinishedAtUnixMs = observation.GetStartedAtUnixMs()
	}
}

func (runner *Runner) processDiscoveredMedia(ctx context.Context, member targetMember, runID string, owner ledger.Owner, detail *extract.Detail) error {
	groups := groupMediaLinks(detail.Media)
	for _, group := range groups {
		if err := runner.Lease.Heartbeat(ctx, runID, owner); err != nil {
			return err
		}
		handled, err := runner.resumeMediaGroup(ctx, member, runID, owner, group)
		if err != nil {
			return err
		}
		if handled {
			if err := runner.after(CommitMedia); err != nil {
				return err
			}
			continue
		}
		if err := runner.downloadMediaGroup(ctx, member, runID, owner, group); err != nil {
			return err
		}
		if err := runner.after(CommitMedia); err != nil {
			return err
		}
	}
	return nil
}

func (runner *Runner) after(point CommitPoint) error {
	if runner.AfterCommit == nil {
		return nil
	}
	if err := runner.AfterCommit(point); err != nil {
		return &commitInterruption{cause: err}
	}
	return nil
}

func (runner *Runner) now() time.Time {
	if runner.Now != nil {
		return runner.Now()
	}
	return time.Now()
}

func (runner *Runner) startHeartbeat(ctx context.Context, runID string, owner ledger.Owner) func() {
	heartbeatContext, cancel := context.WithCancel(ctx)
	interval := runner.Lease.HeartbeatInterval
	if interval <= 0 {
		interval = 5 * time.Second
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-heartbeatContext.Done():
				return
			case <-ticker.C:
				if err := runner.Lease.Heartbeat(heartbeatContext, runID, owner); err != nil {
					cancel()
					return
				}
			}
		}
	}()
	return func() {
		cancel()
		<-done
	}
}

func (runner *Runner) failureWithoutRun(targetID, runID string, err error) (Outcome, error) {
	class := classifyAttemptError(err)
	outcome := makeOutcome(failedTarget(targetID, runID, class, nil), class)
	return outcome, outcomeError(outcome)
}

func detailStagingError(err error) error {
	if errors.Is(err, cas.ErrFileTooLarge) && !errors.Is(err, cas.ErrReservationCleanup) {
		return &attemptFailure{class: fetch.ClassBodyTooLarge, cause: err}
	}
	return err
}

func classifyAttemptError(err error) fetch.Class {
	if err == nil {
		return fetch.ClassVerificationFailed
	}
	var attempt *attemptFailure
	if errors.As(err, &attempt) {
		return attempt.class
	}
	switch {
	case errors.Is(err, ledger.ErrFenced), errors.Is(err, ledger.ErrLeaseHeld), errors.Is(err, ledger.ErrLeaseExpired):
		return fetch.ClassFenced
	case errors.Is(err, cas.ErrReservationCleanup):
		return fetch.ClassSQLiteFailure
	case errors.Is(err, cas.ErrArtifactMismatch):
		return fetch.ClassCASCorrupt
	case errors.Is(err, cas.ErrFileTooLarge):
		return fetch.ClassOversize
	case errors.Is(err, cas.ErrAllowanceExceeded), errors.Is(err, ledger.ErrReuseAllowanceExceeded), errors.Is(err, extract.ErrMediaEntryCap):
		return fetch.ClassCapExceeded
	case errors.Is(err, extract.ErrIdentityMismatch):
		return fetch.ClassIdentityMismatch
	case errors.Is(err, extract.ErrIdentityAmbiguous):
		return fetch.ClassIdentityAmbiguous
	case errors.Is(err, extract.ErrMediaUnavailable):
		return fetch.ClassMediaDiscoveryUncertain
	case errors.Is(err, extract.ErrDocumentUnrecognized), errors.Is(err, extract.ErrMetadataEmpty), errors.Is(err, extract.ErrDocumentTooComplex):
		return fetch.ClassVerificationFailed
	case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
		return fetch.ClassTimeout
	case errors.Is(err, browser.ErrProcessUnknown):
		return fetch.ClassVerificationFailed
	case errors.Is(err, sql.ErrNoRows):
		return fetch.ClassVerificationFailed
	}
	var carrier interface{ Public() fetch.PublicError }
	if errors.As(err, &carrier) {
		return carrier.Public().Class()
	}
	var public fetch.PublicError
	if errors.As(err, &public) {
		return public.Class()
	}
	// CAS and SQLite are the remaining dependencies allowed to return arbitrary
	// driver/filesystem errors. Keep their text private and classify nonzero.
	return fetch.ClassSQLiteFailure
}

func classForFetchOutcome(outcome proto.FetchOutcome) fetch.Class {
	switch outcome {
	case proto.FetchOutcome_FETCH_OUTCOME_BLOCKED:
		return fetch.ClassBlocked
	case proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT:
		return fetch.ClassTimeout
	case proto.FetchOutcome_FETCH_OUTCOME_BODY_EMPTY:
		return fetch.ClassBodyEmpty
	case proto.FetchOutcome_FETCH_OUTCOME_BODY_AMBIGUOUS:
		return fetch.ClassBodyAmbiguous
	case proto.FetchOutcome_FETCH_OUTCOME_BODY_TOO_LARGE:
		return fetch.ClassBodyTooLarge
	case proto.FetchOutcome_FETCH_OUTCOME_TOO_MANY_REDIRECTS:
		return fetch.ClassTooManyRedirects
	case proto.FetchOutcome_FETCH_OUTCOME_IDENTITY_MISMATCH:
		return fetch.ClassIdentityMismatch
	case proto.FetchOutcome_FETCH_OUTCOME_IDENTITY_AMBIGUOUS:
		return fetch.ClassIdentityAmbiguous
	case proto.FetchOutcome_FETCH_OUTCOME_MEDIA_DISCOVERY_UNCERTAIN:
		return fetch.ClassMediaDiscoveryUncertain
	case proto.FetchOutcome_FETCH_OUTCOME_HOST_REFUSED:
		return fetch.ClassHostRefused
	case proto.FetchOutcome_FETCH_OUTCOME_DNS_REFUSED:
		return fetch.ClassDNSRefused
	case proto.FetchOutcome_FETCH_OUTCOME_HTTP_STATUS:
		return fetch.ClassHTTPStatus
	default:
		return fetch.ClassBodyUnavailable
	}
}

func mediaOutcomeCounts(links []*proto.MediaLink) map[string]uint64 {
	counts := make(map[string]uint64)
	seen := make(map[string]struct{})
	for _, link := range links {
		if link == nil {
			continue
		}
		key := link.GetTargetId() + "\x00" + link.GetMediaKey()
		if _, duplicate := seen[key]; duplicate {
			continue
		}
		seen[key] = struct{}{}
		name, ok := downloadOutcomeNames[link.GetDownloadOutcome()]
		if ok {
			counts[name]++
		}
	}
	return counts
}

var downloadOutcomeNames = map[proto.DownloadOutcome]string{
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_PENDING:         "pending",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED:      "downloaded",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED:          "reused",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_POLICY_SKIP:     "policy_skip",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_ASSET_NOT_FOUND: "asset_not_found",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_BLOCKED:         "blocked",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_TIMEOUT:         "timeout",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_HOST_REFUSED:    "host_refused",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_DNS_REFUSED:     "dns_refused",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_HTTP_STATUS:     "http_status",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_MIME_MISMATCH:   "mime_mismatch",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_MALFORMED_MEDIA: "malformed_media",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_OVERSIZE:        "oversize",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_CAP_EXCEEDED:    "cap_exceeded",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_FAILED:          "failed",
}

func (failure *attemptFailure) String() string { return fmt.Sprintf("class=%s", failure.class) }
