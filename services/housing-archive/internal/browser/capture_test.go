package browser

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/extract"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/testfixture"
	"github.com/mxschmitt/playwright-go"
)

const (
	syntheticFrameID  = "frame-synthetic"
	syntheticTargetID = "target-synthetic"
	syntheticMainID   = "request-synthetic"
)

type syntheticCDPCommand struct {
	method string
	params map[string]any
}

type syntheticCDPSession struct {
	mu             sync.Mutex
	script         testfixture.CDPScript
	handlers       map[string]any
	commands       []syntheticCDPCommand
	bodyRequests   []string
	finished       map[string]bool
	operations     *[]string
	operationsMu   *sync.Mutex
	detached       int
	bodyRead       chan<- struct{}
	bodyGate       <-chan struct{}
	bodyBeforeGate atomic.Bool
}

func (session *syntheticCDPSession) On(method string, handler any) {
	session.mu.Lock()
	defer session.mu.Unlock()
	session.handlers[method] = handler
}

func (session *syntheticCDPSession) Send(method string, params map[string]any) (any, error) {
	session.mu.Lock()
	defer session.mu.Unlock()
	session.commands = append(session.commands, syntheticCDPCommand{method: method, params: params})
	session.operationsMu.Lock()
	*session.operations = append(*session.operations, "cdp:"+method)
	session.operationsMu.Unlock()
	switch method {
	case "Page.getFrameTree":
		return map[string]any{"frameTree": map[string]any{"frame": map[string]any{"id": syntheticFrameID}}}, nil
	case "Target.getTargetInfo":
		return map[string]any{"targetInfo": map[string]any{"targetId": syntheticTargetID}}, nil
	case "Network.getResponseBody":
		requestID, _ := params["requestId"].(string)
		session.bodyRequests = append(session.bodyRequests, requestID)
		if session.bodyGate != nil {
			select {
			case <-session.bodyGate:
			default:
				session.bodyBeforeGate.Store(true)
			}
		}
		if session.bodyRead != nil {
			select {
			case session.bodyRead <- struct{}{}:
			default:
			}
		}
		switch requestID {
		case "subframe-request", "other-target-request", "related-request":
			return nil, errors.New("synthetic unrelated body requested")
		}
		if !session.finished[requestID] {
			return nil, errors.New("synthetic body requested before matching loadingFinished")
		}
		if session.script.ResponseBody.Err != nil {
			return nil, session.script.ResponseBody.Err
		}
		return map[string]any{
			"body":          string(session.script.ResponseBody.Body),
			"base64Encoded": session.script.ResponseBody.Base64Encoded,
		}, nil
	default:
		return nil, nil
	}
}

func (session *syntheticCDPSession) Detach() error {
	session.mu.Lock()
	defer session.mu.Unlock()
	session.detached++
	session.operationsMu.Lock()
	*session.operations = append(*session.operations, "session.detach")
	session.operationsMu.Unlock()
	return nil
}

func (session *syntheticCDPSession) emit(event testfixture.CDPEvent) {
	params := syntheticEventParams(event)
	session.mu.Lock()
	if event.Method == "Network.loadingFinished" {
		session.finished[event.RequestID] = true
	}
	handler, ok := session.handlers[event.Method]
	session.mu.Unlock()
	if !ok {
		return
	}
	handler.(func(map[string]any))(params)
}

func (session *syntheticCDPSession) bodyRequestCount() int {
	session.mu.Lock()
	defer session.mu.Unlock()
	return len(session.bodyRequests)
}

func syntheticEventParams(event testfixture.CDPEvent) map[string]any {
	params := map[string]any{
		"requestId": event.RequestID,
		"frameId":   event.FrameID,
		"loaderId":  event.LoaderID,
		"targetId":  event.TargetID,
		"type":      event.ResourceType,
	}
	response := map[string]any{
		"url":               event.URL,
		"status":            float64(event.Status),
		"mimeType":          event.MIMEType,
		"fromDiskCache":     event.FromDiskCache,
		"fromPrefetchCache": event.FromPrefetchCache,
		"fromServiceWorker": event.FromServiceWorker,
	}
	if event.ContentEncoding != "" {
		response["headers"] = map[string]any{"Content-Encoding": event.ContentEncoding}
	}
	switch event.Method {
	case "Network.requestWillBeSent":
		params["request"] = map[string]any{"url": event.URL}
		if event.Status >= 300 && event.Status < 400 {
			params["redirectResponse"] = response
		}
	case "Network.responseReceived":
		params["response"] = response
	case "Network.loadingFailed":
		params["errorText"] = event.ErrorText
	}
	return params
}

type syntheticCapturePage struct {
	mu               sync.Mutex
	session          *syntheticCDPSession
	operations       *[]string
	operationsMu     *sync.Mutex
	gotoURL          string
	gotoOptions      []playwright.PageGotoOptions
	afterGoto        func()
	gotoErr          error
	manualEvents     bool
	gotoEventCount   int
	gotoStarted      chan struct{}
	gotoRelease      chan struct{}
	gotoReturned     chan struct{}
	gotoStartedOnce  sync.Once
	gotoReturnedOnce sync.Once
	contentCalls     int
	closed           int
	closeStarted     chan struct{}
	closeRelease     chan struct{}
	closeReturned    chan struct{}
	closeOnce        sync.Once
}

func (page *syntheticCapturePage) Goto(url string, options ...playwright.PageGotoOptions) (playwright.Response, error) {
	page.mu.Lock()
	page.gotoURL = url
	page.gotoOptions = options
	page.operationsMu.Lock()
	*page.operations = append(*page.operations, "page.goto")
	page.operationsMu.Unlock()
	page.mu.Unlock()
	if page.gotoStarted != nil {
		page.gotoStartedOnce.Do(func() { close(page.gotoStarted) })
	}
	if page.gotoRelease != nil {
		<-page.gotoRelease
	}
	events := page.session.script.Events
	if page.manualEvents {
		events = events[:page.gotoEventCount]
	}
	for _, event := range events {
		page.session.emit(event)
	}
	if page.afterGoto != nil {
		page.afterGoto()
	}
	if page.gotoReturned != nil {
		page.gotoReturnedOnce.Do(func() { close(page.gotoReturned) })
	}
	return nil, page.gotoErr
}

func (page *syntheticCapturePage) Content() (string, error) {
	page.mu.Lock()
	defer page.mu.Unlock()
	page.contentCalls++
	return "<html>synthetic serialized DOM</html>", nil
}

func (page *syntheticCapturePage) Close(options ...playwright.PageCloseOptions) error {
	page.mu.Lock()
	page.closed++
	page.operationsMu.Lock()
	*page.operations = append(*page.operations, "page.close")
	page.operationsMu.Unlock()
	page.mu.Unlock()
	page.closeOnce.Do(func() {
		if page.closeStarted != nil {
			close(page.closeStarted)
		}
	})
	if page.closeRelease != nil {
		<-page.closeRelease
	}
	if page.closeReturned != nil {
		close(page.closeReturned)
	}
	return nil
}

type syntheticCaptureHarness struct {
	fetcher *CDPDetailFetcher
	page    *syntheticCapturePage
	session *syntheticCDPSession
}

func newSyntheticCaptureHarness(script testfixture.CDPScript) *syntheticCaptureHarness {
	operations := make([]string, 0, 16)
	operationsMu := &sync.Mutex{}
	session := &syntheticCDPSession{
		script: script, handlers: make(map[string]any), finished: make(map[string]bool), operations: &operations, operationsMu: operationsMu,
	}
	page := &syntheticCapturePage{session: session, operations: &operations, operationsMu: operationsMu}
	fetcher := &CDPDetailFetcher{}
	fetcher.newPage = func() (capturePage, captureSession, error) { return page, session, nil }
	return &syntheticCaptureHarness{fetcher: fetcher, page: page, session: session}
}

func syntheticDetailRequest() fetch.DetailRequest {
	return fetch.DetailRequest{
		RunID: "run-synthetic", TargetID: syntheticTargetID, RequestID: "correlation-synthetic",
		URL: "https://detail.example.invalid/listing/101",
	}
}

func syntheticMainEvent(method string) testfixture.CDPEvent {
	return testfixture.CDPEvent{
		Method: method, RequestID: syntheticMainID, FrameID: syntheticFrameID,
		LoaderID: "loader-synthetic", TargetID: syntheticTargetID, ResourceType: "Document",
	}
}

func syntheticRedirectScript(body []byte) testfixture.CDPScript {
	initial := syntheticMainEvent("Network.requestWillBeSent")
	initial.URL = "https://detail.example.invalid/listing/101"
	subframe := initial
	subframe.RequestID = "subframe-request"
	subframe.FrameID = "subframe-synthetic"
	subframe.URL = "https://detail.example.invalid/frame"
	otherTarget := initial
	otherTarget.RequestID = "other-target-request"
	otherTarget.TargetID = "other-target"
	related := initial
	related.RequestID = "related-request"
	related.ResourceType = "XHR"
	related.URL = "https://detail.example.invalid/related"
	intermediateResponse := initial
	intermediateResponse.Method = "Network.responseReceived"
	intermediateResponse.Status = 302
	intermediateResponse.URL = initial.URL
	redirect := initial
	redirect.Status = 302
	redirect.URL = "https://detail.example.invalid/listing/final-101"
	finalResponse := redirect
	finalResponse.Method = "Network.responseReceived"
	finalResponse.Status = 200
	finalResponse.MIMEType = "text/html"
	finalResponse.ContentEncoding = "identity"
	relatedResponse := related
	relatedResponse.Method = "Network.responseReceived"
	relatedResponse.Status = 200
	relatedFinish := related
	relatedFinish.Method = "Network.loadingFinished"
	finalFinish := redirect
	finalFinish.Method = "Network.loadingFinished"
	finalFinish.ResourceType = ""
	return testfixture.CDPScript{
		Events: []testfixture.CDPEvent{
			subframe, otherTarget, initial, related, intermediateResponse, redirect,
			relatedResponse, relatedFinish, finalResponse, finalFinish,
		},
		ResponseBody: testfixture.CDPResponseBody{Body: bytes.Clone(body)},
	}
}

func TestCaptureFinalRedirectResponsePlainAndBase64(t *testing.T) {
	entity := []byte("<html>synthetic final HTTP entity</html>")
	for _, test := range []struct {
		name   string
		base64 bool
	}{
		{name: "plain"},
		{name: "base64Encoded", base64: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			script := syntheticRedirectScript(entity)
			if test.base64 {
				script.ResponseBody.Body = []byte(base64.StdEncoding.EncodeToString(entity))
				script.ResponseBody.Base64Encoded = true
			}
			harness := newSyntheticCaptureHarness(script)
			request := syntheticDetailRequest()
			capture, err := harness.fetcher.FetchDetail(context.Background(), request)
			if err != nil {
				t.Fatalf("FetchDetail() error = %v", err)
			}
			body, err := io.ReadAll(capture.Body)
			if err != nil {
				t.Fatal(err)
			}
			if err := capture.Body.Close(); err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(body, entity) {
				t.Fatalf("body = %q, want final decoded entity %q", body, entity)
			}
			hash := sha256.Sum256(entity)
			observation := &capture.Observation
			if observation.GetDecodedSha256() != hex.EncodeToString(hash[:]) {
				t.Fatalf("decoded SHA-256 = %q, want %x", observation.GetDecodedSha256(), hash)
			}
			if observation.GetObservationId() != request.RequestID || observation.GetRunId() != request.RunID ||
				observation.GetTargetId() != request.TargetID || observation.GetRequestCorrelationId() != request.RequestID {
				t.Fatalf("identity/correlation handoff = %+v", observation)
			}
			if observation.GetRequestedUrl() != request.URL || observation.GetFinalUrl() != "https://detail.example.invalid/listing/final-101" {
				t.Fatalf("requested/final URL = %q / %q", observation.GetRequestedUrl(), observation.GetFinalUrl())
			}
			if observation.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_SUCCESS ||
				observation.GetBodyKind() != proto.BodyKind_BODY_KIND_HTTP_ENTITY || observation.GetHttpStatus() != 200 ||
				observation.GetContentEncoding() != "identity" || observation.GetCdpBase64Encoded() != test.base64 {
				t.Fatalf("successful observation = %+v", observation)
			}
			if !rawDetailComplete(observation, capture.Body) {
				t.Fatal("non-empty HTTP entity did not satisfy raw-detail capture predicate")
			}
			if len(harness.session.bodyRequests) != 1 || harness.session.bodyRequests[0] != syntheticMainID {
				t.Fatalf("getResponseBody request IDs = %v, want only final main-frame request", harness.session.bodyRequests)
			}
			if harness.page.contentCalls != 0 {
				t.Fatal("serialized DOM was read or substituted for the HTTP entity")
			}
			if harness.page.closed != 1 || harness.session.detached != 1 {
				t.Fatalf("owned cleanup = page close %d, session detach %d", harness.page.closed, harness.session.detached)
			}
		})
	}
}

func TestMainFrameTrackerWaitsForMatchingFinished(t *testing.T) {
	tracker := newMainFrameTracker(syntheticFrameID, syntheticTargetID)
	request := syntheticMainEvent("Network.requestWillBeSent")
	request.URL = "https://detail.example.invalid/listing/101"
	tracker.handle("Network.requestWillBeSent", syntheticEventParams(request))
	response := request
	response.Method = "Network.responseReceived"
	response.Status = 200
	tracker.handle("Network.responseReceived", syntheticEventParams(response))
	unrelatedFinish := request
	unrelatedFinish.Method = "Network.loadingFinished"
	unrelatedFinish.RequestID = "related-request"
	tracker.handle("Network.loadingFinished", syntheticEventParams(unrelatedFinish))
	if snapshot := tracker.snapshot(); snapshot.ready || snapshot.response == nil {
		t.Fatalf("tracker selected before matching loadingFinished: %+v", snapshot)
	}
	finish := request
	finish.Method = "Network.loadingFinished"
	tracker.handle("Network.loadingFinished", syntheticEventParams(finish))
	if snapshot := tracker.snapshot(); !snapshot.ready || snapshot.requestID != syntheticMainID {
		t.Fatalf("final matching response not ready: %+v", snapshot)
	}
}

func TestMainFrameTrackerRejectsMalformedFinalResponse(t *testing.T) {
	for _, test := range []struct {
		name string
		edit func(map[string]any)
	}{
		{name: "response object missing", edit: func(event map[string]any) { delete(event, "response") }},
		{name: "response URL missing", edit: func(event map[string]any) { delete(event["response"].(map[string]any), "url") }},
		{name: "response status missing", edit: func(event map[string]any) { delete(event["response"].(map[string]any), "status") }},
	} {
		t.Run(test.name, func(t *testing.T) {
			tracker := newMainFrameTracker(syntheticFrameID, syntheticTargetID)
			request := syntheticMainEvent("Network.requestWillBeSent")
			request.URL = "https://detail.example.invalid/listing/101"
			tracker.handle("Network.requestWillBeSent", syntheticEventParams(request))
			response := request
			response.Method = "Network.responseReceived"
			response.Status = 200
			event := syntheticEventParams(response)
			test.edit(event)
			tracker.handle("Network.responseReceived", event)
			finish := request
			finish.Method = "Network.loadingFinished"
			tracker.handle("Network.loadingFinished", syntheticEventParams(finish))
			if snapshot := tracker.snapshot(); snapshot.ready || snapshot.response != nil {
				t.Fatalf("malformed response became selectable: %+v", snapshot)
			}
		})
	}
}

func TestMainFrameTrackerRejectsConflictingNavigation(t *testing.T) {
	tracker := newMainFrameTracker(syntheticFrameID, syntheticTargetID)
	first := syntheticMainEvent("Network.requestWillBeSent")
	first.URL = "https://detail.example.invalid/listing/101"
	tracker.handle("Network.requestWillBeSent", syntheticEventParams(first))
	second := first
	second.RequestID = "second-main-document"
	second.URL = "https://detail.example.invalid/listing/202"
	tracker.handle("Network.requestWillBeSent", syntheticEventParams(second))
	finish := second
	finish.Method = "Network.loadingFinished"
	tracker.handle("Network.loadingFinished", syntheticEventParams(finish))
	snapshot := tracker.snapshot()
	if !snapshot.ambiguous || snapshot.ready {
		t.Fatalf("conflicting main-frame navigation = %+v, want ambiguous non-complete", snapshot)
	}
}

func TestMainFrameTrackerRecordsCacheProvenance(t *testing.T) {
	for _, test := range []struct {
		name          string
		disk          bool
		prefetch      bool
		serviceWorker bool
	}{
		{name: "disk", disk: true},
		{name: "prefetch", prefetch: true},
		{name: "service worker", serviceWorker: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			tracker := newMainFrameTracker(syntheticFrameID, syntheticTargetID)
			request := syntheticMainEvent("Network.requestWillBeSent")
			request.URL = "https://detail.example.invalid/listing/101"
			tracker.handle("Network.requestWillBeSent", syntheticEventParams(request))
			response := request
			response.Method = "Network.responseReceived"
			response.Status = 200
			response.FromDiskCache = test.disk
			response.FromPrefetchCache = test.prefetch
			response.FromServiceWorker = test.serviceWorker
			tracker.handle("Network.responseReceived", syntheticEventParams(response))
			snapshot := tracker.snapshot()
			if snapshot.response == nil || snapshot.response.fromDiskCache != test.disk ||
				snapshot.response.fromPrefetchCache != test.prefetch || snapshot.response.fromServiceWorker != test.serviceWorker ||
				!snapshot.response.fromCache() {
				t.Fatalf("cache provenance = %+v", snapshot.response)
			}
		})
	}
}

func TestCaptureCacheProvenanceReachesObservation(t *testing.T) {
	for _, test := range []struct {
		name string
		edit func(*testfixture.CDPEvent)
	}{
		{name: "disk", edit: func(event *testfixture.CDPEvent) { event.FromDiskCache = true }},
		{name: "prefetch", edit: func(event *testfixture.CDPEvent) { event.FromPrefetchCache = true }},
		{name: "service worker", edit: func(event *testfixture.CDPEvent) { event.FromServiceWorker = true }},
	} {
		t.Run(test.name, func(t *testing.T) {
			script := testfixture.SyntheticCDPScript(syntheticDetailRequest(), []byte("synthetic cached entity"))
			test.edit(&script.Events[1])
			harness := newSyntheticCaptureHarness(script)
			capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
			if err != nil || !capture.Observation.GetCdpFromCache() {
				t.Fatalf("cache capture = %+v, %v", &capture.Observation, err)
			}
			_ = capture.Body.Close()
		})
	}
}

func TestResponseBodyContentEncodingHasNoSecondDecompression(t *testing.T) {
	var compressed bytes.Buffer
	writer := gzip.NewWriter(&compressed)
	if _, err := writer.Write([]byte("already decoded CDP representation")); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	entity := bytes.Clone(compressed.Bytes())
	script := testfixture.SyntheticCDPScript(syntheticDetailRequest(), entity)
	script.Events[1].ContentEncoding = "gzip"
	harness := newSyntheticCaptureHarness(script)
	capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(capture.Body)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(body, entity) {
		t.Fatal("capture decompressed the already-decoded CDP body a second time")
	}
	if capture.Observation.GetContentEncoding() != "gzip" {
		t.Fatalf("content encoding = %q, want source gzip provenance", capture.Observation.GetContentEncoding())
	}
}

func TestCaptureHTTPStatusPreventsErrorBodySuccess(t *testing.T) {
	for _, test := range []struct {
		name        string
		status      int
		wantClass   fetch.Class
		wantOutcome proto.FetchOutcome
		retryable   bool
		delisted    bool
	}{
		{name: "not found", status: 404, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED, delisted: true},
		{name: "gone", status: 410, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED, delisted: true},
		{name: "forbidden", status: 403, wantClass: fetch.ClassBlocked, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_BLOCKED, retryable: true},
		{name: "rate limited", status: 429, wantClass: fetch.ClassBlocked, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_BLOCKED, retryable: true},
		{name: "server error", status: 500, wantClass: fetch.ClassHTTPStatus, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_HTTP_STATUS, retryable: true},
		{name: "other server error", status: 503, wantClass: fetch.ClassHTTPStatus, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_HTTP_STATUS, retryable: true},
		{name: "unexpected redirect", status: 302, wantClass: fetch.ClassHTTPStatus, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_HTTP_STATUS, retryable: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			// A syntactically valid detail document in an error response is still an
			// error response, never archive evidence.
			script := testfixture.SyntheticCDPScript(syntheticDetailRequest(), []byte("<html>parseable error document</html>"))
			script.Events[1].Status = test.status
			harness := newSyntheticCaptureHarness(script)
			capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
			if test.delisted {
				if err != nil {
					t.Fatalf("delisted capture error = %v", err)
				}
				if capture.Body != nil || capture.Observation.GetOutcome() != test.wantOutcome ||
					capture.Observation.GetHttpStatus() != int32(test.status) || capture.Observation.GetDecodedSha256() != "" {
					t.Fatalf("delisted capture = %+v", &capture.Observation)
				}
			} else {
				assertCaptureFailure(t, &capture, err, test.wantClass, test.wantOutcome, test.retryable)
				if capture.Observation.GetHttpStatus() != int32(test.status) {
					t.Fatalf("HTTP status = %d, want %d", capture.Observation.GetHttpStatus(), test.status)
				}
			}
			if got := harness.session.bodyRequestCount(); got != 0 {
				t.Fatalf("non-2xx capture read %d error bodies, want zero", got)
			}
		})
	}
}

func TestResponseBodyFailuresAreRetryableNonComplete(t *testing.T) {
	for _, test := range []struct {
		name        string
		body        testfixture.CDPResponseBody
		wantClass   fetch.Class
		wantOutcome proto.FetchOutcome
	}{
		{name: "empty", wantClass: fetch.ClassBodyEmpty, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_BODY_EMPTY},
		{
			name: "unavailable", body: testfixture.CDPResponseBody{Err: errors.New("ws://synthetic:secret@127.0.0.1/private")},
			wantClass: fetch.ClassBodyUnavailable, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE,
		},
		{
			name: "invalid base64", body: testfixture.CDPResponseBody{Body: []byte("not-base64!"), Base64Encoded: true},
			wantClass: fetch.ClassBodyUnavailable, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE,
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			script := testfixture.SyntheticCDPScript(syntheticDetailRequest(), nil)
			script.ResponseBody = test.body
			harness := newSyntheticCaptureHarness(script)
			capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
			assertCaptureFailure(t, &capture, err, test.wantClass, test.wantOutcome, true)
			if strings.Contains(err.Error(), "synthetic:secret") || strings.Contains(err.Error(), "127.0.0.1") {
				t.Fatalf("driver details leaked in %q", err)
			}
		})
	}
}

func TestResponseBodyOverTenMiBIsNonComplete(t *testing.T) {
	body := bytes.Repeat([]byte("x"), int(fetch.DetailBodyLimit)+1)
	script := testfixture.SyntheticCDPScript(syntheticDetailRequest(), body)
	harness := newSyntheticCaptureHarness(script)
	capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
	assertCaptureFailure(t, &capture, err, fetch.ClassBodyTooLarge, proto.FetchOutcome_FETCH_OUTCOME_BODY_TOO_LARGE, false)
	if capture.Observation.GetDecodedSha256() != "" {
		t.Fatal("oversize body retained a decoded hash")
	}
}

func TestCaptureMoreThanFiveRedirectsIsRetryable(t *testing.T) {
	events := make([]testfixture.CDPEvent, 0, 9)
	first := syntheticMainEvent("Network.requestWillBeSent")
	first.URL = "https://detail.example.invalid/listing/101"
	events = append(events, first)
	for index := 0; index < 6; index++ {
		redirect := first
		redirect.Status = 302
		redirect.URL = first.URL + "/redirect"
		events = append(events, redirect)
	}
	response := first
	response.Method = "Network.responseReceived"
	response.Status = 200
	response.URL = first.URL + "/redirect"
	finish := first
	finish.Method = "Network.loadingFinished"
	events = append(events, response, finish)
	harness := newSyntheticCaptureHarness(testfixture.CDPScript{
		Events: events, ResponseBody: testfixture.CDPResponseBody{Body: []byte("must not be selected")},
	})
	capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
	assertCaptureFailure(t, &capture, err, fetch.ClassTooManyRedirects, proto.FetchOutcome_FETCH_OUTCOME_TOO_MANY_REDIRECTS, true)
	if len(harness.session.bodyRequests) != 0 {
		t.Fatalf("redirect overflow read bodies: %v", harness.session.bodyRequests)
	}
}

type syntheticDeadlineContext struct {
	done     chan struct{}
	deadline time.Time
	mu       sync.Mutex
	err      error
}

func newSyntheticDeadlineContext() *syntheticDeadlineContext {
	return &syntheticDeadlineContext{done: make(chan struct{}), deadline: time.Now().Add(time.Hour)}
}

func (ctx *syntheticDeadlineContext) Deadline() (time.Time, bool) { return ctx.deadline, true }
func (ctx *syntheticDeadlineContext) Done() <-chan struct{}       { return ctx.done }
func (ctx *syntheticDeadlineContext) Value(any) any               { return nil }
func (ctx *syntheticDeadlineContext) Err() error {
	ctx.mu.Lock()
	defer ctx.mu.Unlock()
	return ctx.err
}

func (ctx *syntheticDeadlineContext) expire() {
	ctx.mu.Lock()
	defer ctx.mu.Unlock()
	if ctx.err == nil {
		ctx.err = context.DeadlineExceeded
		close(ctx.done)
	}
}

type syntheticCaptureResult struct {
	capture *fetch.DetailCapture
	err     error
}

func startSyntheticCapture(ctx context.Context, fetcher *CDPDetailFetcher, request fetch.DetailRequest) <-chan syntheticCaptureResult {
	result := make(chan syntheticCaptureResult, 1)
	go func() {
		capture, err := fetcher.FetchDetail(ctx, request)
		result <- syntheticCaptureResult{capture: &capture, err: err}
	}()
	return result
}

func waitForSyntheticSignal(t *testing.T, signal <-chan struct{}, description string) {
	t.Helper()
	select {
	case <-signal:
	case <-time.After(5 * time.Second):
		t.Fatalf("timed out waiting for %s", description)
	}
}

func waitForSyntheticCapture(t *testing.T, result <-chan syntheticCaptureResult) syntheticCaptureResult {
	t.Helper()
	select {
	case capture := <-result:
		return capture
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for asynchronous capture")
		return syntheticCaptureResult{}
	}
}

func TestCaptureAsyncWaitsForMatchingMainFrameFinish(t *testing.T) {
	request := syntheticDetailRequest()
	script := testfixture.SyntheticCDPScript(request, []byte("synthetic asynchronous entity"))
	harness := newSyntheticCaptureHarness(script)
	harness.page.manualEvents = true
	harness.page.gotoEventCount = 2 // request and response; completion arrives later
	harness.page.gotoReturned = make(chan struct{})
	bodyRead := make(chan struct{}, 1)
	bodyGate := make(chan struct{})
	harness.session.bodyRead = bodyRead
	harness.session.bodyGate = bodyGate
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	result := startSyntheticCapture(ctx, harness.fetcher, request)
	waitForSyntheticSignal(t, harness.page.gotoReturned, "Goto to return before completion")

	unrelatedRequest := script.Events[2]
	unrelatedRequest.RequestID = "related-request"
	harness.session.emit(unrelatedRequest)
	unrelatedFrame := script.Events[2]
	unrelatedFrame.FrameID = "subframe-synthetic"
	harness.session.emit(unrelatedFrame)
	select {
	case early := <-result:
		t.Fatalf("unrelated completion released capture: %+v, %v", &early.capture.Observation, early.err)
	default:
	}
	select {
	case <-bodyRead:
		t.Fatal("unrelated completion triggered getResponseBody")
	default:
	}

	close(bodyGate)
	harness.session.emit(script.Events[2])
	waitForSyntheticSignal(t, bodyRead, "matching completion to release body read")
	completed := waitForSyntheticCapture(t, result)
	if completed.err != nil {
		t.Fatalf("asynchronous capture error = %v", completed.err)
	}
	if harness.session.bodyBeforeGate.Load() {
		t.Fatal("body was read before the matching main-frame completion")
	}
	if got := harness.session.bodyRequestCount(); got != 1 {
		t.Fatalf("getResponseBody calls = %d, want exactly one", got)
	}
	body, err := io.ReadAll(completed.capture.Body)
	if err != nil || string(body) != "synthetic asynchronous entity" {
		t.Fatalf("asynchronous body = %q, %v", body, err)
	}
	if completed.capture.Observation.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_SUCCESS ||
		completed.capture.Observation.GetBodyKind() != proto.BodyKind_BODY_KIND_HTTP_ENTITY {
		t.Fatalf("asynchronous observation = %+v", &completed.capture.Observation)
	}
	if harness.page.closed != 1 || harness.session.detached != 1 {
		t.Fatalf("owned cleanup = page close %d, session detach %d", harness.page.closed, harness.session.detached)
	}
}

func TestCaptureAsyncDeadlineWhilePendingCleansUpWithoutBody(t *testing.T) {
	request := syntheticDetailRequest()
	script := testfixture.SyntheticCDPScript(request, []byte("must not be read"))
	harness := newSyntheticCaptureHarness(script)
	harness.page.manualEvents = true
	harness.page.gotoEventCount = 2
	harness.page.gotoReturned = make(chan struct{})
	harness.page.closeStarted = make(chan struct{})
	ctx := newSyntheticDeadlineContext()
	defer ctx.expire()
	result := startSyntheticCapture(ctx, harness.fetcher, request)
	waitForSyntheticSignal(t, harness.page.gotoReturned, "Goto to return with completion pending")

	ctx.expire()
	completed := waitForSyntheticCapture(t, result)
	assertCaptureFailure(t, completed.capture, completed.err, fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, true)
	if got := harness.session.bodyRequestCount(); got != 0 {
		t.Fatalf("deadline pending capture read %d bodies, want zero", got)
	}
	waitForSyntheticSignal(t, harness.page.closeStarted, "deadline-initiated page close")
	if harness.page.closed != 1 || harness.session.detached != 1 {
		t.Fatalf("deadline cleanup = page close %d, session detach %d", harness.page.closed, harness.session.detached)
	}
}

func TestCaptureTimeoutIsRetryableAndReadsNoBody(t *testing.T) {
	harness := newSyntheticCaptureHarness(testfixture.SyntheticCDPScript(syntheticDetailRequest(), []byte("synthetic")))
	ctx, cancel := context.WithCancel(context.Background())
	harness.page.afterGoto = cancel
	capture, err := harness.fetcher.FetchDetail(ctx, syntheticDetailRequest())
	assertCaptureFailure(t, &capture, err, fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, true)
	if len(harness.session.bodyRequests) != 0 {
		t.Fatalf("timed-out capture read body: %v", harness.session.bodyRequests)
	}
}

func TestCapturePlaywrightTimeoutIsRetryable(t *testing.T) {
	harness := newSyntheticCaptureHarness(testfixture.SyntheticCDPScript(syntheticDetailRequest(), []byte("synthetic")))
	harness.page.gotoErr = playwright.ErrTimeout
	capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
	assertCaptureFailure(t, &capture, err, fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, true)
}

func TestCaptureLoadingFailedAndMissingResponseAreNonComplete(t *testing.T) {
	for _, test := range []struct {
		name string
		edit func(*testfixture.CDPScript)
	}{
		{
			name: "loading failed",
			edit: func(script *testfixture.CDPScript) {
				failure := script.Events[2]
				failure.Method = "Network.loadingFailed"
				failure.ErrorText = "net::ERR_SYNTHETIC"
				script.Events[2] = failure
			},
		},
		{
			name: "response missing",
			edit: func(script *testfixture.CDPScript) {
				script.Events = append(script.Events[:1], script.Events[2])
			},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			script := testfixture.SyntheticCDPScript(syntheticDetailRequest(), []byte("must not be selected"))
			test.edit(&script)
			harness := newSyntheticCaptureHarness(script)
			capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
			assertCaptureFailure(t, &capture, err, fetch.ClassBodyUnavailable, proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE, true)
			if len(harness.session.bodyRequests) != 0 {
				t.Fatalf("incomplete navigation read body: %v", harness.session.bodyRequests)
			}
		})
	}
}

func TestCaptureConflictingResponseIsAmbiguous(t *testing.T) {
	script := testfixture.SyntheticCDPScript(syntheticDetailRequest(), []byte("must not be selected"))
	script.Events[1].URL = "https://detail.example.invalid/conflicting-response"
	harness := newSyntheticCaptureHarness(script)
	capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
	assertCaptureFailure(t, &capture, err, fetch.ClassBodyAmbiguous, proto.FetchOutcome_FETCH_OUTCOME_BODY_AMBIGUOUS, true)
	if len(harness.session.bodyRequests) != 0 {
		t.Fatalf("ambiguous capture read body: %v", harness.session.bodyRequests)
	}
}

func TestCaptureNavigationWatchdogAbandonsStuckGotoWithoutAdoptingLateResponse(t *testing.T) {
	request := syntheticDetailRequest()
	harness := newSyntheticCaptureHarness(testfixture.SyntheticCDPScript(request, []byte("late synthetic entity")))
	harness.page.gotoStarted = make(chan struct{})
	harness.page.gotoRelease = make(chan struct{})
	harness.page.gotoReturned = make(chan struct{})
	harness.page.closeStarted = make(chan struct{})
	var releaseOnce sync.Once
	releaseGoto := func() { releaseOnce.Do(func() { close(harness.page.gotoRelease) }) }
	defer releaseGoto()

	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Millisecond)
	defer cancel()
	begin := time.Now()
	result := startSyntheticCapture(ctx, harness.fetcher, request)
	waitForSyntheticSignal(t, harness.page.gotoStarted, "stuck Goto to start")
	var completed syntheticCaptureResult
	select {
	case completed = <-result:
	case <-time.After(200 * time.Millisecond):
		releaseGoto()
		t.Fatal("context-ignoring Goto was not abandoned at the navigation deadline")
	}
	if elapsed := time.Since(begin); elapsed > 150*time.Millisecond {
		t.Fatalf("navigation watchdog returned after %v", elapsed)
	}
	assertCaptureFailure(t, completed.capture, completed.err, fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, true)
	waitForSyntheticSignal(t, harness.page.closeStarted, "archive-owned page close")

	// Let the abandoned Goto emit its otherwise-valid matching response. The
	// already-returned timeout must not adopt it or read its body.
	releaseGoto()
	waitForSyntheticSignal(t, harness.page.gotoReturned, "abandoned Goto to return")
	if got := harness.session.bodyRequestCount(); got != 0 {
		t.Fatalf("late navigation response adopted %d bodies", got)
	}
	if harness.page.closed != 1 || harness.session.detached != 1 {
		t.Fatalf("timeout cleanup = page close %d, session detach %d", harness.page.closed, harness.session.detached)
	}
}

func TestCaptureNavigationTimeoutDoesNotWaitForBlockingPageClose(t *testing.T) {
	request := syntheticDetailRequest()
	harness := newSyntheticCaptureHarness(testfixture.SyntheticCDPScript(request, []byte("synthetic")))
	harness.page.gotoStarted = make(chan struct{})
	harness.page.gotoRelease = make(chan struct{})
	harness.page.closeStarted = make(chan struct{})
	harness.page.closeRelease = make(chan struct{})
	harness.page.closeReturned = make(chan struct{})
	var owned OwnedPage
	harness.fetcher.pageOwner = func(page OwnedPage) { owned = page }
	var releaseOnce sync.Once
	releaseResources := func() {
		releaseOnce.Do(func() {
			close(harness.page.gotoRelease)
			close(harness.page.closeRelease)
		})
	}
	defer releaseResources()

	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Millisecond)
	defer cancel()
	begin := time.Now()
	result := startSyntheticCapture(ctx, harness.fetcher, request)
	waitForSyntheticSignal(t, harness.page.gotoStarted, "stuck Goto to start")
	var completed syntheticCaptureResult
	select {
	case completed = <-result:
	case <-time.After(200 * time.Millisecond):
		releaseResources()
		t.Fatal("blocking page cleanup extended the navigation deadline")
	}
	if elapsed := time.Since(begin); elapsed > 150*time.Millisecond {
		t.Fatalf("blocking page close extended return to %v", elapsed)
	}
	assertCaptureFailure(t, completed.capture, completed.err, fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, true)
	waitForSyntheticSignal(t, harness.page.closeStarted, "blocking archive-owned page close to be invoked")
	if owned == nil {
		t.Fatal("archive-owned page was not handed to the invocation owner")
	}
	owned.CloseAsync() // a concurrent hard invocation timeout must not close it again
	select {
	case <-harness.page.closeReturned:
		t.Fatal("test page close unexpectedly completed while blocked")
	default:
	}
	releaseResources()
	waitForSyntheticSignal(t, harness.page.closeReturned, "blocked page close to finish after explicit release")
	if harness.page.closed != 1 {
		t.Fatalf("page close calls = %d, want idempotent single close", harness.page.closed)
	}
}

func TestCaptureNavigationDeadlineIs120SecondsAndNetworkStartsFirst(t *testing.T) {
	harness := newSyntheticCaptureHarness(testfixture.SyntheticCDPScript(syntheticDetailRequest(), []byte("synthetic")))
	capture, err := harness.fetcher.FetchDetail(context.Background(), syntheticDetailRequest())
	if err != nil {
		t.Fatal(err)
	}
	_ = capture.Body.Close()
	if len(harness.page.gotoOptions) != 1 || harness.page.gotoOptions[0].Timeout == nil ||
		*harness.page.gotoOptions[0].Timeout != float64((120*time.Second)/time.Millisecond) {
		t.Fatalf("navigation options = %+v, want 120 second timeout", harness.page.gotoOptions)
	}
	operations := *harness.page.operations
	gotoIndex, enableIndex, cacheIndex := -1, -1, -1
	cacheDisabled := false
	for index, operation := range operations {
		switch operation {
		case "page.goto":
			gotoIndex = index
		case "cdp:Network.enable":
			enableIndex = index
		case "cdp:Network.setCacheDisabled":
			cacheIndex = index
		}
	}
	for _, command := range harness.session.commands {
		if command.method == "Network.setCacheDisabled" {
			cacheDisabled, _ = command.params["cacheDisabled"].(bool)
		}
	}
	if enableIndex < 0 || cacheIndex < 0 || gotoIndex < 0 || enableIndex > gotoIndex || cacheIndex > gotoIndex || !cacheDisabled {
		t.Fatalf("network/cache setup order = %v, cacheDisabled=%v", operations, cacheDisabled)
	}
}

func TestBodyKindDiagnosticsNeverCompleteRawDetail(t *testing.T) {
	body := io.NopCloser(strings.NewReader("diagnostic"))
	for _, test := range []struct {
		name     string
		kind     proto.BodyKind
		outcome  proto.FetchOutcome
		withBody bool
		want     bool
	}{
		{name: "HTTP entity", kind: proto.BodyKind_BODY_KIND_HTTP_ENTITY, outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS, withBody: true, want: true},
		{name: "serialized DOM", kind: proto.BodyKind_BODY_KIND_SERIALIZED_DOM, outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS, withBody: true},
		{name: "metadata only", kind: proto.BodyKind_BODY_KIND_METADATA_ONLY, outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS, withBody: true},
		{name: "unknown", kind: proto.BodyKind_BODY_KIND_UNKNOWN, outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS, withBody: true},
		{name: "unspecified", kind: proto.BodyKind_BODY_KIND_UNSPECIFIED, outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS, withBody: true},
		{name: "missing body", kind: proto.BodyKind_BODY_KIND_HTTP_ENTITY, outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS},
		{name: "failed entity", kind: proto.BodyKind_BODY_KIND_HTTP_ENTITY, outcome: proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE, withBody: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			observation := &proto.FetchObservation{BodyKind: test.kind, Outcome: test.outcome}
			var candidate io.ReadCloser
			if test.withBody {
				candidate = body
			}
			if got := rawDetailComplete(observation, candidate); got != test.want {
				t.Fatalf("rawDetailComplete() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestCaptureExactIdentityHandoffAndMediaDiscoveryUncertainty(t *testing.T) {
	for _, source := range []proto.Source{proto.Source_SOURCE_REA, proto.Source_SOURCE_DOMAIN} {
		t.Run(source.String(), func(t *testing.T) {
			listingID := "101"
			sourceName := "rea"
			requestedURL := "https://www.realestate.com.au/synthetic-101"
			if source == proto.Source_SOURCE_DOMAIN {
				listingID = "202"
				sourceName = "domain"
				requestedURL = "https://www.domain.com.au/synthetic-address-202"
			}
			listing := map[string]any{
				"listingId": listingID, "source": sourceName, "displayAddress": "1 Synthetic Street",
				"images": []any{map[string]any{"url": "https://media.example.invalid/front.jpg", "variant": "image/jpeg"}},
			}
			encoded, err := json.Marshal(listing)
			if err != nil {
				t.Fatal(err)
			}
			var body []byte
			if source == proto.Source_SOURCE_REA {
				body = append([]byte("<html><script>window.__PRERENDERED_STATE__ = "), append(encoded, []byte("</script></html>")...)...)
			} else {
				body = append([]byte("<html><script id=\"__NEXT_DATA__\">"), append(encoded, []byte("</script></html>")...)...)
			}
			request := syntheticDetailRequest()
			request.URL = requestedURL
			script := testfixture.SyntheticCDPScript(request, body)
			harness := newSyntheticCaptureHarness(script)
			capture, err := harness.fetcher.FetchDetail(context.Background(), request)
			if err != nil {
				t.Fatal(err)
			}
			capturedBody, err := io.ReadAll(capture.Body)
			if err != nil {
				t.Fatal(err)
			}
			target := &proto.ArchiveTarget{
				TargetId: request.TargetID, Source: source, ListingId: listingID,
				RequestedUrl: requestedURL, CanonicalUrl: requestedURL, MediaHosts: []string{"media.example.invalid"},
			}
			detail, err := extract.ParseDetail(target, &capture.Observation, capturedBody)
			if err != nil {
				t.Fatalf("exact captured identity did not reach extractor: %v", err)
			}
			if detail.Snapshot.GetSource() != source || detail.Snapshot.GetListingId() != listingID {
				t.Fatalf("snapshot identity = %+v", detail.Snapshot)
			}
			if err := extract.DiscoverMedia(&detail, target); err != nil || detail.Discovery != proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE {
				t.Fatalf("media discovery = %v, %v", detail.Discovery, err)
			}
			mismatched := &proto.FetchObservation{RequestedUrl: capture.Observation.GetRequestedUrl()}
			if source == proto.Source_SOURCE_REA {
				mismatched.FinalUrl = "https://www.realestate.com.au/other-999"
			} else {
				mismatched.FinalUrl = "https://www.domain.com.au/other-999"
			}
			if _, err := extract.ParseDetail(target, mismatched, capturedBody); !errors.Is(err, extract.ErrIdentityMismatch) {
				t.Fatalf("redirected listing identity error = %v, want exact mismatch", err)
			}

			listing["images"] = "unrecognized synthetic media shape"
			unknownEncoded, err := json.Marshal(listing)
			if err != nil {
				t.Fatal(err)
			}
			if source == proto.Source_SOURCE_REA {
				body = append([]byte("<html><script>window.__PRERENDERED_STATE__ = "), append(unknownEncoded, []byte("</script></html>")...)...)
			} else {
				body = append([]byte("<html><script id=\"__NEXT_DATA__\">"), append(unknownEncoded, []byte("</script></html>")...)...)
			}
			unknown, err := extract.ParseDetail(target, &capture.Observation, body)
			if err != nil {
				t.Fatal(err)
			}
			if err := extract.DiscoverMedia(&unknown, target); err != nil || unknown.Discovery != proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN {
				t.Fatalf("unknown media shape discovery = %v, %v; want uncertainty", unknown.Discovery, err)
			}
		})
	}
}

func assertCaptureFailure(t *testing.T, capture *fetch.DetailCapture, err error, class fetch.Class, outcome proto.FetchOutcome, retryable bool) {
	t.Helper()
	if err == nil {
		t.Fatalf("capture succeeded unexpectedly: %+v", &capture.Observation)
	}
	public := fetch.PublicErrorOf(err)
	if public.Class() != class || public.Retryable() != retryable {
		t.Fatalf("error = %v, want class %s retryable=%v", public, class, retryable)
	}
	if capture.Body != nil {
		t.Fatal("failed capture returned a selectable body")
	}
	observation := &capture.Observation
	if observation.GetOutcome() != outcome || observation.GetErrorClass() != string(class) ||
		observation.GetBodyKind() == proto.BodyKind_BODY_KIND_HTTP_ENTITY || rawDetailComplete(observation, capture.Body) {
		t.Fatalf("failed observation = %+v, want non-complete %s/%s", observation, outcome, class)
	}
}
