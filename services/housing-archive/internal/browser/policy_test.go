package browser

import (
	"errors"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/mxschmitt/playwright-go"
)

type syntheticPolicyCommand struct {
	method string
	params map[string]any
}

type syntheticPolicySession struct {
	mu         sync.Mutex
	handlers   map[string]any
	commands   []syntheticPolicyCommand
	operations *[]string
	fail       map[string]error
}

func (session *syntheticPolicySession) On(method string, handler any) {
	session.mu.Lock()
	defer session.mu.Unlock()
	session.handlers[method] = handler
}

func (session *syntheticPolicySession) Send(method string, params map[string]any) (any, error) {
	session.mu.Lock()
	defer session.mu.Unlock()
	session.commands = append(session.commands, syntheticPolicyCommand{method: method, params: params})
	*session.operations = append(*session.operations, "cdp:"+method)
	if err := session.fail[method]; err != nil {
		return nil, err
	}
	return map[string]any{}, nil
}

func (session *syntheticPolicySession) Detach() error { return nil }

func (session *syntheticPolicySession) pause(event map[string]any) {
	session.mu.Lock()
	handler := session.handlers["Fetch.requestPaused"]
	session.mu.Unlock()
	if handler == nil {
		panic("Fetch.requestPaused handler not installed")
	}
	handler.(func(map[string]any))(event)
}

func (session *syntheticPolicySession) snapshotCommands() []syntheticPolicyCommand {
	session.mu.Lock()
	defer session.mu.Unlock()
	return append([]syntheticPolicyCommand(nil), session.commands...)
}

type syntheticPolicyPage struct {
	operations *[]string
	gotoCalls  int
	timeout    float64
}

func (page *syntheticPolicyPage) Goto(_ string, options ...playwright.PageGotoOptions) (playwright.Response, error) {
	*page.operations = append(*page.operations, "page.goto")
	page.gotoCalls++
	if len(options) == 1 && options[0].Timeout != nil {
		page.timeout = *options[0].Timeout
	}
	return nil, nil
}
func (page *syntheticPolicyPage) Content() (string, error)                   { return "", nil }
func (page *syntheticPolicyPage) Close(...playwright.PageCloseOptions) error { return nil }

func newSyntheticPolicyHarness() (*syntheticPolicySession, *syntheticPolicyPage, *[]string) {
	operations := make([]string, 0, 8)
	session := &syntheticPolicySession{handlers: make(map[string]any), operations: &operations, fail: make(map[string]error)}
	page := &syntheticPolicyPage{operations: &operations}
	return session, page, &operations
}

func TestSubresourcePolicyDisablesCacheAndInterceptsBeforeNavigation(t *testing.T) {
	session, page, operations := newSyntheticPolicyHarness()
	if err := NavigateWithSubresourcePolicy(page, session, "frame-main", "https://detail.example.invalid/listing/1"); err != nil {
		t.Fatalf("NavigateWithSubresourcePolicy() error = %v", err)
	}
	wantOrder := []string{"cdp:Network.enable", "cdp:Network.setCacheDisabled", "cdp:Fetch.enable", "page.goto"}
	if !reflect.DeepEqual(*operations, wantOrder) {
		t.Fatalf("policy/navigation order = %v, want %v", *operations, wantOrder)
	}
	if page.gotoCalls != 1 || page.timeout != float64(fetch.NavigationTimeout/time.Millisecond) {
		t.Fatalf("navigation calls/timeout = %d/%v", page.gotoCalls, page.timeout)
	}
	var cacheDisabled, fetchEnabled bool
	for _, command := range session.snapshotCommands() {
		switch command.method {
		case "Network.setCacheDisabled":
			cacheDisabled, _ = command.params["cacheDisabled"].(bool)
		case "Fetch.enable":
			patterns, ok := command.params["patterns"].([]map[string]any)
			fetchEnabled = ok && len(patterns) == 1 && patterns[0]["urlPattern"] == "*"
		}
	}
	if !cacheDisabled || !fetchEnabled {
		t.Fatalf("cacheDisabled=%t fetchEnabled=%t; commands=%+v", cacheDisabled, fetchEnabled, session.snapshotCommands())
	}
}

func TestSubresourcePolicySyntheticRequestDecisions(t *testing.T) {
	for _, test := range []struct {
		name         string
		resourceType string
		frameID      string
		wantMethod   string
	}{
		{name: "main-frame Document", resourceType: "Document", frameID: "frame-main", wantMethod: "Fetch.continueRequest"},
		{name: "Script", resourceType: "Script", frameID: "frame-main", wantMethod: "Fetch.continueRequest"},
		{name: "Stylesheet", resourceType: "Stylesheet", frameID: "frame-main", wantMethod: "Fetch.continueRequest"},
		{name: "Image", resourceType: "Image", frameID: "frame-main", wantMethod: "Fetch.failRequest"},
		{name: "Media", resourceType: "Media", frameID: "frame-main", wantMethod: "Fetch.failRequest"},
		{name: "Video", resourceType: "Video", frameID: "frame-main", wantMethod: "Fetch.failRequest"},
		{name: "non-main-frame Document", resourceType: "Document", frameID: "frame-child", wantMethod: "Fetch.failRequest"},
		{name: "ambiguous Document frame", resourceType: "Document", frameID: "", wantMethod: "Fetch.failRequest"},
	} {
		t.Run(test.name, func(t *testing.T) {
			session, _, _ := newSyntheticPolicyHarness()
			if err := PrepareSubresourcePolicy(session, "frame-main"); err != nil {
				t.Fatal(err)
			}
			session.pause(map[string]any{"requestId": "request-synthetic", "resourceType": test.resourceType, "frameId": test.frameID})
			commands := session.snapshotCommands()
			last := commands[len(commands)-1]
			if last.method != test.wantMethod || last.params["requestId"] != "request-synthetic" {
				t.Fatalf("request decision = %+v, want %s", last, test.wantMethod)
			}
			if test.wantMethod == "Fetch.failRequest" && last.params["errorReason"] != "BlockedByClient" {
				t.Fatalf("blocked request errorReason = %v", last.params["errorReason"])
			}
		})
	}
}

func TestSubresourcePolicySetupFailurePreventsNavigation(t *testing.T) {
	for _, method := range []string{"Network.enable", "Network.setCacheDisabled", "Fetch.enable"} {
		t.Run(method, func(t *testing.T) {
			session, page, _ := newSyntheticPolicyHarness()
			session.fail[method] = errors.New("synthetic CDP failure with private URL")
			err := NavigateWithSubresourcePolicy(page, session, "frame-main", "https://detail.example.invalid/private")
			if !errors.Is(err, ErrSubresourcePolicy) {
				t.Fatalf("navigation policy error = %v, want ErrSubresourcePolicy", err)
			}
			if page.gotoCalls != 0 {
				t.Fatal("navigation proceeded after failed interception setup")
			}
		})
	}
}

func TestSubresourcePolicyRequiresMainFrameIdentity(t *testing.T) {
	session, page, _ := newSyntheticPolicyHarness()
	if err := NavigateWithSubresourcePolicy(page, session, "", "https://detail.example.invalid/listing/1"); !errors.Is(err, ErrSubresourcePolicy) {
		t.Fatalf("empty main-frame policy error = %v", err)
	}
	if page.gotoCalls != 0 || len(session.snapshotCommands()) != 0 {
		t.Fatal("ambiguous main-frame identity reached CDP or navigation")
	}
}
