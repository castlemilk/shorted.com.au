package news

import (
	"context"
	"fmt"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// StockMatcher matches headline text to ASX stock codes
type StockMatcher struct {
	// Lowercase aliases grouped by their first prefixBytes bytes. Built once per run.
	byPrefix    map[string][]stockAlias
	prefixBytes int
	// Map of stock code (uppercase) -> company name
	codeToName map[string]string
}

type stockAlias struct {
	name, code string
}

func newStockMatcher(codes, aliases map[string]string) *StockMatcher {
	// A shared prefix width lets Match look up one bucket per headline offset.
	// Short names still have their original substring semantics.
	width := 3
	for name := range aliases {
		if name != "" {
			width = min(width, len(name))
		}
	}
	m := &StockMatcher{codeToName: codes, prefixBytes: width, byPrefix: make(map[string][]stockAlias)}
	for name, code := range aliases {
		if name == "" {
			continue
		}
		prefix := name[:width]
		m.byPrefix[prefix] = append(m.byPrefix[prefix], stockAlias{name, code})
	}
	return m
}

// NewStockMatcher creates a stock matcher loaded from the database
func NewStockMatcher(ctx context.Context, db *pgxpool.Pool) (*StockMatcher, error) {
	rows, err := db.Query(ctx, `
		SELECT stock_code, COALESCE(company_name, '')
		FROM "company-metadata"
		WHERE stock_code IS NOT NULL AND stock_code != ''
	`)
	if err != nil {
		return nil, fmt.Errorf("query stock codes: %w", err)
	}
	defer rows.Close()

	codes := make(map[string]string)
	aliases := make(map[string]string)

	for rows.Next() {
		var code, name string
		if err := rows.Scan(&code, &name); err != nil {
			continue
		}
		code = strings.TrimSpace(code)
		name = strings.TrimSpace(name)
		if code == "" {
			continue
		}

		codes[strings.ToUpper(code)] = name

		if name != "" {
			// Index by full name
			aliases[strings.ToLower(name)] = code

			// Index by first word of company name (e.g., "Commonwealth" -> CBA)
			words := strings.Fields(name)
			if len(words) > 0 && len(words[0]) > 3 {
				aliases[strings.ToLower(words[0])] = code
			}
		}
	}

	return newStockMatcher(codes, aliases), rows.Err()
}

// Count returns the number of loaded stock codes
func (m *StockMatcher) Count() int {
	return len(m.codeToName)
}

// asxRefRe matches explicit ticker references like "ASX:LOT" or
// "(ASX: LOT)". The ASX prefix is case-insensitive; the captured code's
// casing is checked separately (must be uppercase).
var asxRefRe = regexp.MustCompile(`(?i)\bASX\s*:\s*([A-Za-z]{2,5})\b`)

// Match tries to find a stock code mentioned in a headline.
//
// ASX tickers in headlines are conventionally UPPERCASE ("LOT", "BHP").
// A bare ticker token only matches when it appears in the ORIGINAL
// headline as an exact UPPERCASE word — otherwise common-word collisions
// ("a lot of confidence" → LOT, "5 new stocks" → NEW, "should I buy" →
// BUY) produce false tags. Explicit "ASX:CODE" / "$CODE" references and
// company-name matching are exempt from the casing rule.
func (m *StockMatcher) Match(headline string) string {
	// Explicit "ASX:CODE" / "(ASX: CODE)" references — prefix any case,
	// code must be uppercase.
	for _, ref := range asxRefRe.FindAllStringSubmatch(headline, -1) {
		code := ref[1]
		if code != strings.ToUpper(code) {
			continue
		}
		if _, ok := m.codeToName[code]; ok {
			return code
		}
	}

	words := strings.FieldsSeq(headline)

	// First pass: look for ticker tokens in the original (case-preserved) headline
	for word := range words {
		clean := strings.Trim(word, "()[]{}:;,.'\"!?")
		// "$BHP" cashtag — strict ticker prefix always counts
		if strings.HasPrefix(clean, "$") && len(clean) >= 4 && len(clean) <= 6 {
			code := strings.ToUpper(strings.TrimPrefix(clean, "$"))
			if _, ok := m.codeToName[code]; ok {
				return code
			}
		}

		if len(clean) < 3 || len(clean) > 5 {
			continue
		}
		// Keys are uppercase, so a case-sensitive lookup also enforces casing.
		if _, ok := m.codeToName[clean]; ok {
			return clean
		}
	}

	// Look for the longest alias anywhere, taking the earliest on equal length.
	if len(m.byPrefix) == 0 {
		return ""
	}
	lowerHeadline := strings.ToLower(headline)
	var best stockAlias
	for i := 0; i+m.prefixBytes <= len(lowerHeadline); i++ {
		rest := lowerHeadline[i:]
		for _, alias := range m.byPrefix[rest[:m.prefixBytes]] {
			if len(alias.name) > len(best.name) && strings.HasPrefix(rest, alias.name) {
				best = alias
			}
		}
	}
	return best.code
}
