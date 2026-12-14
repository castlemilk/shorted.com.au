package enrichment

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/sashabaranov/go-openai"

	shortsv1alpha1 "github.com/castlemilk/shorted.com.au/services/gen/proto/go/shorts/v1alpha1"
)

// recordingOpenAI answers every chat completion with an empty JSON object,
// which every call site here parses, and keeps the request bodies it was sent.
type recordingOpenAI struct {
	mu     sync.Mutex
	bodies []map[string]any
}

func (r *recordingOpenAI) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	raw, _ := io.ReadAll(req.Body)
	var body map[string]any
	_ = json.Unmarshal(raw, &body)
	r.mu.Lock()
	r.bodies = append(r.bodies, body)
	r.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"choices": []map[string]any{{"message": map[string]any{
			"role":    "assistant",
			"content": `{}`,
		}}},
	})
}

func (r *recordingOpenAI) seen() []map[string]any {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]map[string]any(nil), r.bodies...)
}

// clientAgainst is the production client (NewOpenAIGPTClient, so the model is
// whatever production would use for OPENAI_MODEL=model) pointed at api.
func clientAgainst(t *testing.T, api http.Handler, model string) *OpenAIGPTClient {
	t.Helper()
	t.Setenv("OPENAI_MODEL", model)
	srv := httptest.NewServer(api)
	t.Cleanup(srv.Close)
	c, err := NewOpenAIGPTClient("test-key")
	if err != nil {
		t.Fatalf("NewOpenAIGPTClient: %v", err)
	}
	cfg := openai.DefaultConfig("test-key")
	cfg.BaseURL = srv.URL
	c.client = openai.NewClientWithConfig(cfg)
	return c
}

// gptCallSites is every chat request this package builds for OpenAI.
var gptCallSites = []struct {
	name string
	// tuned is the temperature the call site asks for.
	tuned float64
	call  func(ctx context.Context, c *OpenAIGPTClient) error
}{
	{"EnrichCompany", 0.2, func(ctx context.Context, c *OpenAIGPTClient) error {
		_, err := c.EnrichCompany(ctx, "BHP", "BHP Group", "Mining", "https://bhp.com", "", nil, nil)
		return err
	}},
	{"EvaluateQuality", 0, func(ctx context.Context, c *OpenAIGPTClient) error {
		_, err := c.EvaluateQuality(ctx, "BHP", &shortsv1alpha1.EnrichmentData{})
		return err
	}},
	{"DiscoverWebsite", 0, func(ctx context.Context, c *OpenAIGPTClient) error {
		_, err := c.DiscoverWebsite(ctx, "BHP", "BHP Group", "Mining")
		return err
	}},
	{"ExtractPeopleFromText", 0.1, func(ctx context.Context, c *OpenAIGPTClient) error {
		_, err := c.ExtractPeopleFromText(ctx, "BHP", "BHP Group", "Our leadership team")
		return err
	}},
	{"GenerateStateExposure", 0.1, func(ctx context.Context, c *OpenAIGPTClient) error {
		_, err := c.GenerateStateExposure(ctx, StateExposureCompanyInput{StockCode: "BHP", CompanyName: "BHP Group"})
		return err
	}},
}

// Every request must reach the API with the production default model.
// go-openai validates a chat request before sending it and, from v1.41, refuses
// any "o1", "o3", "o4" or "gpt-5" model whose temperature is neither unset nor
// 1. The 1.40 to 1.43 bump on 2026-10-24 therefore failed EnrichCompany (0.2),
// ExtractPeopleFromText (0.1) and GenerateStateExposure (0.1) inside the
// process: no request left it, and the processor stored its minimal fallback
// for every company. EvaluateQuality and DiscoverWebsite ask for 0, which the
// library treats as unset, and were never refused. This test fails when a
// request this package builds is refused by the client library, whatever the
// reason.
func TestGPTRequestsReachTheAPI(t *testing.T) {
	for _, site := range gptCallSites {
		t.Run(site.name, func(t *testing.T) {
			api := &recordingOpenAI{}
			c := clientAgainst(t, api, "") // unset: the production default

			if err := site.call(context.Background(), c); err != nil {
				t.Fatalf("%s(%s): %v", site.name, c.model, err)
			}
			bodies := api.seen()
			if len(bodies) != 1 {
				t.Fatalf("the API saw %d requests, want 1", len(bodies))
			}
			if bodies[0]["model"] != c.model {
				t.Errorf("model = %v, want %s", bodies[0]["model"], c.model)
			}
			if got, sent := bodies[0]["temperature"]; sent {
				t.Errorf("temperature = %v was sent to %s, want it omitted", got, c.model)
			}
		})
	}
}

// A model outside the restricted families keeps the temperature each call site
// was tuned with.
func TestGPTRequestsKeepTheTemperatureForOtherModels(t *testing.T) {
	for _, site := range gptCallSites {
		t.Run(site.name, func(t *testing.T) {
			api := &recordingOpenAI{}
			c := clientAgainst(t, api, "gpt-4o")

			if err := site.call(context.Background(), c); err != nil {
				t.Fatalf("%s(%s): %v", site.name, c.model, err)
			}
			bodies := api.seen()
			if len(bodies) != 1 {
				t.Fatalf("the API saw %d requests, want 1", len(bodies))
			}
			got, sent := bodies[0]["temperature"]
			if site.tuned == 0 {
				if sent {
					t.Errorf("temperature = %v was sent, want it omitted (the call site asks for 0)", got)
				}
				return
			}
			// The request carries a float32; compare at that precision.
			if f, ok := got.(float64); !ok || float32(f) != float32(site.tuned) {
				t.Errorf("temperature = %v, want %v", got, site.tuned)
			}
		})
	}
}
