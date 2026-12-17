package testfixture

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

func TestFixtureDetailFetcherDeterministic(t *testing.T) {
	request := fetch.DetailRequest{
		RunID:     "run-synthetic",
		TargetID:  "target-synthetic",
		RequestID: "request-synthetic",
		URL:       "https://detail.example.invalid/listing/synthetic",
	}
	body := []byte(`{"source":"synthetic","listingId":"synthetic-listing"}`)
	fetcher := &DetailFetcher{MediaDiscovery: "complete", Body: body}

	first, err := fetcher.FetchDetail(context.Background(), request)
	if err != nil {
		t.Fatalf("first detail fetch: %v", err)
	}
	firstBody, err := io.ReadAll(first.Body)
	if err != nil {
		t.Fatalf("read first body: %v", err)
	}
	if err := first.Body.Close(); err != nil {
		t.Fatalf("close first body: %v", err)
	}
	second, err := fetcher.FetchDetail(context.Background(), request)
	if err != nil {
		t.Fatalf("second detail fetch: %v", err)
	}
	secondBody, err := io.ReadAll(second.Body)
	if err != nil {
		t.Fatalf("read second body: %v", err)
	}
	if err := second.Body.Close(); err != nil {
		t.Fatalf("close second body: %v", err)
	}

	if !bytes.Equal(firstBody, body) || !bytes.Equal(secondBody, body) {
		t.Fatalf("detail bodies differ: first %q second %q want %q", firstBody, secondBody, body)
	}
	if first.MediaDiscovery != "complete" || second.MediaDiscovery != "complete" {
		t.Fatalf("media discovery = %q and %q, want complete", first.MediaDiscovery, second.MediaDiscovery)
	}
	observation := &first.Observation
	if observation.GetObservationId() != request.RequestID || observation.GetRunId() != request.RunID || observation.GetTargetId() != request.TargetID || observation.GetRequestCorrelationId() != request.RequestID {
		t.Fatalf("observation IDs not correlated: %+v", observation)
	}
	if observation.GetRequestedUrl() != request.URL || observation.GetFinalUrl() != request.URL {
		t.Fatalf("private observation URLs not preserved: %+v", observation)
	}
	if observation.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_SUCCESS || observation.GetBodyKind() != proto.BodyKind_BODY_KIND_HTTP_ENTITY || observation.GetHttpStatus() != 200 {
		t.Fatalf("unexpected successful observation: %+v", observation)
	}
	requests := fetcher.Requests()
	if len(requests) != 2 || !reflect.DeepEqual(requests[0], request) || !reflect.DeepEqual(requests[1], request) {
		t.Fatalf("recorded requests = %+v, want two identical requests", requests)
	}
}

func TestFixtureMediaFetcherDeterministic(t *testing.T) {
	body := []byte{0xff, 0xd8, 0xff, 0xd9}
	request := fetch.MediaRequest{
		RunID:         "run-synthetic",
		TargetID:      "target-synthetic",
		ObservationID: "observation-synthetic",
		URL:           "https://media.example.invalid/synthetic.jpg",
		Referer:       "https://detail.example.invalid/listing/synthetic",
		DeclaredMIME:  "image/jpeg",
	}
	fetcher := &MediaFetcher{Body: body, Result: fetch.MediaResult{ContentEncoding: "identity"}}

	var first bytes.Buffer
	firstResult, err := fetcher.FetchMedia(context.Background(), request, &first)
	if err != nil {
		t.Fatalf("first media fetch: %v", err)
	}
	var second bytes.Buffer
	secondResult, err := fetcher.FetchMedia(context.Background(), request, &second)
	if err != nil {
		t.Fatalf("second media fetch: %v", err)
	}
	if !bytes.Equal(first.Bytes(), body) || !bytes.Equal(second.Bytes(), body) {
		t.Fatalf("media bytes differ: first %x second %x", first.Bytes(), second.Bytes())
	}
	for _, result := range []fetch.MediaResult{firstResult, secondResult} {
		if result.Status != 200 || result.MIME != "image/jpeg" || result.ContentEncoding != "identity" {
			t.Fatalf("unexpected media result: %+v", result)
		}
	}
	requests := fetcher.Requests()
	if len(requests) != 2 || !reflect.DeepEqual(requests[0], request) || !reflect.DeepEqual(requests[1], request) {
		t.Fatalf("recorded requests = %+v, want two identical requests", requests)
	}
}

func TestFixtureErrorsAreSanitized(t *testing.T) {
	const (
		credentials = "synthetic-user:synthetic-password"
		privateURL  = "https://" + credentials + "@detail.example.invalid/private"
		webSocket   = "ws://" + credentials + "@127.0.0.1:9222/devtools/browser/private"
	)
	raw := errors.New("synthetic address=1 Secret Fixture Way url=" + privateURL + " driver=" + webSocket)

	detail := &DetailFetcher{Err: fetch.NewError(fetch.ClassBlocked, raw)}
	_, detailErr := detail.FetchDetail(context.Background(), fetch.DetailRequest{URL: privateURL})
	media := &MediaFetcher{Err: fetch.NewError(fetch.ClassHostRefused, raw)}
	_, mediaErr := media.FetchMedia(context.Background(), fetch.MediaRequest{URL: privateURL}, io.Discard)

	for _, err := range []error{detailErr, mediaErr} {
		if err == nil {
			t.Fatal("fixture returned nil error")
		}
		for _, secret := range []string{credentials, privateURL, webSocket, "1 Secret Fixture Way"} {
			if strings.Contains(err.Error(), secret) {
				t.Fatalf("fixture error %q contains private string %q", err, secret)
			}
		}
	}
	detailPublic := fetch.PublicErrorOf(detailErr)
	mediaPublic := fetch.PublicErrorOf(mediaErr)
	if detailPublic.Class() != fetch.ClassBlocked || mediaPublic.Class() != fetch.ClassHostRefused {
		t.Fatalf("fixture classes were not preserved: detail=%v media=%v", detailErr, mediaErr)
	}
	if detailPublic.Category() != fetch.CategoryDetail || mediaPublic.Category() != fetch.CategoryMedia {
		t.Fatalf("fixture categories are not operation-aware: detail=%s media=%s", detailPublic.Category(), mediaPublic.Category())
	}
}

func TestFixtureMediaCancellationUsesMediaCategory(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	fetcher := &MediaFetcher{}
	_, err := fetcher.FetchMedia(ctx, fetch.MediaRequest{}, io.Discard)
	if err == nil {
		t.Fatal("canceled media fetch returned nil error")
	}
	public := fetch.PublicErrorOf(err)
	if public.Class() != fetch.ClassTimeout || public.Category() != fetch.CategoryMedia {
		t.Fatalf("canceled media fetch = %v, want timeout/media", public)
	}
}

func TestFixtureCDPScriptsAreSyntheticAndIsolated(t *testing.T) {
	request := fetch.DetailRequest{
		TargetID: "target-synthetic",
		URL:      "https://detail.example.invalid/listing/synthetic",
	}
	body := []byte("synthetic HTTP entity")
	script := SyntheticCDPScript(request, body)
	methods := make([]string, 0, len(script.Events))
	for _, event := range script.Events {
		methods = append(methods, event.Method)
		if strings.Contains(event.URL, "realestate.com.au") || strings.Contains(event.URL, "domain.com.au") {
			t.Fatalf("live portal URL in synthetic event: %+v", event)
		}
	}
	wantMethods := []string{"Network.requestWillBeSent", "Network.responseReceived", "Network.loadingFinished"}
	if !reflect.DeepEqual(methods, wantMethods) {
		t.Fatalf("methods = %v, want %v", methods, wantMethods)
	}
	if !bytes.Equal(script.ResponseBody.Body, body) || script.ResponseBody.Base64Encoded {
		t.Fatalf("unexpected response body: %+v", script.ResponseBody)
	}

	script.Events[0].URL = "https://mutated.example.invalid/"
	script.ResponseBody.Body[0] = 'X'
	fetcher := &DetailFetcher{Body: body, Script: script}
	fresh := fetcher.CDPScript(request)
	if fresh.Events[0].URL != "https://mutated.example.invalid/" {
		t.Fatalf("configured script was not retained: %+v", fresh.Events[0])
	}
	fresh.Events[0].URL = "https://second-mutation.example.invalid/"
	fresh.ResponseBody.Body[0] = 'Y'
	again := fetcher.CDPScript(request)
	if again.Events[0].URL != "https://mutated.example.invalid/" || again.ResponseBody.Body[0] != 'X' {
		t.Fatal("CDP script snapshots share mutable events or bytes")
	}

	encoded := SyntheticCDPScript(request, body)
	encoded.ResponseBody = CDPResponseBody{
		Body:          []byte(base64.StdEncoding.EncodeToString(body)),
		Base64Encoded: true,
	}
	decoded, err := base64.StdEncoding.DecodeString(string(encoded.ResponseBody.Body))
	if err != nil || !bytes.Equal(decoded, body) || !encoded.ResponseBody.Base64Encoded {
		t.Fatalf("synthetic base64 response does not round-trip: decoded=%q err=%v", decoded, err)
	}
}

func TestFixtureUsesConfiguredScriptByDefault(t *testing.T) {
	request := fetch.DetailRequest{TargetID: "target-synthetic", URL: "https://detail.example.invalid/synthetic"}
	fetcher := &DetailFetcher{Body: []byte("body")}
	first := fetcher.CDPScript(request)
	second := fetcher.CDPScript(request)
	if !reflect.DeepEqual(first, second) {
		t.Fatalf("default scripts differ: first=%+v second=%+v", first, second)
	}
	if len(first.Events) != 3 || !bytes.Equal(first.ResponseBody.Body, []byte("body")) {
		t.Fatalf("default script is incomplete: %+v", first)
	}
}
