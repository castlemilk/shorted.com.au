package announcements

import (
	"errors"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/cashrunway"
)

const (
	// FormTypeAppendix4C identifies an ASX Appendix 4C quarterly cash flow report
	// (entities subject to Listing Rule 4.7B — typically tech, biotech, industrial).
	FormTypeAppendix4C = "appendix_4c"
	// FormTypeAppendix5B identifies an ASX Appendix 5B quarterly cash flow report
	// (mining and oil & gas exploration entities subject to Listing Rule 5.3).
	FormTypeAppendix5B = "appendix_5b"

	// DefaultExtractionMethod records the deterministic PDF text extraction path.
	DefaultExtractionMethod = "deterministic_pdf"
)

// AppendixCashRunwayExtraction holds deterministic fields extracted from an
// ASX Appendix 4C or Appendix 5B quarterly cash flow report.
//
// Monetary fields (NetOperatingCashFlowAUD, CashAndEquivalentsAUD,
// UnusedFinancingAUD, TotalAvailableFundingAUD) are scaled by UnitMultiplier
// in the filing's reported Currency (recorded alongside so USD/NZD filings are
// never silently mislabelled as AUD). Missing or N/A figures stay nil and are
// never coerced to 0.
type AppendixCashRunwayExtraction struct {
	FormType                 string
	QuarterEndDate           string   // YYYY-MM-DD, empty if not found
	NetOperatingCashFlowAUD  *float64 // Item 1.9 (current quarter), scaled by UnitMultiplier
	CashAndEquivalentsAUD    *float64 // Item 4.6 (end of period), scaled by UnitMultiplier
	UnusedFinancingAUD       *float64 // Item 8.3 (4C) / 8.5 (5B), scaled by UnitMultiplier
	TotalAvailableFundingAUD *float64 // Item 8.4 (4C) / 8.6 (5B), scaled by UnitMultiplier
	EstimatedQuartersFunding *float64 // Item 8.5 / 8.7 / 8.8; nil when N/A or unstated
	IsCashFlowPositive       *bool    // true when quarters is N/A (cash-flow positive), false when numeric, nil when unknown
	Currency                 string   // ISO code, default "AUD"
	UnitMultiplier           int64    // 1000 for '000, 1000000 for '000,000, 1 otherwise
	ExtractionMethod         string
}

var (
	appendix4CHeadlineRe = regexp.MustCompile(`(?i)\bappendix[\s\-–—/]+4c\b`)
	appendix5BHeadlineRe = regexp.MustCompile(`(?i)\bappendix[\s\-–—/]+5b\b`)

	// Currency + unit detection patterns (checked from most specific to least specific).
	unitMillionsPatterns = []struct {
		re       *regexp.Regexp
		currency string
	}{
		{regexp.MustCompile(`(?i)(?:US\$|\$US|\bUSD)\s*[']?\s*000,000\b|(?:US\$|\bUSD\s*)\s*(?:m|million|millions)\b`), "USD"},
		{regexp.MustCompile(`(?i)(?:NZ\$|\$NZ|\bNZD)\s*[']?\s*000,000\b|(?:NZ\$|\bNZD\s*)\s*(?:m|million|millions)\b`), "NZD"},
		{regexp.MustCompile(`(?i)(?:\$A|A\$|\bAUD)\s*[']?\s*000,000\b|(?:\$A|A\$|\bAUD\s*)\s*(?:m|million|millions)\b`), "AUD"},
	}

	unitThousandsPatterns = []struct {
		re       *regexp.Regexp
		currency string
	}{
		{regexp.MustCompile(`(?i)(?:US\$|\$US|\bUSD)\s*(?:\(\s*)?[']?\s*000s?\b|(?:US\$|\$US|\bUSD)\s+thousands\b`), "USD"},
		{regexp.MustCompile(`(?i)(?:NZ\$|\$NZ|\bNZD)\s*(?:\(\s*)?[']?\s*000s?\b|(?:NZ\$|\$NZ|\bNZD)\s+thousands\b`), "NZD"},
		{regexp.MustCompile(`(?i)(?:£|\bGBP)\s*(?:\(\s*)?[']?\s*000s?\b|(?:£|\bGBP)\s+thousands\b`), "GBP"},
		{regexp.MustCompile(`(?i)(?:C\$|\bCAD)\s*(?:\(\s*)?[']?\s*000s?\b|(?:C\$|\bCAD)\s+thousands\b`), "CAD"},
		{regexp.MustCompile(`(?i)(?:€|\bEUR)\s*(?:\(\s*)?[']?\s*000s?\b|(?:€|\bEUR)\s+thousands\b`), "EUR"},
		{regexp.MustCompile(`(?i)(?:\$A|A\$|\bAUD)\s*(?:\(\s*)?[']?\s*000s?\b|(?:\$A|A\$|\bAUD)\s+thousands\b`), "AUD"},
		{regexp.MustCompile(`(?i)\$\s*[']000\b|\(\s*[']000\s*\)`), ""},
	}

	bareCurrencyPatterns = []struct {
		re       *regexp.Regexp
		currency string
	}{
		{regexp.MustCompile(`(?i)US\$|\$US|\bUSD\b`), "USD"},
		{regexp.MustCompile(`(?i)NZ\$|\$NZ|\bNZD\b`), "NZD"},
		{regexp.MustCompile(`(?i)£|\bGBP\b`), "GBP"},
		{regexp.MustCompile(`(?i)\bC\$|\bCAD\b`), "CAD"},
		{regexp.MustCompile(`(?i)€|\bEUR\b`), "EUR"},
		{regexp.MustCompile(`(?i)\$A\b|A\$|\bAUD\b`), "AUD"},
	}

	// Quarter end date extraction patterns.
	quarterEndedRe  = regexp.MustCompile(`(?i)quarter\s+ended(?:\s*\([^)]*\))?\s*:?\s*(.*)$`)
	dayMonthYearRe  = regexp.MustCompile(`(?i)\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{4})\b`)
	monthDayYearRe  = regexp.MustCompile(`(?i)\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2}),?\s+(\d{4})\b`)
	slashDateDMYRe  = regexp.MustCompile(`\b(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})\b`)
	isoDateYMDRe    = regexp.MustCompile(`\b(\d{4})-(\d{2})-(\d{2})\b`)
	itemLineStartRe = regexp.MustCompile(`^\s*(\d+\.\d+[a-z]?)\s+(.*)$`)
	sectionStartRe  = regexp.MustCompile(`^\s*(\d+)\.\s+[A-Z]`)
	noteOrFooterRe  = regexp.MustCompile(`(?i)^\s*(?:note:|if\s+item\s+8|answer:|asx\s+listing\s+rules|appendix\s+(?:4c|5b)|page\s+\d|for\s+personal\s+use\s+only)`)
	itemCrossRefRe  = regexp.MustCompile(`(?i)\([^)]*\b(?:items?|notes?)\b[^)]*(?:\([^)]*\)[^)]*)*\)`)
	itemMentionRe   = regexp.MustCompile(`(?i)\bitems?\s+\d+\.\d+[a-z]?`)
	numericTokenRe  = regexp.MustCompile(`\(\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*\)|([+-]?)\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?`)
	naTokenRe       = regexp.MustCompile(`(?i)(?:^|[\s:|])(n\s*/\s*a|not\s+applicable)(?:$|[\s.,;|])`)
)

// ClassifyAppendixCashFlowForm returns ("appendix_4c", true) or ("appendix_5b", true)
// when an ASX announcement headline refers to an Appendix 4C or Appendix 5B
// quarterly cash flow report. Non-matching headlines return ("", false).
func ClassifyAppendixCashFlowForm(headline string) (string, bool) {
	h := strings.TrimSpace(headline)
	if h == "" {
		return "", false
	}
	if appendix4CHeadlineRe.MatchString(h) {
		return FormTypeAppendix4C, true
	}
	if appendix5BHeadlineRe.MatchString(h) {
		return FormTypeAppendix5B, true
	}
	return "", false
}

// ParseAppendixCashFlowText deterministically parses standardized ASX Appendix 4C
// and Appendix 5B PDF text into structured cash-flow and runway metrics.
func ParseAppendixCashFlowText(text string, formType string) (*AppendixCashRunwayExtraction, error) {
	normalized := normalizeAppendixText(text)
	if strings.TrimSpace(normalized) == "" {
		return nil, errors.New("empty appendix cash flow text")
	}

	resolvedForm := strings.ToLower(strings.TrimSpace(formType))
	if resolvedForm == "" {
		if detected, ok := ClassifyAppendixCashFlowForm(normalized); ok {
			resolvedForm = detected
		}
	}
	if resolvedForm != FormTypeAppendix4C && resolvedForm != FormTypeAppendix5B {
		return nil, fmt.Errorf("unsupported appendix form type %q", formType)
	}

	currency, multiplier := detectCurrencyAndUnit(normalized)
	lines := splitNonEmptyLines(normalized)
	quarterEnd := extractQuarterEndDate(lines)
	items := parseAppendixItems(lines)

	out := &AppendixCashRunwayExtraction{
		FormType:         resolvedForm,
		QuarterEndDate:   quarterEnd,
		Currency:         currency,
		UnitMultiplier:   multiplier,
		ExtractionMethod: DefaultExtractionMethod,
	}

	scale := float64(multiplier)

	// Item 1.9: Net cash from / (used in) operating activities
	if item, ok := findItem(items, []string{"1.9"}, []string{"operating activities", "net cash"}); ok {
		if val, ok := extractFirstNumber(item); ok {
			v := val * scale
			out.NetOperatingCashFlowAUD = &v
		}
	}

	// Item 4.6: Cash and cash equivalents at end of period
	if item, ok := findItem(items, []string{"4.6"}, []string{"cash and cash equivalents", "end of period", "end of quarter"}); ok {
		if val, ok := extractFirstNumber(item); ok {
			v := val * scale
			out.CashAndEquivalentsAUD = &v
		}
	}

	// Unused finance facilities available at quarter end:
	// Appendix 4C uses item 8.3; Appendix 5B uses item 8.5 (with 8.3 fallback on simplified templates).
	unusedCodes := []string{"8.3", "8.5"}
	if resolvedForm == FormTypeAppendix5B {
		unusedCodes = []string{"8.5", "8.3"}
	}
	if item, ok := findItemByLabelThenCode(items, unusedCodes, []string{"unused financ", "unused facilit"}, resolvedForm == FormTypeAppendix4C); ok {
		if val, ok := extractFirstNumber(item); ok {
			v := val * scale
			out.UnusedFinancingAUD = &v
		}
	}

	// Total available funding:
	// Appendix 4C uses item 8.4 (8.2 + 8.3); Appendix 5B uses item 8.6 (8.4 + 8.5).
	fundingCodes := []string{"8.4", "8.6"}
	if resolvedForm == FormTypeAppendix5B {
		fundingCodes = []string{"8.6", "8.4"}
	}
	if item, ok := findItemByLabelThenCode(items, fundingCodes, []string{"total available funding"}, resolvedForm == FormTypeAppendix4C); ok {
		if val, ok := extractFirstNumber(item); ok {
			v := val * scale
			out.TotalAvailableFundingAUD = &v
		}
	}

	// Estimated quarters of funding available:
	// Appendix 4C uses item 8.5; Appendix 5B uses item 8.7; older/variant forms may use 8.8.
	quartersCodes := []string{"8.5", "8.7", "8.8"}
	if resolvedForm == FormTypeAppendix5B {
		quartersCodes = []string{"8.7", "8.8", "8.5"}
	}
	if item, ok := findEstimatedQuartersItem(items, quartersCodes); ok {
		quarters, isCFPos := extractQuartersOrNA(item)
		out.EstimatedQuartersFunding = quarters
		out.IsCashFlowPositive = isCFPos
	}

	checked := cashrunway.Clean(cashrunway.Figures{
		NetOperatingCashFlow:  out.NetOperatingCashFlowAUD,
		CashAndEquivalents:    out.CashAndEquivalentsAUD,
		UnusedFinancing:       out.UnusedFinancingAUD,
		TotalAvailableFunding: out.TotalAvailableFundingAUD,
		QuartersOfFunding:     out.EstimatedQuartersFunding,
		CashFlowPositive:      out.IsCashFlowPositive,
		UnitMultiplier:        multiplier,
	})
	out.NetOperatingCashFlowAUD = checked.NetOperatingCashFlow
	out.CashAndEquivalentsAUD = checked.CashAndEquivalents
	out.UnusedFinancingAUD = checked.UnusedFinancing
	out.TotalAvailableFundingAUD = checked.TotalAvailableFunding
	out.EstimatedQuartersFunding = checked.QuartersOfFunding
	out.IsCashFlowPositive = checked.CashFlowPositive

	return out, nil
}

type appendixItem struct {
	code        string
	primaryLine string
	extraLines  []string
}

func (a appendixItem) labelLower() string {
	var b strings.Builder
	b.WriteString(strings.ToLower(a.primaryLine))
	for _, l := range a.extraLines {
		b.WriteByte(' ')
		b.WriteString(strings.ToLower(l))
	}
	return b.String()
}

func normalizeAppendixText(text string) string {
	r := strings.NewReplacer(
		"\r\n", "\n",
		"\r", "\n",
		"\u00a0", " ",
		"\u2019", "'",
		"\u2018", "'",
		"\u201c", "\"",
		"\u201d", "\"",
		"\u2212", "-",
		"\u2013", "-",
	)
	return r.Replace(text)
}

func splitNonEmptyLines(text string) []string {
	raw := strings.Split(text, "\n")
	out := make([]string, 0, len(raw))
	for _, l := range raw {
		trimmed := strings.TrimSpace(l)
		if trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func detectCurrencyAndUnit(text string) (string, int64) {
	for _, p := range unitMillionsPatterns {
		if p.re.MatchString(text) {
			return p.currency, 1_000_000
		}
	}
	for _, p := range unitThousandsPatterns {
		if p.re.MatchString(text) {
			if p.currency != "" {
				return p.currency, 1000
			}
			// Generic '000 marker: pick currency from header if stated, else AUD.
			for _, bp := range bareCurrencyPatterns {
				if bp.re.MatchString(text) {
					return bp.currency, 1000
				}
			}
			return "AUD", 1000
		}
	}
	for _, bp := range bareCurrencyPatterns {
		if bp.re.MatchString(text) {
			return bp.currency, 1
		}
	}
	return "AUD", 1000
}

func extractQuarterEndDate(lines []string) string {
	for i, line := range lines {
		m := quarterEndedRe.FindStringSubmatch(line)
		if len(m) < 2 {
			continue
		}
		if d := parseDateFromFragment(m[1]); d != "" {
			return d
		}
		for offset := 1; offset <= 2 && i+offset < len(lines); offset++ {
			if d := parseDateFromFragment(lines[i+offset]); d != "" {
				return d
			}
		}
	}
	return ""
}

func parseDateFromFragment(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	if m := dayMonthYearRe.FindStringSubmatch(s); len(m) == 4 {
		if d := buildISODate(m[3], parseMonthName(m[2]), m[1]); d != "" {
			return d
		}
	}
	if m := monthDayYearRe.FindStringSubmatch(s); len(m) == 4 {
		if d := buildISODate(m[3], parseMonthName(m[1]), m[2]); d != "" {
			return d
		}
	}
	if m := isoDateYMDRe.FindStringSubmatch(s); len(m) == 4 {
		if d := buildISODate(m[1], atoiSafe(m[2]), m[3]); d != "" {
			return d
		}
	}
	if m := slashDateDMYRe.FindStringSubmatch(s); len(m) == 4 {
		// Australian ASX convention: DD/MM/YYYY
		if d := buildISODate(m[3], atoiSafe(m[2]), m[1]); d != "" {
			return d
		}
	}
	return ""
}

func parseMonthName(raw string) int {
	m := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case strings.HasPrefix(m, "jan"):
		return 1
	case strings.HasPrefix(m, "feb"):
		return 2
	case strings.HasPrefix(m, "mar"):
		return 3
	case strings.HasPrefix(m, "apr"):
		return 4
	case m == "may":
		return 5
	case strings.HasPrefix(m, "jun"):
		return 6
	case strings.HasPrefix(m, "jul"):
		return 7
	case strings.HasPrefix(m, "aug"):
		return 8
	case strings.HasPrefix(m, "sep"):
		return 9
	case strings.HasPrefix(m, "oct"):
		return 10
	case strings.HasPrefix(m, "nov"):
		return 11
	case strings.HasPrefix(m, "dec"):
		return 12
	default:
		return 0
	}
}

func atoiSafe(s string) int {
	n, err := strconv.Atoi(strings.TrimSpace(s))
	if err != nil {
		return 0
	}
	return n
}

func buildISODate(yearStr string, month int, dayStr string) string {
	year := atoiSafe(yearStr)
	day := atoiSafe(dayStr)
	if year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31 {
		return ""
	}
	t := time.Date(year, time.Month(month), day, 0, 0, 0, 0, time.UTC)
	if t.Year() != year || int(t.Month()) != month || t.Day() != day {
		return ""
	}
	return t.Format("2006-01-02")
}

func parseAppendixItems(lines []string) []appendixItem {
	var items []appendixItem
	for i := 0; i < len(lines); i++ {
		m := itemLineStartRe.FindStringSubmatch(lines[i])
		if len(m) < 3 {
			continue
		}
		item := appendixItem{
			code:        strings.ToLower(m[1]),
			primaryLine: m[2],
		}
		for look := 1; look <= 3 && i+look < len(lines); look++ {
			next := lines[i+look]
			if itemLineStartRe.MatchString(next) || sectionStartRe.MatchString(next) || noteOrFooterRe.MatchString(next) {
				break
			}
			item.extraLines = append(item.extraLines, next)
		}
		items = append(items, item)
	}
	return items
}

func findItem(items []appendixItem, codes []string, keywords []string) (appendixItem, bool) {
	// Prefer a match with both expected code and a matching label keyword.
	for _, code := range codes {
		for _, it := range items {
			if it.code != code {
				continue
			}
			if containsAny(it.labelLower(), keywords) {
				return it, true
			}
		}
	}
	// Fallback to exact code match.
	for _, code := range codes {
		for _, it := range items {
			if it.code == code {
				return it, true
			}
		}
	}
	return appendixItem{}, false
}

func findItemByLabelThenCode(items []appendixItem, codes []string, keywords []string, allowBareCodeFallback bool) (appendixItem, bool) {
	for _, code := range codes {
		for _, it := range items {
			if it.code == code && containsAny(it.labelLower(), keywords) {
				return it, true
			}
		}
	}
	// If labels were omitted/truncated in a minimal extract, only fall back to the
	// first (primary) code for that form so 5B's 8.3/8.4/8.5 don't collide.
	if allowBareCodeFallback && len(codes) > 0 {
		primary := codes[0]
		for _, it := range items {
			if it.code == primary {
				return it, true
			}
		}
	}
	return appendixItem{}, false
}

func findEstimatedQuartersItem(items []appendixItem, codes []string) (appendixItem, bool) {
	keywords := []string{"estimated quarters", "quarters of funding"}
	for _, code := range codes {
		for _, it := range items {
			if it.code == code && containsAny(it.labelLower(), keywords) {
				return it, true
			}
		}
	}
	// Also allow any 8.x item explicitly titled "Estimated quarters of funding"
	for _, it := range items {
		if strings.HasPrefix(it.code, "8.") && containsAny(it.labelLower(), keywords) {
			return it, true
		}
	}
	return appendixItem{}, false
}

func containsAny(haystack string, needles []string) bool {
	for _, n := range needles {
		if strings.Contains(haystack, n) {
			return true
		}
	}
	return false
}

func stripCrossReferences(s string) string {
	return itemMentionRe.ReplaceAllString(itemCrossRefRe.ReplaceAllString(s, " "), " ")
}

// answerLines is an item's text without its mentions of other items. They are
// taken out before the text is split, because a form wraps "(item 8.4 divided by
// item 8.1)" over two lines, and the 8.1 left on the second reads as the answer.
func (a appendixItem) answerLines() []string {
	whole := strings.Join(append([]string{a.primaryLine}, a.extraLines...), "\n")
	return strings.Split(stripCrossReferences(whole), "\n")
}

func extractFirstNumber(item appendixItem) (float64, bool) {
	for _, line := range item.answerLines() {
		if v, ok := firstNumberInLine(line); ok {
			return v, true
		}
	}
	return 0, false
}

func firstNumberInLine(line string) (float64, bool) {
	matches := numericTokenRe.FindAllStringSubmatch(line, -1)
	for _, m := range matches {
		if v, ok := parseNumericMatch(m); ok {
			return v, true
		}
	}
	return 0, false
}

func parseNumericMatch(m []string) (float64, bool) {
	if len(m) < 6 {
		return 0, false
	}
	// Parenthesized negative: (4,250) or (4,250.5)
	if m[1] != "" {
		raw := strings.ReplaceAll(m[1], ",", "")
		if m[2] != "" {
			raw += "." + m[2]
		}
		v, err := strconv.ParseFloat(raw, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
			return 0, false
		}
		return -v, true
	}
	// Standard signed/unsigned number
	if m[4] != "" {
		raw := strings.ReplaceAll(m[4], ",", "")
		if m[5] != "" {
			raw += "." + m[5]
		}
		v, err := strconv.ParseFloat(raw, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
			return 0, false
		}
		if m[3] == "-" {
			v = -v
		}
		return v, true
	}
	return 0, false
}

// extractQuartersOrNA inspects Item 8.5 / 8.7 / 8.8 for either a numeric quarter
// count or an explicit "N/A" (indicating positive/zero operating cash flow).
// Missing or unparseable values stay (nil, nil) and are never coerced to 0.
func extractQuartersOrNA(item appendixItem) (*float64, *bool) {
	for _, cleaned := range item.answerLines() {
		// Check N/A first if unquoted on the value line.
		if naTokenRe.MatchString(cleaned) && !strings.Contains(strings.ToLower(cleaned), `"n/a"`) {
			t := true
			return nil, &t
		}
		if v, ok := firstNumberInLine(cleaned); ok && v >= 0 {
			f := false
			return &v, &f
		}
	}
	return nil, nil
}
