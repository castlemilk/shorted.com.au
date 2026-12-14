package backtest

import (
	"fmt"
	"math"
	"strings"
	"testing"

	"cloud.google.com/go/civil"

	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/features"
)

// These digests were captured before the streaming encoder replaced the
// string formatter. Published identities rely on the exact text of each row.
func TestPriceHashesRemainByteCompatible(t *testing.T) {
	first := civil.Date{Year: 2024, Month: 2, Day: 29}
	code := strings.Repeat("A", 160)
	bars := []features.Bar{
		{
			Date: first, Open: math.Copysign(0, -1), High: math.Inf(1), Low: math.NaN(),
			Close: math.SmallestNonzeroFloat64, AdjClose: 1.23456789012345, Volume: 1e20,
		},
		{Date: first.AddDays(1), Open: math.Inf(-1), Volume: 1234.5},
	}
	in := &MemoryInputs{BarsByCode: map[string][]features.Bar{code: bars}}
	full, err := InputHash(in)
	if err != nil {
		t.Fatal(err)
	}
	const wantFull = "9f0591f80ca39b95005c1d0f4ef7a857aec69b62d82386094adb4c47e1928245"
	if full != wantFull {
		t.Fatalf("full price history hash = %s, want %s", full, wantFull)
	}
	cutoff := CodeDigests(in, first)[code]
	wantCutoff := Digest{Rows: 1, Sum: "2af11edca6c99cffc5a73d87292ce574"}
	if cutoff != wantCutoff {
		t.Fatalf("cutoff digest = %+v, want %+v", cutoff, wantCutoff)
	}
}

func BenchmarkPriceHistoryHashes(b *testing.B) {
	in := &MemoryInputs{BarsByCode: map[string][]features.Bar{}}
	first := civil.Date{Year: 2020, Month: 1, Day: 1}
	for code := 0; code < 12; code++ {
		rows := make([]features.Bar, 512)
		for i := range rows {
			p := float64(i+code+1) / 7
			rows[i] = features.Bar{Date: first.AddDays(i), Open: p, High: p + 1, Low: p - 1, Close: p, AdjClose: p, Volume: 12000 + float64(i)}
		}
		in.BarsByCode[fmt.Sprintf("ASX%03d", code)] = rows
	}
	cutoff := first.AddDays(480)
	b.ReportAllocs()
	for b.Loop() {
		if _, err := InputHash(in); err != nil {
			b.Fatal(err)
		}
		CodeDigests(in, cutoff)
	}
}
