package shorts

import (
	"fmt"
	"sort"
	"strings"
)

// partyTwins maps a second code for a party to the one we file it under. The
// House and Senate lists name some parties differently: a Liberal is LP in the
// House and LIB in the Senate. Read as two parties, a filter by "Liberal" finds
// half of them and a chart by party draws them twice. The web's PARTY_LABEL
// (party-palette.ts) gives both codes of a pair the same name.
//
// LNP and CLP are not here: they are parties of their own.
var partyTwins = map[string]string{
	"LIB":        "LP",
	"NAT":        "NP",
	"CA":         "XEN",
	"FFP":        "FF",
	"PHON":       "ON",
	"UAP [2018]": "UAP",
}

func canonicalParty(code string) string {
	code = strings.ToUpper(strings.TrimSpace(code))
	if first, ok := partyTwins[code]; ok {
		return first
	}
	return code
}

// partyCodes returns every code the party of this code is recorded under, for
// `= ANY($n)`.
func partyCodes(code string) []string {
	first := canonicalParty(code)
	codes := []string{first}
	for twin, of := range partyTwins {
		if of == first {
			codes = append(codes, twin)
		}
	}
	sort.Strings(codes)
	return codes
}

// partyKeySQL folds a party code column to one code a party, "" where none is
// recorded, so that GROUP BY makes one group of each party. column is written
// by us, never by a caller.
func partyKeySQL(column string) string {
	twins := make([]string, 0, len(partyTwins))
	for twin := range partyTwins {
		twins = append(twins, twin)
	}
	sort.Strings(twins)
	key := fmt.Sprintf("upper(btrim(COALESCE(%s, '')))", column)
	var sql strings.Builder
	sql.WriteString("CASE " + key)
	for _, twin := range twins {
		fmt.Fprintf(&sql, " WHEN '%s' THEN '%s'", twin, partyTwins[twin])
	}
	sql.WriteString(" ELSE " + key + " END")
	return sql.String()
}
