package news

import (
	"fmt"
	"math/rand/v2"
	"slices"
	"testing"
	"time"
)

func TestMakeShingles(t *testing.T) {
	shingles := makeShingles("This Insider Has Just Sold Shares In Gold Hydrogen - simplywall.st", 3)
	if len(shingles) == 0 {
		t.Error("expected non-empty shingles for a real headline")
	}
}

func TestSameStoryMarket(t *testing.T) {
	sh := func(h string) map[string]struct{} { return makeShingles(h, 3) }

	// Templated insider headlines about DIFFERENT companies must NOT cluster.
	insider1 := sh("This Insider Has Just Sold Shares In Gold Hydrogen - simplywall.st")
	insider2 := sh("This Insider Has Just Sold Shares In Challenger - simplywall.st")
	if sameStoryMarket(insider1, insider2, 3) {
		t.Error("templated insider headlines about different companies must NOT cluster")
	}

	// Same story with one differing word MUST cluster.
	oil1 := sh("Oil Falls 15% on Iran Ceasefire: What to Do With ASX Stocks like WDS, STO, BPT")
	oil2 := sh("Oil Crashed 15% on Iran Ceasefire: What to Do With ASX Stocks like WDS, STO, BPT")
	if !sameStoryMarket(oil1, oil2, 3) {
		t.Error("same story with one differing word MUST cluster")
	}

	// Suffix-only syndication MUST cluster.
	cu1 := sh("Copper is going ballistic. Which ASX shares are riding the boom?")
	cu2 := sh("Copper is going ballistic. Which ASX shares are riding the boom? - The Motley Fool Australia")
	if !sameStoryMarket(cu1, cu2, 3) {
		t.Error("suffix-only syndication MUST cluster")
	}
}

// TestSameStoryMarketOverlapRatios is a diagnostic test that reports computed
// overlap ratios for each case so the chosen threshold can be validated.
func TestSameStoryMarketOverlapRatios(t *testing.T) {
	sh := func(h string) map[string]struct{} { return makeShingles(h, 3) }

	cases := []struct {
		name        string
		a, b        string
		wantCluster bool
	}{
		{
			name:        "insider different companies",
			a:           "This Insider Has Just Sold Shares In Gold Hydrogen - simplywall.st",
			b:           "This Insider Has Just Sold Shares In Challenger - simplywall.st",
			wantCluster: false,
		},
		{
			name:        "oil one word diff",
			a:           "Oil Falls 15% on Iran Ceasefire: What to Do With ASX Stocks like WDS, STO, BPT",
			b:           "Oil Crashed 15% on Iran Ceasefire: What to Do With ASX Stocks like WDS, STO, BPT",
			wantCluster: true,
		},
		{
			name:        "copper suffix only",
			a:           "Copper is going ballistic. Which ASX shares are riding the boom?",
			b:           "Copper is going ballistic. Which ASX shares are riding the boom? - The Motley Fool Australia",
			wantCluster: true,
		},
	}

	for _, tc := range cases {
		sa := sh(tc.a)
		sb := sh(tc.b)
		shared := shingleOverlap(sa, sb)
		smaller := min(len(sb), len(sa))
		ratio := float64(shared) / float64(smaller)
		got := sameStoryMarket(sa, sb, 3)
		t.Logf("[%s] |A|=%d |B|=%d shared=%d smaller=%d ratio=%.3f clustered=%v (want=%v)",
			tc.name, len(sa), len(sb), shared, smaller, ratio, got, tc.wantCluster)
		if got != tc.wantCluster {
			t.Errorf("  FAIL: got clustered=%v, want=%v", got, tc.wantCluster)
		}
	}
}

// shingleOverlap returns the size of the intersection of two shingle sets.
func shingleOverlap(a, b map[string]struct{}) int {
	if len(a) > len(b) {
		a, b = b, a
	}
	count := 0
	for k := range a {
		if _, ok := b[k]; ok {
			count++
		}
	}
	return count
}

// sameStoryMarket reports whether two headline shingle sets are near-identical
// for market-wide (no stock code) candidates. Templated headlines about
// different companies share boilerplate 3-grams (e.g. "insider just sold"),
// so a flat count threshold falsely merges them. We additionally require that
// shared shingles cover ≥ 60% of the smaller shingle set — genuine same-story
// pairs (one word changed, or a syndication suffix added) will easily clear
// this bar, while template variants won't.
func sameStoryMarket(a, b map[string]struct{}, minOverlap int) bool {
	shared := shingleOverlap(a, b)
	if shared < minOverlap {
		return false
	}
	return shared*10 >= min(len(a), len(b))*6
}

// Compare every edge and its order with the original exhaustive algorithm.
// A difference can change a cluster UUID even when the membership is identical.
func TestIndexedClusterEdges(t *testing.T) {
	rng := rand.New(rand.NewPCG(5, 11))
	var group []*clusterCandidate
	for i := range 160 {
		c := &clusterCandidate{id: fmt.Sprint(i), publishedAt: time.Unix(0, 0).Add(-time.Duration(i) * 12 * time.Minute), shingles: map[string]struct{}{}}
		for range 9 {
			c.shingles[fmt.Sprint(rng.IntN(19))] = struct{}{}
		}
		group = append(group, c)
	}
	for _, market := range []bool{true, false} {
		for _, minimum := range []int{1, 3, 6} {
			var got, want [][2]string
			err := visitMatchingPairs(t.Context(), group, market, minimum, func(a, b string) { got = append(got, [2]string{a, b}) })
			if err != nil {
				t.Fatal(err)
			}
			for i, a := range group {
				for _, b := range group[i+1:] {
					if a.publishedAt.Sub(b.publishedAt) > 12*time.Hour {
						break
					}
					matched := shingleOverlap(a.shingles, b.shingles) >= minimum
					if market {
						matched = sameStoryMarket(a.shingles, b.shingles, minimum)
					}
					if matched {
						want = append(want, [2]string{a.id, b.id})
					}
				}
			}
			if !slices.Equal(got, want) {
				t.Fatalf("market=%v minimum=%d: edges differ, got %d want %d", market, minimum, len(got), len(want))
			}
		}
	}
}
