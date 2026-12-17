package announcements

import (
	"context"
	"testing"
)

type fakeCashRunwayPassStore struct {
	pending  []pendingCashRunwayFiling
	upserted []*AppendixCashRunwayRecord
}

func (f *fakeCashRunwayPassStore) SelectPendingCashRunway(_ context.Context, limit int) ([]pendingCashRunwayFiling, error) {
	if limit < len(f.pending) {
		return f.pending[:limit], nil
	}
	return f.pending, nil
}

func (f *fakeCashRunwayPassStore) UpsertCashRunway(_ context.Context, rec *AppendixCashRunwayRecord) error {
	f.upserted = append(f.upserted, rec)
	return nil
}

const sample4CPassPDF = `Appendix 4C
Quarterly cash flow report for entities subject to Listing Rule 4.7B
Quarter ended ("current quarter"): 30 September 2026
Consolidated statement of cash flows ($A'000)
1.9 Net cash from / (used in) operating activities (2,500)
4.6 Cash and cash equivalents at end of period 3,000
8.3 Unused finance facilities available at quarter end 500
8.4 Total available funding (item 8.2 + item 8.3) 3,500
8.5 Estimated quarters of funding available (item 8.4 divided by item 8.1) 1.4
`

const sample5BPassPDF = `Appendix 5B
Mining exploration entity or oil and gas exploration entity quarterly cash flow report
Quarter ended ("current quarter"): 31 December 2026
Consolidated statement of cash flows (US$'000)
1.9 Net cash from / (used in) operating activities (1,000)
4.6 Cash and cash equivalents at end of period 2,800
8.5 Unused finance facilities available at quarter end 0
8.6 Total available funding (item 8.4 + item 8.5) 2,800
8.7 Estimated quarters of funding available (item 8.6 divided by item 8.3) 2.8
`

func TestRunCashRunwayPassExtractsAndUpserts(t *testing.T) {
	store := &fakeCashRunwayPassStore{
		pending: []pendingCashRunwayFiling{
			{
				StockCode:        "abc",
				AnnouncementDate: "2026-10-28",
				Headline:         "Quarterly Activities & Appendix 4C Cash Flow Report",
				URL:              "https://announcements.asx.com.au/abc-4c.pdf",
			},
			{
				StockCode:        "xyz",
				AnnouncementDate: "2027-01-29",
				Headline:         "Appendix 5B Mining Exploration Quarterly Report",
				URL:              "https://announcements.asx.com.au/xyz-5b.pdf",
			},
			{
				StockCode:        "empty",
				AnnouncementDate: "2026-10-30",
				Headline:         "Appendix 4C - Scanned Only",
				URL:              "https://announcements.asx.com.au/empty.pdf",
			},
		},
	}

	texts := map[string]string{
		"https://announcements.asx.com.au/abc-4c.pdf": sample4CPassPDF,
		"https://announcements.asx.com.au/xyz-5b.pdf": sample5BPassPDF,
		"https://announcements.asx.com.au/empty.pdf":  "",
	}

	res, err := runCashRunwayPass(
		context.Background(),
		store,
		func(_ context.Context, url string) string { return texts[url] },
		50,
		0,
		false,
		nil,
	)
	if err != nil {
		t.Fatalf("runCashRunwayPass: %v", err)
	}
	if res.Selected != 3 || res.Parsed != 2 || res.Upserted != 2 || res.Skipped != 1 || res.Errors != 0 {
		t.Fatalf("unexpected pass result: %+v", res)
	}
	if len(store.upserted) != 2 {
		t.Fatalf("expected 2 upserts, got %d", len(store.upserted))
	}
	if store.upserted[0].StockCode != "ABC" || store.upserted[0].FormType != "appendix_4c" {
		t.Fatalf("unexpected first record: %+v", store.upserted[0])
	}
	if store.upserted[0].EstimatedQuartersFunding == nil || *store.upserted[0].EstimatedQuartersFunding != 1.4 {
		t.Fatalf("expected 1.4 quarters for ABC, got %v", store.upserted[0].EstimatedQuartersFunding)
	}
	if store.upserted[1].StockCode != "XYZ" || store.upserted[1].FormType != "appendix_5b" || store.upserted[1].Currency != "USD" {
		t.Fatalf("unexpected second record: %+v", store.upserted[1])
	}
}

func TestRunCashRunwayPassDryRunWritesNothing(t *testing.T) {
	store := &fakeCashRunwayPassStore{
		pending: []pendingCashRunwayFiling{
			{
				StockCode:        "ABC",
				AnnouncementDate: "2026-10-28",
				Headline:         "Appendix 4C Cash Flow Report",
				URL:              "https://announcements.asx.com.au/abc-4c.pdf",
			},
		},
	}

	res, err := runCashRunwayPass(
		context.Background(),
		store,
		func(_ context.Context, _ string) string { return sample4CPassPDF },
		10,
		0,
		true,
		nil,
	)
	if err != nil {
		t.Fatalf("runCashRunwayPass dry-run: %v", err)
	}
	if res.Parsed != 1 || res.Upserted != 0 || len(store.upserted) != 0 {
		t.Fatalf("dry-run should parse without writing: res=%+v upserted=%d", res, len(store.upserted))
	}
}
