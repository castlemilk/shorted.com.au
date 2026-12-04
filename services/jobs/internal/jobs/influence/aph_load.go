package influence

// Loads extraction artifacts into the normalised tables.
//
// The Python tier owns PDF -> JSON; this owns JSON -> rows and identity. They
// meet at register_extractions.payload, which means re-normalising costs no
// Gemini calls and no APH traffic when these rules change — and they will churn
// far more than the parser does.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// registerArtifact mirrors register_schema.py. The contract between the two
// languages is this one JSON shape.
type registerArtifact struct {
	SchemaVersion string              `json:"schema_version"`
	DocumentSHA   string              `json:"document_sha256"`
	SourceURL     string              `json:"source_url"`
	Chamber       string              `json:"chamber"`
	Parliament    int                 `json:"parliament"`
	Statements    []artifactStatement `json:"statements"`
	Warnings      []string            `json:"warnings"`
}

type artifactStatement struct {
	Ordinal      int            `json:"ordinal"`
	Kind         string         `json:"kind"`
	LodgedDate   *string        `json:"lodged_date"`
	DateIsStated bool           `json:"date_is_stated"`
	PageFrom     int            `json:"page_from"`
	PageTo       int            `json:"page_to"`
	Items        []artifactItem `json:"items"`
	// Senate volumes only: the statement's own Surname/Other names/State
	// header block. A volume binds many senators' statements together, so
	// identity is per STATEMENT, not per document — the House manifest hint is
	// empty for these documents. Verbatim from the form.
	DeclaredSurname    string   `json:"declared_surname"`
	DeclaredOtherNames string   `json:"declared_other_names"`
	DeclaredState      string   `json:"declared_state"`
	Warnings           []string `json:"warnings"`
}

// tablesUnparsed reports a statement the parser split but could not read the
// tables of (an OCR miss). Loading it would publish an empty declaration list
// under a named person — an absence claim — so it is skipped entirely and the
// person keeps their honest "not read yet" coverage note instead.
func (s artifactStatement) tablesUnparsed() bool {
	return slices.Contains(s.Warnings, "tables_unparsed")
}

type artifactItem struct {
	ItemNo    int           `json:"item_no"`
	ItemLabel string        `json:"item_label"`
	PageNo    int           `json:"page_no"`
	Rows      []artifactRow `json:"rows"`
}

type artifactRow struct {
	Holder         string   `json:"holder"`
	ChangeType     string   `json:"change_type"`
	Ordinal        int      `json:"ordinal"`
	DeclaredText   string   `json:"declared_text"`
	DeclaredLines  []string `json:"declared_lines"`
	SecondaryText  string   `json:"secondary_text"`
	TertiaryText   string   `json:"tertiary_text"`
	IsNil          bool     `json:"is_nil"`
	ContainsAmount bool     `json:"contains_amount"`
	PageNo         int      `json:"page_no"`
}

// pendingExtraction is one artifact awaiting load, with the manifest context
// needed to resolve who it belongs to.
type pendingExtraction struct {
	ExtractionID  string
	DocumentID    string
	SourceURL     string
	Chamber       string
	Parliament    int
	MemberHint    string
	DivisionHint  string
	StateHint     string
	TabledFrom    *time.Time
	ExtractionSHA string
	LastListedAt  *time.Time
}

// selectExtractionsToLoad queues the newest extraction ID per document. The
// payload stays in PostgreSQL until loadExtraction locks that document.
//
// 'partial' documents are excluded: a document whose pages are mostly
// unattributed is indistinguishable from a member who declared nothing, and
// letting it through would publish silence as a fact.
//
// Two further exclusions, both about publishing the RIGHT file:
//
//   - The artifact must be of the document's CURRENT bytes. Once a document is
//     re-fetched after an amendment, its newest artifact describes a file APH has
//     replaced; the extractor re-extracts it (its queue keys on content_sha256),
//     and until then the document keeps the rows it already published rather
//     than being reloaded from the superseded file.
//   - A superseded document is never loaded. Its rows stay published until its
//     successor loads, and that load retires them (loadExtraction).
func selectExtractionsToLoad(ctx context.Context, pool *pgxpool.Pool, limit int) ([]pendingExtraction, error) {
	q := `
		SELECT DISTINCT ON (e.document_id)
		       e.id::text, e.document_id::text, d.source_url, d.chamber,
		       COALESCE(d.parliament, 0), d.member_hint, d.division_hint,
		       d.state_hint, d.tabled_from, e.content_sha256, d.last_listed_at
		FROM register_extractions e
		JOIN register_documents d ON d.id = e.document_id
		WHERE d.extract_status = 'extracted'
		  AND d.superseded_by IS NULL
		  AND e.content_sha256 = d.content_sha256
		ORDER BY e.document_id, e.created_at DESC`
	if limit > 0 {
		q = fmt.Sprintf("SELECT * FROM (%s) x LIMIT %d", q, limit)
	}

	rows, err := pool.Query(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []pendingExtraction
	for rows.Next() {
		var p pendingExtraction
		if err := rows.Scan(&p.ExtractionID, &p.DocumentID, &p.SourceURL, &p.Chamber,
			&p.Parliament, &p.MemberHint, &p.DivisionHint, &p.StateHint, &p.TabledFrom,
			&p.ExtractionSHA, &p.LastListedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// resolvePolitician finds or creates the person a document belongs to, and
// records their term in that parliament.
//
// Slugs are minted once. An existing person keeps the slug they already have —
// it is already in URLs, OG images and the sitemap.
func resolvePolitician(ctx context.Context, tx pgx.Tx, id PersonIdentity, stateHint, divisionHint, sourceURL string, parliament int, chamber string) (string, error) {
	if id.PersonKey == "" {
		return "", fmt.Errorf("unresolvable identity")
	}

	var politicianID string
	err := tx.QueryRow(ctx, `SELECT id::text FROM politicians WHERE person_key = $1`, id.PersonKey).Scan(&politicianID)
	if err != nil && err != pgx.ErrNoRows {
		return "", err
	}

	// THEN THE ALIAS TABLE, before minting anybody.
	//
	// person_key keeps only the first given name, so it cannot collapse the
	// FORMAL name against the PREFERRED one — CANAVAN|MATTHEW and CANAVAN|MATT
	// are two keys for one man, and this is exactly how the 28 published
	// duplicates were made. politician_aliases is where that equivalence is
	// already recorded (register-senators seeds it for 42 senators; the
	// promote-aliases mode seeds curated ones), and consulting it here is the
	// difference between a Senate register volume landing on the senator we
	// already hold and minting a second one beside them.
	//
	// This is not a fuzzy match. An alias row is an exact key that a machine
	// with an authoritative source or a human curator put there on purpose.
	if politicianID == "" {
		err = tx.QueryRow(ctx, `
			SELECT p.id::text FROM politician_aliases a
			JOIN politicians p ON p.id = a.politician_id AND p.merged_into_id IS NULL
			WHERE a.alias_key = $1`, id.PersonKey).Scan(&politicianID)
		if err != nil && err != pgx.ErrNoRows {
			return "", err
		}
	}

	if politicianID == "" {
		slug, serr := mintSlug(ctx, tx, id, stateHint)
		if serr != nil {
			return "", serr
		}
		if err := tx.QueryRow(ctx, `
			INSERT INTO politicians
				(person_key, surname, given_names, display_name, honorific, slug,
				 first_parliament, last_parliament, source_url)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8)
			RETURNING id::text`,
			id.PersonKey, id.Surname, id.GivenNames, id.DisplayName, id.Honorific,
			slug, parliament, sourceURL).Scan(&politicianID); err != nil {
			return "", err
		}
		return politicianID, recordPoliticianObservation(ctx, tx, politicianID, id, stateHint, divisionHint, sourceURL, parliament, chamber, false)
	}
	return politicianID, recordPoliticianObservation(ctx, tx, politicianID, id, stateHint, divisionHint, sourceURL, parliament, chamber, true)
}

// recordPoliticianObservation writes what one House document says about a person
// we have already identified: the served range, the spelling observed, and the
// term. resolvePolitician calls it after a name match; loadExtraction calls it
// directly when identity is CARRIED from a superseded document, so a successor
// records the same facts without re-deriving who it belongs to from its name.
func recordPoliticianObservation(ctx context.Context, tx pgx.Tx, politicianID string, id PersonIdentity, stateHint, divisionHint, sourceURL string, parliament int, chamber string, widen bool) error {
	if widen {
		// Widen the served range; never touch the slug.
		if _, err := tx.Exec(ctx, `
			UPDATE politicians SET
				first_parliament = LEAST(COALESCE(first_parliament, $2), $2),
				last_parliament  = GREATEST(COALESCE(last_parliament, $2), $2),
				display_name     = CASE WHEN $3 <> '' THEN $3 ELSE display_name END,
				updated_at       = now()
			WHERE id = $1`, politicianID, parliament, id.DisplayName); err != nil {
			return err
		}
	}

	// Observed spellings are recorded for audit and for later manual merges.
	// ON CONFLICT DO NOTHING: a key already owned by a DIFFERENT person is a
	// duplicate identity for the curation queue, never something to reassign here.
	if id.PersonKey != "" {
		if _, err := tx.Exec(ctx, `
			INSERT INTO politician_aliases (alias_key, politician_id, alias_raw, alias_kind)
			VALUES ($1, $2, $3, 'observed')
			ON CONFLICT (alias_key) DO NOTHING`,
			id.PersonKey, politicianID, id.DisplayName); err != nil {
			return err
		}
	}

	if parliament > 0 {
		if _, err := tx.Exec(ctx, `
			INSERT INTO politician_terms
				(politician_id, parliament, chamber, division, state_code, source_url)
			VALUES ($1, $2, $3, NULLIF($4, ''), NULLIF($5, ''), $6)
			ON CONFLICT (politician_id, parliament, chamber) DO UPDATE SET
				division   = COALESCE(NULLIF(EXCLUDED.division, ''), politician_terms.division),
				state_code = COALESCE(NULLIF(EXCLUDED.state_code, ''), politician_terms.state_code)`,
			politicianID, parliament, chamber, divisionHint, stateHint, sourceURL); err != nil {
			return err
		}
	}
	return nil
}

func mintSlug(ctx context.Context, tx pgx.Tx, id PersonIdentity, stateHint string) (string, error) {
	for _, candidate := range slugCandidates(id, stateHint) {
		if candidate == "" {
			continue
		}
		var taken bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM politicians WHERE slug = $1)`, candidate).Scan(&taken); err != nil {
			return "", err
		}
		if !taken {
			return candidate, nil
		}
	}
	return "", fmt.Errorf("no free slug for %q", id.DisplayName)
}

// lookupPoliticianByKey finds an existing person by person_key, then by the
// alias table — the same two steps resolvePolitician takes before minting,
// WITHOUT the mint. The Senate load path may only land on people the Handbook
// identity pass created; an unmatched header withholds rather than forking a
// second identity (the mechanism that produced the 28 published duplicates).
func lookupPoliticianByKey(ctx context.Context, tx pgx.Tx, key string) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `
		SELECT id::text FROM politicians
		WHERE person_key = $1 AND merged_into_id IS NULL`, key).Scan(&id)
	if err != nil && err != pgx.ErrNoRows {
		return "", err
	}
	if id == "" {
		err = tx.QueryRow(ctx, `
			SELECT p.id::text FROM politician_aliases a
			JOIN politicians p ON p.id = a.politician_id AND p.merged_into_id IS NULL
			WHERE a.alias_key = $1`, key).Scan(&id)
		if err != nil && err != pgx.ErrNoRows {
			return "", err
		}
	}
	return id, nil
}

// parliamentAt maps a lodgement date onto the parliament sitting that day,
// via the same election-day spans the senator identity derivation uses.
// Senate volume manifests carry no parliament (the listing page doesn't say),
// so the statement's own date is the only honest source.
func parliamentAt(t time.Time) int {
	for pn := 48; pn >= 38; pn-- {
		if span, ok := parliamentSpan(pn); ok {
			if !t.Before(span.From) && t.Before(span.To) {
				return pn
			}
		}
	}
	return 0
}

// errLoadWithheld is a document load deliberately declines to publish. It is
// not a failure of the run's machinery, but it is never silent either: the
// caller counts and logs every one.
type errLoadWithheld struct{ Reason string }

func (e *errLoadWithheld) Error() string { return "withheld: " + e.Reason }

// loadOutcome reports what one document load did beyond writing its own rows.
type loadOutcome struct {
	Statements int
	Items      int
	Carried    bool // identity came from a superseded predecessor, not the name
	Retired    int  // predecessor documents retired by this load
}

// loadExtraction writes one artifact's statements and items in a single
// transaction, so a document is either wholly loaded or not at all.
func loadExtraction(ctx context.Context, pool *pgxpool.Pool, p pendingExtraction) (loadOutcome, error) {
	var out loadOutcome
	tx, err := pool.Begin(ctx)
	if err != nil {
		return out, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// Re-check under a row lock. The queue was read before the loop started, and
	// an earlier document in this same run may have retired this one — loading it
	// anyway would put a superseded member's rows straight back.
	var artifact registerArtifact
	err = tx.QueryRow(ctx, `
		SELECT e.payload
		FROM register_documents d
		JOIN register_extractions e ON e.document_id = d.id AND e.content_sha256 = d.content_sha256
		WHERE d.id = $1 AND e.id = $2 AND e.content_sha256 = $3
		  AND d.extract_status = 'extracted' AND d.superseded_by IS NULL
		FOR UPDATE OF d`, p.DocumentID, p.ExtractionID, p.ExtractionSHA).Scan(&artifact)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, &errLoadWithheld{Reason: "document or extraction changed since the queue was read"}
	}
	if err != nil {
		return out, fmt.Errorf("read extraction under document lock: %w", err)
	}

	identity := parseMemberHint(p.MemberHint)
	politicianID := ""
	identityStatus := "unresolved"

	// Identity for a House document that REPLACED another on its listing is the
	// predecessor's, not whatever its edited name now resolves to. See
	// aph_succession.go for why a name match here would mint a second person.
	var predecessors []string
	if p.Chamber == "house" {
		predecessors, err = lockPredecessors(ctx, tx, p.DocumentID)
		if err != nil {
			return out, err
		}
	}
	switch {
	case len(predecessors) > 0:
		carried, err := predecessorPolitician(ctx, tx, p.DocumentID, predecessors)
		if err != nil {
			return out, err
		}
		if carried != "" {
			if err := recordPoliticianObservation(ctx, tx, carried, identity, p.StateHint, p.DivisionHint, p.SourceURL, p.Parliament, p.Chamber, true); err != nil {
				return out, err
			}
			politicianID, identityStatus, out.Carried = carried, "resolved", true
		}
	case p.Chamber == "house" && p.LastListedAt != nil:
		// No recorded predecessor. If a document that has LEFT this division's
		// listing still publishes, the two may be one person whose row this code
		// would not pair, or two people (a by-election). Either way a name match
		// is a guess, so withhold until a person sets superseded_by.
		blocker, err := unpairedDepartureInDivision(ctx, tx, p)
		if err != nil {
			return out, err
		}
		if blocker != "" {
			return out, &errLoadWithheld{Reason: fmt.Sprintf(
				"%s has left the %s listing for parliament %d and still publishes, with no recorded successor",
				blocker, p.DivisionHint, p.Parliament)}
		}
	}

	if politicianID == "" && identity.PersonKey != "" {
		politicianID, err = resolvePolitician(ctx, tx, identity, p.StateHint, p.DivisionHint, p.SourceURL, p.Parliament, p.Chamber)
		if err != nil {
			return out, err
		}
		identityStatus = "resolved"
	}

	// Reloading a document replaces its rows rather than duplicating them; the
	// cascade clears the items.
	if _, err := tx.Exec(ctx, `DELETE FROM register_statements WHERE document_id = $1`, p.DocumentID); err != nil {
		return out, err
	}

	for _, s := range artifact.Statements {
		if s.tablesUnparsed() {
			continue
		}
		var lodged *time.Time
		if s.LodgedDate != nil && *s.LodgedDate != "" {
			if t, perr := time.Parse("2006-01-02", *s.LodgedDate); perr == nil {
				lodged = &t
			}
		}

		// Per-statement identity. House documents belong wholly to the person
		// in the manifest hint; a Senate volume binds many senators, and each
		// statement carries its own header block. The Senate path RESOLVES
		// AGAINST EXISTING IDENTITY ONLY — register-senators already minted
		// every senator from parliament 44 on out of the Handbook, so a miss
		// here means the header is damaged (an OCR'd scan) or ambiguous, and
		// the statement stays unresolved rather than minting a duplicate
		// beside the senator we already hold. It also writes no
		// politician_terms: the Handbook owns Senate terms.
		stmtPoliticianID, stmtStatus := politicianID, identityStatus
		stmtSurname, stmtGiven, stmtState := identity.Surname, identity.GivenNames, p.StateHint
		stmtParliament := p.Parliament
		if s.DeclaredSurname != "" {
			key := personKey(s.DeclaredSurname, s.DeclaredOtherNames)
			stmtSurname, stmtGiven, stmtState = s.DeclaredSurname, s.DeclaredOtherNames, s.DeclaredState
			stmtPoliticianID, stmtStatus = "", "unresolved"
			if key != "" {
				found, lerr := lookupPoliticianByKey(ctx, tx, key)
				if lerr != nil {
					return out, lerr
				}
				if found != "" {
					stmtPoliticianID, stmtStatus = found, "resolved"
				}
			}
			if lodged != nil {
				if pn := parliamentAt(*lodged); pn > 0 {
					stmtParliament = pn
				}
			}
			// A statement with no legible date still belongs to the volume's
			// own tabled window — "lodged between 1 July 2025 and …" is the
			// listing's claim, not ours, and leaving parliament NULL made 24
			// loaded statements invisible to every per-parliament read path.
			if stmtParliament == 0 && p.TabledFrom != nil {
				stmtParliament = parliamentAt(*p.TabledFrom)
			}
		}

		// Write the statement and its ordered item rows in one round trip. The
		// statement CTE also runs when an empty statement has no items to insert.
		rowsJSON, err := json.Marshal(s.Items)
		if err != nil {
			return out, fmt.Errorf("encode items for statement %d: %w", s.Ordinal, err)
		}
		if _, err := tx.Exec(ctx, `
			WITH statement AS (
				INSERT INTO register_statements
					(document_id, extraction_id, politician_id, statement_ordinal,
					 statement_kind, chamber, parliament, declared_surname,
					 declared_other_names, declared_division, declared_state,
					 lodged_date, date_is_stated, page_from, page_to,
					 identity_status, source_url)
				VALUES ($1, $2, NULLIF($3, '')::uuid, $4, $5, $6, NULLIF($7, 0), $8, $9,
				        $10, $11, $12, $13, $14, $15, $16, $17)
				RETURNING id, politician_id, extraction_id, source_url
			)
			INSERT INTO register_declared_items
				(statement_id, politician_id, item_no, item_label, holder,
				 change_type, row_ordinal, declared_text, declared_lines,
				 secondary_text, tertiary_text, is_nil, page_no,
				 extraction_id, contains_amount, source_url)
			SELECT s.id, s.politician_id, i.item_no, i.item_label, r.holder,
			       r.change_type, r.ordinal, r.declared_text, COALESCE(r.declared_lines, '{}'),
			       r.secondary_text, r.tertiary_text, r.is_nil, NULLIF(r.page_no, 0),
			       s.extraction_id, r.contains_amount, s.source_url
			FROM statement s
			CROSS JOIN ROWS FROM (jsonb_to_recordset(NULLIF($18::jsonb, 'null'::jsonb))
				AS (item_no int, item_label text, rows jsonb)) WITH ORDINALITY AS i
			CROSS JOIN LATERAL ROWS FROM (jsonb_to_recordset(NULLIF(i.rows, 'null'::jsonb))
				AS (holder text, change_type text, ordinal int, declared_text text, declared_lines text[],
				    secondary_text text, tertiary_text text, is_nil boolean, page_no int, contains_amount boolean))
				WITH ORDINALITY AS r
			ORDER BY i.ordinality, r.ordinality
			ON CONFLICT (statement_id, item_no, holder, change_type, row_ordinal) DO NOTHING`,
			p.DocumentID, p.ExtractionID, stmtPoliticianID, s.Ordinal, s.Kind, p.Chamber,
			stmtParliament, stmtSurname, stmtGiven, p.DivisionHint,
			stmtState, lodged, s.DateIsStated, s.PageFrom, s.PageTo,
			stmtStatus, p.SourceURL, string(rowsJSON)); err != nil {
			return out, fmt.Errorf("insert statement %d and declared items: %w", s.Ordinal, err)
		}
		out.Statements++
		for _, item := range s.Items {
			out.Items += len(item.Rows)
		}
	}

	// Retire the predecessors in the SAME transaction that publishes the
	// successor, so no reader ever sees a member's declarations twice.
	//
	// Only when the successor actually published something. A successor whose
	// every statement was unreadable would otherwise replace a member's
	// declarations with nothing — an absence claim about a named person. The
	// predecessor keeps publishing its (dated) rows until a readable file lands.
	if len(predecessors) > 0 && out.Statements > 0 {
		if _, err := tx.Exec(ctx, `DELETE FROM register_statements WHERE document_id = ANY($1::uuid[])`, predecessors); err != nil {
			return out, fmt.Errorf("retire predecessor rows: %w", err)
		}
		tag, err := tx.Exec(ctx, `
			UPDATE register_documents
			SET extract_status = 'skipped',
			    extract_error  = 'superseded by ' || $2,
			    updated_at     = now()
			WHERE id = ANY($1::uuid[])
			  AND extract_status <> 'skipped'`, predecessors, p.SourceURL)
		if err != nil {
			return out, fmt.Errorf("retire predecessor documents: %w", err)
		}
		out.Retired = int(tag.RowsAffected())
	}

	if err := tx.Commit(ctx); err != nil {
		return out, err
	}
	return out, nil
}

// lockPredecessors returns the documents this one superseded, locked.
func lockPredecessors(ctx context.Context, tx pgx.Tx, documentID string) ([]string, error) {
	rows, err := tx.Query(ctx, `
		SELECT id::text FROM register_documents
		WHERE superseded_by = $1
		ORDER BY id
		FOR UPDATE`, documentID)
	if err != nil {
		return nil, fmt.Errorf("lock predecessors: %w", err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// predecessorPolitician is the one person a successor publishes under: the
// person its predecessors published under, or — once those are retired and their
// rows gone — the person the successor itself already publishes under.
//
// The second half is what keeps a RELOAD stable. register-load reloads every
// extracted document on every run; after the first load retired the
// predecessors there is nothing left to carry from, and falling back to the
// edited name would re-resolve "Zzpasin, Mr Tony" by key. That lands on the right
// person only if the alias recorded on first load exists — and it silently does
// not when the key was already owned by someone else, which would move a
// member's declarations to a different person between two runs.
//
// None means nobody ever resolved (fall back to the name). More than one means
// the chain is inconsistent, and publishing would pick between people.
func predecessorPolitician(ctx context.Context, tx pgx.Tx, documentID string, predecessors []string) (string, error) {
	rows, err := tx.Query(ctx, `
		SELECT DISTINCT s.politician_id::text
		FROM register_statements s
		JOIN politicians p ON p.id = s.politician_id
		WHERE s.document_id = ANY($1::uuid[]) OR s.document_id = $2::uuid`, predecessors, documentID)
	if err != nil {
		return "", fmt.Errorf("predecessor identity: %w", err)
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return "", err
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	if len(ids) > 1 {
		return "", &errLoadWithheld{Reason: fmt.Sprintf("predecessors published under %d different people", len(ids))}
	}
	if len(ids) == 1 {
		return followMerge(ctx, tx, ids[0])
	}
	return "", nil
}

// followMerge lands on the surviving row when a curator has merged the person.
func followMerge(ctx context.Context, tx pgx.Tx, id string) (string, error) {
	for range 8 {
		var next *string
		if err := tx.QueryRow(ctx, `SELECT merged_into_id::text FROM politicians WHERE id = $1`, id).Scan(&next); err != nil {
			return "", fmt.Errorf("follow merge: %w", err)
		}
		if next == nil {
			return id, nil
		}
		id = *next
	}
	return "", &errLoadWithheld{Reason: "politician merge chain too long"}
}

// unpairedDepartureInDivision finds a House document in the same parliament and
// division that has left the listing (it was not carried by the discover run
// that listed p), has no successor, and still has published rows.
func unpairedDepartureInDivision(ctx context.Context, tx pgx.Tx, p pendingExtraction) (string, error) {
	division := lettersUpper(p.DivisionHint)
	if division == "" || p.Parliament == 0 || p.LastListedAt == nil {
		return "", nil
	}
	var url string
	err := tx.QueryRow(ctx, `
		SELECT g.source_url
		FROM register_documents g
		WHERE g.chamber = 'house'
		  AND g.parliament = $1
		  AND g.id <> $2
		  AND g.superseded_by IS NULL
		  AND COALESCE(g.last_listed_at, '-infinity'::timestamptz) < $3
		  AND upper(regexp_replace(g.division_hint, '[^[:alpha:]]', '', 'g')) = $4
		  AND EXISTS (SELECT 1 FROM register_statements s WHERE s.document_id = g.id)
		ORDER BY g.source_url
		LIMIT 1`, p.Parliament, p.DocumentID, *p.LastListedAt, division).Scan(&url)
	if err == pgx.ErrNoRows {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("departure check: %w", err)
	}
	return url, nil
}

// purgeNonExtractedStatements removes rows belonging to documents that are no
// longer 'extracted'.
//
// Load alone is not enough: when a re-extract DOWNGRADES a document to 'partial'
// (a coverage miss, or a layout this parser cannot attribute), its previously
// loaded rows would otherwise stay in the tables and keep being published. The
// quarantine has to be retroactive or it is not a quarantine.
func purgeNonExtractedStatements(ctx context.Context, pool *pgxpool.Pool) (int64, error) {
	tag, err := pool.Exec(ctx, `
		DELETE FROM register_statements s
		USING register_documents d
		WHERE d.id = s.document_id
		  AND d.extract_status <> 'extracted'`)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

// registerLoadStats summarises what the tables now hold.
type registerLoadStats struct {
	Politicians int
	Statements  int
	Items       int
	Declared    int
	Unresolved  int
}

func registerLoadSummary(ctx context.Context, pool *pgxpool.Pool) (registerLoadStats, error) {
	var s registerLoadStats
	err := pool.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM politicians),
		       (SELECT count(*) FROM register_statements),
		       (SELECT count(*) FROM register_declared_items),
		       (SELECT count(*) FROM register_declared_items WHERE NOT is_nil),
		       (SELECT count(*) FROM register_statements WHERE identity_status <> 'resolved')`).
		Scan(&s.Politicians, &s.Statements, &s.Items, &s.Declared, &s.Unresolved)
	return s, err
}
