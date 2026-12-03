package cronreporter

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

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
