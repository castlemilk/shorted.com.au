package influence

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"
)

var grantReportTestHeaders = []string{
	"Publish Date", "Recipient State/Territory", "GA ID", "Value (AUD)", "Agency",
	"Recipient ABN", "Grant Program", "Grant Activity", "Recipient Name", "Approval Date",
	"Start Date", "End Date", "Recipient Postcode",
}

func buildGrantConnectXLSX(headers []string, rows [][]string) ([]byte, error) {
	f := excelize.NewFile()
	defer func() { _ = f.Close() }()
	sh := f.GetSheetName(0)

	// Mimic the real export's 22-row Criteria Summary + Statistics preamble
	// (header row sits at 1-based row 23, past CSV's 10-line scan).
	for r := 1; r <= 22; r++ {
		_ = f.SetCellValue(sh, fmt.Sprintf("A%d", r), fmt.Sprintf("preamble %d", r))
	}
	_ = f.SetCellValue(sh, "A18", "Statistics")
	_ = f.SetCellValue(sh, "A19", "Count")
	_ = f.SetCellValue(sh, "B19", "2")

	setRow := func(rowIdx int, vals []string) error {
		for j, v := range vals {
			cell, err := excelize.CoordinatesToCellName(j+1, rowIdx)
			if err != nil {
				return err
			}
			if err := f.SetCellValue(sh, cell, v); err != nil {
				return err
			}
		}
		return nil
	}
	if err := setRow(23, headers); err != nil {
		return nil, err
	}
	for i, r := range rows {
		if err := setRow(24+i, r); err != nil {
			return nil, err
		}
	}

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func grantConnectXLSXFixture(t *testing.T, headers []string, rows [][]string) []byte {
	t.Helper()
	b, err := buildGrantConnectXLSX(headers, rows)
	if err != nil {
		t.Fatalf("build xlsx fixture: %v", err)
	}
	return b
}

func TestGrantConnectParseXLSXReport(t *testing.T) {
	headers := grantReportTestHeaders
	rows := [][]string{
		{"17-Nov-2026", "Victoria", "GA100001", "$12,500.50", "Department of Industry", "49 004 028 077", "Modern Manufacturing", "Activity Detail", "BHP Group Limited", "10-Nov-2026", "1-Dec-2026", "30-Nov-2027", "3000"},
		{"18-Nov-2026", "ACT", "GA100002", "N/A", "Department of Health", "ABN Exempt", "Health Grants", "Activity X", "Small Charity", "", "", "", ""},
	}
	data := grantConnectXLSXFixture(t, headers, rows)
	rowsOut, err := parseGrantConnectXLSX(bytes.NewReader(data), "https://www.grants.gov.au/dl.xlsx")
	if err != nil {
		t.Fatalf("parseGrantConnectXLSX: %v", err)
	}
	if len(rowsOut) != 2 {
		t.Fatalf("parsed %d rows, want 2", len(rowsOut))
	}

	r0 := rowsOut[0]
	if r0.GrantAwardID != "GA100001" || r0.Agency != "Department of Industry" || r0.GranteeName != "BHP Group Limited" {
		t.Errorf("row0 identity mismatch: %+v", r0)
	}
	if r0.ProgramTitle != "Modern Manufacturing" {
		t.Errorf("ProgramTitle = %q, want Grant Program preferred over Grant Activity", r0.ProgramTitle)
	}
	if r0.GranteeABN != "49004028077" {
		t.Errorf("GranteeABN = %q, want digits 49004028077", r0.GranteeABN)
	}
	if r0.ApprovalDate == nil || r0.ApprovalDate.Format("2006-01-02") != "2026-11-10" {
		t.Errorf("ApprovalDate = %v, want Approval Date 2026-11-10 (not Publish Date 2026-11-17)", r0.ApprovalDate)
	}
	if r0.ValueAUD == nil || *r0.ValueAUD != 12500.50 {
		t.Errorf("ValueAUD = %v, want 12500.50", r0.ValueAUD)
	}
	if r0.StateCode != "VIC" || r0.Postcode != "3000" {
		t.Errorf("location = (%q, %q), want (VIC, 3000)", r0.StateCode, r0.Postcode)
	}
	if r0.SourceLicence != "cc-by-3.0-au" || r0.Source != grantConnectTableSource || r0.MatchConfidence != GrantMatchUnmatched {
		t.Errorf("provenance = %+v", r0)
	}

	r1 := rowsOut[1]
	if r1.GranteeABN != "" {
		t.Errorf("ABN Exempt must normalize to empty ABN, got %q", r1.GranteeABN)
	}
	if r1.ValueAUD != nil || r1.ApprovalDate != nil {
		t.Errorf("missing value/date must stay nil, got val=%v approval=%v", r1.ValueAUD, r1.ApprovalDate)
	}
}

type fakeGrantPortal struct {
	srv *httptest.Server

	mu           sync.Mutex
	sessions     map[string][2]string // session id -> [from, to] ISO dates
	sessionSeq   int
	downloadGets atomic.Int32
	// successfulDownloads records [from, to] ISO dates actually served.
	successfulDownloads [][2]string

	// statusForDownloadAttempt returns 0 to serve xlsx, else an HTTP status to fail with.
	statusForDownloadAttempt func(attempt int32) int
	// countForWindow returns the Statistics Count reported on the result page.
	countForWindow func(from, to time.Time) int
}

func newFakeGrantPortal(t *testing.T) *fakeGrantPortal {
	t.Helper()
	p := &fakeGrantPortal{sessions: map[string][2]string{}}
	p.countForWindow = func(_, _ time.Time) int { return 10 }
	mux := http.NewServeMux()

	sessionID := func(r *http.Request) string {
		c, err := r.Cookie("gc_test_session")
		if err != nil {
			return ""
		}
		return c.Value
	}
	lookupWindow := func(r *http.Request) (time.Time, time.Time, error) {
		sid := sessionID(r)
		p.mu.Lock()
		win, ok := p.sessions[sid]
		p.mu.Unlock()
		if !ok || win[0] == "" {
			return time.Time{}, time.Time{}, fmt.Errorf("no session criteria for cookie %q", sid)
		}
		s, err := time.Parse("2006-01-02", win[0])
		if err != nil {
			return time.Time{}, time.Time{}, err
		}
		e, err := time.Parse("2006-01-02", win[1])
		return s, e, err
	}

	mux.HandleFunc("/reports/gapublishedform", func(w http.ResponseWriter, _ *http.Request) {
		p.mu.Lock()
		p.sessionSeq++
		sid := fmt.Sprintf("s%d", p.sessionSeq)
		p.sessions[sid] = [2]string{}
		p.mu.Unlock()
		http.SetCookie(w, &http.Cookie{Name: "gc_test_session", Value: sid, Path: "/", HttpOnly: true})
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`<form action="/Reports/GaPublishedForm" method="post"></form>`))
	})

	mux.HandleFunc("/Reports/GaPublishedForm", func(w http.ResponseWriter, r *http.Request) {
		if sessionID(r) == "" {
			http.Error(w, "missing session", http.StatusForbidden)
			return
		}
		if r.UserAgent() != grantConnectUA {
			http.Error(w, "bot user-agent refused", http.StatusForbidden)
			return
		}
		if r.Header.Get("Referer") == "" {
			http.Error(w, "missing referer", http.StatusForbidden)
			return
		}
		if err := r.ParseForm(); err != nil {
			http.Error(w, "bad form", http.StatusBadRequest)
			return
		}
		ds, err1 := time.Parse("02-Jan-2006", r.Form.Get("DateStart"))
		de, err2 := time.Parse("02-Jan-2006", r.Form.Get("DateEnd"))
		if err1 != nil || err2 != nil {
			http.Error(w, "bad dates", http.StatusBadRequest)
			return
		}
		sid := sessionID(r)
		p.mu.Lock()
		p.sessions[sid] = [2]string{ds.Format("2006-01-02"), de.Format("2006-01-02")}
		p.mu.Unlock()
		http.Redirect(w, r, "/Reports/GaPublishedShow?ok=1", http.StatusFound)
	})

	mux.HandleFunc("/Reports/GaPublishedShow", func(w http.ResponseWriter, r *http.Request) {
		s, e, err := lookupWindow(r)
		if err != nil {
			http.Error(w, "no criteria in session", http.StatusBadRequest)
			return
		}
		count := p.countForWindow(s, e)
		_, _ = fmt.Fprintf(w, `<div><span>Count:</span> <strong>%d</strong></div>
<a href="/Reports/GaPublishedDownload?from=%s&amp;to=%s" class="btn-download">Download Results</a>`,
			count, s.Format("2006-01-02"), e.Format("2006-01-02"))
	})

	mux.HandleFunc("/Reports/GaPublishedDownload", func(w http.ResponseWriter, r *http.Request) {
		if sessionID(r) == "" {
			http.Error(w, "missing session", http.StatusForbidden)
			return
		}
		from, to := r.URL.Query().Get("from"), r.URL.Query().Get("to")
		if from == "" || to == "" || r.URL.Query().Get("amp;to") != "" {
			http.Error(w, "bad escaped params", http.StatusBadRequest)
			return
		}
		if _, err := time.Parse("2006-01-02", from); err != nil {
			http.Error(w, "bad from", http.StatusBadRequest)
			return
		}
		if _, err := time.Parse("2006-01-02", to); err != nil {
			http.Error(w, "bad to", http.StatusBadRequest)
			return
		}
		attempt := p.downloadGets.Add(1)
		if p.statusForDownloadAttempt != nil {
			if code := p.statusForDownloadAttempt(attempt); code != 0 {
				http.Error(w, "injected failure", code)
				return
			}
		}

		rows := [][]string{
			{"20-Nov-2026", "VIC", "GA-SHARED", "$100.00", "Agency Shared", "49 004 028 077", "Shared Program", "Shared Act", "BHP Group Limited", "19-Nov-2026", "20-Nov-2026", "20-Dec-2026", "3000"},
			{"20-Nov-2026", "VIC", "GA-" + strings.ReplaceAll(from, "-", "") + "-" + strings.ReplaceAll(to, "-", ""), "$200.00", "Agency Window", "52 234 063 906", "Window Program", "Window Act", "Window Recipient", "19-Nov-2026", "20-Nov-2026", "20-Dec-2026", "3000"},
		}
		data, err := buildGrantConnectXLSX(grantReportTestHeaders, rows)
		if err != nil {
			http.Error(w, "xlsx build failed", http.StatusInternalServerError)
			return
		}
		p.mu.Lock()
		p.successfulDownloads = append(p.successfulDownloads, [2]string{from, to})
		p.mu.Unlock()
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(data)
	})

	p.srv = httptest.NewServer(mux)
	t.Cleanup(p.srv.Close)
	return p
}

func stubGrantConnectDelays(t *testing.T) {
	t.Helper()
	prevRetry := grantConnectRetryDelays
	prevWin := grantConnectWindowDelay
	prevMax := grantConnectMaxDownloadRows
	grantConnectRetryDelays = []time.Duration{0, 0}
	grantConnectWindowDelay = 0
	t.Cleanup(func() {
		grantConnectRetryDelays = prevRetry
		grantConnectWindowDelay = prevWin
		grantConnectMaxDownloadRows = prevMax
	})
}

func TestGrantConnectPortalReportIngestFlow(t *testing.T) {
	stubGrantConnectDelays(t)
	p := newFakeGrantPortal(t)
	p.countForWindow = func(_, _ time.Time) int { return 2 }

	t.Setenv(grantConnectBaseURLEnv, p.srv.URL)
	t.Setenv(grantConnectCSVPathEnv, "")
	t.Setenv(grantConnectXLSXPathEnv, "")
	t.Setenv(grantConnectCSVURLEnv, "")
	t.Setenv(grantConnectMonthsEnv, "")
	t.Setenv(grantConnectStartEnv, "2026-10-15")
	t.Setenv(grantConnectEndEnv, "2026-12-10")

	raw, resources, _, err := ingestGrantConnect(context.Background(), 2)
	if err != nil {
		t.Fatalf("ingestGrantConnect: %v", err)
	}
	if resources != 3 {
		t.Fatalf("monthly resources = %d, want 3 (Oct 15-31, Nov 1-30, Dec 1-10)", resources)
	}
	if len(raw) != 6 {
		t.Fatalf("raw rows = %d, want 6 (2 per window before cross-window dedupe)", len(raw))
	}
	if len(p.successfulDownloads) != 3 {
		t.Fatalf("download GETs = %d, want 3", len(p.successfulDownloads))
	}
	wantRanges := [][2]string{
		{"2026-10-15", "2026-10-31"},
		{"2026-11-01", "2026-11-30"},
		{"2026-12-01", "2026-12-10"},
	}
	for i, w := range p.successfulDownloads {
		if w != wantRanges[i] {
			t.Errorf("window %d = %v, want %v", i, w, wantRanges[i])
		}
	}

	spine := map[string]EntityMapping{
		"49004028077": {ABN: "49004028077", StockCode: "BHP"},
		"52234063906": {ABN: "52234063906", StockCode: "ANU"},
	}
	resolved, matched, unmatched := resolveGrantAwardsToASX(raw, spine)
	// GA-SHARED is shared across windows and dedupes to 1; 3 distinct window IDs.
	if len(resolved) != 4 || matched != 4 || unmatched != 0 {
		t.Fatalf("resolved=%d matched=%d unmatched=%d, want 4/4/0", len(resolved), matched, unmatched)
	}
	for _, r := range resolved {
		if !strings.HasPrefix(r.SourceURL, p.srv.URL+"/Reports/GaPublishedDownload?from=") {
			t.Errorf("row SourceURL = %q, want exact per-window download URL", r.SourceURL)
		}
	}
}

func TestGrantConnectOversizedWindowSplitsAndRetries(t *testing.T) {
	stubGrantConnectDelays(t)
	grantConnectMaxDownloadRows = 5 // 5 days max per leaf

	p := newFakeGrantPortal(t)
	p.countForWindow = func(from, to time.Time) int { return int(to.Sub(from).Hours()/24) + 1 }
	var failedOnce atomic.Bool
	p.statusForDownloadAttempt = func(_ int32) int {
		if failedOnce.CompareAndSwap(false, true) {
			return http.StatusBadGateway
		}
		return 0
	}

	rows, _, err := collectGrantConnectRange(context.Background(), p.srv.URL, time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC), time.Date(2026, 11, 10, 0, 0, 0, 0, time.UTC), 0)
	if err != nil {
		t.Fatalf("collectGrantConnectRange: %v", err)
	}
	if len(rows) == 0 {
		t.Fatal("expected rows from split sub-ranges")
	}
	// 10-day window halved BEFORE download -> 5-day [Nov1..Nov5] + 5-day [Nov6..Nov10].
	// (The injected 502 attempt fails the first leaf download and is retried.)
	if len(p.successfulDownloads) != 2 {
		t.Fatalf("successful leaf downloads = %d, want exactly 2", len(p.successfulDownloads))
	}
	for _, r := range p.successfulDownloads {
		from, _ := time.Parse("2006-01-02", r[0])
		to, _ := time.Parse("2006-01-02", r[1])
		days := int(to.Sub(from).Hours()/24) + 1
		if days > 5 {
			t.Errorf("downloaded leaf range %v..%v has %d days > cap 5", r[0], r[1], days)
		}
	}
}

func TestGrantConnectRejectsNonXLSXAndEmptyOverrides(t *testing.T) {
	stubGrantConnectDelays(t)

	t.Run("empty local csv fails rather than reporting zero-row success", func(t *testing.T) {
		dir := t.TempDir()
		path := dir + "/empty.csv"
		if err := os.WriteFile(path, []byte("GA ID,Agency,Recipient Name\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		t.Setenv(grantConnectCSVPathEnv, path)
		t.Setenv(grantConnectXLSXPathEnv, "")
		t.Setenv(grantConnectCSVURLEnv, "")
		rows, _, _, err := ingestGrantConnect(context.Background(), 2)
		if err == nil || !strings.Contains(err.Error(), "no GrantConnect grant rows") || len(rows) != 0 {
			t.Fatalf("got rows=%d err=%v, want empty-rows error", len(rows), err)
		}
	})

	t.Run("local xlsx override parses report workbook", func(t *testing.T) {
		dir := t.TempDir()
		path := dir + "/report.xlsx"
		rows := [][]string{{"17-Nov-2026", "VIC", "GA9", "$50.00", "Agency", "49 004 028 077", "Prog", "Act", "Recipient", "16-Nov-2026", "1-Jul-2026", "31-Dec-2026", "3000"}}
		data := grantConnectXLSXFixture(t, grantReportTestHeaders, rows)
		if err := os.WriteFile(path, data, 0o600); err != nil {
			t.Fatal(err)
		}
		t.Setenv(grantConnectCSVPathEnv, "")
		t.Setenv(grantConnectXLSXPathEnv, path)
		out, resources, _, err := ingestGrantConnect(context.Background(), 2)
		if err != nil || resources != 1 || len(out) != 1 || out[0].GrantAwardID != "GA9" {
			t.Fatalf("local xlsx override: rows=%d resources=%d err=%v", len(out), resources, err)
		}
	})

	t.Run("missing header in xlsx is rejected", func(t *testing.T) {
		data := grantConnectXLSXFixture(t, []string{"Foo", "Bar"}, [][]string{{"1", "2"}})
		_, err := parseGrantConnectXLSX(bytes.NewReader(data), "x")
		if err == nil || !strings.Contains(err.Error(), "header") {
			t.Fatalf("expected header error, got %v", err)
		}
	})
}

// TestLiveGrantConnectSmoke downloads one real monthly report window from
// grants.gov.au through the production flow (no database writes). Gated behind RUN_LIVE=1.
func TestLiveGrantConnectSmoke(t *testing.T) {
	if os.Getenv("RUN_LIVE") != "1" {
		t.Skip("set RUN_LIVE=1 to hit live GrantConnect")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	t.Setenv(grantConnectStartEnv, "2026-11-01")
	t.Setenv(grantConnectEndEnv, "2026-11-30")
	t.Setenv(grantConnectCSVPathEnv, "")
	t.Setenv(grantConnectXLSXPathEnv, "")
	t.Setenv(grantConnectCSVURLEnv, "")
	t.Setenv(grantConnectBaseURLEnv, "")

	rows, resources, sourceURL, err := ingestGrantConnect(ctx, 1)
	if err != nil {
		t.Fatalf("live ingestGrantConnect: %v", err)
	}
	if resources != 1 || len(rows) < 1000 {
		t.Fatalf("got resources=%d rows=%d, want 1 resource and >1000 rows", resources, len(rows))
	}
	withABN := 0
	for _, r := range rows {
		if r.GrantAwardID == "" || r.Agency == "" || r.GranteeName == "" {
			t.Fatalf("row missing required fields: %+v", r)
		}
		if r.GranteeABN != "" {
			if len(r.GranteeABN) != 11 {
				t.Fatalf("non-normalized ABN %q on %s", r.GranteeABN, r.GrantAwardID)
			}
			withABN++
		}
	}
	if withABN == 0 {
		t.Fatal("expected at least some 11-digit recipient ABNs in report export")
	}
	t.Logf("live GrantConnect: %d award rows (%d with ABN) from %s (%s)", len(rows), withABN, sourceURL, rows[0].SourceLicence)
}

func TestGrantConnectWindowsBounds(t *testing.T) {
	now := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	w, err := grantConnectWindows(now, 3, "", "")
	if err != nil || len(w) != 3 {
		t.Fatalf("3-month windows: len=%d err=%v", len(w), err)
	}
	if w[0][0].Format("2006-01-02") != "2026-10-01" || w[0][1].Format("2006-01-02") != "2026-10-31" {
		t.Errorf("w0 = %v", w[0])
	}
	if w[2][0].Format("2006-01-02") != "2026-12-01" || w[2][1].Format("2006-01-02") != "2026-12-24" {
		t.Errorf("w2 (current month to date) = %v", w[2])
	}

	if _, err := grantConnectWindows(now, 12, "2026-12-01", ""); err == nil {
		t.Fatal("expected error when only one of DATE_START/DATE_END is set")
	}
	if _, err := grantConnectWindows(now, 0, "", ""); err == nil {
		t.Fatal("expected error for monthsBack=0")
	}
}
