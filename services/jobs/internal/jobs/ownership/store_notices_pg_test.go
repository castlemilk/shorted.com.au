package ownership

import (
	"context"
	"os"
	"slices"
	"strconv"
	"testing"

	"github.com/jackc/pgx/v5"
)

// The notice selections, run against real Postgres. Everything happens in one
// transaction whose temporary tables shadow the real ones, and it is rolled
// back, so nothing is committed. It runs only when OWNERSHIP_TEST_POSTGRES_URL
// is set.
func TestNoticeSelectionsAgainstPostgres(t *testing.T) {
	url := os.Getenv("OWNERSHIP_TEST_POSTGRES_URL")
	if url == "" {
		t.Skip("OWNERSHIP_TEST_POSTGRES_URL not set; skipping the real-Postgres selection test")
	}
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close(ctx) }()
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	for _, stmt := range []string{
		`CREATE TEMP TABLE asx_announcements (pdf_url text, stock_code varchar, announcement_date date, headline text)`,
		`CREATE TEMP TABLE substantial_holder_notice_attempts (announcement_url text PRIMARY KEY, stock_code varchar,
			outcome varchar, detail text, parser_version integer, attempts integer, attempted_at timestamptz DEFAULT now())`,
		`CREATE TEMP TABLE shorts ("PRODUCT_CODE" varchar, "DATE" date, "TOTAL_PRODUCT_IN_ISSUE" bigint)`,
		// A notice about a delisted company, lodged by a live holder: listed under both codes.
		`INSERT INTO asx_announcements VALUES
			('u-dead-live', 'DEAD', current_date - 2, 'Ceasing to be a substantial holder from MQG'),
			('u-dead-live', 'MQG', current_date - 2, 'Ceasing to be a substantial holder from MQG')`,
		`INSERT INTO substantial_holder_notice_attempts (announcement_url, stock_code, outcome, parser_version, attempts)
			VALUES ('u-dead-live', 'DEAD', 'unavailable', 2, 1)`,
		// Only delisted codes: no live code, so an unavailable notice is not read again.
		`INSERT INTO asx_announcements VALUES ('u-dead-only', 'DEAD', current_date - 2, 'Becoming a substantial holder from DEAD')`,
		`INSERT INTO substantial_holder_notice_attempts (announcement_url, stock_code, outcome, parser_version, attempts)
			VALUES ('u-dead-only', 'DEAD', 'unavailable', 2, 1)`,
		// A fetch_error is read again by resolve.
		`INSERT INTO asx_announcements VALUES ('u-fetch', 'DEAD', current_date - 2, 'Change in substantial holding for MQG')`,
		`INSERT INTO substantial_holder_notice_attempts (announcement_url, stock_code, outcome, parser_version, attempts)
			VALUES ('u-fetch', 'DEAD', 'fetch_error', 3, 1)`,
		// Unavailable after the API path: already asked, not read again.
		`INSERT INTO asx_announcements VALUES ('u-asked', 'MQG', current_date - 2, 'Change in substantial holding')`,
		`INSERT INTO substantial_holder_notice_attempts (announcement_url, stock_code, outcome, parser_version, attempts)
			VALUES ('u-asked', 'MQG', 'unavailable', 3, 1)`,
		// A new notice, never attempted.
		`INSERT INTO asx_announcements VALUES ('u-new', 'MQG', current_date - 2, 'Change in substantial holding')`,
		`INSERT INTO shorts VALUES ('MQG', current_date - 1)`,
		// Two notices of one headline on one day under MQG, both parsed, so neither is
		// pending: the API cannot tell them apart. The headline's trailing space folds away.
		`INSERT INTO asx_announcements VALUES
			('u-share-a', 'MQG', current_date - 3, 'Becoming a substantial holder'),
			('u-share-b', 'MQG', current_date - 3, 'Becoming a substantial holder ')`,
		`INSERT INTO substantial_holder_notice_attempts (announcement_url, stock_code, outcome, parser_version, attempts)
			VALUES ('u-share-a', 'MQG', 'parsed', 3, 1), ('u-share-b', 'MQG', 'parsed', 3, 1)`,
		// A notice held under the new regime (unsupported_format, #971), under ASX's new
		// headline, recorded long enough ago for any retry rule to reach it.
		`INSERT INTO asx_announcements VALUES ('u-held', 'MQG', current_date - 20, 'Substantial Holding Notice')`,
		`INSERT INTO substantial_holder_notice_attempts (announcement_url, stock_code, outcome, parser_version, attempts, attempted_at)
			VALUES ('u-held', 'MQG', 'unsupported_format', ` + strconv.Itoa(noticeParserVersion) + `, 1, now() - interval '30 days')`,
	} {
		if _, err := tx.Exec(ctx, stmt); err != nil {
			t.Fatalf("%s: %v", stmt, err)
		}
	}

	// The production driver prepares this query with untyped parameters.
	// PostgreSQL needs both window bounds typed to resolve date arithmetic.
	if _, err := tx.Exec(ctx, `INSERT INTO shorts VALUES
		('WINDOW', DATE '2025-01-01', 100), ('WINDOW', DATE '2025-01-08', 200)`); err != nil {
		t.Fatal(err)
	}
	var issued int64
	if err := tx.QueryRow(ctx, sharesOnIssueSQL, "WINDOW", "2025-01-04", SharesWindowBefore, SharesWindowAfter).Scan(&issued); err != nil || issued != 100 {
		t.Fatalf("SharesOnIssue = %d, %v; want 100", issued, err)
	}

	selectAll := func(sql string, args ...any) map[string]pendingNotice {
		t.Helper()
		rows, err := tx.Query(ctx, sql, args...)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		out := map[string]pendingNotice{}
		for rows.Next() {
			var p pendingNotice
			if err := rows.Scan(&p.URL, &p.AnnouncedOn, &p.Headline, &p.ListedCodes, &p.PriorOutcome, &p.PriorVersion); err != nil {
				t.Fatal(err)
			}
			out[p.URL] = p
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		return out
	}

	// resolve-unavailable: the fetch_error and the live-coded unavailable notice,
	// with every listed code, so the target is settled on the whole listing.
	resolvable := selectAll(resolvableNoticesSQL, 10, "2025-01-01", apiPathVersion)
	if len(resolvable) != 2 {
		t.Fatalf("resolvable notices = %v, want u-dead-live and u-fetch", keys(resolvable))
	}
	dl, ok := resolvable["u-dead-live"]
	if !ok {
		t.Fatalf("u-dead-live not selected: %v", keys(resolvable))
	}
	if want := []string{"DEAD", "MQG"}; !slices.Equal(dl.ListedCodes, want) {
		t.Errorf("u-dead-live codes = %v, want %v: the delisted code must stay in the listing", dl.ListedCodes, want)
	}
	if dl.PriorOutcome != outcomeUnavailable || dl.PriorVersion != 2 {
		t.Errorf("u-dead-live prior = %s v%d, want unavailable v2", dl.PriorOutcome, dl.PriorVersion)
	}
	// "from MQG" names the holder, so the target is the other code.
	companies := map[string]company{"MQG": {Code: "MQG", Name: "Macquarie Group Limited"}}
	if got, why := resolveTarget(dl, "", companies, map[string]bool{"MQG": true}); got != "DEAD" {
		t.Errorf("resolveTarget(u-dead-live) = %q (%s), want DEAD: the holder's code took the notice", got, why)
	}

	// The nightly pass: a new notice only. Recent attempts are not retried.
	pending := selectAll(pendingNoticesSQL, 10, "2025-01-01", noticeParserVersion, staleOutcomes(noticeParserVersion))
	if len(pending) != 1 || pending["u-new"].PriorVersion != 0 || pending["u-new"].PriorOutcome != "" {
		t.Errorf("pending notices = %v, want only the new notice with no prior attempt", keys(pending))
	}

	// A held notice is neither retried by the nightly pass (asserted above: only u-new is
	// pending, though u-held's attempt is 30 days old) nor read by resolve-unavailable. The
	// reader for the new regime reopens it on purpose: a later parser version that lists
	// unsupported_format among the outcomes it changed selects it, and nothing else old.
	if _, ok := resolvable["u-held"]; ok {
		t.Error("resolve-unavailable selected a held notice")
	}
	reopened := selectAll(pendingNoticesSQL, 10, "2025-01-01", noticeParserVersion+1, []string{string(outcomeUnsupportedFormat)})
	held, ok := reopened["u-held"]
	if !ok || len(reopened) != 2 || reopened["u-new"].URL == "" {
		t.Fatalf("a later version listing unsupported_format selected %v, want u-held and u-new", keys(reopened))
	}
	if held.PriorOutcome != string(outcomeUnsupportedFormat) || held.PriorVersion != noticeParserVersion || held.Headline != "Substantial Holding Notice" {
		t.Errorf("reopened held notice = %+v", held)
	}
	// A later version that does not list it leaves the hold alone.
	if again := selectAll(pendingNoticesSQL, 10, "2025-01-01", noticeParserVersion+1, []string{outcomeAmbiguousTarget}); len(again) != 1 || again["u-new"].URL == "" {
		t.Errorf("a later version that changed other outcomes selected %v, want only u-new", keys(again))
	}

	// The shared-headline guard: the feed holds both of MQG's notices of the day
	// with the headline (the trailing space folded), and nothing under DEAD or on
	// another day.
	shared := func(codes []string, day, headline string) int {
		t.Helper()
		var n int
		if err := tx.QueryRow(ctx, sharedHeadlineSQL, codes, day, headline).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	var day, otherDay string
	if err := tx.QueryRow(ctx, `SELECT (current_date - 3)::text, (current_date - 4)::text`).Scan(&day, &otherDay); err != nil {
		t.Fatal(err)
	}
	if got := shared([]string{"MQG"}, day, "Becoming a substantial holder"); got != 2 {
		t.Errorf("shared headline on the day = %d, want 2 (both notices, the trailing space folded)", got)
	}
	if got := shared([]string{"DEAD"}, day, "Becoming a substantial holder"); got != 0 {
		t.Errorf("shared headline under another code = %d, want 0", got)
	}
	if got := shared([]string{"MQG"}, otherDay, "Becoming a substantial holder"); got != 0 {
		t.Errorf("shared headline on another day = %d, want 0", got)
	}
}

func keys(m map[string]pendingNotice) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

// A parser refusal recorded over a model-read parsed attempt leaves it parsed and model's:
// the reader and the nightly ran at once on 2026-11-05 and the nightly's re-read turned 69
// model-read notices back into withheld attempts while their notice rows stayed.
func TestAParserRefusalNeverDowngradesAModelRead(t *testing.T) {
	dsn := os.Getenv("OWNERSHIP_TEST_POSTGRES_URL")
	if dsn == "" {
		t.Skip("OWNERSHIP_TEST_POSTGRES_URL not set; skipping the real-Postgres attempt test")
	}
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close(ctx) }()
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	record := func(a noticeAttempt) error {
		_, err := tx.Exec(ctx, recordAttemptSQL, a.URL, a.StockCode, a.Outcome, nullIfEmpty(truncate(a.Detail, 500)), 4)
		return err
	}
	const url = "https://example.test/model-read.pdf"
	if _, err := tx.Exec(ctx, `INSERT INTO substantial_holder_notice_attempts (announcement_url, stock_code, outcome, detail, parser_version, read_by)
		VALUES ($1, 'SDR', 'parsed', 'model: read by two readers', 4, 'model')`, url); err != nil {
		t.Fatal(err)
	}
	if err := record(noticeAttempt{URL: url, StockCode: "CBA", Outcome: "no_voting_power", Detail: "no pair"}); err != nil {
		t.Fatal(err)
	}
	var outcome, readBy, code string
	if err := tx.QueryRow(ctx, `SELECT outcome, read_by, stock_code FROM substantial_holder_notice_attempts WHERE announcement_url = $1`, url).Scan(&outcome, &readBy, &code); err != nil {
		t.Fatal(err)
	}
	if outcome != "parsed" || readBy != "model" || code != "SDR" {
		t.Fatalf("after a refusal: outcome=%s read_by=%s code=%s, want parsed/model/SDR", outcome, readBy, code)
	}
	// A parser SUCCESS replaces the model read.
	if err := record(noticeAttempt{URL: url, StockCode: "SDR", Outcome: "parsed", Detail: ""}); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, `SELECT read_by FROM substantial_holder_notice_attempts WHERE announcement_url = $1`, url).Scan(&readBy); err != nil {
		t.Fatal(err)
	}
	if readBy != "parser" {
		t.Fatalf("after a parser success read_by=%s, want parser", readBy)
	}
}
