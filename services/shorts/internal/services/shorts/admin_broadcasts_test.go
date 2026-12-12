package shorts

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

type fakeAdminBroadcastsStore struct {
	items        []shortsstore.Broadcast
	createdCalls int
	lastCreated  shortsstore.Broadcast
}

func (f *fakeAdminBroadcastsStore) CreateBroadcastDraft(b shortsstore.Broadcast) (string, error) {
	f.createdCalls++
	f.lastCreated = b
	for _, existing := range f.items {
		if b.SourceRef != "" && existing.Type == b.Type && existing.SourceRef == b.SourceRef {
			return "", nil
		}
	}
	b.ID = "draft-123"
	b.Status = "draft"
	f.items = append([]shortsstore.Broadcast{b}, f.items...)
	return b.ID, nil
}

func (f *fakeAdminBroadcastsStore) ListBroadcasts(_ int) ([]shortsstore.Broadcast, error) {
	return f.items, nil
}

func TestAdminBroadcastsHandler_PostCreatesDraftOnly(t *testing.T) {
	store := &fakeAdminBroadcastsStore{}
	h := adminBroadcastsHandler(store)

	payload := map[string]string{
		"type":      "weekly_report",
		"subject":   "  ASX Short-Squeeze Digest — Week of 12 May  ",
		"htmlBody":  "<h2>Top Short Building</h2><p>Content</p>",
		"textBody":  "Top Short Building\nContent",
		"sourceRef": "pulse-digest-2026-05-12",
	}
	raw, _ := json.Marshal(payload)

	req := httptest.NewRequest(http.MethodPost, "/api/admin/broadcasts", bytes.NewReader(raw))
	rec := httptest.NewRecorder()
	h(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 Created, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		ID      string `json:"id"`
		Status  string `json:"status"`
		Existed bool   `json:"existed"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
	if resp.ID != "draft-123" || resp.Status != "draft" || resp.Existed {
		t.Fatalf("unexpected response: %+v", resp)
	}
	if store.lastCreated.Subject != "ASX Short-Squeeze Digest — Week of 12 May" {
		t.Fatalf("expected trimmed subject, got %q", store.lastCreated.Subject)
	}

	// Second POST with same (type, sourceRef) returns existing draft idempotently.
	req2 := httptest.NewRequest(http.MethodPost, "/api/admin/broadcasts", bytes.NewReader(raw))
	rec2 := httptest.NewRecorder()
	h(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("expected 200 OK on duplicate sourceRef, got %d: %s", rec2.Code, rec2.Body.String())
	}
	var resp2 struct {
		ID      string `json:"id"`
		Status  string `json:"status"`
		Existed bool   `json:"existed"`
	}
	if err := json.Unmarshal(rec2.Body.Bytes(), &resp2); err != nil {
		t.Fatalf("failed to decode second response: %v", err)
	}
	if !resp2.Existed || resp2.ID != "draft-123" || resp2.Status != "draft" {
		t.Fatalf("unexpected idempotent response: %+v", resp2)
	}
}

func TestAdminBroadcastsHandler_Validation(t *testing.T) {
	store := &fakeAdminBroadcastsStore{}
	h := adminBroadcastsHandler(store)

	cases := []struct {
		name string
		body string
	}{
		{"invalid json", `{not-json`},
		{"invalid type", `{"type":"spam","subject":"hi","htmlBody":"<p>x</p>"}`},
		{"missing subject", `{"type":"weekly_report","subject":"  ","htmlBody":"<p>x</p>"}`},
		{"missing htmlBody", `{"type":"weekly_report","subject":"hi","htmlBody":"   "}`},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/api/admin/broadcasts", bytes.NewBufferString(tc.body))
			rec := httptest.NewRecorder()
			h(rec, req)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("expected 400 Bad Request, got %d: %s", rec.Code, rec.Body.String())
			}
		})
	}
	if store.createdCalls != 0 {
		t.Fatalf("expected 0 store writes on invalid payloads, got %d", store.createdCalls)
	}
}

func TestAdminBroadcastsHandler_GetAndMethodNotAllowed(t *testing.T) {
	store := &fakeAdminBroadcastsStore{
		items: []shortsstore.Broadcast{
			{ID: "b-1", Type: "weekly_report", Subject: "Weekly", Status: "draft"},
		},
	}
	h := adminBroadcastsHandler(store)

	req := httptest.NewRequest(http.MethodGet, "/api/admin/broadcasts", nil)
	rec := httptest.NewRecorder()
	h(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d", rec.Code)
	}
	var got []shortsstore.Broadcast
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode failed: %v", err)
	}
	if len(got) != 1 || got[0].ID != "b-1" {
		t.Fatalf("unexpected list response: %+v", got)
	}

	delReq := httptest.NewRequest(http.MethodDelete, "/api/admin/broadcasts", nil)
	delRec := httptest.NewRecorder()
	h(delRec, delReq)
	if delRec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 Method Not Allowed, got %d", delRec.Code)
	}
}
