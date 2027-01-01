package browser

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"strings"
	"sync"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/mxschmitt/playwright-go"
)

// capturePage and captureSession are the only archive-owned Playwright
// resources used by detail capture. The production factory returns Playwright's
// implementations; synthetic tests provide in-memory event scripts instead.
type capturePage interface {
	Goto(string, ...playwright.PageGotoOptions) (playwright.Response, error)
	Content() (string, error)
	Close(...playwright.PageCloseOptions) error
}

type captureSession interface {
	On(string, any)
	Send(string, map[string]any) (any, error)
	Detach() error
}

// OwnedPage is the limited ownership handoff exposed to the whole-invocation
// watchdog. It permits only idempotent asynchronous close of an archive page.
type OwnedPage interface {
	CloseAsync()
}

// ownedCapturePage serializes normal and deadline-initiated cleanup without
// waiting for an earlier blocking Close. The underlying page is closed at most
// once, and asynchronous cleanup can only target this archive-owned page.
type ownedCapturePage struct {
	page capturePage

	mu           sync.Mutex
	closeStarted bool
}

func newOwnedCapturePage(page capturePage) *ownedCapturePage {
	if owned, ok := page.(*ownedCapturePage); ok {
		return owned
	}
	return &ownedCapturePage{page: page}
}

func (page *ownedCapturePage) Goto(url string, options ...playwright.PageGotoOptions) (playwright.Response, error) {
	return page.page.Goto(url, options...)
}

func (page *ownedCapturePage) Content() (string, error) { return page.page.Content() }

func (page *ownedCapturePage) beginClose() bool {
	page.mu.Lock()
	defer page.mu.Unlock()
	if page.closeStarted {
		return false
	}
	page.closeStarted = true
	return true
}

func (page *ownedCapturePage) Close(options ...playwright.PageCloseOptions) error {
	if !page.beginClose() {
		return nil
	}
	return page.page.Close(options...)
}

func (page *ownedCapturePage) CloseAsync() {
	if !page.beginClose() {
		return
	}
	go func() { _ = page.page.Close() }()
}

type capturePageFactory func() (capturePage, captureSession, error)

// CDPDetailFetcher captures the final main-frame HTTP entity through one
// archive-owned page and CDP session. It never closes the browser or context
// supplied by the caller.
type CDPDetailFetcher struct {
	newPage   capturePageFactory
	pageOwner func(OwnedPage)
	now       func() time.Time
}

var _ fetch.DetailFetcher = (*CDPDetailFetcher)(nil)

// NewCDPDetailFetcher constructs the live Playwright adapter. Browser and
// browser-context ownership remain with the caller.
func NewCDPDetailFetcher(browserContext playwright.BrowserContext) *CDPDetailFetcher {
	return NewCDPDetailFetcherWithPageOwner(browserContext, nil)
}

// NewCDPDetailFetcherWithPageOwner hands each page to the invocation owner
// immediately after creation, before CDP session construction can block.
func NewCDPDetailFetcherWithPageOwner(browserContext playwright.BrowserContext, pageOwner func(OwnedPage)) *CDPDetailFetcher {
	fetcher := &CDPDetailFetcher{pageOwner: pageOwner}
	fetcher.newPage = func() (capturePage, captureSession, error) {
		page, err := browserContext.NewPage()
		if err != nil {
			return nil, nil, err
		}
		owned := newOwnedCapturePage(page)
		fetcher.adoptPage(owned)
		session, err := browserContext.NewCDPSession(page)
		if err != nil {
			_ = owned.Close()
			return nil, nil, err
		}
		return owned, session, nil
	}
	return fetcher
}

func (fetcher *CDPDetailFetcher) adoptPage(page OwnedPage) {
	if fetcher.pageOwner != nil {
		fetcher.pageOwner(page)
	}
}

// FetchDetail enables Network events and disables cache before navigating. CDP
// returns content-decoded HTTP entity bytes, so base64 transport decoding is the
// only decoding performed here; serialized DOM is never a fallback.
func (fetcher *CDPDetailFetcher) FetchDetail(ctx context.Context, request fetch.DetailRequest) (capture fetch.DetailCapture, resultErr error) {
	fetcher.initializeCapture(&capture, request)
	defer func() {
		capture.Observation.FinishedAtUnixMs = fetcher.currentTime().UnixMilli()
		if capture.Observation.FinishedAtUnixMs < capture.Observation.StartedAtUnixMs {
			capture.Observation.FinishedAtUnixMs = capture.Observation.StartedAtUnixMs
		}
	}()
	fail := func(class fetch.Class, outcome proto.FetchOutcome, cause error) {
		resultErr = failCapture(&capture, class, outcome, cause)
	}
	classify := func(err error) {
		resultErr = classifyCaptureError(&capture, err)
	}

	if err := ctx.Err(); err != nil {
		fail(fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, err)
		return
	}
	if fetcher.newPage == nil {
		fail(fetch.ClassBodyUnavailable, proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE, errCaptureFactory)
		return
	}
	rawPage, session, err := fetcher.newPage()
	if err != nil {
		classify(err)
		return
	}
	if rawPage == nil || session == nil {
		if session != nil {
			_ = session.Detach()
		}
		if rawPage != nil {
			_ = rawPage.Close()
		}
		fail(fetch.ClassBodyUnavailable, proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE, errCaptureFactory)
		return
	}
	page := newOwnedCapturePage(rawPage)
	fetcher.adoptPage(page)
	defer func() {
		_ = session.Detach()
		_ = page.Close()
	}()

	frameID, err := mainFrameID(session)
	if err != nil {
		classify(err)
		return
	}
	targetID, err := sessionTargetID(session)
	if err != nil {
		classify(err)
		return
	}
	tracker := newMainFrameTracker(frameID, targetID)
	for _, method := range []string{
		"Network.requestWillBeSent", "Network.responseReceived", "Network.loadingFinished", "Network.loadingFailed",
	} {
		method := method
		session.On(method, func(event map[string]any) { tracker.handle(method, event) })
	}
	if _, err := session.Send("Network.enable", map[string]any{}); err != nil {
		classify(err)
		return
	}
	if _, err := session.Send("Network.setCacheDisabled", map[string]any{"cacheDisabled": true}); err != nil {
		classify(err)
		return
	}

	navigationContext, cancel := context.WithTimeout(ctx, fetch.NavigationTimeout)
	defer cancel()
	timeout := float64(fetch.NavigationTimeout / time.Millisecond)
	err = navigateCapturePage(navigationContext, page, request.URL, playwright.PageGotoOptions{
		WaitUntil: playwright.WaitUntilStateLoad,
		Timeout:   &timeout,
	})
	if err != nil {
		classify(err)
		return
	}
	if err := navigationContext.Err(); err != nil {
		fail(fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, err)
		return
	}

	snapshot := tracker.snapshot()
	if snapshot.requestID != "" && !snapshot.finished && !snapshot.failed && !snapshot.ambiguous && !snapshot.tooManyRedirects {
		select {
		case <-tracker.done:
		case <-navigationContext.Done():
			fail(fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, navigationContext.Err())
			return
		}
	}
	snapshot = tracker.snapshot()
	applyMainFrameSnapshot(&capture, snapshot)
	switch {
	case snapshot.ambiguous:
		fail(fetch.ClassBodyAmbiguous, proto.FetchOutcome_FETCH_OUTCOME_BODY_AMBIGUOUS, errCaptureAmbiguous)
		return
	case snapshot.tooManyRedirects:
		fail(fetch.ClassTooManyRedirects, proto.FetchOutcome_FETCH_OUTCOME_TOO_MANY_REDIRECTS, errCaptureRedirects)
		return
	case !snapshot.ready || snapshot.response == nil:
		fail(fetch.ClassBodyUnavailable, proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE, errCaptureUnavailable)
		return
	}
	outcome, class, successful := fetch.ClassifyDetailHTTPStatus(snapshot.response.status)
	if outcome == proto.FetchOutcome_FETCH_OUTCOME_DELISTED {
		capture.Observation.Outcome = outcome
		capture.Observation.BodyKind = proto.BodyKind_BODY_KIND_UNKNOWN
		capture.Observation.ErrorClass = ""
		capture.Observation.DecodedSha256 = ""
		return
	}
	if !successful {
		fail(class, outcome, errCaptureHTTPStatus)
		return
	}

	response, err := session.Send("Network.getResponseBody", map[string]any{"requestId": snapshot.requestID})
	if err != nil {
		classify(err)
		return
	}
	if err := navigationContext.Err(); err != nil {
		fail(fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, err)
		return
	}
	result := stringMap(response)
	bodyText, ok := result["body"].(string)
	if !ok {
		fail(fetch.ClassBodyUnavailable, proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE, errCaptureUnavailable)
		return
	}
	base64Encoded, ok := result["base64Encoded"].(bool)
	if !ok {
		fail(fetch.ClassBodyAmbiguous, proto.FetchOutcome_FETCH_OUTCOME_BODY_AMBIGUOUS, errCaptureAmbiguous)
		return
	}
	capture.Observation.CdpBase64Encoded = base64Encoded
	var source io.Reader = strings.NewReader(bodyText)
	if base64Encoded {
		source = base64.NewDecoder(base64.StdEncoding, source)
	}
	var decoded bytes.Buffer
	hash := sha256.New()
	if err := fetch.ReadDetail(navigationContext, io.NopCloser(source), io.MultiWriter(&decoded, hash)); err != nil {
		class := fetch.PublicErrorOf(err).Class()
		fail(class, outcomeForCaptureClass(class), err)
		return
	}
	if decoded.Len() == 0 {
		fail(fetch.ClassBodyEmpty, proto.FetchOutcome_FETCH_OUTCOME_BODY_EMPTY, errCaptureEmpty)
		return
	}
	capture.Observation.DecodedSha256 = hex.EncodeToString(hash.Sum(nil))
	capture.Observation.Outcome = proto.FetchOutcome_FETCH_OUTCOME_SUCCESS
	capture.Observation.BodyKind = proto.BodyKind_BODY_KIND_HTTP_ENTITY
	capture.Observation.ErrorClass = ""
	capture.Body = io.NopCloser(bytes.NewReader(decoded.Bytes()))
	return
}

// navigateCapturePage applies the navigation deadline outside the driver call.
// A late Goto result is buffered and discarded; it is never adopted after the
// timeout has already been returned. Only the archive-owned page is closed.
func navigateCapturePage(ctx context.Context, page *ownedCapturePage, targetURL string, options playwright.PageGotoOptions) error {
	result := make(chan error, 1)
	go func() {
		_, err := page.Goto(targetURL, options)
		result <- err
	}()
	select {
	case err := <-result:
		if ctx.Err() != nil {
			page.CloseAsync()
			return ctx.Err()
		}
		return err
	case <-ctx.Done():
		page.CloseAsync()
		return ctx.Err()
	}
}

func (fetcher *CDPDetailFetcher) initializeCapture(capture *fetch.DetailCapture, request fetch.DetailRequest) {
	capture.Observation = proto.FetchObservation{
		ObservationId: request.RequestID, RunId: request.RunID, TargetId: request.TargetID,
		RequestCorrelationId: request.RequestID, RequestedUrl: request.URL, FinalUrl: request.URL,
		StartedAtUnixMs: fetcher.currentTime().UnixMilli(), BodyKind: proto.BodyKind_BODY_KIND_UNKNOWN,
	}
}

func (fetcher *CDPDetailFetcher) currentTime() time.Time {
	if fetcher.now != nil {
		return fetcher.now()
	}
	return time.Now()
}

func rawDetailComplete(observation *proto.FetchObservation, body io.ReadCloser) bool {
	return observation != nil && body != nil &&
		observation.GetOutcome() == proto.FetchOutcome_FETCH_OUTCOME_SUCCESS &&
		observation.GetBodyKind() == proto.BodyKind_BODY_KIND_HTTP_ENTITY
}

var (
	errCaptureFactory     = errors.New("capture resources unavailable")
	errCaptureAmbiguous   = errors.New("main-frame response ambiguous")
	errCaptureRedirects   = errors.New("navigation redirect limit exceeded")
	errCaptureUnavailable = errors.New("final response body unavailable")
	errCaptureEmpty       = errors.New("final response body empty")
	errCaptureHTTPStatus  = errors.New("final main-frame HTTP status is not successful")
)

func classifyCaptureError(capture *fetch.DetailCapture, err error) error {
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) || errors.Is(err, playwright.ErrTimeout) {
		return failCapture(capture, fetch.ClassTimeout, proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT, err)
	}
	return failCapture(capture, fetch.ClassBodyUnavailable, proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE, err)
}

func failCapture(capture *fetch.DetailCapture, class fetch.Class, outcome proto.FetchOutcome, cause error) error {
	if capture.Body != nil {
		_ = capture.Body.Close()
		capture.Body = nil
	}
	capture.Observation.Outcome = outcome
	if capture.Observation.BodyKind != proto.BodyKind_BODY_KIND_SERIALIZED_DOM &&
		capture.Observation.BodyKind != proto.BodyKind_BODY_KIND_METADATA_ONLY {
		capture.Observation.BodyKind = proto.BodyKind_BODY_KIND_UNKNOWN
	}
	capture.Observation.ErrorClass = string(class)
	capture.Observation.DecodedSha256 = ""
	return fetch.NewError(class, cause)
}

func outcomeForCaptureClass(class fetch.Class) proto.FetchOutcome {
	switch class {
	case fetch.ClassTimeout:
		return proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT
	case fetch.ClassBodyEmpty:
		return proto.FetchOutcome_FETCH_OUTCOME_BODY_EMPTY
	case fetch.ClassBodyAmbiguous:
		return proto.FetchOutcome_FETCH_OUTCOME_BODY_AMBIGUOUS
	case fetch.ClassBodyTooLarge:
		return proto.FetchOutcome_FETCH_OUTCOME_BODY_TOO_LARGE
	case fetch.ClassTooManyRedirects:
		return proto.FetchOutcome_FETCH_OUTCOME_TOO_MANY_REDIRECTS
	default:
		return proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE
	}
}

type captureResponse struct {
	url               string
	status            int32
	contentEncoding   string
	fromDiskCache     bool
	fromPrefetchCache bool
	fromServiceWorker bool
}

func (response *captureResponse) fromCache() bool {
	return response != nil && (response.fromDiskCache || response.fromPrefetchCache || response.fromServiceWorker)
}

type mainFrameSnapshot struct {
	requestID        string
	response         *captureResponse
	ready            bool
	finished         bool
	failed           bool
	ambiguous        bool
	tooManyRedirects bool
}

type mainFrameTracker struct {
	mu         sync.Mutex
	frameID    string
	targetID   string
	requestID  string
	loaderID   string
	finalURL   string
	redirects  int
	response   *captureResponse
	finished   bool
	failed     bool
	ambiguous  bool
	tooMany    bool
	done       chan struct{}
	doneClosed bool
}

func newMainFrameTracker(frameID, targetID string) *mainFrameTracker {
	return &mainFrameTracker{frameID: frameID, targetID: targetID, done: make(chan struct{})}
}

func (tracker *mainFrameTracker) handle(method string, event map[string]any) {
	tracker.mu.Lock()
	defer tracker.mu.Unlock()
	switch method {
	case "Network.requestWillBeSent":
		tracker.requestWillBeSent(event)
	case "Network.responseReceived":
		tracker.responseReceived(event)
	case "Network.loadingFinished":
		tracker.loadingFinished(event)
	case "Network.loadingFailed":
		tracker.loadingFailed(event)
	}
}

func (tracker *mainFrameTracker) requestWillBeSent(event map[string]any) {
	if !tracker.correlatedDocument(event) {
		return
	}
	requestID := stringValue(event["requestId"])
	if requestID == "" {
		return
	}
	request := stringMap(event["request"])
	requestURL := stringValue(request["url"])
	_, redirected := event["redirectResponse"]
	if tracker.requestID == "" {
		tracker.requestID = requestID
		tracker.loaderID = stringValue(event["loaderId"])
		tracker.finalURL = requestURL
		if redirected {
			tracker.redirects = 1
			tracker.tooMany = tracker.redirects > fetch.MaxNavigationRedirects
		}
		return
	}
	if tracker.requestID != requestID {
		tracker.ambiguous = true
		tracker.signalDone()
		return
	}
	if loaderID := stringValue(event["loaderId"]); tracker.loaderID != "" && loaderID != "" && tracker.loaderID != loaderID {
		tracker.ambiguous = true
		tracker.signalDone()
		return
	}
	if !redirected {
		if tracker.response != nil || tracker.finished || tracker.finalURL != requestURL {
			tracker.ambiguous = true
			tracker.signalDone()
		}
		return
	}
	tracker.redirects++
	if tracker.redirects > fetch.MaxNavigationRedirects {
		tracker.tooMany = true
	}
	tracker.finalURL = requestURL
	tracker.response = nil
	tracker.finished = false
	tracker.failed = false
}

func (tracker *mainFrameTracker) responseReceived(event map[string]any) {
	if tracker.requestID == "" || stringValue(event["requestId"]) != tracker.requestID || !tracker.correlatedDocument(event) {
		return
	}
	if tracker.response != nil || tracker.finished || tracker.failed {
		tracker.ambiguous = true
		tracker.signalDone()
		return
	}
	response := stringMap(event["response"])
	responseURL := stringValue(response["url"])
	status := numberValue(response["status"])
	if response == nil || responseURL == "" || status <= 0 {
		tracker.failed = true
		tracker.signalDone()
		return
	}
	if tracker.finalURL != "" && responseURL != "" && tracker.finalURL != responseURL {
		tracker.ambiguous = true
		tracker.signalDone()
		return
	}
	contentEncoding := headerValue(response["headers"], "content-encoding")
	if contentEncoding == "" {
		contentEncoding = "identity"
	}
	tracker.response = &captureResponse{
		url: responseURL, status: int32(status), contentEncoding: contentEncoding,
		fromDiskCache: boolValue(response["fromDiskCache"]), fromPrefetchCache: boolValue(response["fromPrefetchCache"]),
		fromServiceWorker: boolValue(response["fromServiceWorker"]),
	}
	if responseURL != "" {
		tracker.finalURL = responseURL
	}
}

func (tracker *mainFrameTracker) loadingFinished(event map[string]any) {
	if tracker.requestID == "" || stringValue(event["requestId"]) != tracker.requestID || !tracker.correlatedEvent(event) {
		return
	}
	tracker.finished = true
	tracker.signalDone()
}

func (tracker *mainFrameTracker) loadingFailed(event map[string]any) {
	if tracker.requestID == "" || stringValue(event["requestId"]) != tracker.requestID || !tracker.correlatedEvent(event) {
		return
	}
	tracker.failed = true
	tracker.signalDone()
}

func (tracker *mainFrameTracker) correlatedDocument(event map[string]any) bool {
	if resourceType := stringValue(event["type"]); resourceType != "" && resourceType != "Document" {
		return false
	}
	return stringValue(event["frameId"]) == tracker.frameID && tracker.correlatedEvent(event)
}

func (tracker *mainFrameTracker) correlatedEvent(event map[string]any) bool {
	if frameID := stringValue(event["frameId"]); frameID != "" && frameID != tracker.frameID {
		return false
	}
	if targetID := stringValue(event["targetId"]); targetID != "" && targetID != tracker.targetID {
		return false
	}
	return true
}

func (tracker *mainFrameTracker) signalDone() {
	if !tracker.doneClosed {
		close(tracker.done)
		tracker.doneClosed = true
	}
}

func (tracker *mainFrameTracker) snapshot() mainFrameSnapshot {
	tracker.mu.Lock()
	defer tracker.mu.Unlock()
	snapshot := mainFrameSnapshot{
		requestID: tracker.requestID, finished: tracker.finished, failed: tracker.failed,
		ambiguous: tracker.ambiguous, tooManyRedirects: tracker.tooMany,
	}
	if tracker.response != nil {
		response := *tracker.response
		snapshot.response = &response
	}
	snapshot.ready = snapshot.requestID != "" && snapshot.response != nil && snapshot.finished &&
		!snapshot.failed && !snapshot.ambiguous && !snapshot.tooManyRedirects
	return snapshot
}

func applyMainFrameSnapshot(capture *fetch.DetailCapture, snapshot mainFrameSnapshot) {
	if snapshot.response == nil {
		return
	}
	capture.Observation.FinalUrl = snapshot.response.url
	status := snapshot.response.status
	capture.Observation.HttpStatus = &status
	capture.Observation.ContentEncoding = snapshot.response.contentEncoding
	capture.Observation.CdpFromCache = snapshot.response.fromCache()
}

func mainFrameID(session captureSession) (string, error) {
	result, err := session.Send("Page.getFrameTree", map[string]any{})
	if err != nil {
		return "", err
	}
	frameTree := stringMap(stringMap(result)["frameTree"])
	frame := stringMap(frameTree["frame"])
	frameID := stringValue(frame["id"])
	if frameID == "" {
		return "", errCaptureUnavailable
	}
	return frameID, nil
}

func sessionTargetID(session captureSession) (string, error) {
	result, err := session.Send("Target.getTargetInfo", map[string]any{})
	if err != nil {
		return "", err
	}
	info := stringMap(stringMap(result)["targetInfo"])
	targetID := stringValue(info["targetId"])
	if targetID == "" {
		return "", errCaptureUnavailable
	}
	return targetID, nil
}

func stringMap(value any) map[string]any {
	if object, ok := value.(map[string]any); ok {
		return object
	}
	return nil
}

func stringValue(value any) string {
	text, _ := value.(string)
	return text
}

func boolValue(value any) bool {
	boolean, _ := value.(bool)
	return boolean
}

func numberValue(value any) float64 {
	switch number := value.(type) {
	case float64:
		return number
	case float32:
		return float64(number)
	case int:
		return float64(number)
	case int32:
		return float64(number)
	case int64:
		return float64(number)
	case jsonNumber:
		value, _ := number.Float64()
		return value
	default:
		return 0
	}
}

type jsonNumber interface {
	Float64() (float64, error)
}

func headerValue(value any, name string) string {
	for key, value := range stringMap(value) {
		if strings.EqualFold(key, name) {
			switch header := value.(type) {
			case string:
				return header
			case []any:
				if len(header) != 0 {
					return stringValue(header[0])
				}
			case []string:
				if len(header) != 0 {
					return header[0]
				}
			}
		}
	}
	return ""
}
