package fetch

import (
	"context"
	"io"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

// DetailRequest correlates one private detail capture. URLs remain in the
// private capture path and are never copied into PublicError.
type DetailRequest struct {
	RunID     string
	TargetID  string
	RequestID string
	URL       string
}

// DetailCapture carries the immutable observation and its streamed HTTP entity.
type DetailCapture struct {
	Observation    proto.FetchObservation
	Body           io.ReadCloser
	MediaDiscovery string
}

// ClassifyDetailHTTPStatus maps the final main-frame status independently of
// any adapter-supplied success marker. Only 2xx responses can contribute a body.
func ClassifyDetailHTTPStatus(status int32) (proto.FetchOutcome, Class, bool) {
	if status >= 200 && status < 300 {
		return proto.FetchOutcome_FETCH_OUTCOME_SUCCESS, "", true
	}
	switch status {
	case 404, 410:
		return proto.FetchOutcome_FETCH_OUTCOME_DELISTED, ClassVerificationFailed, false
	case 403, 429:
		return proto.FetchOutcome_FETCH_OUTCOME_BLOCKED, ClassBlocked, false
	default:
		return proto.FetchOutcome_FETCH_OUTCOME_HTTP_STATUS, ClassHTTPStatus, false
	}
}

// DetailFetcher is implemented by the CDP detail adapter and synthetic tests.
type DetailFetcher interface {
	FetchDetail(context.Context, DetailRequest) (DetailCapture, error)
}

// MediaRequest correlates one private media download.
type MediaRequest struct {
	RunID         string
	TargetID      string
	ObservationID string
	URL           string
	Referer       string
	DeclaredMIME  string
}

// MediaResult records only transport metadata; bytes are streamed to the writer.
type MediaResult struct {
	Status          int
	MIME            string
	ContentEncoding string
}

// MediaFetcher is implemented by the bounded HTTP adapter and synthetic tests.
type MediaFetcher interface {
	FetchMedia(context.Context, MediaRequest, io.Writer) (MediaResult, error)
}
