package news

import (
	"encoding/csv"
	"io"
	"os"
	"strings"
	"testing"
)

// newTestMatcher builds an in-memory matcher with codes that overlap
// with common English words plus a couple of unambiguous tickers, so we
// can verify the strict-casing rule fires for ALL bare-ticker matches.
func newTestMatcher() *StockMatcher {
	return newStockMatcher(
		map[string]string{
			"BHP":  "BHP Group",
			"CSL":  "CSL Limited",
			"ZIP":  "Zip Co",
			"NEW":  "New Energy Solar",
			"BUY":  "Bounty Oil & Gas Nl",
			"HAS":  "Hastings Technology Metals",
			"AGO":  "Atlas Iron",
			"GOLD": "Gblx Gold",
			"DRO":  "Droneshield",
			"LYC":  "Lynas Rare Earths",
			"LOT":  "Lotus Resources",
		},
		map[string]string{
			"bhp group":                  "BHP",
			"csl limited":                "CSL",
			"zip co":                     "ZIP",
			"new energy solar":           "NEW",
			"bounty oil & gas nl":        "BUY",
			"hastings technology metals": "HAS",
			"droneshield":                "DRO",
			"lynas rare earths":          "LYC",
			"lotus resources":            "LOT",
			"lotus":                      "LOT",
		},
	)
}

func TestMatch(t *testing.T) {
	m := newTestMatcher()
	cases := []struct {
		name     string
		headline string
		want     string
	}{
		// Bare tickers require an exact UPPERCASE word in the original headline
		{"all-caps real ticker", "BHP hits new high", "BHP"},
		{"normal uppercase still works", "BHP announces buyback", "BHP"},
		{"all-caps LOT matches LOT", "LOT shorts surge as Kayelekera burns", "LOT"},
		{"lowercase 'lot' must not match LOT", "'A lot of confidence' for Ash Gardner ahead of T20 Cup", ""},
		{"title-case 'Lot' must not match LOT", "Lot of upside left in lithium, brokers say", ""},
		{"title-case bare ticker no longer matches", "Zip shorts doubled while the chart halved", ""},
		{"lowercase 'buy' must not match BUY", "Down 55%: Should I buy Zip shares?", ""},
		{"title-case 'New' must not match NEW", "5 new ASX stocks to watch", ""},
		{"title-case 'Has' in mid-sentence must not match", "Why green hydrogen still has investors talking", ""},
		{"title-case 'For' must not match", "How to invest for retirement", ""},
		{"'New' skipped, uppercase BHP wins", "New CEO for BHP", "BHP"},
		{"ALL CAPS NEW still matches the NEW ticker", "NEW announces dividend boost", "NEW"},

		// Explicit ticker references
		{"$BUY cashtag matches BUY ticker", "$BUY rallies on oil discovery", "BUY"},
		{"ASX:NEW prefix matches NEW ticker", "ASX:NEW posts quarterly update", "NEW"},
		{"(ASX:LOT) with company name", "Lotus Resources (ASX:LOT) faces production halt", "LOT"},
		{"(ASX: LOT) with space after colon", "Uranium hopeful (ASX: LOT) flags production halt", "LOT"},
		{"lowercase asx: prefix with uppercase code", "asx:LOT in the spotlight", "LOT"},

		// Company-name matching is unaffected by the casing rule
		{"company name match (no ticker)", "Droneshield faces ASIC probe", "DRO"},
		{"another name match", "Why Lynas Rare Earths shares fell today", "LYC"},
		{"first-word name match", "Lotus boss talks up Kayelekera restart", "LOT"},

		// Empty / no match
		{"unrelated headline", "Bond yields shock the market today", ""},
		{"ticker-shaped non-code", "OPEC announces output cut", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := m.Match(c.headline)
			if got != c.want {
				t.Errorf("Match(%q) = %q, want %q", c.headline, got, c.want)
			}
		})
	}
}

// Exercise ticker, company-name and untagged paths against the repository's ASX universe.
func BenchmarkHeadlineMatch(b *testing.B) {
	f, err := os.Open("../../../../../analysis/data/asx_company_metadata_basic.csv")
	if err != nil {
		b.Fatal(err)
	}
	defer func() {
		if err := f.Close(); err != nil {
			b.Error(err)
		}
	}()
	r := csv.NewReader(f)
	if _, err := r.Read(); err != nil {
		b.Fatal(err)
	}
	codes, aliases := map[string]string{}, map[string]string{}
	for {
		row, err := r.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			b.Fatal(err)
		}
		name, code := strings.ToLower(strings.TrimSpace(row[0])), strings.TrimSpace(row[5])
		if code == "" {
			continue
		}
		codes[strings.ToUpper(code)] = name
		if name != "" {
			aliases[name] = code
			words := strings.Fields(name)
			if len(words[0]) > 3 {
				aliases[words[0]] = code
			}
		}
	}
	m := newStockMatcher(codes, aliases)
	headlines := []string{
		"Bond yields shock the market ahead of inflation figures",
		"Why Lynas Rare Earths shares fell today",
		"Iron ore prices fall as global steel demand slows",
		"ASX:LOT posts quarterly update",
	}
	i := 0
	for b.Loop() {
		m.Match(headlines[i%len(headlines)])
		i++
	}
}

func TestIndexedCompanyNames(t *testing.T) {
	m := newStockMatcher(nil, map[string]string{
		"xy": "SHORT", "stone": "PART", "riverstone": "FULL",
		"café": "CAFE", "rêve": "REVE", "delta": "LEFT", "alpha": "RIGHT",
	})
	for headline, want := range map[string]string{
		"lobbyist": "", "xylophone": "", "xy rises": "SHORT",
		"cornerstone": "", "stone rises": "PART",
		"stone and riverstone": "FULL", "CAFÉ": "CAFE", "un RÊVE": "REVE",
		"delta alpha": "LEFT", "alpha delta": "RIGHT",
	} {
		if got := m.Match(headline); got != want {
			t.Errorf("Match(%q) = %q, want %q", headline, got, want)
		}
	}
}
