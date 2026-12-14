package backtest

import (
	"crypto/sha256"
	"fmt"
	"math"
	"testing"

	"cloud.google.com/go/civil"
	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/features"
)

func TestASICHashPreservesPublishedEncoding(t *testing.T) {
	day := civil.Date{Year: 2024, Month: 2, Day: 29}
	negativeZero := math.Copysign(0, -1)
	rows := []features.ASICRow{
		{ReportDate: day, Code: "B|C", Product: "Fund\nB", Positions: math.Inf(1), Issued: 1e23},
		{ReportDate: day, Code: "A", Product: "α", Positions: math.NaN(), Issued: 1e-18, Percent: &negativeZero},
		{ReportDate: day, Code: "A", Product: "Second"},
		{ReportDate: day.AddDays(1), Code: "A"},
	}
	ref := sha256.New()
	for _, index := range []int{1, 2, 0, 3} {
		row := rows[index]
		pct := "-"
		if row.Percent != nil {
			pct = fmtFloat(*row.Percent)
		}
		if _, err := fmt.Fprintf(ref, "asic|%s|%s|%s|%s|%s|%s\n", row.ReportDate, row.Code, row.Product, fmtFloat(row.Positions), fmtFloat(row.Issued), pct); err != nil {
			t.Fatal(err)
		}
	}
	got, err := InputHash(&MemoryInputs{Mkt: Market{ASIC: rows}})
	if err != nil || got != fmt.Sprintf("%x", ref.Sum(nil)) {
		t.Fatalf("ASIC input digest %s, error %v; want %x", got, err, ref.Sum(nil))
	}
	if rows[0].Code != "B|C" {
		t.Fatal("hash changed the caller's row order")
	}
}

func BenchmarkASICHistoryHash(b *testing.B) {
	start := civil.Date{Year: 2010, Month: 1, Day: 1}
	codes := make([]string, 48)
	for i := range codes {
		codes[i] = fmt.Sprintf("ASX%03d", i)
	}
	var rows []features.ASICRow
	for d := range 256 {
		day := start.AddDays(d)
		for i, code := range codes {
			pct := float64(d+i) / 17
			rows = append(rows, features.ASICRow{ReportDate: day, Code: code, Product: "ORDINARY", Positions: float64(i+d) * 123, Issued: 1e8, Percent: &pct})
		}
	}
	in := &MemoryInputs{Mkt: Market{ASIC: rows}}
	b.ReportAllocs()
	for b.Loop() {
		if _, err := InputHash(in); err != nil {
			b.Fatal(err)
		}
	}
}
