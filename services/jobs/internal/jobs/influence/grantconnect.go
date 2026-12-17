package influence

// GrantConnect Commonwealth Grants ingestor — `shorted influence -mode grants`.
//
// Follows the exact ABR ABN spine & provenance pattern established in
// austender.go and docs/influence-editorial-standards.md §2–§3:
//   - Licence: GrantConnect is CC-BY 4.0 (Department of Finance).
//   - Streaming CSV parser: reads row-by-row from an io.Reader (local file via
//     GRANTCONNECT_CSV_PATH, direct URL via GRANTCONNECT_CSV_URL, or CKAN
//     discovery on data.gov.au) without buffering whole exports in memory.
//   - Entity resolution: exact 11-digit ABN match against the ABR/company-
//     metadata spine (`entity_asx_map` joined with `"company-metadata"`).
//     Rows with no ABN or an unmapped ABN are stored with stock_code = NULL and
//     match_confidence = 'unmatched'. Fuzzy name matching is NEVER performed.
//   - Missing dollar values stay NULL (distinct from zero).
//   - Idempotent upsert keyed by grant_award_id, preserving any existing
//     `verified_manual` curation.

import (
	"bufio"
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	grantConnectSourceKey   = "grantconnect-awards"
	grantConnectTableSource = "grantconnect"
	grantConnectLicence     = "cc-by-4.0"
	grantConnectPortalURL   = "https://www.grants.gov.au/"
	grantConnectCKANPackage = "https://data.gov.au/data/api/3/action/package_show?id=grantconnect-grant-award-reports"

	grantConnectCSVPathEnv = "GRANTCONNECT_CSV_PATH"
	grantConnectCSVURLEnv  = "GRANTCONNECT_CSV_URL"
	grantConnectBatchSize  = 2000

	GrantMatchExactABN       = "exact_abn"
	GrantMatchVerifiedManual = "verified_manual"
	GrantMatchUnmatched      = "unmatched"
)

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
		if c.agency >= 0 && c.granteeName >= 0 && (c.awardID >= 0 || c.valueAUD >= 0 || c.granteeABN >= 0) {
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

		agency := readColumn(rec, cols.agency)
		granteeName := readColumn(rec, cols.granteeName)
		if agency == "" || granteeName == "" {
			continue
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

		out = append(out, GrantAwardRow{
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
		})
	}
	return out, nil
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
		programTitle: columnIndex(headers, "Grant Opportunity", "Program Title", "Program Name", "Grant Program", "GO Title", "Opportunity Title"),
		granteeName:  columnIndex(headers, "Recipient", "Recipient Name", "Grantee", "Grantee Name", "Organisation Name", "Organization Name"),
		granteeABN:   columnIndex(headers, "Recipient ABN", "Grantee ABN", "ABN", "Australian Business Number"),
		valueAUD:     columnIndex(headers, "Value (AUD)", "Value", "Grant Value", "Award Value", "Total Value (AUD)", "Amount (AUD)"),
		approvalDate: columnIndex(headers, "Approval Date", "Publish Date", "Published Date", "Award Date"),
		startDate:    columnIndex(headers, "Start Date", "Grant Start Date", "Term Start Date"),
		endDate:      columnIndex(headers, "End Date", "Grant End Date", "Term End Date"),
		stateCode:    columnIndex(headers, "Recipient State", "State", "State/Territory", "Grantee State"),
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

func selectGrantConnectResources(resources []ckanResource, limit int) []ckanResource {
	var candidates []ckanResource
	for _, r := range resources {
		haystack := strings.ToLower(r.Name + " " + r.Format + " " + r.URL)
		if strings.Contains(haystack, "dictionary") || strings.Contains(haystack, ".pdf") {
			continue
		}
		if strings.Contains(haystack, ".csv") || strings.Contains(haystack, "csv") {
			candidates = append(candidates, r)
		}
	}
	sort.SliceStable(candidates, func(i, j int) bool {
		iy, iok := yearEndFromText(candidates[i].Name)
		jy, jok := yearEndFromText(candidates[j].Name)
		if iok != jok {
			return iok
		}
		if iok && iy != jy {
			return iy > jy
		}
		return candidates[i].Name > candidates[j].Name
	})
	if limit > 0 && len(candidates) > limit {
		return candidates[:limit]
	}
	return candidates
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

func ingestGrantConnect(ctx context.Context, resourceCap int) ([]GrantAwardRow, int, string, error) {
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
		return rows, 1, grantConnectPortalURL, nil
	}

	if directURL := strings.TrimSpace(os.Getenv(grantConnectCSVURLEnv)); directURL != "" {
		rows, err := streamGrantConnectURL(ctx, directURL)
		if err != nil {
			return nil, 1, directURL, err
		}
		return rows, 1, directURL, nil
	}

	if resourceCap <= 0 {
		resourceCap = defaultAusTenderResourceCap
	}
	resources, err := fetchCKANResources(ctx, grantConnectCKANPackage)
	if err != nil {
		return nil, 0, grantConnectCKANPackage, err
	}
	selected := selectGrantConnectResources(resources, resourceCap)
	if len(selected) == 0 {
		return nil, 0, grantConnectCKANPackage, fmt.Errorf("no GrantConnect CSV resources selected")
	}

	var all []GrantAwardRow
	for _, res := range selected {
		rows, err := streamGrantConnectURL(ctx, res.URL)
		if err != nil {
			return all, len(selected), res.URL, fmt.Errorf("stream %q: %w", res.Name, err)
		}
		all = append(all, rows...)
	}
	if len(all) == 0 {
		return nil, len(selected), grantConnectCKANPackage, fmt.Errorf("no GrantConnect grant rows parsed")
	}
	return all, len(selected), grantConnectPortalURL, nil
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
