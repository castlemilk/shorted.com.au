package ownership

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"unicode/utf8"
)

// pgStore is the job's Postgres side.
type pgStore struct {
	db *pgxpool.Pool
}

// The headlines ASX gives a substantial holding notice. The leading ILIKE
// repeats idx_asx_ann_substantial's predicate so the planner can use it.
const substantialHeadlineSQL = `a.headline ILIKE '%substantial%'
  AND (a.headline ILIKE '%becoming a substantial holder%'
    OR a.headline ILIKE '%change in substantial holding%'
    OR a.headline ILIKE '%ceasing to be a substantial holder%'
    OR a.headline ILIKE '%change of interests of substantial%'
    OR a.headline ILIKE '%initial substantial holder%'
    OR a.headline ILIKE '%substantial holding notice%')`

// liveCodesSQL is the codes ASIC's short position report carries now: a code
// with a row in the last 30 days. A live code is one ASX still lists in
// practice, so a notice filed under a delisted code cannot be filed under it.
const liveCodesSQL = `SELECT DISTINCT "PRODUCT_CODE" FROM shorts WHERE "DATE" >= current_date - 30`

// staleRereads maps a parser version to the refusal outcomes that version
// changed the verdict of (see noticeParserVersion). A refusal whose attempt
// carries an older version is read again only when its outcome is in the
// current version's list, so a bump re-reads what it changed and nothing else.
// A version that changed no verdict has no entry.
var staleRereads = map[int][]string{
	2: {outcomeAmbiguousTarget},
	3: {outcomeAmbiguousTarget},
	4: {outcomeAmbiguousTarget, string(outcomeNoVotingPower), outcomeInconsistentVotes},
	5: {string(outcomeUnsupportedFormat)},
}

// staleOutcomes is staleRereads[parserVersion], never nil (an empty array
// matches no outcome in pendingNoticesSQL).
func staleOutcomes(parserVersion int) []string {
	if s, ok := staleRereads[parserVersion]; ok {
		return s
	}
	return []string{}
}

// pendingNoticesSQL selects notices with no attempt, notices whose text could
// not be read or downloaded (again after 7 days, at most 3 times) and the
// refusals staleOutcomes names for the current parser version. An unavailable
// notice matches none of these: ASX has said it holds no PDF, so it is set
// aside. Newest first, so a backlog never delays today's notices. The prior
// attempt's outcome and parser version come back with the row: the pass asks
// the announcements API only for a notice it has not yet asked (apiPathVersion).
var pendingNoticesSQL = `
SELECT a.pdf_url,
       max(a.announcement_date)::text,
       (array_agg(a.headline ORDER BY a.announcement_date DESC, a.stock_code))[1],
       array_agg(DISTINCT a.stock_code::text),
       COALESCE(max(p.outcome), ''),
       COALESCE(max(p.parser_version), 0)
FROM asx_announcements a
LEFT JOIN substantial_holder_notice_attempts p ON p.announcement_url = a.pdf_url
WHERE ` + substantialHeadlineSQL + `
  AND a.pdf_url IS NOT NULL AND a.pdf_url <> ''
  AND a.announcement_date >= $2::date
  AND NOT EXISTS (
    SELECT 1 FROM substantial_holder_notice_attempts t
    WHERE t.announcement_url = a.pdf_url
      AND NOT (t.outcome IN ('no_text', 'fetch_error') AND t.attempts < 3
               AND t.attempted_at < now() - interval '7 days')
      AND NOT (t.outcome = ANY($4::text[]) AND t.parser_version < $3))
GROUP BY a.pdf_url
ORDER BY max(a.announcement_date) DESC, a.pdf_url
LIMIT $1`

// resolvableNoticesSQL selects what resolve-unavailable reads again: every
// fetch_error, and an unavailable notice once. "Once" is the parser version: an
// attempt recorded at apiPathVersion or later has been through the API already
// (the nightly pass asks it for a new notice; a resolve run records what it
// found), so only an unavailable attempt from before that version is read.
// The live-code test is an EXISTS over every row of the notice, not a filter on
// the aggregated codes: a notice listed under a delisted code and a live one
// must keep both codes, or resolveTarget could settle it on the live one alone.
var resolvableNoticesSQL = `
SELECT a.pdf_url,
       max(a.announcement_date)::text,
       (array_agg(a.headline ORDER BY a.announcement_date DESC, a.stock_code))[1],
       array_agg(DISTINCT a.stock_code::text),
       t.outcome,
       t.parser_version
FROM asx_announcements a
JOIN substantial_holder_notice_attempts t ON t.announcement_url = a.pdf_url
WHERE ` + substantialHeadlineSQL + `
  AND a.announcement_date >= $2::date
  AND (t.outcome = 'fetch_error'
       OR (t.outcome = 'unavailable' AND t.parser_version < $3
           AND EXISTS (SELECT 1 FROM asx_announcements b
                       WHERE b.pdf_url = a.pdf_url AND b.stock_code IN (` + liveCodesSQL + `))))
GROUP BY a.pdf_url, t.outcome, t.parser_version
-- The notices the API was never asked about come first (the lowest parser_version),
-- newest first within a version: a run capped at $1 then reaches the rest of the
-- backlog on its next run instead of asking about the same newest notices again
-- (measured 2026-11-05: 385 of the newest 400 were cut-list answers at version 2,
-- and 453 older ones were never reached).
ORDER BY t.parser_version ASC, max(a.announcement_date) DESC, a.pdf_url
LIMIT $1`

func (s *pgStore) PendingNotices(ctx context.Context, limit int, since string, parserVersion int) ([]pendingNotice, error) {
	return s.selectNotices(ctx, pendingNoticesSQL, limit, since, parserVersion, staleOutcomes(parserVersion))
}

func (s *pgStore) ResolvableNotices(ctx context.Context, limit int, since string) ([]pendingNotice, error) {
	// An unavailable attempt is "asked" from apiPathVersion on, whatever the parser's own
	// version: a parser bump must not ask the API again about every notice it has set aside.
	return s.selectNotices(ctx, resolvableNoticesSQL, limit, since, apiPathVersion)
}

func (s *pgStore) selectNotices(ctx context.Context, sql string, args ...any) ([]pendingNotice, error) {
	rows, err := s.db.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []pendingNotice
	for rows.Next() {
		var p pendingNotice
		if err := rows.Scan(&p.URL, &p.AnnouncedOn, &p.Headline, &p.ListedCodes, &p.PriorOutcome, &p.PriorVersion); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// LiveCodes is the set of codes ASIC's short report carries now (liveCodesSQL),
// read once per run.
// sharedHeadlineSQL counts the distinct notices the feed holds under the codes on
// the day with the headline, the headline folded as the API's match folds it
// (whitespace runs to one space, ends trimmed). The notice being read is one of
// them.
const sharedHeadlineSQL = `SELECT count(DISTINCT a.pdf_url) FROM asx_announcements a
WHERE a.stock_code = ANY($1::text[])
  AND a.announcement_date = $2::date
  AND btrim(regexp_replace(a.headline, '\s+', ' ', 'g')) = $3
  AND a.pdf_url IS NOT NULL AND a.pdf_url <> ''`

func (s *pgStore) SharedHeadlineNotices(ctx context.Context, codes []string, day, headline string) (int, error) {
	codes = uniqueSorted(codes)
	if len(codes) == 0 {
		return 0, nil
	}
	var n int
	err := s.db.QueryRow(ctx, sharedHeadlineSQL, codes, day, strings.Join(strings.Fields(headline), " ")).Scan(&n)
	return n, err
}

func (s *pgStore) LiveCodes(ctx context.Context) (map[string]bool, error) {
	rows, err := s.db.Query(ctx, liveCodesSQL)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			return nil, err
		}
		out[strings.ToUpper(strings.TrimSpace(c))] = true
	}
	return out, rows.Err()
}

func (s *pgStore) Companies(ctx context.Context) (map[string]company, error) {
	rows, err := s.db.Query(ctx, `SELECT stock_code, company_name FROM "company-metadata"
		WHERE company_name IS NOT NULL AND company_name <> ''`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]company{}
	for rows.Next() {
		var c company
		if err := rows.Scan(&c.Code, &c.Name); err != nil {
			return nil, err
		}
		c.Code = strings.ToUpper(strings.TrimSpace(c.Code))
		out[c.Code] = c
	}
	return out, rows.Err()
}

// SharesWindowBefore and SharesWindowAfter bound SharesOnIssue (days). A code
// is in ASIC's daily report only on days a short position is reported against
// it, so a count 45 days back reached 30 of the 2,627 notices the model reader
// had left unread on 2026-11-06 and 150 days back reached 503; the earliest
// count up to 60 days after reached 699. A count moves over 10% in about a
// sixth of five-month spans, so the reader's present-figure gate (within a
// tenth of the count) withholds a notice a moved count would misjudge; the
// parser's own band is 0.5 to 2. notice_direct.py's SHARES_SQL carries the
// same window, pinned by test_the_share_count_window_is_the_go_constant.
const (
	SharesWindowBefore = 150
	SharesWindowAfter  = 60
)

const sharesOnIssueSQL = `
		SELECT "TOTAL_PRODUCT_IN_ISSUE"
		FROM shorts
		WHERE "PRODUCT_CODE" = $1
		  AND "DATE" <= $2::date + $4::int AND "DATE" >= $2::date - $3::int
		  AND "TOTAL_PRODUCT_IN_ISSUE" > 0
		ORDER BY CASE WHEN "DATE" <= $2::date + 3 THEN 0 ELSE 1 END,
		         abs("DATE"::date - $2::date)
		LIMIT 1`

// SharesOnIssue is a code's total product in issue from ASIC's short position
// report as at a date: the latest report on or before it (three days later for
// ASIC's lag, up to SharesWindowBefore days earlier), else the earliest report
// after it within SharesWindowAfter days. Zero when ASIC has none, which skips
// the check. Dated, because a consolidation or a scrip takeover changes the
// count: a notice from before one is checked against the count it was written
// against.
func (s *pgStore) SharesOnIssue(ctx context.Context, code, on string) (float64, error) {
	var issued float64
	err := s.db.QueryRow(ctx, sharesOnIssueSQL, code, on, SharesWindowBefore, SharesWindowAfter).Scan(&issued)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	return issued, err
}

func nullIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func (s *pgStore) UpsertNotice(ctx context.Context, r noticeRow) error {
	_, err := s.db.Exec(ctx, `
		INSERT INTO substantial_holder_notices (announcement_url, stock_code, form, holder_name, holder_key,
			institution_slug, event_date, announced_on, previous_pct, present_pct, previous_votes, present_votes,
			ceased, parser_version, parsed_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9, $10, $11, $12, $13, $14, now())
		ON CONFLICT (announcement_url) DO UPDATE SET
			stock_code = EXCLUDED.stock_code, form = EXCLUDED.form, holder_name = EXCLUDED.holder_name,
			holder_key = EXCLUDED.holder_key, institution_slug = EXCLUDED.institution_slug,
			event_date = EXCLUDED.event_date, announced_on = EXCLUDED.announced_on,
			previous_pct = EXCLUDED.previous_pct, present_pct = EXCLUDED.present_pct,
			previous_votes = EXCLUDED.previous_votes, present_votes = EXCLUDED.present_votes,
			ceased = EXCLUDED.ceased, parser_version = EXCLUDED.parser_version, parsed_at = now(),
			read_by = 'parser'`,
		r.URL, r.StockCode, string(r.Form), nullIfEmpty(r.HolderName), r.HolderKey, nullIfEmpty(r.InstitutionSlug),
		nullIfEmpty(r.EventDate), r.AnnouncedOn, r.PreviousPct, r.PresentPct, r.PreviousVotes, r.PresentVotes,
		r.Ceased, noticeParserVersion)
	return err
}

// recordAttemptSQL is RecordAttempt's upsert, shared with the Postgres test that pins
// the rule that a parser refusal never downgrades a model-read parsed attempt.
var recordAttemptSQL = `
		INSERT INTO substantial_holder_notice_attempts (announcement_url, stock_code, outcome, detail, parser_version, attempts, attempted_at)
		VALUES ($1, $2, $3, $4, $5, 1, now())
		ON CONFLICT (announcement_url) DO UPDATE SET
			stock_code = CASE WHEN substantial_holder_notice_attempts.read_by = 'model'
			                   AND substantial_holder_notice_attempts.outcome = 'parsed'
			                   AND EXCLUDED.outcome <> 'parsed' THEN substantial_holder_notice_attempts.stock_code
			                  ELSE EXCLUDED.stock_code END,
			outcome = CASE WHEN substantial_holder_notice_attempts.read_by = 'model'
			                AND substantial_holder_notice_attempts.outcome = 'parsed'
			                AND EXCLUDED.outcome <> 'parsed' THEN 'parsed' ELSE EXCLUDED.outcome END,
			detail = CASE WHEN substantial_holder_notice_attempts.read_by = 'model'
			               AND substantial_holder_notice_attempts.outcome = 'parsed'
			               AND EXCLUDED.outcome <> 'parsed' THEN substantial_holder_notice_attempts.detail
			              ELSE EXCLUDED.detail END,
			parser_version = EXCLUDED.parser_version,
			-- A model read stands until the parser SUCCEEDS: a parser refusal re-recorded over
			-- a model-read notice (both ran at once on 2026-11-05) must not downgrade it.
			read_by = CASE WHEN substantial_holder_notice_attempts.read_by = 'model'
			                AND substantial_holder_notice_attempts.outcome = 'parsed'
			                AND EXCLUDED.outcome <> 'parsed' THEN 'model' ELSE 'parser' END,
			attempts = substantial_holder_notice_attempts.attempts + 1, attempted_at = now()`

func (s *pgStore) RecordAttempt(ctx context.Context, a noticeAttempt, parserVersion int) error {
	_, err := s.db.Exec(ctx, recordAttemptSQL,
		a.URL, a.StockCode, a.Outcome, nullIfEmpty(truncate(a.Detail, 500)), parserVersion)
	return err
}

// truncate keeps the first n bytes of s as valid UTF-8: a PDF's text layer can
// carry bytes Postgres refuses (0xff, SQLSTATE 22021), and a byte cut can split a
// rune. Invalid bytes are dropped, and the cut lands on a rune boundary.
func truncate(s string, n int) string {
	s = strings.ToValidUTF8(s, "")
	if len(s) <= n {
		return s
	}
	cut := n
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	return s[:cut]
}

// SyncRegistry upserts the curated institutions. AUM columns belong to the
// funds mode and are never touched here.
func (s *pgStore) SyncRegistry(ctx context.Context, insts []Institution) (int, error) {
	batch := &pgx.Batch{}
	for _, in := range insts {
		batch.Queue(`
			INSERT INTO ownership_institutions (slug, name, kind, country, website, aliases, description, group_slug, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
			ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, country = EXCLUDED.country,
				website = EXCLUDED.website, aliases = EXCLUDED.aliases, description = EXCLUDED.description,
				group_slug = EXCLUDED.group_slug, updated_at = now()`,
			in.Slug, in.Name, string(in.Kind), nullIfEmpty(in.Country), nullIfEmpty(in.Website), in.Aliases,
			nullIfEmpty(in.Description), nullIfEmpty(in.Group))
	}
	br := s.db.SendBatch(ctx, batch)
	defer func() { _ = br.Close() }()
	for i := range insts {
		if _, err := br.Exec(); err != nil {
			return i, fmt.Errorf("upsert institution %s: %w", insts[i].Slug, err)
		}
	}
	return len(insts), nil
}

// RelinkNotices re-resolves stored notices' holders after a registry or
// name-rule change (relinkHolder). Cheap (the name is stored), so it runs
// after every registry sync; the changes go in one batch.
func (s *pgStore) RelinkNotices(ctx context.Context) (int, error) {
	rows, err := s.db.Query(ctx, `SELECT announcement_url, COALESCE(holder_name, ''), holder_key,
		COALESCE(institution_slug, '') FROM substantial_holder_notices`)
	if err != nil {
		return 0, err
	}
	batch := &pgx.Batch{}
	for rows.Next() {
		var url, name, key, slug string
		if err := rows.Scan(&url, &name, &key, &slug); err != nil {
			rows.Close()
			return 0, err
		}
		if n, k, sl, changed := relinkHolder(name, key, slug); changed {
			batch.Queue(`UPDATE substantial_holder_notices SET holder_name = $2, holder_key = $3, institution_slug = $4
				WHERE announcement_url = $1`, url, nullIfEmpty(n), k, nullIfEmpty(sl))
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	if batch.Len() == 0 {
		return 0, nil
	}
	if err := s.db.SendBatch(ctx, batch).Close(); err != nil {
		return 0, err
	}
	return batch.Len(), nil
}

// StoredNotices reads every stored notice's holder and figures for the repair
// (placeholderRows and implausibleChangeRows). The repair judges them in Go, so
// the rules are the parser's own and are not copied into SQL.
func (s *pgStore) StoredNotices(ctx context.Context) ([]storedNotice, error) {
	rows, err := s.db.Query(ctx, `
		SELECT announcement_url, stock_code, holder_key, COALESCE(holder_name, ''), present_pct,
		       previous_pct, announced_on::text, form, ceased
		FROM substantial_holder_notices
		ORDER BY announced_on DESC, announcement_url`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []storedNotice
	for rows.Next() {
		var n storedNotice
		if err := rows.Scan(&n.URL, &n.StockCode, &n.HolderKey, &n.HolderName, &n.PresentPct,
			&n.PreviousPct, &n.AnnouncedOn, &n.Form, &n.Ceased); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// RemoveNoticesAndAttempts deletes the notices and their attempts for urls in
// one transaction. The next notices run reads a URL again only when it has no
// attempt, and a re-read withholds a placeholder without touching its notice
// row, so the row and the attempt must go together.
func (s *pgStore) RemoveNoticesAndAttempts(ctx context.Context, urls []string) (int64, int64, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return 0, 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	notices, err := tx.Exec(ctx, `DELETE FROM substantial_holder_notices WHERE announcement_url = ANY($1)`, urls)
	if err != nil {
		return 0, 0, fmt.Errorf("delete notices: %w", err)
	}
	attempts, err := tx.Exec(ctx, `DELETE FROM substantial_holder_notice_attempts WHERE announcement_url = ANY($1)`, urls)
	if err != nil {
		return 0, 0, fmt.Errorf("delete attempts: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, 0, err
	}
	return notices.RowsAffected(), attempts.RowsAffected(), nil
}

// SaveSnapshot replaces one fund's holdings for one as-at date, in one
// transaction: a re-run of the same file rewrites it, never doubles it.
func (s *pgStore) SaveSnapshot(ctx context.Context, snap snapshot) (int, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var total *float64
	for _, h := range snap.Holdings {
		total = addPtr(total, h.Value)
	}
	var id int64
	err = tx.QueryRow(ctx, `
		INSERT INTO fund_holding_snapshots (institution_slug, fund_name, fund_code, source_kind, source_url, as_at,
			holdings_total, holdings_matched, value_total_aud, fetched_at)
		VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, now())
		ON CONFLICT (institution_slug, fund_name, as_at) DO UPDATE SET
			fund_code = EXCLUDED.fund_code, source_kind = EXCLUDED.source_kind, source_url = EXCLUDED.source_url,
			holdings_total = EXCLUDED.holdings_total, holdings_matched = EXCLUDED.holdings_matched,
			value_total_aud = EXCLUDED.value_total_aud, fetched_at = now()
		RETURNING id`,
		snap.InstitutionSlug, snap.FundName, nullIfEmpty(snap.FundCode), snap.SourceKind, snap.SourceURL, snap.AsAt,
		snap.RowsTotal, len(snap.Holdings), total).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("upsert snapshot: %w", err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM fund_holdings WHERE snapshot_id = $1`, id); err != nil {
		return 0, err
	}
	// INSERT observes the table's row policies. COPY FROM cannot write to an
	// RLS-protected table under the scheduled job's non-owner login.
	const insertHolding = `INSERT INTO fund_holdings
		(snapshot_id, stock_code, security_name, units, value_aud, weight_pct, match_method)
		VALUES ($1,$2,$3,$4,$5,$6,$7)`
	for chunk := range slices.Chunk(snap.Holdings, 256) {
		batch := &pgx.Batch{}
		for _, h := range chunk {
			batch.Queue(insertHolding, id, h.Code, nullIfEmpty(h.Name), h.Units, h.Value, h.Weight, h.Match)
		}
		if err := tx.SendBatch(ctx, batch).Close(); err != nil {
			return 0, fmt.Errorf("insert holdings: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return len(snap.Holdings), nil
}

// LatestSnapshotAsAt is the as-at date (YYYY-MM-DD) of the newest stored
// snapshot of one fund option, or "" when none is stored.
func (s *pgStore) LatestSnapshotAsAt(ctx context.Context, institution, fund string) (string, error) {
	var asAt *string
	err := s.db.QueryRow(ctx, `SELECT to_char(max(as_at), 'YYYY-MM-DD') FROM fund_holding_snapshots
		WHERE institution_slug = $1 AND fund_name = $2`, institution, fund).Scan(&asAt)
	if err != nil || asAt == nil {
		return "", err
	}
	return *asAt, nil
}

// SaveIdentifiers records ISIN/SEDOL to code pairs. A pair seen again only
// refreshes seen_at; a code change (a renamed company keeps its ISIN) wins.
func (s *pgStore) SaveIdentifiers(ctx context.Context, ids map[string]identifier, source string) error {
	batch := &pgx.Batch{}
	for id, v := range ids {
		batch.Queue(`INSERT INTO security_identifiers (identifier, kind, stock_code, source, seen_at)
			VALUES ($1, $2, $3, $4, now())
			ON CONFLICT (identifier) DO UPDATE SET kind = EXCLUDED.kind, stock_code = EXCLUDED.stock_code,
				source = EXCLUDED.source, seen_at = now()`, id, v.Kind, v.Code, source)
	}
	br := s.db.SendBatch(ctx, batch)
	defer func() { _ = br.Close() }()
	for range ids {
		if _, err := br.Exec(); err != nil {
			return err
		}
	}
	return nil
}

func (s *pgStore) Identifiers(ctx context.Context) (map[string]identifier, error) {
	rows, err := s.db.Query(ctx, `SELECT identifier, kind, stock_code FROM security_identifiers`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]identifier{}
	for rows.Next() {
		var id string
		var v identifier
		if err := rows.Scan(&id, &v.Kind, &v.Code); err != nil {
			return nil, err
		}
		out[id] = v
	}
	return out, rows.Err()
}

// SaveFunds upserts products, then sets each super fund institution's AUM
// to the total assets of the APRA funds it is trustee of.
func (s *pgStore) SaveFunds(ctx context.Context, funds []fundRow) error {
	batch := &pgx.Batch{}
	for _, f := range funds {
		batch.Queue(`INSERT INTO ownership_funds (fund_key, name, fund_type, asx_code, abn, manager_name,
				institution_slug, category, aum_aud, aum_as_at, source, source_url, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11, $12, now())
			ON CONFLICT (fund_key) DO UPDATE SET name = EXCLUDED.name, fund_type = EXCLUDED.fund_type,
				asx_code = EXCLUDED.asx_code, abn = EXCLUDED.abn, manager_name = EXCLUDED.manager_name,
				institution_slug = EXCLUDED.institution_slug, category = EXCLUDED.category,
				aum_aud = EXCLUDED.aum_aud, aum_as_at = EXCLUDED.aum_as_at, source = EXCLUDED.source,
				source_url = EXCLUDED.source_url, updated_at = now()`,
			f.Key, f.Name, f.Type, nullIfEmpty(f.ASXCode), nullIfEmpty(f.ABN), nullIfEmpty(f.Manager),
			nullIfEmpty(f.InstitutionSlug), nullIfEmpty(f.Category), f.AUM, nullIfEmpty(f.AsAt), f.Source, nullIfEmpty(f.SourceURL))
	}
	br := s.db.SendBatch(ctx, batch)
	for i := range funds {
		if _, err := br.Exec(); err != nil {
			_ = br.Close()
			return fmt.Errorf("upsert fund %s: %w", funds[i].Key, err)
		}
	}
	if err := br.Close(); err != nil {
		return err
	}
	_, err := s.db.Exec(ctx, `
		UPDATE ownership_institutions i
		SET aum_aud = f.total, aum_as_at = f.as_at, aum_source = 'apra-fund-level', updated_at = now()
		FROM (SELECT institution_slug, sum(aum_aud) AS total, max(aum_as_at) AS as_at
		      FROM ownership_funds
		      WHERE fund_type = 'super_fund' AND institution_slug IS NOT NULL AND aum_aud IS NOT NULL
		      GROUP BY institution_slug) f
		WHERE i.slug = f.institution_slug`)
	return err
}
