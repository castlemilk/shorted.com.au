package ownership

import (
	"bytes"
	"os"
	"testing"
)

func BenchmarkETFReaders(b *testing.B) {
	codes := codesFor("BHP", "CBA", "CSL", "WTC", "ANZ", "NAB", "WBC")
	for _, tc := range []struct {
		name, file string
		parse      func(etfSource, []byte, codeSet) (snapshot, error)
	}{
		{"Betashares", "betashares_a200.csv", parseBetashares},
		{"SPDR", "spdr_stw.xlsx", parseSPDRXLSX},
		{"GlobalX", "globalx_zyau.xlsx", func(src etfSource, body []byte, codes codeSet) (snapshot, error) {
			return parseGlobalXXLSX(src, body, codes, nil)
		}},
	} {
		b.Run(tc.name, func(b *testing.B) {
			data, err := os.ReadFile("testdata/holdings/" + tc.file)
			if err != nil {
				b.Fatal(err)
			}
			if tc.name == "Betashares" {
				// Model a broad portfolio with many rows outside the ASX universe.
				data = append(data, '\n')
				data = append(data, bytes.Repeat([]byte("ZZZ US,Overseas,Equities,Other,US,USD,1,2,3,4\n"), 16000)...)
			}
			b.ReportAllocs()
			for b.Loop() {
				snap, err := tc.parse(etfSource{}, data, codes)
				if err != nil || len(snap.Holdings) == 0 {
					b.Fatalf("holdings %d, err %v", len(snap.Holdings), err)
				}
			}
		})
	}
}
