package shorts

import (
	"reflect"
	"strings"
	"testing"
)

func TestPartyCodes_FindsAPartyUnderEitherCode(t *testing.T) {
	for _, code := range []string{"LP", "lib", " LIB "} {
		if got := partyCodes(code); !reflect.DeepEqual(got, []string{"LIB", "LP"}) {
			t.Errorf("partyCodes(%q) = %v, want both codes of the Liberals", code, got)
		}
	}
	// Parties of their own, whatever their names share.
	for _, code := range []string{"LNP", "CLP", "ALP", "NEW"} {
		if got := partyCodes(code); !reflect.DeepEqual(got, []string{code}) {
			t.Errorf("partyCodes(%q) = %v, want it alone", code, got)
		}
	}
}

func TestPartyTwins_PointAtACodeThatIsNotATwin(t *testing.T) {
	for twin, of := range partyTwins {
		if _, again := partyTwins[of]; again {
			t.Errorf("%s points at %s, which points on", twin, of)
		}
		if !strings.Contains(partyKeySQL("party_ab"), "WHEN '"+twin+"' THEN '"+of+"'") {
			t.Errorf("partyKeySQL does not fold %s", twin)
		}
	}
}
