package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// TestCrawlPurgeRequestJSON guards the wire contract between the collector's
// -mode purge request and brandbrain's crawlJobPurgeRequest handler fields.
func TestCrawlPurgeRequestJSON(t *testing.T) {
	b, err := json.Marshal(crawlPurgeRequest{
		Source:   "both",
		Statuses: []string{"pending", "in_progress"},
		DryRun:   false,
	})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	s := string(b)
	for _, want := range []string{`"source":"both"`, `"statuses":["pending","in_progress"]`, `"dry_run":false`} {
		if !strings.Contains(s, want) {
			t.Errorf("purge request JSON missing %s\n got: %s", want, s)
		}
	}
	// kind/tier/job_ids are omitempty — absent when unset, preserving the legacy
	// criteria-based purge used by -mode purge and MCP.
	if strings.Contains(s, `"kind"`) || strings.Contains(s, `"tier"`) || strings.Contains(s, `"job_ids"`) {
		t.Errorf("unset kind/tier/job_ids should be omitted: %s", s)
	}
}

func TestPruneExpiredDispatches_BatchesAndEmpty(t *testing.T) {
	ids := func(n int) []string {
		out := make([]string, n)
		for i := range out {
			out[i] = fmt.Sprintf("job-%04d", i)
		}
		return out
	}

	for _, tc := range []struct {
		name      string
		idCount   int
		wantCalls int
		wantSizes []int
	}{
		{name: "empty", idCount: 0, wantCalls: 0},
		{name: "one", idCount: 1, wantCalls: 1, wantSizes: []int{1}},
		{name: "full batch", idCount: 500, wantCalls: 1, wantSizes: []int{500}},
		{name: "split batch", idCount: 501, wantCalls: 2, wantSizes: []int{500, 1}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			input := ids(tc.idCount)
			var gotIDs []string
			var gotSizes []int
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body crawlPurgeRequest
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Errorf("decode request: %v", err)
					http.Error(w, "bad request", http.StatusBadRequest)
					return
				}
				gotIDs = append(gotIDs, body.JobIDs...)
				gotSizes = append(gotSizes, len(body.JobIDs))
				_ = json.NewEncoder(w).Encode(crawlPurgeResponse{Purged: len(body.JobIDs), DryRun: false})
			}))
			defer srv.Close()

			client := newBrandbrainIDTokenClient(srv.URL, testIDTokens())
			pruned, err := pruneExpiredDispatches(context.Background(), client, input)
			if err != nil {
				t.Fatalf("pruneExpiredDispatches: %v", err)
			}
			if len(gotSizes) != tc.wantCalls {
				t.Fatalf("HTTP calls = %d, want %d", len(gotSizes), tc.wantCalls)
			}
			if !reflect.DeepEqual(gotSizes, tc.wantSizes) {
				t.Errorf("batch sizes = %v, want %v", gotSizes, tc.wantSizes)
			}
			if !slices.Equal(gotIDs, input) {
				t.Errorf("job IDs were reordered or changed")
			}
			if pruned != tc.idCount {
				t.Errorf("pruned = %d, want sum of response counts %d", pruned, tc.idCount)
			}
		})
	}

	t.Run("error keeps earlier count and stops later batches", func(t *testing.T) {
		const inputCount = 1001
		var calls int
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls++
			if calls == 2 {
				http.Error(w, "refused", http.StatusBadRequest)
				return
			}
			_, _ = w.Write([]byte(`{"purged":17,"dry_run":false}`))
		}))
		defer srv.Close()

		client := newBrandbrainIDTokenClient(srv.URL, testIDTokens())
		pruned, err := pruneExpiredDispatches(context.Background(), client, ids(inputCount))
		if err == nil {
			t.Fatal("expected the non-2xx batch to return an error")
		}
		if pruned != 17 {
			t.Errorf("pruned = %d, want the earlier successful response count 17", pruned)
		}
		if calls != 2 {
			t.Errorf("HTTP calls = %d, want 2 (the final batch must not run)", calls)
		}
	})
}
