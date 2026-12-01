package influence

import (
	"context"
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestRegisterDocumentURLRequiresRefreshMode(t *testing.T) {
	err := Run(t.Context(), []string{"-register-document-url", "https://example.org"})
	if err == nil || !strings.Contains(err.Error(), "-mode register-refresh") {
		t.Fatalf("unexpected argument validation: %v", err)
	}
}

func TestPublicStatementDigest(t *testing.T) {
	const pdf = "%PDF-1.7\nstatement"
	for _, tc := range []struct {
		name, body string
		status     int
		success    bool
	}{
		{"official statement", pdf, 200, true}, {"forbidden", pdf, 403, false}, {"busy", pdf, 429, false}, {"HTML", "<html>error</html>", 200, false}, {"partial PDF", pdf, 206, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if r.Header.Get("User-Agent") != registerUserAgent {
					t.Errorf("collector unidentified")
				}
				w.WriteHeader(tc.status)
				_, _ = fmt.Fprint(w, tc.body)
			}))
			defer srv.Close()
			got, err := publicStatementDigest(context.Background(), srv.Client(), srv.URL)
			if (err == nil) != tc.success || calls != 1 {
				t.Fatalf("digest %q error %v calls %d", got, err, calls)
			}
			if tc.success && got != fmt.Sprintf("%x", sha256.Sum256([]byte(pdf))) {
				t.Errorf("digest %q", got)
			}
		})
	}
}

func TestPublicStatementRefreshKeepsDiscoveryAndGuardsWrites(t *testing.T) {
	db := newRegisterDB(t)
	old := time.Now().UTC().Add(-30 * 24 * time.Hour).Truncate(time.Second)
	url := "https://interests-register-api-public.aph.gov.au/api/members/316915/statement/48"
	hash := strings.Repeat("1", 64)
	id := db.document(url, "member", "seat", "fetched", "extracted", hash, old)
	db.exec("UPDATE register_documents SET last_listed_at=$2 WHERE id=$1", id, old)
	count := func() int {
		var n int
		db.scalar(&n, "SELECT count(*) FROM ("+dueStatementsSQL+") due", url, 1)
		return n
	}
	if n := count(); n != 1 {
		t.Fatalf("due %d", n)
	}
	db.exec(recordStatementCheckSQL, id, old, hash, hash)
	if n := count(); n != 0 {
		t.Fatalf("still due after verifying unchanged bytes")
	}
	var listed time.Time
	db.scalar(&listed, "SELECT last_listed_at FROM register_documents WHERE id=$1", id)
	if !listed.Equal(old) {
		t.Fatal("document refresh advanced directory receipt")
	}
	// A concurrent fresh read wins over a stale digest.
	db.exec(recordStatementCheckSQL, id, old, hash, strings.Repeat("2", 64))
	var state string
	db.scalar(&state, "SELECT fetch_status FROM register_documents WHERE id=$1", id)
	if state != "fetched" {
		t.Fatalf("stale reader changed status to %s", state)
	}
	db.exec("UPDATE register_documents SET fetched_at=$2 WHERE id=$1", id, old)
	db.exec(recordStatementCheckSQL, id, old, hash, strings.Repeat("2", 64))
	var keep bool
	db.scalar(&keep, "SELECT fetch_status='pending' AND fetch_attempts=0 AND content_sha256=$2 AND extract_status='extracted' AND last_listed_at=$3 FROM register_documents WHERE id=$1", id, hash, old)
	if !keep {
		t.Fatal("changed document did not enter the fetch queue with prior evidence preserved")
	}
}
