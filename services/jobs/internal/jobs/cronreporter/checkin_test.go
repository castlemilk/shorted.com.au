package cronreporter

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestKubernetesTerminalTimesSurviveDelayedDelivery(t *testing.T) {
	start := time.Date(2026, 12, 15, 19, 40, 0, 0, time.UTC)
	end := start.Add(40*time.Minute + 4*time.Second)
	for _, tc := range []struct {
		condition, route string
	}{
		{"Complete", "complete"}, {"Failed", "fail"},
	} {
		t.Run(tc.route, func(t *testing.T) {
			j := newJob("daily-1", "daily", &start, kjobCondition{Type: tc.condition, Status: "True", LastTransitionTime: end})
			if tc.condition == "Complete" {
				j.Status.CompletionTime = &end
				j.Status.Conditions[0].LastTransitionTime = end.Add(2 * time.Second)
			}
			var count atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				var body struct {
					RunID    string `json:"run_id"`
					Duration int64  `json:"duration_ms"`
					Evidence struct {
						Start time.Time `json:"started_at"`
						End   time.Time `json:"ended_at"`
					} `json:"evidence"`
				}
				if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
					t.Error(err)
				}
				if req.URL.Path != "/"+tc.route || req.Header.Get("Idempotency-Key") != "uid-daily-1:"+tc.route || body.RunID != "daily-1" {
					t.Error("terminal identity changed")
				}
				if !body.Evidence.Start.Equal(start) || !body.Evidence.End.Equal(end) || body.Duration != end.Sub(start).Milliseconds() {
					t.Errorf("expected job interval, got %+v", body)
				}
				if count.Add(1) == 1 {
					w.WriteHeader(http.StatusServiceUnavailable)
					return
				}
				w.WriteHeader(http.StatusNoContent)
			}))
			defer server.Close()
			k := &fakeCluster{jobs: []kjob{j}}
			r := testReporter(k, newHTTPSender(), map[string]string{"daily": server.URL})
			now := end.Add(41 * time.Minute)
			r.now = func() time.Time { return now }
			r.tick(t.Context())
			if k.annotations["daily-1"][annEnd] != "" {
				t.Fatal("marked a rejected event as delivered")
			}
			now = now.Add(time.Minute)
			r.tick(t.Context())
			r.tick(t.Context())
			if count.Load() != 2 || k.annotations["daily-1"][annEnd] != tc.route {
				t.Fatalf("calls=%d annotations=%v", count.Load(), k.annotations)
			}
		})
	}
}

func TestJobTimingUsesOnlyObservedTimes(t *testing.T) {
	for _, start := range []*time.Time{nil, {}, new(t0.Add(time.Second))} {
		var c checkin
		c.setJobTiming(start, t0)
		if c.DurationMs != 0 || c.Evidence == nil || c.Evidence.StartedAt != nil || !c.Evidence.EndedAt.Equal(t0) {
			t.Fatal("expected only the terminal time")
		}
	}
	var c checkin
	c.setJobTiming(&t0, time.Time{})
	if c.Evidence != nil || c.DurationMs != 0 {
		t.Fatal("unexpected interval without a finish")
	}
	c.setJobTiming(&t0, t0)
	if c.Evidence == nil || c.Evidence.StartedAt == nil || !c.Evidence.StartedAt.Equal(c.Evidence.EndedAt) {
		t.Fatal("lost measured zero")
	}
}

func TestLongFailureReasonFitsTelemetryRequest(t *testing.T) {
	const prefixLength = 254
	prefix := strings.Repeat("a", prefixLength)
	reason := prefix + "終" + strings.Repeat("z", 100)
	diagnostic := "container failed before completing the export"
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body checkinBody
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode check-in: %v", err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if body.Evidence != nil {
			t.Error("invented timing for a check-in without a job interval")
		}
		if len(body.TerminalReason) > 255 {
			t.Errorf("terminal reason exceeds Telesis limit: %d bytes", len(body.TerminalReason))
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if body.TerminalReason != prefix || body.DiagnosticExcerpt != diagnostic {
			t.Errorf("unexpected check-in reason or diagnostic")
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer receiver.Close()
	err := newHTTPSender().Send(context.Background(), receiver.URL, checkin{
		State: stateFail, RunID: "weekly-report-generator-test", TerminalReason: reason, Diagnostic: diagnostic,
	})
	if err != nil {
		t.Fatal(err)
	}
}
