package shortdatasync

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	// DefaultASXGrossShortSalesURL is the official ASX T+1 Daily Gross Short
	// Sales plain-text report.
	DefaultASXGrossShortSalesURL = "https://www.asx.com.au/data/shortsell.txt"

	// DefaultASXGrossShortSalesSource identifies the upstream feed stored in
	// public.asx_gross_short_sales.source.
	DefaultASXGrossShortSalesSource = "asx-gross-short-sales"

	// ASXGrossShortSalesUserAgent is the honest client identity sent when
	// fetching the official ASX T+1 Daily Gross Short Sales report.
	ASXGrossShortSalesUserAgent = "Shorted/1.0 (+https://shorted.com.au; ASX T+1 gross short sales)"

	asxGrossFetchTimeout    = 30 * time.Second
	asxGrossMaxResponseSize = 16 << 20 // 16 MiB
	asxGrossUpsertBatchSize = 200
)

// ErrMissingASXReportDate is returned when an ASX gross short sales report does
// not carry a parseable report date in its header.
var ErrMissingASXReportDate = errors.New("asx gross short sales: missing report date header")

// ErrASXGrossShortSalesBlocked is returned when the upstream endpoint serves an
// HTML/WAF anti-bot interstitial instead of the plain-text shortsell.txt report.
var ErrASXGrossShortSalesBlocked = errors.New("asx gross short sales: upstream returned HTML/anti-bot interstitial instead of plain-text report")

// ASXGrossShortSaleRow represents one deduplicated (report_date, stock_code,
// product_class) record from the official ASX T+1 Daily Gross Short Sales
// report.
//
// IssuedCapital and GrossShortPct are pointers so missing or zero issued
// capital and missing percentages remain NULL in PostgreSQL rather than being
// coerced to 0.
type ASXGrossShortSaleRow struct {
	ReportDate      time.Time
	StockCode       string
	CompanyName     string
	ProductClass    string
	GrossShortSales int64
	IssuedCapital   *int64
	GrossShortPct   *float64
	Source          string
	SourceURL       string
}

type asxToken struct {
	text  string
	start int
	end   int
}

type asxColumnLayout struct {
	companyStart int
	productStart int
}

var (
	asxReportDateRe = regexp.MustCompile(`(?i)\b(?:reported\s+for|for)\s+([0-9]{1,2}[\s\-/]+(?:[A-Za-z]{3,9}|[0-9]{1,2})[\s\-/]+[0-9]{2,4}|[0-9]{4}-[0-9]{2}-[0-9]{2})`)
	asxStockCodeRe  = regexp.MustCompile(`^[A-Z0-9]{1,16}$`)
	asxMultiSpaceRe = regexp.MustCompile(`\s{2,}`)
	asxNonDataCodes = map[string]struct{}{
		"ASX":        {},
		"CODE":       {},
		"TOTAL":      {},
		"TOTALS":     {},
		"NOTE":       {},
		"NOTES":      {},
		"PAGE":       {},
		"END":        {},
		"DISCLAIMER": {},
		"AUSTRALIAN": {},
		"GROSS":      {},
		"REPORTED":   {},
		"COMPANY":    {},
		"PRODUCT":    {},
		"ISSUED":     {},
		"SHORT":      {},
	}
)

// ParseASXGrossShortSales parses the official ASX shortsell.txt fixed-width
// T+1 Daily Gross Short Sales report.
//
// Guarantees:
//   - Extracts the report date from the header (supporting formats such as
//     "16-Dec-2026", "16 Dec 2026", "16 December 2026", "16/12/2026", and
//     "2026-12-16").
//   - Normalises stock codes to uppercase and defaults empty product classes to
//     "ORDINARY".
//   - Preserves nil for missing or zero IssuedCapital and missing GrossShortPct
//     rather than coercing to 0.
//   - Skips blank, divider, header, footer, and malformed lines.
//   - Deduplicates rows sharing (stock_code, product_class) by summing
//     GrossShortSales in input order.
func ParseASXGrossShortSales(r io.Reader) (time.Time, []ASXGrossShortSaleRow, error) {
	if r == nil {
		return time.Time{}, nil, errors.New("asx gross short sales: nil reader")
	}

	rawBytes, err := io.ReadAll(r)
	if err != nil {
		return time.Time{}, nil, fmt.Errorf("asx gross short sales: read: %w", err)
	}
	text := decodeBytes(rawBytes)

	var (
		reportDate time.Time
		hasDate    bool
		layout     asxColumnLayout
		parsedRows []ASXGrossShortSaleRow
	)

	scanner := bufio.NewScanner(strings.NewReader(text))
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)

	for scanner.Scan() {
		line := strings.TrimRight(scanner.Text(), "\r\n")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || isASXDividerLine(trimmed) {
			continue
		}

		if !hasDate {
			if d, ok := extractASXReportDate(trimmed); ok {
				reportDate = d
				hasDate = true
				continue
			}
		}

		if detectASXColumnLayout(line, &layout) {
			continue
		}

		if isASXFooterLine(trimmed) {
			continue
		}

		row, ok := parseASXGrossDataLine(line, layout)
		if !ok {
			continue
		}
		parsedRows = append(parsedRows, row)
	}
	if err := scanner.Err(); err != nil {
		return time.Time{}, nil, fmt.Errorf("asx gross short sales: scan: %w", err)
	}

	if !hasDate {
		return time.Time{}, nil, ErrMissingASXReportDate
	}

	deduped := deduplicateASXGrossRows(parsedRows, reportDate)
	return reportDate, deduped, nil
}

// FetchASXGrossShortSales downloads and parses the official ASX T+1 Daily Gross
// Short Sales text report using an honest Shorted User-Agent. Non-2xx responses
// return an error immediately without attempting to bypass access controls.
func FetchASXGrossShortSales(ctx context.Context, client *http.Client, url string) (time.Time, []ASXGrossShortSaleRow, error) {
	targetURL := strings.TrimSpace(url)
	if targetURL == "" {
		targetURL = DefaultASXGrossShortSalesURL
	}
	if client == nil {
		client = &http.Client{Timeout: asxGrossFetchTimeout}
	}

	reqCtx, cancel := context.WithTimeout(ctx, asxGrossFetchTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, targetURL, nil)
	if err != nil {
		return time.Time{}, nil, fmt.Errorf("asx gross short sales: build request: %w", err)
	}
	req.Header.Set("User-Agent", ASXGrossShortSalesUserAgent)
	req.Header.Set("Accept", "text/plain, */*;q=0.5")

	resp, err := client.Do(req)
	if err != nil {
		return time.Time{}, nil, fmt.Errorf("asx gross short sales: fetch %s: %w", targetURL, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return time.Time{}, nil, fmt.Errorf("asx gross short sales: unexpected HTTP status %d from %s", resp.StatusCode, targetURL)
	}

	limited := io.LimitReader(resp.Body, asxGrossMaxResponseSize+1)
	body, err := io.ReadAll(limited)
	if err != nil {
		return time.Time{}, nil, fmt.Errorf("asx gross short sales: read body: %w", err)
	}
	if len(body) > asxGrossMaxResponseSize {
		return time.Time{}, nil, fmt.Errorf("asx gross short sales: response exceeded %d bytes", asxGrossMaxResponseSize)
	}
	trimmed := strings.ToLower(strings.TrimSpace(string(body[:min(len(body), 512)])))
	if strings.HasPrefix(trimmed, "<html") || strings.HasPrefix(trimmed, "<!doctype html") || strings.Contains(trimmed, "_incapsula_resource") {
		return time.Time{}, nil, ErrASXGrossShortSalesBlocked
	}

	reportDate, rows, err := ParseASXGrossShortSales(strings.NewReader(string(body)))
	if err != nil {
		return time.Time{}, nil, err
	}
	for i := range rows {
		if rows[i].Source == "" {
			rows[i].Source = DefaultASXGrossShortSalesSource
		}
		if rows[i].SourceURL == "" {
			rows[i].SourceURL = targetURL
		}
	}
	return reportDate, rows, nil
}

// UpsertASXGrossShortSales idempotently writes ASX T+1 gross short sales rows
// into public.asx_gross_short_sales in chunked multi-row batches. Rows whose
// persisted values already match are skipped via WHERE ... IS DISTINCT FROM ...
// to avoid unnecessary writes on replay.
func UpsertASXGrossShortSales(ctx context.Context, pool *pgxpool.Pool, rows []ASXGrossShortSaleRow) (int, error) {
	if pool == nil {
		return 0, errors.New("asx gross short sales: nil database pool")
	}
	return upsertASXGrossShortSales(ctx, pool, rows)
}

func upsertASXGrossShortSales(ctx context.Context, db database, rows []ASXGrossShortSaleRow) (int, error) {
	if db == nil {
		return 0, errors.New("asx gross short sales: nil database")
	}
	if len(rows) == 0 {
		return 0, nil
	}

	totalAffected := 0
	for start := 0; start < len(rows); start += asxGrossUpsertBatchSize {
		if err := ctx.Err(); err != nil {
			return totalAffected, err
		}
		end := min(start+asxGrossUpsertBatchSize, len(rows))
		chunk := rows[start:end]

		sql, args := buildASXGrossUpsertSQL(chunk)
		tag, err := db.Exec(ctx, sql, args...)
		if err != nil {
			return totalAffected, fmt.Errorf("asx gross short sales: upsert batch [%d:%d]: %w", start, end, err)
		}
		totalAffected += int(tag.RowsAffected())
	}
	return totalAffected, nil
}

func buildASXGrossUpsertSQL(rows []ASXGrossShortSaleRow) (string, []any) {
	const colsPerRow = 9
	var b strings.Builder
	b.Grow(len(rows)*64 + 512)
	b.WriteString(`INSERT INTO public.asx_gross_short_sales (
	report_date,
	stock_code,
	company_name,
	product_class,
	gross_short_sales,
	issued_capital,
	gross_short_pct,
	source,
	source_url
) VALUES `)

	args := make([]any, 0, len(rows)*colsPerRow)
	for i, r := range rows {
		if i > 0 {
			b.WriteString(", ")
		}
		base := i*colsPerRow + 1
		fmt.Fprintf(&b, "($%d, $%d, $%d, $%d, $%d, $%d, $%d, $%d, $%d)",
			base, base+1, base+2, base+3, base+4, base+5, base+6, base+7, base+8)

		stockCode := strings.ToUpper(strings.TrimSpace(r.StockCode))
		productClass := strings.TrimSpace(r.ProductClass)
		if productClass == "" {
			productClass = "ORDINARY"
		}
		source := strings.TrimSpace(r.Source)
		if source == "" {
			source = DefaultASXGrossShortSalesSource
		}

		var issued any
		if r.IssuedCapital != nil && *r.IssuedCapital > 0 {
			v := *r.IssuedCapital
			issued = v
		}
		var pct any
		if issued != nil && r.GrossShortPct != nil && !math.IsNaN(*r.GrossShortPct) && !math.IsInf(*r.GrossShortPct, 0) {
			v := *r.GrossShortPct
			pct = v
		}

		args = append(args,
			truncateDay(r.ReportDate),
			stockCode,
			strings.TrimSpace(r.CompanyName),
			productClass,
			r.GrossShortSales,
			issued,
			pct,
			source,
			strings.TrimSpace(r.SourceURL),
		)
	}

	b.WriteString(`
ON CONFLICT (report_date, stock_code, product_class) DO UPDATE SET
	company_name      = EXCLUDED.company_name,
	gross_short_sales = EXCLUDED.gross_short_sales,
	issued_capital    = EXCLUDED.issued_capital,
	gross_short_pct   = EXCLUDED.gross_short_pct,
	source            = EXCLUDED.source,
	source_url        = EXCLUDED.source_url,
	fetched_at        = now()
WHERE public.asx_gross_short_sales.company_name      IS DISTINCT FROM EXCLUDED.company_name
   OR public.asx_gross_short_sales.gross_short_sales IS DISTINCT FROM EXCLUDED.gross_short_sales
   OR public.asx_gross_short_sales.issued_capital    IS DISTINCT FROM EXCLUDED.issued_capital
   OR public.asx_gross_short_sales.gross_short_pct   IS DISTINCT FROM EXCLUDED.gross_short_pct
   OR public.asx_gross_short_sales.source            IS DISTINCT FROM EXCLUDED.source
   OR public.asx_gross_short_sales.source_url        IS DISTINCT FROM EXCLUDED.source_url`)

	return b.String(), args
}

func isASXDividerLine(trimmed string) bool {
	if len(trimmed) < 3 {
		return false
	}
	for _, r := range trimmed {
		if r != '-' && r != '=' && r != '_' && r != ' ' {
			return false
		}
	}
	return true
}

func isASXFooterLine(trimmed string) bool {
	upper := strings.ToUpper(trimmed)
	for _, prefix := range []string{
		"TOTAL",
		"END OF REPORT",
		"NOTE:",
		"*NOTE",
		"DISCLAIMER",
		"PAGE ",
		"AUSTRALIAN SECURITIES EXCHANGE",
		"GROSS SHORT SALES",
		"COPYRIGHT",
	} {
		if strings.HasPrefix(upper, prefix) {
			return true
		}
	}
	return false
}

func extractASXReportDate(line string) (time.Time, bool) {
	m := asxReportDateRe.FindStringSubmatch(line)
	if len(m) < 2 {
		return time.Time{}, false
	}
	raw := strings.TrimSpace(strings.TrimRight(m[1], ".,;:"))
	raw = strings.Join(strings.Fields(raw), " ")
	raw = normaliseMonthCase(raw)

	layouts := []string{
		"2-Jan-2006",
		"02-Jan-2006",
		"2 Jan 2006",
		"02 Jan 2006",
		"2-January-2006",
		"2 January 2006",
		"2006-01-02",
		"02/01/2006",
		"2/01/2006",
		"02/1/2006",
		"2/1/2006",
		"2-Jan-06",
		"2 Jan 06",
	}
	for _, l := range layouts {
		if t, err := time.Parse(l, raw); err == nil {
			return truncateDay(t), true
		}
	}
	return time.Time{}, false
}

func normaliseMonthCase(s string) string {
	// Convert e.g. "16-DEC-2026" or "16 DECEMBER 2026" into "16-Dec-2026" /
	// "16 December 2026" so Go's time.Parse matches reliably.
	var b strings.Builder
	b.Grow(len(s))
	inWord := false
	for _, r := range s {
		if (r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') {
			if !inWord {
				if r >= 'a' && r <= 'z' {
					r -= 'a' - 'A'
				}
				inWord = true
			} else if r >= 'A' && r <= 'Z' {
				r += 'a' - 'A'
			}
			b.WriteRune(r)
			continue
		}
		inWord = false
		b.WriteRune(r)
	}
	return b.String()
}

func detectASXColumnLayout(line string, layout *asxColumnLayout) bool {
	lower := strings.ToLower(line)
	hasCode := strings.Contains(lower, "code")
	hasCompany := strings.Contains(lower, "company")
	hasProduct := strings.Contains(lower, "product") || strings.Contains(lower, "class")
	hasShort := strings.Contains(lower, "short") || strings.Contains(lower, "capital") || strings.Contains(lower, "issued")

	if (hasCode && (hasCompany || hasProduct)) || (hasCompany && hasProduct) || (strings.HasPrefix(strings.TrimSpace(lower), "asx") && hasShort) {
		if idx := strings.Index(lower, "company"); idx > 0 {
			layout.companyStart = idx
		}
		if idx := strings.Index(lower, "product"); idx > 0 {
			layout.productStart = idx
		} else if idx := strings.Index(lower, "class"); idx > 0 && layout.productStart == 0 {
			layout.productStart = idx
		}
		return true
	}
	return false
}

func tokenizeASXLine(line string) []asxToken {
	var tokens []asxToken
	i := 0
	n := len(line)
	for i < n {
		for i < n && (line[i] == ' ' || line[i] == '\t') {
			i++
		}
		if i >= n {
			break
		}
		start := i
		for i < n && line[i] != ' ' && line[i] != '\t' {
			i++
		}
		tokens = append(tokens, asxToken{
			text:  line[start:i],
			start: start,
			end:   i,
		})
	}
	return tokens
}

func parseASXGrossDataLine(line string, layout asxColumnLayout) (ASXGrossShortSaleRow, bool) {
	tokens := tokenizeASXLine(line)
	if len(tokens) < 3 {
		return ASXGrossShortSaleRow{}, false
	}

	code := strings.ToUpper(tokens[0].text)
	if !asxStockCodeRe.MatchString(code) {
		return ASXGrossShortSaleRow{}, false
	}
	if _, skip := asxNonDataCodes[code]; skip {
		return ASXGrossShortSaleRow{}, false
	}

	// Identify up to 3 trailing numeric/placeholder tokens from the right:
	//   [gross_short_sales] [issued_capital] [gross_short_pct]
	tailStart := len(tokens)
	for tailStart > 1 && len(tokens)-tailStart < 3 && isASXNumericOrPlaceholder(tokens[tailStart-1].text) {
		tailStart--
	}
	numTokens := tokens[tailStart:]
	if len(numTokens) == 0 {
		return ASXGrossShortSaleRow{}, false
	}

	// A percentage cell never carries thousands commas. If 3 tokens were grabbed
	// because Product/Class ended with a plain number (e.g. "OPT 2027") while
	// % was omitted, trim the leftmost token back into the text columns.
	if len(numTokens) == 3 && strings.Contains(numTokens[2].text, ",") {
		tailStart++
		numTokens = tokens[tailStart:]
	}

	if tailStart <= 1 {
		return ASXGrossShortSaleRow{}, false
	}

	grossSales, ok := parseASXNonNegInt(numTokens[0].text)
	if !ok {
		return ASXGrossShortSaleRow{}, false
	}

	var issuedCap *int64
	if len(numTokens) >= 2 {
		if !isASXPlaceholder(numTokens[1].text) {
			v, ok := parseASXNonNegInt(numTokens[1].text)
			if !ok {
				return ASXGrossShortSaleRow{}, false
			}
			// Preserve nil when issued capital is zero rather than coercing to 0.
			if v > 0 {
				issuedCap = &v
			}
		}
	}

	var grossPct *float64
	if len(numTokens) >= 3 {
		if !isASXPlaceholder(numTokens[2].text) {
			v, ok := parseASXNonNegFloat(numTokens[2].text)
			if !ok {
				return ASXGrossShortSaleRow{}, false
			}
			// Percentage is only meaningful when issued capital is positive.
			if issuedCap != nil && *issuedCap > 0 {
				grossPct = &v
			}
		}
	}

	leftStart := tokens[0].end
	leftEnd := numTokens[0].start
	if leftEnd <= leftStart {
		return ASXGrossShortSaleRow{}, false
	}

	companyName, productClass := splitCompanyAndProduct(line, leftStart, leftEnd, layout)
	if companyName == "" {
		return ASXGrossShortSaleRow{}, false
	}
	if productClass == "" {
		productClass = "ORDINARY"
	}

	return ASXGrossShortSaleRow{
		StockCode:       code,
		CompanyName:     companyName,
		ProductClass:    productClass,
		GrossShortSales: grossSales,
		IssuedCapital:   issuedCap,
		GrossShortPct:   grossPct,
		Source:          DefaultASXGrossShortSalesSource,
	}, true
}

func splitCompanyAndProduct(line string, leftStart, leftEnd int, layout asxColumnLayout) (string, string) {
	if layout.productStart > leftStart && layout.productStart < leftEnd && layout.productStart < len(line) {
		if line[layout.productStart-1] == ' ' || line[layout.productStart-1] == '\t' {
			company := collapseSpaces(line[leftStart:layout.productStart])
			product := collapseSpaces(line[layout.productStart:leftEnd])
			if company != "" {
				return company, product
			}
		}
	}

	segment := strings.TrimSpace(line[leftStart:leftEnd])
	if segment == "" {
		return "", ""
	}
	parts := asxMultiSpaceRe.Split(segment, -1)
	clean := make([]string, 0, len(parts))
	for _, p := range parts {
		if c := collapseSpaces(p); c != "" {
			clean = append(clean, c)
		}
	}
	if len(clean) == 0 {
		return "", ""
	}
	if len(clean) == 1 {
		return clean[0], "ORDINARY"
	}
	product := clean[len(clean)-1]
	company := strings.Join(clean[:len(clean)-1], " ")
	return company, product
}

func collapseSpaces(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

func isASXPlaceholder(s string) bool {
	switch strings.ToUpper(strings.TrimSpace(s)) {
	case "", "-", "--", "N/A", "NA", "NIL":
		return true
	default:
		return false
	}
}

func isASXNumericOrPlaceholder(s string) bool {
	if isASXPlaceholder(s) {
		return true
	}
	clean := strings.TrimSuffix(strings.TrimSpace(s), "%")
	clean = strings.ReplaceAll(clean, ",", "")
	if clean == "" {
		return false
	}
	f, err := strconv.ParseFloat(clean, 64)
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
		return false
	}
	return true
}

func parseASXNonNegInt(s string) (int64, bool) {
	clean := strings.ReplaceAll(strings.TrimSpace(s), ",", "")
	if clean == "" || strings.HasPrefix(clean, "-") {
		return 0, false
	}
	v, err := strconv.ParseInt(clean, 10, 64)
	if err != nil || v < 0 {
		return 0, false
	}
	return v, true
}

func parseASXNonNegFloat(s string) (float64, bool) {
	clean := strings.TrimSuffix(strings.TrimSpace(s), "%")
	clean = strings.ReplaceAll(clean, ",", "")
	if clean == "" || strings.HasPrefix(clean, "-") {
		return 0, false
	}
	v, err := strconv.ParseFloat(clean, 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
		return 0, false
	}
	return v, true
}

func deduplicateASXGrossRows(rows []ASXGrossShortSaleRow, reportDate time.Time) []ASXGrossShortSaleRow {
	day := truncateDay(reportDate)
	order := make([]string, 0, len(rows))
	byKey := make(map[string]ASXGrossShortSaleRow, len(rows))

	for _, r := range rows {
		r.ReportDate = day
		r.StockCode = strings.ToUpper(strings.TrimSpace(r.StockCode))
		r.ProductClass = strings.TrimSpace(r.ProductClass)
		if r.ProductClass == "" {
			r.ProductClass = "ORDINARY"
		}
		key := r.StockCode + "|" + strings.ToUpper(r.ProductClass)
		existing, exists := byKey[key]
		if !exists {
			order = append(order, key)
			byKey[key] = r
			continue
		}

		existing.GrossShortSales += r.GrossShortSales
		if existing.CompanyName == "" && r.CompanyName != "" {
			existing.CompanyName = r.CompanyName
		}
		if r.IssuedCapital != nil && *r.IssuedCapital > 0 {
			if existing.IssuedCapital == nil || *r.IssuedCapital > *existing.IssuedCapital {
				v := *r.IssuedCapital
				existing.IssuedCapital = &v
			}
		}

		hasReportedPct := existing.GrossShortPct != nil || r.GrossShortPct != nil
		if existing.IssuedCapital != nil && *existing.IssuedCapital > 0 && hasReportedPct {
			recomputed := math.Round((float64(existing.GrossShortSales)/float64(*existing.IssuedCapital))*10000) / 100
			existing.GrossShortPct = &recomputed
		} else {
			existing.GrossShortPct = nil
		}
		byKey[key] = existing
	}

	out := make([]ASXGrossShortSaleRow, 0, len(order))
	for _, key := range order {
		out = append(out, byKey[key])
	}
	return out
}
