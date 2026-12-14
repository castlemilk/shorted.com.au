package ownership

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"
)

// Exercise download, validation, CSV decoding and aggregation through the
// scheduled job's disclosure reader. Most rows in a global portfolio are
// outside the ASX universe.
func BenchmarkDisclosureCSV(b *testing.B) {
	body := []byte("\ufeffSecurity identifier,Asset class,Security name,Value (AUD),Currency\n")
	body = append(body, bytes.Repeat([]byte("AAPL US,Listed equities,Apple Inc,1102,USD\n"), 64_000)...)
	body = append(body, []byte("BHP AU,Listed equities,BHP Group Ltd,2102,AUD\n")...)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(body)
	}))
	b.Cleanup(server.Close)
	source := phdSource{Institution: "sample", Option: "Balanced", URL: server.URL, Format: "csv"}
	now := time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)
	b.ReportAllocs()
	b.SetBytes(int64(len(body)))
	b.ResetTimer()
	for range b.N {
		snap, err := fetchPHD(b.Context(), server.Client(), source, testCodes, nil, now)
		if err != nil || snap.RowsTotal != 64_001 || len(snap.Holdings) != 1 || snap.Holdings[0].Code != "BHP" {
			b.Fatalf("rows=%d, holdings=%v, err=%v", snap.RowsTotal, snap.Holdings, err)
		}
	}
}

// A new header can re-order columns midway through a disclosure workbook.
func TestPHDWorkbookRepeatedHeader(t *testing.T) {
	book := excelize.NewFile()
	t.Cleanup(func() { _ = book.Close() })
	for cell, row := range map[string][]string{
		"A2": {"Security identifier", "Name", "Value (AUD)", "Units"},
		"A3": {"BHP AU", "BHP Group Ltd", "100", "2"},
		"A8": {"Units", "Value (AUD)", "Name", "Security identifier"},
		"A9": {"3", "130", "BHP Group Ltd", "BHP AU"},
	} {
		if err := book.SetSheetRow("Sheet1", cell, &row); err != nil {
			t.Fatal(err)
		}
	}
	body, err := book.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	src := phdSource{Institution: "sample", Option: "Balanced", Format: "xlsx"}
	now := time.Date(2026, 6, 30, 0, 0, 0, 0, time.UTC)
	snap, err := parsePHDWorkbook(src, "fixture", body.Bytes(), testCodes, nil, now)
	if err != nil {
		t.Fatal(err)
	}
	if snap.RowsTotal != 2 || len(snap.Holdings) != 1 || snap.AsAt != "2026-06-30" {
		t.Fatalf("snapshot %+v", snap)
	}
	h := snap.Holdings[0]
	if h.Code != "BHP" || h.Units == nil || *h.Units != 5 || h.Value == nil || *h.Value != 230 {
		t.Fatalf("holding %+v", h)
	}
}

func TestPHDFailsClosedOnRowReadError(t *testing.T) {
	fault := errors.New("interrupted row stream")
	reader := holdingsCSV([]byte("Security identifier,Value (AUD)\nBHP AU,120\n"))
	next := func() ([]string, error) {
		row, err := reader.Read()
		if errors.Is(err, io.EOF) {
			return nil, fault
		}
		return row, err
	}
	snap, err := parsePHD(phdSource{}, "fixture", next, testCodes, nil, time.Time{})
	if !errors.Is(err, fault) || !reflect.DeepEqual(snap, snapshot{}) {
		t.Fatalf("partial snapshot %+v, err %v", snap, err)
	}
}
