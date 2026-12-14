package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"
)

type vicTransport func(*http.Request) (*http.Response, error)

func (f vicTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestDataVicPublishedResource(t *testing.T) {
	const latest = "https://www.land.vic.gov.au/houses-by-suburb-2015-2025.xlsx"
	const catalogue = `{"success":true,"result":{"license_id":"cc-by","resources":[
      {"url":"https://www.land.vic.gov.au/houses-by-suburb-2014-2024.xlsx"},
      {"url":"https://unrelated.example/houses-by-suburb-2020-2030.xlsx"},
      {"url":"` + latest + `"}]}}`
	for _, tc := range []struct {
		name      string
		status    int
		body      []byte
		wantError string
	}{
		{"valid", 200, vicFixture(t), ""},
		{"denied", 403, nil, "HTTP 403"},
		{"invalid workbook", 200, []byte("not a workbook"), "zip"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			client := &http.Client{Transport: vicTransport(func(req *http.Request) (*http.Response, error) {
				calls++
				status, data := 200, []byte(catalogue)
				switch req.URL.String() {
				case vicCatalogueURL:
				case latest:
					status, data = tc.status, tc.body
				default:
					return nil, fmt.Errorf("unexpected request to %s", req.URL)
				}
				return &http.Response{StatusCode: status, Body: io.NopCloser(bytes.NewReader(data)), Header: make(http.Header)}, nil
			})}
			obs, err := readVICSuburbMedians(context.Background(), client)
			if calls != 2 {
				t.Fatalf("made %d requests", calls)
			}
			if tc.wantError != "" {
				if err == nil || !strings.Contains(err.Error(), tc.wantError) || len(obs) != 0 {
					t.Fatalf("got %v, %d rows", err, len(obs))
				}
			} else if err != nil || len(obs) != 3 {
				t.Fatalf("got %v, %d rows", err, len(obs))
			}
		})
	}
}

func TestDataVicRejectsUnpublishedResource(t *testing.T) {
	for _, s := range []string{
		`{"success":false}`,
		`{"success":true,"result":{"license_id":"unknown"}}`,
		`{"success":true,"result":{"license_id":"cc-by","resources":[{"url":"https://www.land.vic.gov.au.bad.example/houses-by-suburb-2015-2025.xlsx"}]}}`,
	} {
		if _, err := selectVICWorkbook([]byte(s)); err == nil {
			t.Fatal("accepted unusable catalogue")
		}
	}
}

func vicFixture(t *testing.T) []byte {
	t.Helper()
	f := excelize.NewFile()
	sh := f.GetSheetName(0)
	set := func(cell string, value any) {
		t.Helper()
		if err := f.SetCellValue(sh, cell, value); err != nil {
			t.Fatalf("set %s: %v", cell, err)
		}
	}
	// header: Locality + scattered year columns (mimics the real wide layout)
	set("A1", "Locality")
	set("C1", "2020")
	set("E1", "2021")
	// data rows
	set("A2", "ABBOTSFORD")
	set("C2", 862500)
	set("E2", 925000)
	set("A3", "TESTBURG")
	set("C3", "-")         // no data -> skip
	set("E3", "^ 595000")  // low-count footnote -> preliminary
	set("A4", "1,234,000") // a numeric-looking non-suburb row label is fine; only data cols read
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestParseVICSuburbMedians(t *testing.T) {
	obs, err := parseVICSuburbMedians(vicFixture(t))
	if err != nil {
		t.Fatal(err)
	}
	get := func(region string, year int) (Observation, bool) {
		for _, o := range obs {
			if o.RegionCode == region && o.Period.Year() == year {
				return o, true
			}
		}
		return Observation{}, false
	}

	ab2020, ok := get("SUBURB:VIC-ABBOTSFORD", 2020)
	if !ok || ab2020.Value != 862500 || ab2020.StateCode != "VIC" || ab2020.Measure != "median_price" ||
		ab2020.DwellingType != "house" || ab2020.PeriodFreq != "A" || ab2020.Source != "vg_vic" {
		t.Errorf("ABBOTSFORD 2020: %+v ok=%v", ab2020, ok)
	}
	if ab2020.Period != time.Date(2020, 12, 31, 0, 0, 0, 0, time.UTC) {
		t.Errorf("annual period should be year-end, got %v", ab2020.Period)
	}
	tb2021, ok := get("SUBURB:VIC-TESTBURG", 2021)
	if !ok || tb2021.Value != 595000 || !tb2021.IsPreliminary {
		t.Errorf("TESTBURG 2021 (^595000): %+v ok=%v want 595000 preliminary", tb2021, ok)
	}
	if _, ok := get("SUBURB:VIC-TESTBURG", 2020); ok {
		t.Errorf("TESTBURG 2020 was '-', should be skipped")
	}
}

func TestVICCheckCurrentAndLocalFileOverride(t *testing.T) {
	const catalogue = `{"success":true,"result":{"license_id":"cc-by","resources":[
      {"url":"https://www.land.vic.gov.au/houses-by-suburb-2014-2024.xlsx"},
      {"url":"https://www.land.vic.gov.au/houses-by-suburb-2015-2025.xlsx"}]}}`

	calls := 0
	client := &http.Client{Transport: vicTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		if req.URL.String() != vicCatalogueURL {
			return nil, fmt.Errorf("unexpected workbook download to %s", req.URL)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(catalogue)), Header: make(http.Header)}, nil
	})}

	p2025 := time.Date(2025, 12, 31, 0, 0, 0, 0, time.UTC)
	if ok, detail := checkVICCurrentWithClient(context.Background(), client, &p2025); !ok || !strings.Contains(detail, "2025-12-31") {
		t.Fatalf("2025 cursor: got ok=%v detail=%q, want current", ok, detail)
	}
	if calls != 1 {
		t.Fatalf("expected 1 CKAN call, got %d", calls)
	}

	p2024 := time.Date(2024, 12, 31, 0, 0, 0, 0, time.UTC)
	if ok, _ := checkVICCurrentWithClient(context.Background(), client, &p2024); ok {
		t.Fatalf("2024 cursor should not be considered current when 2025 is published")
	}
	if ok, _ := checkVICCurrentWithClient(context.Background(), client, nil); ok {
		t.Fatalf("nil cursor should not be considered current")
	}

	// Verify runOfficialJobOutcome honors checkCurrent and records status="ok" without calling fn.
	fnCalled := false
	recordedStatus, recordedDetail := "", ""
	ok, _ := runOfficialJobOutcome(context.Background(), officialJob{
		name: vicSource,
		fn: func(context.Context) ([]Observation, error) {
			fnCalled = true
			return nil, fmt.Errorf("should not fetch when already current")
		},
		checkCurrent: func(ctx context.Context, p *time.Time) (bool, string) {
			return checkVICCurrentWithClient(ctx, client, p)
		},
	}, officialJobIO{
		lockSource:     func(context.Context, string) (func(), error) { return func() {}, nil },
		loadLastPeriod: func(context.Context, string) (*time.Time, error) { return &p2025, nil },
		updateRun: func(_ context.Context, _ string, _ *time.Time, _ int, status, detail string) error {
			recordedStatus, recordedDetail = status, detail
			return nil
		},
	})
	if !ok || fnCalled || recordedStatus != "ok" || !strings.Contains(recordedDetail, "2025-12-31") {
		t.Fatalf("runOfficialJobOutcome: ok=%v fnCalled=%v status=%q detail=%q", ok, fnCalled, recordedStatus, recordedDetail)
	}

	// Verify VIC_VPSR_FILE override parses local workbook without any HTTP call.
	tmpFile := t.TempDir() + "/houses-by-suburb-2015-2025.xlsx"
	if err := os.WriteFile(tmpFile, vicFixture(t), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("VIC_VPSR_FILE", tmpFile)
	obs, err := ingestVICSuburbMedians(context.Background())
	if err != nil || len(obs) != 3 {
		t.Fatalf("local VIC_VPSR_FILE ingest: err=%v rows=%d", err, len(obs))
	}
}

// TestLiveVICSmoke downloads the published annual workbook over standard HTTP.
// Gated behind RUN_LIVE=1.
func TestLiveVICSmoke(t *testing.T) {
	if os.Getenv("RUN_LIVE") != "1" {
		t.Skip("set RUN_LIVE=1 to hit the live VIC fetch")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	obs, err := ingestVICSuburbMedians(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(obs) < 1000 {
		t.Fatalf("expected many VIC suburb-year medians, got %d", len(obs))
	}
	t.Logf("live VIC: %d suburb-year observations", len(obs))
}
