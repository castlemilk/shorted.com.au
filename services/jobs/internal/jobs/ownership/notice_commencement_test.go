package ownership

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAnnouncedUnderReform(t *testing.T) {
	tests := []struct {
		announced string
		want      bool
	}{
		{"2025-06-16", false},
		{"2026-12-03", false}, // the last day of the legacy forms
		{" 2026-12-03 ", false},
		{"2026-12-04", true}, // commencement (#971)
		{"2026-12-05", true},
		{"2027-06-03", true}, // the transitional forms' last day
		{"2027-06-04", true},
		{"2031-01-01", true},
		// A date that cannot be read is never assumed to be a legacy one.
		{"", true},
		{"04/12/2026", true},
		{"03/12/2026", true},
		{"2026-12-03T23:30:00Z", true},
		{"not a date", true},
	}
	for _, tc := range tests {
		if got := announcedUnderReform(tc.announced); got != tc.want {
			t.Errorf("announcedUnderReform(%q) = %v, want %v", tc.announced, got, tc.want)
		}
	}
}

// SYNTHETIC text, not a real filing: parties and numbers are fictional. A
// new-format SHN in a layout the layout guard does not recognise (the title
// shares its line, so reformSHNTitle misses it), whose "(4)" footnote marker is
// not in the text layer. The legacy 603 reader takes the largest
// votes-and-percentage pair, which is the "Total votes ... 100%" row, and that
// row's votes ARE the company's shares on issue, so the share count check passes.
const syntheticSHNTotalVotesRow = `Substantial holding notice (SHN) given under the Corporations Act 2001
To: Zip Co Limited ACN 000 000 001
1. Details of substantial holder
Name: Example Investments Pty Ltd ACN 000 000 002
The holder became a substantial holder on 4 December 2026
2. Details of voting power
Total votes attached to all voting shares in the body 1,246,000,000 100%
Votes attached to voting shares in which the holder has a relevant interest 71,022,000 5.70%
3. Details of relevant interests
Derivative-based percentage 2.10% under cash-settled equity swaps.
Synthetic example only, not an actual filing. Values are not legal-trigger advice.
`

// SYNTHETIC text, not a real filing: parties and numbers are fictional. A
// transitional form 604 in a layout the layout guard does not recognise (the
// title shares its line, so reformTransitionalTitle misses it) whose voting
// power falls under 5% while the holder stays substantial through derivatives.
// The legacy 604 reader stores a fall under 5% as a cessation.
const syntheticTransitional604Under5 = `Transitional Form 604 - Notice of change of interests of substantial holder
To Company Name/Scheme: Zip Co Limited ACN 000 000 001
1. Details of substantial holder
Name: Example Investments Pty Ltd ACN 000 000 002
There was a change in the interests of the substantial holder on 4 December 2026
2. Previous and present voting power
Previous notice 64,792,000 5.20% Present notice 59,808,000 4.80%
3. Changes in relevant interests
Physical shares exchanged for cash-settled equity swaps. Holding percentage including
derivative-based interests remains 6.90%: the holder continues to be a substantial holder.
Synthetic example only, not an actual filing. Values are not legal-trigger advice.
`

// The belt, case by case, through the pass itself: what is stored and what is
// recorded for one notice announced on a given day.
func TestCommencementBelt(t *testing.T) {
	fixture := func(name string) string {
		t.Helper()
		b, err := os.ReadFile(filepath.Join("testdata", "notices", name+".txt"))
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	legacy603 := fixture("zip_603_art_spaced_commas")
	nz := fixture("a2m_nz_jpmorgan_watermark")
	refused := fixture("boq_603_dimensional_see_annexure")
	notNotice := fixture("jhx_tr1_not_a_notice")
	scan := fixture("ltr_scan_no_text")

	tests := []struct {
		name      string
		text      string
		headline  string
		announced string
		code      string // the code ASX lists the notice under; ZIP when empty
		outcome   string
		stored    bool
		// check judges the stored row when one is expected.
		check func(*testing.T, noticeRow)
		// detail is a part of the recorded attempt's detail.
		detail string
	}{
		// A legacy notice up to 3 December parses exactly as before.
		{name: "legacy 603 on the last legacy day", text: legacy603, headline: "Becoming a substantial holder",
			announced: "2026-12-03", outcome: "parsed", stored: true,
			check: func(t *testing.T, r noticeRow) {
				if r.Form != Form603 || r.StockCode != "ZIP" || r.InstitutionSlug != "australian-retirement-trust" ||
					r.PresentPct == nil || r.Ceased || r.AnnouncedOn != "2026-12-03" {
					t.Errorf("legacy row changed: %+v", r)
				}
			}},
		{name: "legacy 603 well before", text: legacy603, headline: "Becoming a substantial holder",
			announced: "2026-10-16", outcome: "parsed", stored: true},
		// From 4 December an Australian notice is held unless it is a transitional
		// form its reader read or a legacy notice still in transit: on a legacy form,
		// about an event before the commencement and no more than legacyTransitDays
		// before the announcement. The fixture's own event is 14 October 2026.
		{name: "legacy notice in transit on commencement day", text: strings.Replace(legacy603, "14/10/2026", "02/12/2026", 1),
			headline: "Becoming a substantial holder", announced: "2026-12-04", outcome: "parsed", stored: true,
			check: func(t *testing.T, r noticeRow) {
				if r.Form != Form603 || r.PresentPct == nil || r.Ceased || r.AnnouncedOn != "2026-12-04" || r.EventDate != "2026-12-02" {
					t.Errorf("row %+v", r)
				}
			}},
		{name: "legacy notice in transit the day after", text: strings.Replace(legacy603, "14/10/2026", "03/12/2026", 1),
			headline: "Becoming a substantial holder", announced: "2026-12-05", outcome: "parsed", stored: true},
		{name: "legacy layout about an event weeks before its announcement", text: legacy603, headline: "Becoming a substantial holder",
			announced: "2026-12-04", outcome: "unsupported_format", detail: "legacy reader's outcome (parsed) is withheld"},
		{name: "legacy layout about an event on commencement day", text: strings.Replace(legacy603, "14/10/2026", "04/12/2026", 1),
			headline: "Becoming a substantial holder", announced: "2026-12-04", outcome: "unsupported_format",
			detail: "legacy reader's outcome (parsed) is withheld"},
		{name: "legacy layout long after the commencement", text: legacy603, headline: "Becoming a substantial holder",
			announced: "2027-01-15", outcome: "unsupported_format", detail: "#971"},
		{name: "legacy layout after the transitional period", text: legacy603, headline: "Becoming a substantial holder",
			announced: "2027-06-04", outcome: "unsupported_format", detail: "2026-12-04"},
		{name: "a date that cannot be read is not assumed legacy", text: legacy603, headline: "Becoming a substantial holder",
			announced: "", outcome: "unsupported_format"},
		// A legacy refusal keeps its outcome before the date and is held after it.
		{name: "legacy refusal before", text: refused, headline: "Becoming a substantial holder",
			announced: "2026-12-03", outcome: "no_voting_power"},
		{name: "legacy refusal after", text: refused, headline: "Becoming a substantial holder",
			announced: "2026-12-04", outcome: "unsupported_format", detail: "legacy reader's outcome (no_voting_power) is withheld"},
		// A document the legacy reader calls "not a notice" is held too: a new-format
		// notice in an unrecognised layout has no legacy form title.
		{name: "not a notice before", text: notNotice, headline: "Becoming a substantial holder",
			announced: "2026-12-03", outcome: "not_a_notice"},
		{name: "not a notice after", text: notNotice, headline: "Becoming a substantial holder",
			announced: "2026-12-04", outcome: "unsupported_format", detail: "legacy reader's outcome (not_a_notice) is withheld"},
		// A scan has nothing to read: it stays no_text on either side and stores nothing.
		{name: "scan before", text: scan, headline: "Change in substantial holding", announced: "2026-12-03", outcome: "no_text"},
		{name: "scan after", text: scan, headline: "Change in substantial holding", announced: "2026-12-04", outcome: "no_text"},
		// New Zealand disclosures are outside the Australian reform: unaffected.
		{name: "NZ before", code: "A2M", text: nz, headline: "Change in substantial holding", announced: "2026-12-03", outcome: "parsed", stored: true,
			check: func(t *testing.T, r noticeRow) {
				if r.Form != FormNZ {
					t.Errorf("NZ row form %q", r.Form)
				}
			}},
		{name: "NZ on commencement day", code: "A2M", text: nz, headline: "Change in substantial holding", announced: "2026-12-04", outcome: "parsed", stored: true,
			check: func(t *testing.T, r noticeRow) {
				if r.Form != FormNZ || r.PresentPct == nil || r.AnnouncedOn != "2026-12-04" {
					t.Errorf("NZ row %+v", r)
				}
			}},
		{name: "NZ long after", code: "A2M", text: nz, headline: "Change in substantial holding", announced: "2027-09-01", outcome: "parsed", stored: true},
		// The layout guard's own hold keeps its more specific detail.
		{name: "recognised layout keeps the guard's detail", text: "Substantial Holding Notice\nCorporations Act 2001 Section 671BB\n" +
			"3. Reason for notice\nInitial\n4. Previous and present holding percentage in the Chapter 6C body\nHolding percentage (A)(6): 5.70%\n" +
			strings.Repeat("Synthetic example only, not an actual filing. ", 5),
			headline: "Becoming a substantial holder", announced: "2026-12-04", outcome: "unsupported_format", detail: "identified shn"},
		// The two fail-wrong cases of #971 (synthetic). The legacy reader stores each
		// WRONG before the date, which is what the belt exists to stop after it.
		{name: "synthetic SHN total votes row: the legacy reader's wrong reading", text: syntheticSHNTotalVotesRow,
			headline: "Becoming a substantial holder", announced: "2026-12-03", outcome: "parsed", stored: true,
			check: func(t *testing.T, r noticeRow) {
				if r.PresentPct == nil || *r.PresentPct != 100 {
					t.Errorf("fixture no longer shows the fail-wrong case (a 100%% holder): %+v", r)
				}
			}},
		{name: "synthetic SHN total votes row: held", text: syntheticSHNTotalVotesRow,
			headline: "Becoming a substantial holder", announced: "2026-12-04", outcome: "unsupported_format", detail: "#971"},
		{name: "synthetic SHN total votes row under ASX's new headline: held", text: syntheticSHNTotalVotesRow,
			headline: "Substantial Holding Notice", announced: "2026-12-04", outcome: "unsupported_format", detail: "#971"},
		{name: "synthetic transitional 604 under 5%: the legacy reader's wrong reading", text: syntheticTransitional604Under5,
			headline: "Change in substantial holding", announced: "2026-12-03", outcome: "parsed", stored: true,
			check: func(t *testing.T, r noticeRow) {
				if !r.Ceased {
					t.Errorf("fixture no longer shows the fail-wrong case (a cessation): %+v", r)
				}
			}},
		{name: "synthetic transitional 604 under 5%: held", text: syntheticTransitional604Under5,
			headline: "Change in substantial holding", announced: "2026-12-04", outcome: "unsupported_format", detail: "#971"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			code := tc.code
			if code == "" {
				code = "ZIP"
			}
			for _, dryRun := range []bool{false, true} {
				store := &fakeStore{attempts: map[string]noticeAttempt{}, pending: []pendingNotice{
					{URL: "u", Headline: tc.headline, AnnouncedOn: tc.announced, ListedCodes: []string{code}},
				}}
				pass := &noticePass{store: store, pdfs: fakePDFs{"u": tc.text}, extractor: passthrough{}, workers: 1, dryRun: dryRun, logf: t.Logf}
				res, err := pass.run(context.Background(), 10, "2025-01-01")
				if err != nil {
					t.Fatal(err)
				}
				if res.Outcomes[tc.outcome] != 1 || len(res.Outcomes) != 1 {
					t.Fatalf("dryRun=%v: outcomes %+v, want one %s", dryRun, res.Outcomes, tc.outcome)
				}
				if dryRun {
					if len(store.rows) != 0 || len(store.attempts) != 0 {
						t.Fatalf("a dry run wrote: rows %+v attempts %+v", store.rows, store.attempts)
					}
					continue
				}
				if tc.stored != (len(store.rows) == 1) {
					t.Fatalf("stored rows %+v, want stored=%v", store.rows, tc.stored)
				}
				if tc.stored && tc.check != nil {
					tc.check(t, store.rows[0])
				}
				a, ok := store.attempts["u"]
				if !ok || a.Outcome != tc.outcome || a.StockCode != code {
					t.Fatalf("attempt %+v (recorded=%v), want %s under %s", a, ok, tc.outcome, code)
				}
				if tc.detail != "" && !strings.Contains(a.Detail, tc.detail) {
					t.Errorf("detail %q does not carry %q", a.Detail, tc.detail)
				}
				if got := store.versions["u"]; tc.outcome == "unsupported_format" && got != 0 && got != noticeParserVersion {
					t.Errorf("held attempt recorded at version %d, want the current %d", got, noticeParserVersion)
				}
			}
		})
	}
}

// A held notice is read again only by a parser version that lists
// unsupported_format in staleRereads. Version 5 (the transitional reader and the
// notices in transit) is the one version that does: it reopens the notices held
// before it once, and a notice it holds again is recorded at 5 and not selected
// after that. The retry rules never select a held notice.
func TestHeldNoticesAreRereadOnlyByTheVersionThatReopensThem(t *testing.T) {
	for version, outcomes := range staleRereads {
		for _, o := range outcomes {
			if o == string(outcomeUnsupportedFormat) && version != 5 {
				t.Errorf("staleRereads[%d] re-reads unsupported_format: only version 5 reopened the hold", version)
			}
		}
	}
	if noticeParserVersion != 5 {
		t.Errorf("noticeParserVersion = %d: a later version re-reads held notices only if its reader changes what is held; "+
			"list unsupported_format under it on purpose and update this test", noticeParserVersion)
	}
	if got := staleOutcomes(5); len(got) != 1 || got[0] != string(outcomeUnsupportedFormat) {
		t.Errorf("version 5 re-reads %v, want only unsupported_format", got)
	}
	// pendingNoticesSQL selects a stale outcome only when its attempt is older than
	// the current version, so a notice held at 5 is not selected at 5.
	if !strings.Contains(pendingNoticesSQL, "t.outcome = ANY($4::text[]) AND t.parser_version < $3") {
		t.Error("pendingNoticesSQL's version rule changed: check that a notice held at the current version is not re-read")
	}
	if !strings.Contains(pendingNoticesSQL, "t.outcome IN ('no_text', 'fetch_error')") || strings.Contains(pendingNoticesSQL, "unsupported_format") {
		t.Error("pendingNoticesSQL's retry list changed: check that a held notice is still not retried")
	}
	if strings.Contains(resolvableNoticesSQL, "unsupported_format") {
		t.Error("resolve-unavailable selects held notices")
	}
}
