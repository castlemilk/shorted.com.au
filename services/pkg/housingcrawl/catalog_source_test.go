package housingcrawl

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// TestCatalogSourceLinesMatchTargets pins the one-line-per-target layout of
// catalog.go. The housing freshness sentinel (.github/workflows/
// housing-freshness.yml) has no Go toolchain: it reads the catalog keys
// straight out of this file with grep and awk, using the same pattern as
// catalogLine below. If an entry is reformatted across lines, or a field moves,
// the sentinel would silently judge fewer suburbs; this test fails first.
func TestCatalogSourceLinesMatchTargets(t *testing.T) {
	src, err := os.ReadFile("catalog.go")
	if err != nil {
		t.Fatalf("read catalog.go: %v", err)
	}
	catalogLine := regexp.MustCompile(`^\s*\{"([^"]+)", "([^"]+)", "([0-9]{4})", "([A-Z]{2,3})",`)

	parsed := map[string]bool{}
	for _, line := range strings.Split(string(src), "\n") {
		m := catalogLine.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		parsed[freshnessKey(m[2], m[4], m[3])] = true
	}

	want := map[string]bool{}
	for _, target := range CatalogTargets {
		want[freshnessKey(target.Display, target.State, target.Postcode)] = true
	}

	if len(parsed) != len(want) {
		t.Errorf("parsed %d catalog keys from catalog.go source, CatalogTargets has %d", len(parsed), len(want))
	}
	for key := range want {
		if !parsed[key] {
			t.Errorf("CatalogTargets key %q is not on a single parseable line in catalog.go", key)
		}
	}
	for key := range parsed {
		if !want[key] {
			t.Errorf("catalog.go line parses to %q, which is not in CatalogTargets", key)
		}
	}
}
