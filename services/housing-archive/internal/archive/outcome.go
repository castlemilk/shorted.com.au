package archive

import (
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

// Outcome is the sanitized one-target process result. Target contains only
// protobuf identities, closed outcome classes and target-local smoke evidence.
type Outcome struct {
	Target    *proto.TargetRunOutcome
	ExitCode  int
	Class     fetch.Class
	Retryable bool
}

// makeOutcome centralizes the exit contract: zero is reserved for a passing
// completed target or a classified delisting. Verification, storage and media
// failures are nonzero even when their durable observations are useful.
func makeOutcome(target *proto.TargetRunOutcome, class fetch.Class) Outcome {
	if target == nil {
		target = &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_FAILED, OutcomeCounts: map[string]uint64{}}
	}
	if target.OutcomeCounts == nil {
		target.OutcomeCounts = map[string]uint64{}
	}
	outcome := Outcome{Target: target, ExitCode: 1, Class: class}
	public := fetch.NewPublicError(class)
	outcome.Retryable = public.Retryable()
	if target.GetOutcome() == proto.FetchOutcome_FETCH_OUTCOME_DELISTED ||
		(target.GetOutcome() == proto.FetchOutcome_FETCH_OUTCOME_SUCCESS && target.GetSmokeEvidence().GetSmokePassed()) {
		outcome.ExitCode = 0
		outcome.Retryable = false
	}
	return outcome
}

func outcomeError(outcome Outcome) error {
	if outcome.ExitCode == 0 {
		return nil
	}
	class := outcome.Class
	if class == "" {
		class = fetch.ClassVerificationFailed
	}
	return fetch.NewPublicError(class)
}

func failedTarget(targetID, runID string, class fetch.Class, counts map[string]uint64) *proto.TargetRunOutcome {
	if counts == nil {
		counts = map[string]uint64{}
	}
	outcome := proto.FetchOutcome_FETCH_OUTCOME_FAILED
	switch class {
	case fetch.ClassBlocked:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_BLOCKED
	case fetch.ClassTimeout:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT
	case fetch.ClassBodyEmpty:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_BODY_EMPTY
	case fetch.ClassBodyUnavailable:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE
	case fetch.ClassBodyAmbiguous:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_BODY_AMBIGUOUS
	case fetch.ClassBodyTooLarge:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_BODY_TOO_LARGE
	case fetch.ClassTooManyRedirects:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_TOO_MANY_REDIRECTS
	case fetch.ClassIdentityMismatch:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_IDENTITY_MISMATCH
	case fetch.ClassIdentityAmbiguous:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_IDENTITY_AMBIGUOUS
	case fetch.ClassMediaDiscoveryUncertain:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_MEDIA_DISCOVERY_UNCERTAIN
	case fetch.ClassHostRefused:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_HOST_REFUSED
	case fetch.ClassDNSRefused:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_DNS_REFUSED
	case fetch.ClassHTTPStatus:
		outcome = proto.FetchOutcome_FETCH_OUTCOME_HTTP_STATUS
	}
	return &proto.TargetRunOutcome{TargetId: targetID, RunId: runID, Outcome: outcome, OutcomeCounts: counts}
}
