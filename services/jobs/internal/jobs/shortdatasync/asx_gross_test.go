package shortdatasync

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const realisticASXGrossFixture = `Australian Securities Exchange Limited
Gross Short Sales reported for 16-Dec-2026

ASX                                                                          Reported Gross        Issued     % Issued
Code  Company Name                              Product/Class                   Short Sales       Capital      Capital
----------------------------------------------------------------------------------------------------------------------
360   LIFE360 INC.                              CDI 1:1                             412,350   225,100,000         0.18
a2m   THE A2 MILK COMPANY LIMITED               ORDINARY                          1,234,567   722,934,808         0.17
BHP   BHP GROUP LIMITED                         ORDINARY                          5,432,100 5,071,530,817         0.11
PLS   PILBARA MINERALS LIMITED                  ORDINARY                         12,500,000 3,009,720,962         0.42
VGS   VANGUARD MSCI INDEX INTERNATIONAL SHARES  EXCH TRADED FUND                     15,000             0            -
XYZ   MISSING CAPITAL LIMITED                   ORDINARY                             25,000             -            -
ZZZ   BLANK PERCENT LIMITED                     ORDINARY                             10,000   100,000,000            -
BAD   NEGATIVE VALUE CORP                       ORDINARY                             -5,000   100,000,000         0.01
GARBAGE LINE WITH NO NUMBERS
----------------------------------------------------------------------------------------------------------------------
Total                                                                            19,629,017
Note: Gross short sales reflect daily short-sale turnover reported on T+1.
End of Report
`

func TestParseASXGrossShortSales_RealisticFixture(t *testing.T) {
	reportDate, rows, err := ParseASXGrossShortSales(strings.NewReader(realisticASXGrossFixture))
	require.NoError(t, err)
	assert.Equal(t, time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC), reportDate)
	require.Len(t, rows, 7)

	// 360 CDI 1:1
	assert.Equal(t, "360", rows[0].StockCode)
	assert.Equal(t, "LIFE360 INC.", rows[0].CompanyName)
	assert.Equal(t, "CDI 1:1", rows[0].ProductClass)
	assert.Equal(t, int64(412350), rows[0].GrossShortSales)
	require.NotNil(t, rows[0].IssuedCapital)
	assert.Equal(t, int64(225100000), *rows[0].IssuedCapital)
	require.NotNil(t, rows[0].GrossShortPct)
	assert.InDelta(t, 0.18, *rows[0].GrossShortPct, 1e-9)

	// Lowercase code normalized to uppercase
	assert.Equal(t, "A2M", rows[1].StockCode)
	assert.Equal(t, "THE A2 MILK COMPANY LIMITED", rows[1].CompanyName)
	assert.Equal(t, "ORDINARY", rows[1].ProductClass)
	assert.Equal(t, int64(1234567), rows[1].GrossShortSales)

	// Zero issued capital stays nil (never coerced to 0 / 0.0%)
	assert.Equal(t, "VGS", rows[4].StockCode)
	assert.Equal(t, "EXCH TRADED FUND", rows[4].ProductClass)
	assert.Equal(t, int64(15000), rows[4].GrossShortSales)
	assert.Nil(t, rows[4].IssuedCapital)
	assert.Nil(t, rows[4].GrossShortPct)

	// Missing ("-") issued capital stays nil
	assert.Equal(t, "XYZ", rows[5].StockCode)
	assert.Nil(t, rows[5].IssuedCapital)
	assert.Nil(t, rows[5].GrossShortPct)

	// Present issued capital with missing ("-") % keeps IssuedCapital non-nil and GrossShortPct nil
	assert.Equal(t, "ZZZ", rows[6].StockCode)
	require.NotNil(t, rows[6].IssuedCapital)
	assert.Equal(t, int64(100000000), *rows[6].IssuedCapital)
	assert.Nil(t, rows[6].GrossShortPct)
}

func TestParseASXGrossShortSales_DateFormats(t *testing.T) {
	cases := []struct {
		name   string
		header string
		want   time.Time
	}{
		{
			name:   "hyphenated month",
			header: "Gross Short Sales reported for 16-Dec-2026",
			want:   time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC),
		},
		{
			name:   "spaced month",
			header: "Gross Short Sales reported for 5 Dec 2026",
			want:   time.Date(2026, 12, 5, 0, 0, 0, 0, time.UTC),
		},
		{
			name:   "uppercase month",
			header: "Gross Short Sales reported for 16-DEC-2026",
			want:   time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC),
		},
		{
			name:   "full month name",
			header: "Gross Short Sales reported for 16 December 2026",
			want:   time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC),
		},
		{
			name:   "slash date",
			header: "Gross Short Sales reported for 16/12/2026",
			want:   time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC),
		},
		{
			name:   "iso date",
			header: "Gross Short Sales reported for 2026-12-16",
			want:   time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC),
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			doc := tc.header + "\n\nBHP   BHP GROUP LIMITED   ORDINARY   100,000   1,000,000   10.00\n"
			gotDate, rows, err := ParseASXGrossShortSales(strings.NewReader(doc))
			require.NoError(t, err)
			assert.Equal(t, tc.want, gotDate)
			require.Len(t, rows, 1)
			assert.Equal(t, tc.want, rows[0].ReportDate)
		})
	}
}

func TestParseASXGrossShortSales_MissingDateErrors(t *testing.T) {
	_, _, err := ParseASXGrossShortSales(strings.NewReader("BHP  BHP GROUP LIMITED  ORDINARY  100  1,000  10.00\n"))
	require.ErrorIs(t, err, ErrMissingASXReportDate)
}

func TestParseASXGrossShortSales_DeduplicatesByCodeAndProductClass(t *testing.T) {
	doc := `Australian Securities Exchange Limited
Gross Short Sales reported for 16 Dec 2026

Code  Company Name            Product/Class      Short Sales     Capital    Capital
-----------------------------------------------------------------------------------
BHP   BHP GROUP LIMITED       ORDINARY             1,000,000 100,000,000       1.00
bhp   BHP GROUP LIMITED       ORDINARY               500,000 100,000,000       0.50
BHP   BHP GROUP LIMITED       DEFERRED SETTLEMENT    200,000 100,000,000       0.20
NILC  NO ISSUED CAP LTD       ORDINARY                 1,000           0          -
NILC  NO ISSUED CAP LTD       ORDINARY                 2,500           -          -
`
	_, rows, err := ParseASXGrossShortSales(strings.NewReader(doc))
	require.NoError(t, err)
	require.Len(t, rows, 3)

	// BHP ORDINARY merged: 1,000,000 + 500,000 = 1,500,000 (1.50%)
	assert.Equal(t, "BHP", rows[0].StockCode)
	assert.Equal(t, "ORDINARY", rows[0].ProductClass)
	assert.Equal(t, int64(1500000), rows[0].GrossShortSales)
	require.NotNil(t, rows[0].IssuedCapital)
	assert.Equal(t, int64(100000000), *rows[0].IssuedCapital)
	require.NotNil(t, rows[0].GrossShortPct)
	assert.InDelta(t, 1.50, *rows[0].GrossShortPct, 1e-9)

	// BHP DEFERRED SETTLEMENT kept separate
	assert.Equal(t, "BHP", rows[1].StockCode)
	assert.Equal(t, "DEFERRED SETTLEMENT", rows[1].ProductClass)
	assert.Equal(t, int64(200000), rows[1].GrossShortSales)

	// NILC ORDINARY merged: 3,500 with nil IssuedCapital and nil GrossShortPct
	assert.Equal(t, "NILC", rows[2].StockCode)
	assert.Equal(t, int64(3500), rows[2].GrossShortSales)
	assert.Nil(t, rows[2].IssuedCapital)
	assert.Nil(t, rows[2].GrossShortPct)
}

type handlerRoundTripper struct {
	handler http.Handler
}

func (h handlerRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	rec := httptest.NewRecorder()
	h.handler.ServeHTTP(rec, req)
	resp := rec.Result()
	resp.Request = req
	return resp, nil
}

func TestFetchASXGrossShortSales_HTTPResponses(t *testing.T) {
	t.Run("200 OK sends honest user agent and stamps source URL", func(t *testing.T) {
		var gotUA string
		client := &http.Client{
			Transport: handlerRoundTripper{
				handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					gotUA = r.Header.Get("User-Agent")
					w.Header().Set("Content-Type", "text/plain")
					_, _ = w.Write([]byte(realisticASXGrossFixture))
				}),
			},
		}

		testURL := "https://asx.test/data/shortsell.txt"
		reportDate, rows, err := FetchASXGrossShortSales(context.Background(), client, testURL)
		require.NoError(t, err)
		assert.Equal(t, ASXGrossShortSalesUserAgent, gotUA)
		assert.Equal(t, time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC), reportDate)
		require.Len(t, rows, 7)
		assert.Equal(t, DefaultASXGrossShortSalesSource, rows[0].Source)
		assert.Equal(t, testURL, rows[0].SourceURL)
	})

	for _, status := range []int{http.StatusForbidden, http.StatusInternalServerError} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			client := &http.Client{
				Transport: handlerRoundTripper{
					handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
						http.Error(w, "blocked or unavailable", status)
					}),
				},
			}

			_, _, err := FetchASXGrossShortSales(context.Background(), client, "https://asx.test/data/shortsell.txt")
			require.Error(t, err)
			assert.Contains(t, err.Error(), "unexpected HTTP status")
		})
	}
}

func TestASXGrossUpsertSQLAndNilPreservation(t *testing.T) {
	db := &fakeDB{}
	issued := int64(5071530817)
	pct := 0.11
	rows := []ASXGrossShortSaleRow{
		{
			ReportDate:      time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC),
			StockCode:       "bhp",
			CompanyName:     "BHP GROUP LIMITED",
			ProductClass:    "ORDINARY",
			GrossShortSales: 5432100,
			IssuedCapital:   &issued,
			GrossShortPct:   &pct,
			SourceURL:       DefaultASXGrossShortSalesURL,
		},
		{
			ReportDate:      time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC),
			StockCode:       "VGS",
			CompanyName:     "VANGUARD ETF",
			ProductClass:    "UNITS",
			GrossShortSales: 15000,
			IssuedCapital:   nil,
			GrossShortPct:   nil,
			SourceURL:       DefaultASXGrossShortSalesURL,
		},
	}

	affected, err := upsertASXGrossShortSales(context.Background(), db, rows)
	require.NoError(t, err)
	assert.Equal(t, 1, affected) // fakeDB returns UPDATE 1 per batch call
	require.Len(t, db.calls, 1)

	sql := db.calls[0].SQL
	assert.Contains(t, sql, "INSERT INTO public.asx_gross_short_sales")
	assert.Contains(t, sql, "ON CONFLICT (report_date, stock_code, product_class) DO UPDATE")
	assert.Contains(t, sql, "IS DISTINCT FROM")

	args := db.calls[0].Args
	require.Len(t, args, 18)
	// Row 1 normalized uppercase code and non-nil metrics
	assert.Equal(t, "BHP", args[1])
	assert.Equal(t, int64(5432100), args[4])
	assert.Equal(t, int64(5071530817), args[5])
	assert.Equal(t, 0.11, args[6])
	assert.Equal(t, DefaultASXGrossShortSalesSource, args[7])

	// Row 2 preserves SQL NULL (Go nil) for missing issued_capital & gross_short_pct
	assert.Equal(t, "VGS", args[10])
	assert.Equal(t, int64(15000), args[13])
	assert.Nil(t, args[14])
	assert.Nil(t, args[15])
}

func TestFetchASXGrossShortSalesDetectsWAFInterstitial(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte(`<html style="height:100%"><body><iframe src="/_Incapsula_Resource?x=1">Request unsuccessful.</iframe></body></html>`))
	}))
	defer srv.Close()

	_, _, err := FetchASXGrossShortSales(context.Background(), srv.Client(), srv.URL)
	assert.ErrorIs(t, err, ErrASXGrossShortSalesBlocked)
}
