package weeklyreport

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/sashabaranov/go-openai"
)

// recordingOpenAI answers every chat completion with a valid narrative and
// keeps the request bodies it was sent.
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
			"content": `{"headline":"H","summary":"S","narrative":{},"faqs":[]}`,
		}}},
	})
}

func generatorAgainst(t *testing.T, api http.Handler) *LLMGenerator {
	t.Helper()
	srv := httptest.NewServer(api)
	t.Cleanup(srv.Close)
	cfg := openai.DefaultConfig("test-key")
	cfg.BaseURL = srv.URL
	g := NewLLMGenerator("test-key", "")
	g.openaiClient = openai.NewClientWithConfig(cfg)
	return g
}

// The draft and the amalgamation must reach the API with the production model.
// go-openai refuses some requests before sending them: from v1.41 it rejects
// any "gpt-5*" request whose temperature is neither unset nor 1. The 1.40 to
// 1.43 bump on 2026-10-24 therefore failed every narrative call locally, in
// both response formats, and every report from 2026-W44 was a data-only
// fallback. This test fails when a request the generator builds is refused by
// the client library, whatever the reason.
func TestGPTRequestsReachTheAPI(t *testing.T) {
	for _, tt := range []struct {
		phase       string
		temperature float32
	}{
		{"draft", draftTemperature},
		{"amalgamate", amalgamateTemperature},
	} {
		t.Run(tt.phase, func(t *testing.T) {
			api := &recordingOpenAI{}
			g := generatorAgainst(t, api)

			got, err := g.gptChatJSON(context.Background(), "system", "user", tt.temperature, tt.phase)
			if err != nil {
				t.Fatalf("gptChatJSON(%s): %v", g.openaiModel, err)
			}
			if got.Headline != "H" {
				t.Errorf("headline = %q, want the served one", got.Headline)
			}
			if len(api.bodies) != 1 {
				t.Fatalf("the API saw %d requests, want 1 (the json_schema call, no fallback)", len(api.bodies))
			}
			body := api.bodies[0]
			if body["model"] != g.openaiModel {
				t.Errorf("model = %v, want %s", body["model"], g.openaiModel)
			}
			if format, _ := body["response_format"].(map[string]any); format["type"] != "json_schema" {
				t.Errorf("response_format = %v, want json_schema", body["response_format"])
			}
		})
	}
}

// What is sent as the temperature, per model family.
func TestRequestTemperature(t *testing.T) {
	for _, tt := range []struct {
		model string
		want  float32
		sent  float32
	}{
		// Reasoning families: the client library refuses anything but unset or 1.
		{"gpt-5.2", 0.2, 0},
		{"gpt-5.2", 0.4, 0},
		{"gpt-5-mini", 0.2, 0},
		{"o3", 0.2, 0},
		{"o4-mini", 0.2, 0},
		{"o1", 0.2, 0},
		// Everything else keeps the temperature it was tuned with.
		{"gpt-4o", 0.2, 0.2},
		{"gpt-4.1", 0.4, 0.4},
	} {
		if got := requestTemperature(tt.model, tt.want); got != tt.sent {
			t.Errorf("requestTemperature(%q, %v) = %v, want %v", tt.model, tt.want, got, tt.sent)
		}
	}
}
