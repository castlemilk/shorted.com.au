// Package testfixture provides deterministic, in-memory archive fetchers and
// synthetic CDP scripts. Other packages may import it only from test files.
package testfixture

import (
	"bytes"
	"context"
	"io"
	"sync"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

var (
	_ fetch.DetailFetcher = (*DetailFetcher)(nil)
	_ fetch.MediaFetcher  = (*MediaFetcher)(nil)
)

// CDPEvent is the archive-relevant subset of a synthetic CDP event.
type CDPEvent struct {
	Method            string
	RequestID         string
	FrameID           string
	LoaderID          string
	TargetID          string
	ResourceType      string
	URL               string
	Status            int
	MIMEType          string
	ContentEncoding   string
	FromDiskCache     bool
	FromPrefetchCache bool
	FromServiceWorker bool
	ErrorText         string
}

// CDPResponseBody models Network.getResponseBody without a driver or browser.
type CDPResponseBody struct {
	Body          []byte
	Base64Encoded bool
	Err           error
}

// CDPScript is an ordered synthetic event sequence and final response body.
type CDPScript struct {
	Events       []CDPEvent
	ResponseBody CDPResponseBody
}

// SyntheticCDPScript builds a main-frame Document capture using only invalid
// synthetic hosts and caller-provided in-memory bytes.
func SyntheticCDPScript(request fetch.DetailRequest, body []byte) CDPScript {
	requestID := request.RequestID
	if requestID == "" {
		requestID = "request-synthetic"
	}
	return CDPScript{
		Events: []CDPEvent{
			{
				Method:       "Network.requestWillBeSent",
				RequestID:    requestID,
				FrameID:      "frame-synthetic",
				LoaderID:     "loader-synthetic",
				TargetID:     request.TargetID,
				ResourceType: "Document",
				URL:          request.URL,
			},
			{
				Method:          "Network.responseReceived",
				RequestID:       requestID,
				FrameID:         "frame-synthetic",
				LoaderID:        "loader-synthetic",
				TargetID:        request.TargetID,
				ResourceType:    "Document",
				URL:             request.URL,
				Status:          200,
				MIMEType:        "text/html",
				ContentEncoding: "identity",
			},
			{
				Method:    "Network.loadingFinished",
				RequestID: requestID,
				FrameID:   "frame-synthetic",
				LoaderID:  "loader-synthetic",
				TargetID:  request.TargetID,
			},
		},
		ResponseBody: CDPResponseBody{Body: bytes.Clone(body)},
	}
}

// DetailFetcher replays synthetic detail bytes. Configure it before use; its
// request log and returned script snapshots are safe for repeated test runs.
type DetailFetcher struct {
	Body           []byte
	MediaDiscovery string
	Observation    proto.FetchObservation
	Script         CDPScript
	Err            error

	mu       sync.Mutex
	requests []fetch.DetailRequest
}

func (f *DetailFetcher) FetchDetail(ctx context.Context, request fetch.DetailRequest) (capture fetch.DetailCapture, resultErr error) {
	f.mu.Lock()
	f.requests = append(f.requests, request)
	f.mu.Unlock()

	copyObservation(&capture.Observation, &f.Observation)
	capture.MediaDiscovery = f.MediaDiscovery
	observation := &capture.Observation
	if observation.ObservationId == "" {
		observation.ObservationId = request.RequestID
	}
	if observation.RunId == "" {
		observation.RunId = request.RunID
	}
	if observation.TargetId == "" {
		observation.TargetId = request.TargetID
	}
	if observation.RequestCorrelationId == "" {
		observation.RequestCorrelationId = request.RequestID
	}
	if observation.RequestedUrl == "" {
		observation.RequestedUrl = request.URL
	}
	if observation.FinalUrl == "" {
		observation.FinalUrl = request.URL
	}

	if err := ctx.Err(); err != nil {
		resultErr = detailFailure(&capture, fetch.NewPublicError(fetch.ClassTimeout))
		return
	}
	if f.Err != nil {
		resultErr = detailFailure(&capture, fetch.PublicErrorOf(f.Err))
		return
	}
	if observation.HttpStatus == nil {
		status := int32(200)
		observation.HttpStatus = &status
	}
	if observation.Outcome == proto.FetchOutcome_FETCH_OUTCOME_UNSPECIFIED {
		observation.Outcome = proto.FetchOutcome_FETCH_OUTCOME_SUCCESS
	}
	if observation.BodyKind == proto.BodyKind_BODY_KIND_UNSPECIFIED {
		observation.BodyKind = proto.BodyKind_BODY_KIND_HTTP_ENTITY
	}
	capture.Body = io.NopCloser(bytes.NewReader(f.Body))
	return
}

func copyObservation(dst *proto.FetchObservation, src *proto.FetchObservation) {
	dst.ObservationId = src.ObservationId
	dst.RunId = src.RunId
	dst.TargetId = src.TargetId
	dst.RequestCorrelationId = src.RequestCorrelationId
	dst.RequestedUrl = src.RequestedUrl
	dst.FinalUrl = src.FinalUrl
	dst.StartedAtUnixMs = src.StartedAtUnixMs
	dst.FinishedAtUnixMs = src.FinishedAtUnixMs
	if src.HttpStatus != nil {
		status := src.GetHttpStatus()
		dst.HttpStatus = &status
	}
	dst.Outcome = src.Outcome
	dst.BodyKind = src.BodyKind
	dst.ContentEncoding = src.ContentEncoding
	dst.CdpBase64Encoded = src.CdpBase64Encoded
	dst.CdpFromCache = src.CdpFromCache
	dst.DecodedSha256 = src.DecodedSha256
	dst.ErrorClass = src.ErrorClass
}

func detailFailure(capture *fetch.DetailCapture, public fetch.PublicError) error {
	capture.Observation.Outcome = proto.FetchOutcome_FETCH_OUTCOME_FAILED
	capture.Observation.ErrorClass = string(public.Class())
	return public
}

// Requests returns an isolated copy of the private requests observed so far.
func (f *DetailFetcher) Requests() []fetch.DetailRequest {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]fetch.DetailRequest(nil), f.requests...)
}

// CDPScript returns the configured script or a deterministic default, cloning
// all mutable events and body bytes on every call.
func (f *DetailFetcher) CDPScript(request fetch.DetailRequest) CDPScript {
	if len(f.Script.Events) == 0 && len(f.Script.ResponseBody.Body) == 0 && f.Script.ResponseBody.Err == nil {
		return SyntheticCDPScript(request, f.Body)
	}
	return cloneScript(f.Script)
}

func cloneScript(script CDPScript) CDPScript {
	clone := script
	clone.Events = append([]CDPEvent(nil), script.Events...)
	clone.ResponseBody.Body = bytes.Clone(script.ResponseBody.Body)
	return clone
}

// MediaFetcher replays synthetic media bytes through the production media cap.
type MediaFetcher struct {
	Body   []byte
	Result fetch.MediaResult
	Err    error

	mu       sync.Mutex
	requests []fetch.MediaRequest
}

func (f *MediaFetcher) FetchMedia(ctx context.Context, request fetch.MediaRequest, dst io.Writer) (fetch.MediaResult, error) {
	f.mu.Lock()
	f.requests = append(f.requests, request)
	f.mu.Unlock()

	result := f.Result
	if result.Status == 0 {
		result.Status = 200
	}
	if result.MIME == "" {
		result.MIME = request.DeclaredMIME
	}
	if err := ctx.Err(); err != nil {
		return result, fetch.NewPublicErrorForOperation(fetch.ClassTimeout, fetch.OperationMedia)
	}
	if f.Err != nil {
		return result, fetch.PublicErrorOfForOperation(f.Err, fetch.OperationMedia)
	}
	body := io.NopCloser(bytes.NewReader(f.Body))
	if err := fetch.ReadMedia(ctx, body, dst); err != nil {
		return result, err
	}
	return result, nil
}

// Requests returns an isolated copy of the private requests observed so far.
func (f *MediaFetcher) Requests() []fetch.MediaRequest {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]fetch.MediaRequest(nil), f.requests...)
}
