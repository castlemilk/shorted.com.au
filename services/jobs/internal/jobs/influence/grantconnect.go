package influence

// GrantConnect Commonwealth Grants ingestor — `shorted influence -mode grants`.
//
// Follows the exact ABR ABN spine & provenance pattern established in
// austender.go and docs/influence-editorial-standards.md §2–§3:
//   - Licence: GrantConnect's site footer states CC BY 3.0 AU (Department of Finance).
//   - Source: GrantConnect's public anonymous "Grant Award Published" report
//     export on grants.gov.au (GET /reports/gapublishedform -> POST
//     /Reports/GaPublishedForm with a cookie jar -> GET /Reports/GaPublishedDownload
//     .xlsx). The old data.gov.au CKAN package is retired. Monthly windows stay
//     well under the portal's 50,000-record download cap and are split further
//     if a window's reported count exceeds grantConnectMaxDownloadRows.
//     Local overrides: GRANTCONNECT_XLSX_PATH (report .xlsx), GRANTCONNECT_CSV_PATH
//     (manual CSV export), GRANTCONNECT_CSV_URL (direct CSV URL).
//   - Streaming XLSX/CSV row iteration without buffering whole cell grids in memory.
//   - Entity resolution: exact 11-digit ABN match against the ABR/company-
//     metadata spine (`entity_asx_map` joined with `"company-metadata"`).
//     Rows with no ABN or an unmapped ABN are stored with stock_code = NULL and
//     match_confidence = 'unmatched'. Fuzzy name matching is NEVER performed.
//   - Missing dollar values stay NULL (distinct from zero).
//   - Idempotent upsert keyed by grant_award_id, preserving any existing
//     `verified_manual` curation.

import (
	"bufio"
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/xuri/excelize/v2"
)

const (
	grantConnectSourceKey   = "grantconnect-awards"
	grantConnectTableSource = "grantconnect"
	grantConnectLicence     = "cc-by-3.0-au"
	grantConnectPortalURL   = "https://www.grants.gov.au/"
	grantConnectFormPath    = "/reports/gapublishedform"
	grantConnectPostPath    = "/Reports/GaPublishedForm"

	// GrantConnect's report search POST rejects bot/empty User-Agents with 403
	// while GET pages accept them; the public anonymous form flow uses this UA.
	grantConnectUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

	grantConnectDefaultMonthsBack = 12

	grantConnectCSVPathEnv  = "GRANTCONNECT_CSV_PATH"
	grantConnectXLSXPathEnv = "GRANTCONNECT_XLSX_PATH"
	grantConnectCSVURLEnv   = "GRANTCONNECT_CSV_URL"
	grantConnectBaseURLEnv  = "GRANTCONNECT_BASE_URL" // test override
	grantConnectMonthsEnv   = "GRANTCONNECT_MONTHS_BACK"
	grantConnectStartEnv    = "GRANTCONNECT_DATE_START"
	grantConnectEndEnv      = "GRANTCONNECT_DATE_END"
	grantConnectBatchSize   = 2000

	GrantMatchExactABN       = "exact_abn"
	GrantMatchVerifiedManual = "verified_manual"
	GrantMatchUnmatched      = "unmatched"
)

var (
	grantConnectDownloadHrefRe = regexp.MustCompile(`href="([^"]*GaPublishedDownload[^"]*)"`)
	grantConnectReportCountRe  = regexp.MustCompile(`(?s)>\s*Count\s*:\s*(?:<[^>]+>\s*)*([\d,]+)<`)
	grantConnectShutdownBoldRe = regexp.MustCompile(`(?is)<b>\s*([^<]*\d{4}[^<]*)\s*</b>`)
	// Portal reports cap downloads at 50,000 records; split above 45,000.
	grantConnectMaxDownloadRows = 45000
	grantConnectRetryDelays     = []time.Duration{3 * time.Second, 10 * time.Second}
	grantConnectWindowDelay     = 500 * time.Millisecond
)

// grantConnectPlannedShutdownError reports an explicit Department of Finance
// planned maintenance/shutdown page (e.g. the annual Christmas/New Year
// shutdown served with HTTP 403 and <title>Planned Shutdown</title>).
type grantConnectPlannedShutdownError struct {
	StatusCode int
	Window     string
}

func (e *grantConnectPlannedShutdownError) Error() string {
	if e.Window != "" {
		return fmt.Sprintf("GrantConnect planned shutdown (HTTP %d): %s", e.StatusCode, e.Window)
	}
	return fmt.Sprintf("GrantConnect planned shutdown (HTTP %d)", e.StatusCode)
}

func detectGrantConnectPlannedShutdown(statusCode int, body []byte) *grantConnectPlannedShutdownError {
	lower := strings.ToLower(string(body))
	if !strings.Contains(lower, "planned shutdown") {
		return nil
	}
	if !strings.Contains(lower, "department of finance") &&
		!strings.Contains(lower, "offline from") &&
		!strings.Contains(lower, "shutdown period") {
		return nil
	}
	window := ""
	if m := grantConnectShutdownBoldRe.FindSubmatch(body); len(m) >= 2 {
		window = strings.Join(strings.Fields(html.UnescapeString(string(m[1]))), " ")
	}
	return &grantConnectPlannedShutdownError{
		StatusCode: statusCode,
		Window:     window,
	}
}

// GrantAwardRow is one parsed and spine-resolved GrantConnect grant award row.
type GrantAwardRow struct {
	GrantAwardID    string
	Agency          string
	ProgramTitle    string
	GranteeName     string
	GranteeABN      string
	StockCode       string
	MatchConfidence string
	ValueAUD        *float64
	ApprovalDate    *time.Time
	StartDate       *time.Time
	EndDate         *time.Time
	StateCode       string
	Postcode        string
	Source          string
	SourceLicence   string
	SourceURL       string
}

var auStateNameToCode = map[string]string{
	"NSW":                          "NSW",
	"NEW SOUTH WALES":              "NSW",
	"VIC":                          "VIC",
	"VICTORIA":                     "VIC",
	"QLD":                          "QLD",
	"QUEENSLAND":                   "QLD",
	"WA":                           "WA",
	"WESTERN AUSTRALIA":            "WA",
	"SA":                           "SA",
	"SOUTH AUSTRALIA":              "SA",
	"TAS":                          "TAS",
	"TASMANIA":                     "TAS",
	"ACT":                          "ACT",
	"AUSTRALIAN CAPITAL TERRITORY": "ACT",
	"NT":                           "NT",
	"NORTHERN TERRITORY":           "NT",
}

// normalizeGrantABN strips all non-digit characters and returns the canonical
// 11-digit Australian Business Number, or "" if absent/malformed.
func normalizeGrantABN(raw string) string {
	digits := abnDigits.ReplaceAllString(strings.TrimSpace(raw), "")
	if len(digits) != 11 || digits == "00000000000" {
		return ""
	}
	return digits
}

func normalizeGrantState(raw string) string {
	s := strings.ToUpper(strings.Join(strings.Fields(strings.TrimSpace(raw)), " "))
	if s == "" || s == "NULL" || s == "N/A" || s == "-" {
		return ""
	}
	if code, ok := auStateNameToCode[s]; ok {
		return code
	}
	return s
}

func normalizeGrantPostcode(raw string) string {
	digits := abnDigits.ReplaceAllString(strings.TrimSpace(raw), "")
	if digits == "" {
		return ""
	}
	return digits
}

// parseGrantValueAUD parses a GrantConnect AUD value cell, returning nil when
// blank or non-numeric so missing data stays distinct from zero.
func parseGrantValueAUD(raw string) *float64 {
	s := strings.TrimSpace(raw)
	if s == "" || strings.EqualFold(s, "NULL") || strings.EqualFold(s, "N/A") || s == "-" {
		return nil
	}
	// Strip optional leading AUD currency code before delegating to parseAmount.
	s = strings.TrimSpace(strings.TrimPrefix(strings.ToUpper(s), "AUD"))
	v, ok := parseAmount(s)
	if !ok {
		return nil
	}
	return &v
}

// parseGrantDate parses GrantConnect date layouts (DD-Mon-YYYY, DD/MM/YYYY,
// YYYY-MM-DD, DD Mon YYYY) into midnight UTC. Blank/NULL values return nil.
func parseGrantDate(raw string) *time.Time {
	s := strings.TrimSpace(raw)
	if s == "" || strings.EqualFold(s, "NULL") || strings.EqualFold(s, "N/A") || s == "-" {
		return nil
	}
	if len(s) >= 10 && s[4] == '-' && s[7] == '-' {
		if t, err := time.Parse("2006-01-02", s[:10]); err == nil {
			u := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
			return &u
		}
	}
	for _, layout := range []string{
		"2-Jan-2006",
		"02-Jan-2006",
		"2 Jan 2006",
		"02 Jan 2006",
		"2/01/2006",
		"02/01/2006",
		"2/1/2006",
		"01-02-2006",
	} {
		if t, err := time.ParseInLocation(layout, s, time.UTC); err == nil {
			u := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
			return &u
		}
	}
	return nil
}

// stripLeadingUTF8BOM wraps r in a bufio.Reader and consumes an optional UTF-8
// BOM (EF BB BF) without loading the stream into memory.
func stripLeadingUTF8BOM(r io.Reader) *bufio.Reader {
	br := bufio.NewReaderSize(r, 64*1024)
	bom, err := br.Peek(3)
	if err == nil && len(bom) == 3 && bom[0] == 0xEF && bom[1] == 0xBB && bom[2] == 0xBF {
		_, _ = br.Discard(3)
	}
	return br
}

// parseGrantConnectCSV streams a GrantConnect CC-BY 4.0 CSV export row-by-row.
// All parsed rows default to MatchConfidence = 'unmatched' and StockCode = ""
// until explicitly resolved against an exact ABN spine.
func parseGrantConnectCSV(r io.Reader, sourceURL string) ([]GrantAwardRow, error) {
	reader := csv.NewReader(stripLeadingUTF8BOM(r))
	reader.FieldsPerRecord = -1
	reader.LazyQuotes = true
	reader.TrimLeadingSpace = true

	// GrantConnect exports occasionally include 1–3 preamble metadata rows above
	// the real header; scan up to 10 lines for the header row.
	var headers []string
	var cols grantCSVColumns
	foundHeader := false
	for scanned := 0; scanned < 10; scanned++ {
		rec, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("scan grantconnect header line %d: %w", scanned+1, err)
		}
		c := resolveGrantCSVColumns(rec)
		if isGrantHeader(c) {
			headers = rec
			cols = c
			foundHeader = true
			break
		}
	}
	if !foundHeader || len(headers) == 0 {
		return nil, fmt.Errorf("required GrantConnect CSV header columns not found")
	}

	var out []GrantAwardRow
	lineNum := 0
	for {
		rec, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("read grantconnect CSV row %d: %w", lineNum+1, err)
		}
		lineNum++

		row, ok := grantRowFromColumns(rec, cols, sourceURL)
		if !ok {
			continue
		}
		out = append(out, row)
	}
	return out, nil
}

func isGrantHeader(c grantCSVColumns) bool {
	return c.agency >= 0 && c.granteeName >= 0 && (c.awardID >= 0 || c.valueAUD >= 0 || c.granteeABN >= 0)
}

func grantRowFromColumns(rec []string, cols grantCSVColumns, sourceURL string) (GrantAwardRow, bool) {
	agency := readColumn(rec, cols.agency)
	granteeName := readColumn(rec, cols.granteeName)
	if agency == "" || granteeName == "" {
		return GrantAwardRow{}, false
	}

	abn := normalizeGrantABN(readColumn(rec, cols.granteeABN))
	val := parseGrantValueAUD(readColumn(rec, cols.valueAUD))
	approvalDate := parseGrantDate(readColumn(rec, cols.approvalDate))
	startDate := parseGrantDate(readColumn(rec, cols.startDate))
	endDate := parseGrantDate(readColumn(rec, cols.endDate))
	programTitle := readColumn(rec, cols.programTitle)

	awardID := readColumn(rec, cols.awardID)
	if awardID == "" {
		dateKey := ""
		if approvalDate != nil {
			dateKey = approvalDate.Format("2006-01-02")
		}
		valKey := ""
		if val != nil {
			valKey = fmt.Sprintf("%.2f", *val)
		}
		awardID = stableRecordID("ga", agency, programTitle, granteeName, abn, dateKey, valKey)
	}

	return GrantAwardRow{
		GrantAwardID:    awardID,
		Agency:          agency,
		ProgramTitle:    programTitle,
		GranteeName:     granteeName,
		GranteeABN:      abn,
		StockCode:       "",
		MatchConfidence: GrantMatchUnmatched,
		ValueAUD:        val,
		ApprovalDate:    approvalDate,
		StartDate:       startDate,
		EndDate:         endDate,
		StateCode:       normalizeGrantState(readColumn(rec, cols.stateCode)),
		Postcode:        normalizeGrantPostcode(readColumn(rec, cols.postcode)),
		Source:          grantConnectTableSource,
		SourceLicence:   grantConnectLicence,
		SourceURL:       sourceURL,
	}, true
}

type grantCSVColumns struct {
	awardID      int
	agency       int
	programTitle int
	granteeName  int
	granteeABN   int
	valueAUD     int
	approvalDate int
	startDate    int
	endDate      int
	stateCode    int
	postcode     int
}

func resolveGrantCSVColumns(headers []string) grantCSVColumns {
	return grantCSVColumns{
		awardID:      columnIndex(headers, "GA ID", "Grant Award ID", "Grant ID", "Award ID", "GAID"),
		agency:       columnIndex(headers, "Agency", "Agency Name", "Publishing Agency", "Department"),
		programTitle: columnIndex(headers, "Grant Opportunity", "Program Title", "Program Name", "Grant Program", "Grant Activity", "GO Title", "Opportunity Title"),
		granteeName:  columnIndex(headers, "Recipient", "Recipient Name", "Grantee", "Grantee Name", "Organisation Name", "Organization Name"),
		granteeABN:   columnIndex(headers, "Recipient ABN", "Grantee ABN", "ABN", "Australian Business Number"),
		valueAUD:     columnIndex(headers, "Value (AUD)", "Value", "Grant Value", "Award Value", "Total Value (AUD)", "Amount (AUD)"),
		approvalDate: columnIndex(headers, "Approval Date", "Publish Date", "Published Date", "Award Date"),
		startDate:    columnIndex(headers, "Start Date", "Grant Start Date", "Term Start Date"),
		endDate:      columnIndex(headers, "End Date", "Grant End Date", "Term End Date"),
		stateCode:    columnIndex(headers, "Recipient State", "Recipient State/Territory", "State", "State/Territory", "Grantee State"),
		postcode:     columnIndex(headers, "Recipient Postcode", "Postcode", "Grantee Postcode"),
	}
}

// resolveGrantAwardsToASX performs STRICT exact-ABN spine resolution against
// the ABR/company-metadata mapping. Fuzzy or name-based joins are NEVER
// performed (docs/influence-editorial-standards.md §2).
//
// Returns the deduplicated, resolved rows and (exactMatched, unmatched) counts.
func resolveGrantAwardsToASX(rows []GrantAwardRow, abnSpine map[string]EntityMapping) ([]GrantAwardRow, int, int) {
	byID := make(map[string]GrantAwardRow, len(rows))
	order := make([]string, 0, len(rows))

	for _, row := range rows {
		row.GranteeABN = normalizeGrantABN(row.GranteeABN)
		row.StockCode = ""
		row.MatchConfidence = GrantMatchUnmatched

		if row.GranteeABN != "" {
			if m, ok := abnSpine[row.GranteeABN]; ok && strings.TrimSpace(m.StockCode) != "" {
				row.StockCode = strings.TrimSpace(m.StockCode)
				row.MatchConfidence = GrantMatchExactABN
			}
		}

		if _, exists := byID[row.GrantAwardID]; !exists {
			order = append(order, row.GrantAwardID)
		}
		byID[row.GrantAwardID] = row
	}

	out := make([]GrantAwardRow, 0, len(order))
	matched, unmatched := 0, 0
	for _, id := range order {
		row := byID[id]
		if row.MatchConfidence == GrantMatchExactABN {
			matched++
		} else {
			unmatched++
		}
		out = append(out, row)
	}
	return out, matched, unmatched
}

// parseGrantConnectXLSX streams GrantConnect's "Grant Award Published" XLSX
// export via excelize's row iterator. The export puts a Criteria Summary and
// Statistics block (~22 rows) above the real header, so the header scan spans
// 100 rows; rows below the header map by column name, never position.
func parseGrantConnectXLSX(r io.Reader, sourceURL string) ([]GrantAwardRow, error) {
	f, err := excelize.OpenReader(r)
	if err != nil {
		return nil, fmt.Errorf("open GrantConnect xlsx: %w", err)
	}
	defer func() { _ = f.Close() }()

	sheets := f.GetSheetList()
	if len(sheets) == 0 {
		return nil, fmt.Errorf("GrantConnect xlsx has no sheets")
	}
	it, err := f.Rows(sheets[0])
	if err != nil {
		return nil, fmt.Errorf("read GrantConnect xlsx rows: %w", err)
	}
	defer func() { _ = it.Close() }()

	var cols grantCSVColumns
	foundHeader := false
	for scanned := 0; scanned < 100 && it.Next(); scanned++ {
		rec, err := it.Columns()
		if err != nil {
			return nil, fmt.Errorf("read GrantConnect xlsx header: %w", err)
		}
		c := resolveGrantCSVColumns(rec)
		if isGrantHeader(c) {
			cols = c
			foundHeader = true
			break
		}
	}
	if !foundHeader {
		return nil, fmt.Errorf("required GrantConnect XLSX header columns not found")
	}

	var out []GrantAwardRow
	for lineNum := 0; it.Next(); lineNum++ {
		rec, err := it.Columns()
		if err != nil {
			return nil, fmt.Errorf("read GrantConnect XLSX row %d: %w", lineNum+1, err)
		}
		row, ok := grantRowFromColumns(rec, cols, sourceURL)
		if !ok {
			continue
		}
		out = append(out, row)
	}
	if err := it.Error(); err != nil {
		return nil, fmt.Errorf("iterate GrantConnect XLSX rows: %w", err)
	}
	return out, nil
}

func streamGrantConnectURL(ctx context.Context, targetURL string) ([]GrantAwardRow, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", influenceUA)
	req.Header.Set("Accept", "text/csv,application/octet-stream;q=0.9,*/*;q=0.8")

	resp, err := (&http.Client{Timeout: 180 * time.Second}).Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("download %s: HTTP %d", targetURL, resp.StatusCode)
	}
	return parseGrantConnectCSV(resp.Body, targetURL)
}

func grantConnectBaseURL() (string, error) {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv(grantConnectBaseURLEnv)), "/")
	if base == "" {
		base = strings.TrimRight(grantConnectPortalURL, "/")
	}
	u, err := url.Parse(base)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", fmt.Errorf("invalid GrantConnect base URL %q", base)
	}
	return base, nil
}

func newGrantConnectHTTPClient() *http.Client {
	jar, _ := cookiejar.New(nil)
	return &http.Client{Jar: jar, Timeout: 120 * time.Second}
}

// grantConnectHTMLAccept is what a browser sends for the report form's pages.
const grantConnectHTMLAccept = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"

// setGrantConnectHeaders sends what a browser sends on every GrantConnect
// request. From the jobs cluster the report form's first GET has answered 403
// to the bare User-Agent + Accept pair (runs of 27 Dec 2026 on), the same way
// ASIC's site refused the short data sync until it sent Accept-Language too.
func setGrantConnectHeaders(req *http.Request, accept string) {
	req.Header.Set("User-Agent", grantConnectUA)
	req.Header.Set("Accept", accept)
	req.Header.Set("Accept-Language", "en-AU,en;q=0.9")
}

// prepareGrantConnectDownload runs the anonymous report form's GET + POST in a
// cookie-jar session and extracts the Download Results link + reported count.
// The download GET requires the session state established by the POST.
func prepareGrantConnectDownload(ctx context.Context, client *http.Client, baseURL string, start, end time.Time) (string, int, bool, error) {
	formURL := baseURL + grantConnectFormPath
	getReq, err := http.NewRequestWithContext(ctx, http.MethodGet, formURL, nil)
	if err != nil {
		return "", 0, false, err
	}
	setGrantConnectHeaders(getReq, grantConnectHTMLAccept)
	getResp, err := client.Do(getReq)
	if err != nil {
		return "", 0, false, fmt.Errorf("get report form: %w", err)
	}
	getBody, _ := io.ReadAll(io.LimitReader(getResp.Body, 64<<10))
	_, _ = io.Copy(io.Discard, io.LimitReader(getResp.Body, 2<<20))
	_ = getResp.Body.Close()
	if getResp.StatusCode != http.StatusOK {
		if shutdownErr := detectGrantConnectPlannedShutdown(getResp.StatusCode, getBody); shutdownErr != nil {
			return "", 0, false, shutdownErr
		}
		return "", 0, false, fmt.Errorf("get report form: HTTP %d", getResp.StatusCode)
	}

	vals := url.Values{}
	vals.Set("agencyStatus", "-1") // all active and retired agencies
	vals.Set("DateStart", start.Format("02-Jan-2006"))
	vals.Set("DateEnd", end.Format("02-Jan-2006"))
	vals.Set("DateType", "Publish Date")
	vals.Set("SubmitCriteria", "Display Results")

	postReq, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+grantConnectPostPath, strings.NewReader(vals.Encode()))
	if err != nil {
		return "", 0, false, err
	}
	setGrantConnectHeaders(postReq, grantConnectHTMLAccept)
	postReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	postReq.Header.Set("Referer", formURL)
	postReq.Header.Set("Origin", baseURL)

	postResp, err := client.Do(postReq)
	if err != nil {
		return "", 0, false, fmt.Errorf("post report form: %w", err)
	}
	defer func() { _ = postResp.Body.Close() }()
	const maxShowHTML = 8 << 20
	showBody, err := io.ReadAll(io.LimitReader(postResp.Body, maxShowHTML+1))
	if err != nil {
		return "", 0, false, fmt.Errorf("read report result page: %w", err)
	}
	if len(showBody) > maxShowHTML {
		return "", 0, false, fmt.Errorf("report result page exceeds %d bytes", maxShowHTML)
	}
	if postResp.StatusCode != http.StatusOK {
		if shutdownErr := detectGrantConnectPlannedShutdown(postResp.StatusCode, showBody); shutdownErr != nil {
			return "", 0, false, shutdownErr
		}
		return "", 0, false, fmt.Errorf("post report form: HTTP %d", postResp.StatusCode)
	}

	m := grantConnectDownloadHrefRe.FindSubmatch(showBody)
	if len(m) < 2 {
		return "", 0, false, fmt.Errorf("report search returned no Download Results link (final %s)", postResp.Request.URL.String())
	}
	dlHref := html.UnescapeString(string(m[1]))
	baseParsed := postResp.Request.URL
	ref, err := url.Parse(dlHref)
	if err != nil {
		return "", 0, false, fmt.Errorf("parse download URL %q: %w", dlHref, err)
	}
	dlURL := baseParsed.ResolveReference(ref)
	parsedBase, _ := url.Parse(baseURL)
	if (dlURL.Scheme != "https" && dlURL.Scheme != "http") || dlURL.Host != baseParsed.Host || baseParsed.Host != parsedBase.Host {
		return "", 0, false, fmt.Errorf("refusing off-origin report download URL %s", dlURL.String())
	}

	count, countOK := parseGrantConnectReportCount(string(showBody))
	return dlURL.String(), count, countOK, nil
}

func parseGrantConnectReportCount(page string) (int, bool) {
	m := grantConnectReportCountRe.FindStringSubmatch(page)
	if len(m) < 2 {
		return 0, false
	}
	n, err := strconv.Atoi(strings.ReplaceAll(m[1], ",", ""))
	if err != nil || n < 0 {
		return 0, false
	}
	return n, true
}

func downloadGrantConnectXLSX(ctx context.Context, client *http.Client, downloadURL string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, downloadURL, nil)
	if err != nil {
		return nil, err
	}
	setGrantConnectHeaders(req, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream;q=0.9,*/*;q=0.8")

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("download report xlsx: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4<<10))
		return nil, fmt.Errorf("download report xlsx: HTTP %d", resp.StatusCode)
	}
	const maxXLSXBytes = 64 << 20
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxXLSXBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read report xlsx: %w", err)
	}
	if len(data) > maxXLSXBytes {
		return nil, fmt.Errorf("report xlsx exceeds %d bytes", maxXLSXBytes)
	}
	if len(data) < 4 || data[0] != 'P' || data[1] != 'K' {
		return nil, fmt.Errorf("report download is not an xlsx zip archive (%d bytes, content-type %q)",
			len(data), resp.Header.Get("Content-Type"))
	}
	return data, nil
}

// collectGrantConnectRange downloads one date range with bounded retries,
// halving any range whose reported count exceeds the portal's safe download cap
// BEFORE downloading the file so an oversized report is never truncated at the
// portal's 50,000-row cap (nor downloaded only to be discarded).
func collectGrantConnectRange(ctx context.Context, baseURL string, start, end time.Time, depth int) ([]GrantAwardRow, string, error) {
	client := newGrantConnectHTTPClient()
	var lastErr error
	attempts := append([]time.Duration{0}, grantConnectRetryDelays...)
	for _, delay := range attempts {
		if delay > 0 {
			if err := sleepGrantConnectDelay(ctx, delay); err != nil {
				return nil, baseURL + grantConnectFormPath, err
			}
		}
		dlURL, count, countOK, err := prepareGrantConnectDownload(ctx, client, baseURL, start, end)
		if err != nil {
			var shutdownErr *grantConnectPlannedShutdownError
			if errors.As(err, &shutdownErr) {
				// Do not retry against an announced Department of Finance shutdown.
				return nil, baseURL + grantConnectFormPath, err
			}
			lastErr = err
			continue
		}
		if countOK && count > grantConnectMaxDownloadRows && end.After(start) && depth < 8 {
			days := int(end.Sub(start).Hours() / 24)
			if days >= 1 {
				mid := start.AddDate(0, 0, (days-1)/2)
				leftRows, leftURL, err := collectGrantConnectRange(ctx, baseURL, start, mid, depth+1)
				if err != nil {
					return nil, baseURL + grantConnectFormPath, err
				}
				rightStart := mid.AddDate(0, 0, 1)
				rightRows, _, err := collectGrantConnectRange(ctx, baseURL, rightStart, end, depth+1)
				if err != nil {
					return nil, baseURL + grantConnectFormPath, err
				}
				log.Printf("[grants] split oversized range %s..%s (count %d) into %s..%s and %s..%s",
					start.Format("2006-01-02"), end.Format("2006-01-02"), count,
					start.Format("2006-01-02"), mid.Format("2006-01-02"),
					rightStart.Format("2006-01-02"), end.Format("2006-01-02"))
				return append(leftRows, rightRows...), leftURL, nil
			}
		}

		data, err := downloadGrantConnectXLSX(ctx, client, dlURL)
		if err != nil {
			lastErr = err
			continue
		}
		rows, err := parseGrantConnectXLSX(bytes.NewReader(data), dlURL)
		if err != nil {
			lastErr = err
			continue
		}
		if countOK && count > 0 && len(rows) == 0 {
			lastErr = fmt.Errorf("reported %d awards for %s..%s but parsed 0 rows",
				count, start.Format("2006-01-02"), end.Format("2006-01-02"))
			continue
		}
		return rows, dlURL, nil
	}
	return nil, baseURL + grantConnectFormPath, fmt.Errorf("fetch window %s..%s: %w",
		start.Format("2006-01-02"), end.Format("2006-01-02"), lastErr)
}

func sleepGrantConnectDelay(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return ctx.Err()
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func grantConnectWindows(now time.Time, monthsBack int, startStr, endStr string) ([][2]time.Time, error) {
	midnight := func(t time.Time) time.Time {
		y, m, d := t.UTC().Date()
		return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
	}
	nowDay := midnight(now)

	if strings.TrimSpace(startStr) != "" || strings.TrimSpace(endStr) != "" {
		if strings.TrimSpace(startStr) == "" || strings.TrimSpace(endStr) == "" {
			return nil, fmt.Errorf("%s and %s must be set together", grantConnectStartEnv, grantConnectEndEnv)
		}
		start, err := time.Parse("2006-01-02", strings.TrimSpace(startStr))
		if err != nil {
			return nil, fmt.Errorf("parse %s %q (want YYYY-MM-DD): %w", grantConnectStartEnv, startStr, err)
		}
		end, err := time.Parse("2006-01-02", strings.TrimSpace(endStr))
		if err != nil {
			return nil, fmt.Errorf("parse %s %q (want YYYY-MM-DD): %w", grantConnectEndEnv, endStr, err)
		}
		start, end = midnight(start), midnight(end)
		if start.After(end) {
			return nil, fmt.Errorf("%s %s is after %s %s", grantConnectStartEnv, startStr, grantConnectEndEnv, endStr)
		}
		var out [][2]time.Time
		for cur := start; !cur.After(end); {
			monthEnd := time.Date(cur.Year(), cur.Month()+1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, -1)
			winEnd := monthEnd
			if winEnd.After(end) {
				winEnd = end
			}
			out = append(out, [2]time.Time{cur, winEnd})
			cur = winEnd.AddDate(0, 0, 1)
		}
		return out, nil
	}

	if monthsBack <= 0 || monthsBack > 36 {
		return nil, fmt.Errorf("monthsBack must be between 1 and 36, got %d", monthsBack)
	}
	// `monthsBack` calendar windows including the current month-to-date.
	firstMonth := time.Date(nowDay.Year(), nowDay.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, -(monthsBack - 1), 0)
	out := make([][2]time.Time, 0, monthsBack)
	for cur := firstMonth; !cur.After(nowDay); cur = cur.AddDate(0, 1, 0) {
		monthEnd := time.Date(cur.Year(), cur.Month()+1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, -1)
		winEnd := monthEnd
		if winEnd.After(nowDay) {
			winEnd = nowDay
		}
		out = append(out, [2]time.Time{cur, winEnd})
	}
	return out, nil
}

func ingestGrantConnect(ctx context.Context, _ int) ([]GrantAwardRow, int, string, error) {
	if localPath := strings.TrimSpace(os.Getenv(grantConnectCSVPathEnv)); localPath != "" {
		f, err := os.Open(localPath)
		if err != nil {
			return nil, 0, localPath, fmt.Errorf("open %s=%s: %w", grantConnectCSVPathEnv, localPath, err)
		}
		defer func() { _ = f.Close() }()
		rows, err := parseGrantConnectCSV(f, grantConnectPortalURL)
		if err != nil {
			return nil, 1, grantConnectPortalURL, err
		}
		if len(rows) == 0 {
			return nil, 1, grantConnectPortalURL, fmt.Errorf("no GrantConnect grant rows parsed from %s", localPath)
		}
		return rows, 1, grantConnectPortalURL, nil
	}

	if localPath := strings.TrimSpace(os.Getenv(grantConnectXLSXPathEnv)); localPath != "" {
		f, err := os.Open(localPath)
		if err != nil {
			return nil, 0, localPath, fmt.Errorf("open %s=%s: %w", grantConnectXLSXPathEnv, localPath, err)
		}
		defer func() { _ = f.Close() }()
		rows, err := parseGrantConnectXLSX(f, grantConnectPortalURL)
		if err != nil {
			return nil, 1, grantConnectPortalURL, err
		}
		if len(rows) == 0 {
			return nil, 1, grantConnectPortalURL, fmt.Errorf("no GrantConnect grant rows parsed from %s", localPath)
		}
		return rows, 1, grantConnectPortalURL, nil
	}

	if directURL := strings.TrimSpace(os.Getenv(grantConnectCSVURLEnv)); directURL != "" {
		rows, err := streamGrantConnectURL(ctx, directURL)
		if err != nil {
			return nil, 1, directURL, err
		}
		if len(rows) == 0 {
			return nil, 1, directURL, fmt.Errorf("no GrantConnect grant rows parsed from %s", directURL)
		}
		return rows, 1, directURL, nil
	}

	baseURL, err := grantConnectBaseURL()
	if err != nil {
		return nil, 0, "", err
	}
	monthsBack := grantConnectDefaultMonthsBack
	if raw := strings.TrimSpace(os.Getenv(grantConnectMonthsEnv)); raw != "" {
		monthsBack, err = strconv.Atoi(raw)
		if err != nil {
			return nil, 0, baseURL, fmt.Errorf("parse %s=%q: %w", grantConnectMonthsEnv, raw, err)
		}
	}
	windows, err := grantConnectWindows(time.Now().UTC(), monthsBack, os.Getenv(grantConnectStartEnv), os.Getenv(grantConnectEndEnv))
	if err != nil {
		return nil, 0, baseURL + grantConnectFormPath, err
	}

	var all []GrantAwardRow
	for i, w := range windows {
		if i > 0 {
			if err := sleepGrantConnectDelay(ctx, grantConnectWindowDelay); err != nil {
				return all, i, baseURL + grantConnectFormPath, err
			}
		}
		rows, _, err := collectGrantConnectRange(ctx, baseURL, w[0], w[1], 0)
		if err != nil {
			return all, i + 1, baseURL + grantConnectFormPath, err
		}
		log.Printf("[grants] window %s..%s parsed %d award rows",
			w[0].Format("2006-01-02"), w[1].Format("2006-01-02"), len(rows))
		all = append(all, rows...)
	}
	if len(all) == 0 {
		return nil, len(windows), baseURL + grantConnectFormPath, fmt.Errorf("no GrantConnect grant rows parsed")
	}
	return all, len(windows), baseURL + grantConnectFormPath, nil
}

func nullableText(s string) any {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	return strings.TrimSpace(s)
}

// upsertCommonwealthGrants idempotently writes GrantConnect awards keyed by
// grant_award_id. Existing verified_manual ASX mappings are never downgraded by
// an automated re-ingest.
func upsertCommonwealthGrants(ctx context.Context, pool *pgxpool.Pool, rows []GrantAwardRow) (int, error) {
	if len(rows) == 0 {
		return 0, nil
	}

	const q = `
		INSERT INTO commonwealth_grants
			(grant_award_id, agency, program_title, grantee_name, grantee_abn,
			 stock_code, match_confidence, value_aud, approval_date, start_date,
			 end_date, state_code, postcode, source, source_licence, source_url, fetched_at)
		VALUES
			($1, $2, $3, $4, $5,
			 $6, $7, $8, $9, $10,
			 $11, $12, $13, $14, $15, $16, now())
		ON CONFLICT (grant_award_id) DO UPDATE SET
			agency        = EXCLUDED.agency,
			program_title = EXCLUDED.program_title,
			grantee_name  = EXCLUDED.grantee_name,
			grantee_abn   = EXCLUDED.grantee_abn,
			stock_code = CASE
				WHEN commonwealth_grants.match_confidence = 'verified_manual' THEN commonwealth_grants.stock_code
				ELSE EXCLUDED.stock_code
			END,
			match_confidence = CASE
				WHEN commonwealth_grants.match_confidence = 'verified_manual' THEN commonwealth_grants.match_confidence
				ELSE EXCLUDED.match_confidence
			END,
			value_aud      = EXCLUDED.value_aud,
			approval_date  = EXCLUDED.approval_date,
			start_date     = EXCLUDED.start_date,
			end_date       = EXCLUDED.end_date,
			state_code     = EXCLUDED.state_code,
			postcode       = EXCLUDED.postcode,
			source         = EXCLUDED.source,
			source_licence = EXCLUDED.source_licence,
			source_url     = EXCLUDED.source_url,
			fetched_at     = now()
		WHERE (commonwealth_grants.agency,
		       commonwealth_grants.program_title,
		       commonwealth_grants.grantee_name,
		       commonwealth_grants.grantee_abn,
		       commonwealth_grants.stock_code,
		       commonwealth_grants.match_confidence,
		       commonwealth_grants.value_aud,
		       commonwealth_grants.approval_date,
		       commonwealth_grants.start_date,
		       commonwealth_grants.end_date,
		       commonwealth_grants.state_code,
		       commonwealth_grants.postcode,
		       commonwealth_grants.source,
		       commonwealth_grants.source_licence,
		       commonwealth_grants.source_url)
		      IS DISTINCT FROM
		      (EXCLUDED.agency,
		       EXCLUDED.program_title,
		       EXCLUDED.grantee_name,
		       EXCLUDED.grantee_abn,
		       CASE
		           WHEN commonwealth_grants.match_confidence = 'verified_manual' THEN commonwealth_grants.stock_code
		           ELSE EXCLUDED.stock_code
		       END,
		       CASE
		           WHEN commonwealth_grants.match_confidence = 'verified_manual' THEN commonwealth_grants.match_confidence
		           ELSE EXCLUDED.match_confidence
		       END,
		       EXCLUDED.value_aud,
		       EXCLUDED.approval_date,
		       EXCLUDED.start_date,
		       EXCLUDED.end_date,
		       EXCLUDED.state_code,
		       EXCLUDED.postcode,
		       EXCLUDED.source,
		       EXCLUDED.source_licence,
		       EXCLUDED.source_url)`

	written := 0
	for start := 0; start < len(rows); start += grantConnectBatchSize {
		if err := ctx.Err(); err != nil {
			return written, err
		}
		end := min(start+grantConnectBatchSize, len(rows))
		chunk := rows[start:end]

		batch := &pgx.Batch{}
		for _, r := range chunk {
			batch.Queue(q,
				r.GrantAwardID,
				r.Agency,
				r.ProgramTitle,
				r.GranteeName,
				nullableText(r.GranteeABN),
				nullableText(r.StockCode),
				r.MatchConfidence,
				r.ValueAUD,
				r.ApprovalDate,
				r.StartDate,
				r.EndDate,
				nullableText(r.StateCode),
				nullableText(r.Postcode),
				r.Source,
				r.SourceLicence,
				r.SourceURL,
			)
		}
		n, err := sendTaxBatch(ctx, pool, batch, len(chunk))
		written += n
		if err != nil {
			return written, fmt.Errorf("upsert commonwealth_grants batch at %d: %w", start, err)
		}
	}
	return written, nil
}

func runGrantsMode(ctx context.Context, pool *pgxpool.Pool, sourceLimit int) error {
	runID, err := insertIndustryCollectionRun(ctx, pool, grantConnectSourceKey)
	if err != nil {
		return fmt.Errorf("[grants] start collection run: %w", err)
	}

	rawRows, resources, sourceURL, err := ingestGrantConnect(ctx, sourceLimit)
	if err != nil {
		var shutdownErr *grantConnectPlannedShutdownError
		if errors.As(err, &shutdownErr) {
			log.Printf("⏸️  [grants] %v — skipping run cleanly until portal reopens", shutdownErr)
			if finishErr := finishIndustryCollectionRun(ctx, pool, runID, "partial", 0, 0, 0, compactError(shutdownErr), map[string]any{
				"source_url":       sourceURL,
				"resource_limit":   sourceLimit,
				"planned_shutdown": true,
				"shutdown_window":  shutdownErr.Window,
				"skipped":          true,
			}); finishErr != nil {
				return fmt.Errorf("[grants] finish planned-shutdown collection run: %w", finishErr)
			}
			return nil
		}
		finishCollectionRunAfterFailure(ctx, pool, runID, "[grants]", err, map[string]any{
			"source_url":     sourceURL,
			"resource_limit": sourceLimit,
		})
		return fmt.Errorf("[grants] ingest error: %w", err)
	}

	abnSpine, err := loadEntityMappings(ctx, pool)
	if err != nil {
		finishCollectionRunAfterFailure(ctx, pool, runID, "[grants]", err, map[string]any{
			"source_url": sourceURL,
		})
		return fmt.Errorf("[grants] load ABR ABN spine: %w", err)
	}

	resolved, matched, unmatched := resolveGrantAwardsToASX(rawRows, abnSpine)
	written, err := upsertCommonwealthGrants(ctx, pool, resolved)
	if err != nil {
		finishCollectionRunAfterFailure(ctx, pool, runID, "[grants]", err, map[string]any{
			"source_url": sourceURL,
		})
		return fmt.Errorf("[grants] upsert error after %d rows: %w", written, err)
	}

	status := "succeeded"
	if matched == 0 && unmatched > 0 {
		status = "partial"
	}
	if err := finishIndustryCollectionRun(ctx, pool, runID, status, len(rawRows), written, 0, "", map[string]any{
		"source_url":      sourceURL,
		"resources_seen":  resources,
		"exact_abn_match": matched,
		"unmatched":       unmatched,
	}); err != nil {
		return fmt.Errorf("[grants] finish collection run: %w", err)
	}
	log.Printf("[grants] parsed %d GrantConnect rows from %d resource(s), upserted %d awards (%d exact_abn matched, %d unmatched)",
		len(rawRows), resources, written, matched, unmatched)
	return nil
}
