package shorts

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

type adminBroadcastsStore interface {
	CreateBroadcastDraft(b shortsstore.Broadcast) (string, error)
	ListBroadcasts(limit int) ([]shortsstore.Broadcast, error)
}

const maxBroadcastDraftBodyBytes = 256 * 1024

// adminBroadcastsHandler handles GET /api/admin/broadcasts (list recent broadcasts)
// and POST /api/admin/broadcasts (stage a new broadcast strictly as status='draft'
// for human review; it never sends email).
func adminBroadcastsHandler(store adminBroadcastsStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			items, err := store.ListBroadcasts(50)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			if items == nil {
				items = []shortsstore.Broadcast{}
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(items)
			return

		case http.MethodPost:
			var req struct {
				Type      string `json:"type"`
				Subject   string `json:"subject"`
				HTMLBody  string `json:"htmlBody"`
				TextBody  string `json:"textBody"`
				SourceRef string `json:"sourceRef"`
			}
			if err := json.NewDecoder(io.LimitReader(r.Body, maxBroadcastDraftBodyBytes)).Decode(&req); err != nil {
				http.Error(w, "invalid json body", http.StatusBadRequest)
				return
			}
			switch req.Type {
			case "weekly_report", "monthly_report", "news_digest":
			default:
				http.Error(w, "invalid broadcast type", http.StatusBadRequest)
				return
			}
			req.Subject = strings.TrimSpace(req.Subject)
			req.HTMLBody = strings.TrimSpace(req.HTMLBody)
			req.TextBody = strings.TrimSpace(req.TextBody)
			req.SourceRef = strings.TrimSpace(req.SourceRef)
			if req.Subject == "" || req.HTMLBody == "" {
				http.Error(w, "subject and htmlBody are required", http.StatusBadRequest)
				return
			}
			id, err := store.CreateBroadcastDraft(shortsstore.Broadcast{
				Type:      req.Type,
				Subject:   req.Subject,
				HTMLBody:  req.HTMLBody,
				TextBody:  req.TextBody,
				SourceRef: req.SourceRef,
			})
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			existed := false
			status := "draft"
			if id == "" && req.SourceRef != "" {
				// Conflict on (type, source_ref) — return existing row so the admin can review it
				if existing, listErr := store.ListBroadcasts(50); listErr == nil {
					for _, item := range existing {
						if item.Type == req.Type && item.SourceRef == req.SourceRef {
							id = item.ID
							status = item.Status
							existed = true
							break
						}
					}
				}
			}
			w.Header().Set("Content-Type", "application/json")
			if existed {
				w.WriteHeader(http.StatusOK)
			} else {
				w.WriteHeader(http.StatusCreated)
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"id":      id,
				"status":  status,
				"existed": existed,
			})
			return

		default:
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		}
	}
}
