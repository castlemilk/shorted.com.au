package browser

import (
	"errors"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/mxschmitt/playwright-go"
)

// ErrSubresourcePolicy reports fail-closed cache/interception setup without
// exposing driver details or the requested URL.
var ErrSubresourcePolicy = errors.New("subresource_policy_failed")

// PrepareSubresourcePolicy disables browser cache and intercepts all requests.
// The handler is installed before Fetch.enable so no paused event can race the
// policy. Only the identified main-frame Document is allowed among Documents;
// automatic image, media and video retrieval is always blocked.
func PrepareSubresourcePolicy(session captureSession, mainFrameID string) error {
	if session == nil || mainFrameID == "" {
		return ErrSubresourcePolicy
	}
	session.On("Fetch.requestPaused", func(event map[string]any) {
		requestID := stringValue(event["requestId"])
		if requestID == "" {
			return
		}
		resourceType := stringValue(event["resourceType"])
		frameID := stringValue(event["frameId"])
		allow := true
		switch resourceType {
		case "Document":
			allow = frameID != "" && frameID == mainFrameID
		case "Image", "Media", "Video":
			allow = false
		}
		if allow {
			_, _ = session.Send("Fetch.continueRequest", map[string]any{"requestId": requestID})
			return
		}
		_, _ = session.Send("Fetch.failRequest", map[string]any{
			"requestId": requestID, "errorReason": "BlockedByClient",
		})
	})
	for _, command := range []struct {
		method string
		params map[string]any
	}{
		{method: "Network.enable", params: map[string]any{}},
		{method: "Network.setCacheDisabled", params: map[string]any{"cacheDisabled": true}},
		{method: "Fetch.enable", params: map[string]any{
			"patterns": []map[string]any{{"urlPattern": "*"}},
		}},
	} {
		if _, err := session.Send(command.method, command.params); err != nil {
			return ErrSubresourcePolicy
		}
	}
	return nil
}

// NavigateWithSubresourcePolicy completes cache and Fetch setup before the
// page's bounded navigation. The independent hard watchdog belongs to
// BrowserWatchdog, because Playwright can ignore both contexts and GotoTimeout.
func NavigateWithSubresourcePolicy(page capturePage, session captureSession, mainFrameID, targetURL string) error {
	if page == nil {
		return ErrSubresourcePolicy
	}
	if err := PrepareSubresourcePolicy(session, mainFrameID); err != nil {
		return err
	}
	timeout := float64(fetch.NavigationTimeout / time.Millisecond)
	_, err := page.Goto(targetURL, playwright.PageGotoOptions{
		WaitUntil: playwright.WaitUntilStateLoad,
		Timeout:   &timeout,
	})
	if err == nil {
		return nil
	}
	if errors.Is(err, playwright.ErrTimeout) {
		return fetch.NewError(fetch.ClassTimeout, err)
	}
	return fetch.NewError(fetch.ClassBodyUnavailable, err)
}
