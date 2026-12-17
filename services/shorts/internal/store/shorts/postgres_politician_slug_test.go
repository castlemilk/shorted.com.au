package shorts

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

// fakeSlugRow implements pgx.Row for unit-testing resolveCanonicalPoliticianSlug.
type fakeSlugRow struct {
	vals []any
	err  error
}

func (r fakeSlugRow) Scan(dest ...any) error {
	if r.err != nil {
		return r.err
	}
	if len(dest) != len(r.vals) {
		return fmt.Errorf("scan dest len %d != vals len %d", len(dest), len(r.vals))
	}
	for i := range dest {
		switch d := dest[i].(type) {
		case *string:
			*d = r.vals[i].(string)
		case *bool:
			*d = r.vals[i].(bool)
		default:
			return fmt.Errorf("unsupported scan dest %T", dest[i])
		}
	}
	return nil
}

type fakePoliticianNode struct {
	id           string
	slug         string
	mergedIntoID string
}

type fakePoliticianAlias struct {
	aliasKey     string
	aliasRaw     string
	aliasKind    string
	politicianID string
}

// fakeSlugDB executes the exact semantics of resolveSlugDirectSQL and
// resolveSlugAliasSQL against an in-memory graph of politicians + aliases.
type fakeSlugDB struct {
	byID        map[string]fakePoliticianNode
	bySlug      map[string]fakePoliticianNode
	aliases     []fakePoliticianAlias
	directCalls int
	aliasCalls  int
	directErr   error
	aliasErr    error
}

func newFakeSlugDB(nodes []fakePoliticianNode, aliases []fakePoliticianAlias) *fakeSlugDB {
	db := &fakeSlugDB{
		byID:    make(map[string]fakePoliticianNode, len(nodes)),
		bySlug:  make(map[string]fakePoliticianNode, len(nodes)),
		aliases: aliases,
	}
	for _, n := range nodes {
		db.byID[n.id] = n
		db.bySlug[n.slug] = n
	}
	return db
}

func (db *fakeSlugDB) walkMergeChain(start fakePoliticianNode) (string, int, bool) {
	cur := start
	visited := map[string]bool{cur.id: true}
	depth := 0
	for {
		if cur.mergedIntoID == "" {
			return cur.slug, depth, true
		}
		if depth >= 8 {
			return "", depth, false
		}
		next, ok := db.byID[cur.mergedIntoID]
		if !ok || visited[next.id] {
			return "", depth, false
		}
		visited[next.id] = true
		cur = next
		depth++
	}
}

func (db *fakeSlugDB) QueryRow(_ context.Context, sql string, args ...any) pgx.Row {
	slug := args[0].(string)
	switch sql {
	case resolveSlugDirectSQL:
		db.directCalls++
		if db.directErr != nil {
			return fakeSlugRow{err: db.directErr}
		}
		start, ok := db.bySlug[slug]
		if !ok {
			return fakeSlugRow{err: pgx.ErrNoRows}
		}
		target, depth, ok := db.walkMergeChain(start)
		if !ok {
			return fakeSlugRow{err: pgx.ErrNoRows}
		}
		return fakeSlugRow{vals: []any{target, depth > 0}}

	case resolveSlugAliasSQL:
		db.aliasCalls++
		if db.aliasErr != nil {
			return fakeSlugRow{err: db.aliasErr}
		}
		lowerSlug := strings.ToLower(slug)
		var matched *fakePoliticianAlias
		for i := range db.aliases {
			a := &db.aliases[i]
			if a.aliasKind != "slug" {
				continue
			}
			if a.aliasKey == lowerSlug {
				matched = a
				break
			}
			if a.aliasRaw == slug && matched == nil {
				matched = a
			}
		}
		if matched == nil {
			return fakeSlugRow{err: pgx.ErrNoRows}
		}
		start, ok := db.byID[matched.politicianID]
		if !ok {
			return fakeSlugRow{err: pgx.ErrNoRows}
		}
		target, _, ok := db.walkMergeChain(start)
		if !ok {
			return fakeSlugRow{err: pgx.ErrNoRows}
		}
		return fakeSlugRow{vals: []any{target}}

	default:
		return fakeSlugRow{err: fmt.Errorf("unexpected SQL in fakeSlugDB: %s", sql)}
	}
}

func TestResolveCanonicalPoliticianSlug_SQLContract(t *testing.T) {
	for _, want := range []string{
		"WITH RECURSIVE",
		"politicians",
		"merged_into_id IS NOT NULL",
		"c.depth < 8",
		"NOT (p.id = ANY(c.visited))",
		"WHERE merged_into_id IS NULL",
	} {
		if !strings.Contains(resolveSlugDirectSQL, want) {
			t.Errorf("resolveSlugDirectSQL missing %q", want)
		}
		if !strings.Contains(resolveSlugAliasSQL, want) {
			t.Errorf("resolveSlugAliasSQL missing %q", want)
		}
	}
	if !strings.Contains(resolveSlugDirectSQL, "FROM politicians") {
		t.Error(`resolveSlugDirectSQL missing "FROM politicians"`)
	}
	for _, want := range []string{
		"FROM politician_aliases",
		"JOIN politicians p ON p.id = a.politician_id",
		"alias_kind = 'slug'",
		"alias_raw = $1 OR alias_key = lower($1)",
	} {
		if !strings.Contains(resolveSlugAliasSQL, want) {
			t.Errorf("resolveSlugAliasSQL missing %q", want)
		}
	}
}

func TestResolveCanonicalPoliticianSlug(t *testing.T) {
	nodes := []fakePoliticianNode{
		// Live politician
		{id: "id-live", slug: "anthony-albanese"},
		// Single-hop merge
		{id: "id-dup-1", slug: "anthony-albanese-dup", mergedIntoID: "id-live"},
		// Multi-hop merge: hop3 -> hop2 -> hop1 -> id-live
		{id: "id-hop-1", slug: "albo-hop-1", mergedIntoID: "id-live"},
		{id: "id-hop-2", slug: "albo-hop-2", mergedIntoID: "id-hop-1"},
		{id: "id-hop-3", slug: "albo-hop-3", mergedIntoID: "id-hop-2"},
		// Cycle: cycleA -> cycleB -> cycleA
		{id: "id-cycle-a", slug: "cycle-a", mergedIntoID: "id-cycle-b"},
		{id: "id-cycle-b", slug: "cycle-b", mergedIntoID: "id-cycle-a"},
		// Exact max-depth (8 hops) vs over max-depth (9 hops)
		{id: "id-d0", slug: "depth-live"},
		{id: "id-d1", slug: "depth-1", mergedIntoID: "id-d0"},
		{id: "id-d2", slug: "depth-2", mergedIntoID: "id-d1"},
		{id: "id-d3", slug: "depth-3", mergedIntoID: "id-d2"},
		{id: "id-d4", slug: "depth-4", mergedIntoID: "id-d3"},
		{id: "id-d5", slug: "depth-5", mergedIntoID: "id-d4"},
		{id: "id-d6", slug: "depth-6", mergedIntoID: "id-d5"},
		{id: "id-d7", slug: "depth-7", mergedIntoID: "id-d6"},
		{id: "id-d8", slug: "depth-8", mergedIntoID: "id-d7"},
		{id: "id-d9", slug: "depth-9", mergedIntoID: "id-d8"},
	}
	aliases := []fakePoliticianAlias{
		{aliasKey: "old-albanese-slug", aliasRaw: "old-albanese-slug", aliasKind: "slug", politicianID: "id-live"},
		{aliasKey: "alias-to-merged", aliasRaw: "alias-to-merged", aliasKind: "slug", politicianID: "id-hop-2"},
		{aliasKey: "only-raw-key", aliasRaw: "raw-only-slug", aliasKind: "slug", politicianID: "id-live"},
		{aliasKey: "albanese-pdf", aliasRaw: "albanese-pdf", aliasKind: "filename", politicianID: "id-live"},
		{aliasKey: "observed-name", aliasRaw: "observed-name", aliasKind: "observed", politicianID: "id-live"},
	}

	ctx := context.Background()

	t.Run("live slug returns itself with redirected=false and skips alias lookup", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		got, redirected, err := resolveCanonicalPoliticianSlug(ctx, db, "  Anthony-Albanese ")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got != "anthony-albanese" || redirected {
			t.Errorf("got (%q, %v), want (%q, false)", got, redirected, "anthony-albanese")
		}
		if db.directCalls != 1 || db.aliasCalls != 0 {
			t.Errorf("calls = (direct=%d, alias=%d), want (1, 0)", db.directCalls, db.aliasCalls)
		}
	})

	t.Run("single-hop merge resolves to live survivor with redirected=true", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		got, redirected, err := resolveCanonicalPoliticianSlug(ctx, db, "anthony-albanese-dup")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got != "anthony-albanese" || !redirected {
			t.Errorf("got (%q, %v), want (%q, true)", got, redirected, "anthony-albanese")
		}
		if db.aliasCalls != 0 {
			t.Errorf("alias lookup should not run when direct merge resolves: aliasCalls=%d", db.aliasCalls)
		}
	})

	t.Run("multi-hop merge walks chain to live survivor", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		got, redirected, err := resolveCanonicalPoliticianSlug(ctx, db, "albo-hop-3")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got != "anthony-albanese" || !redirected {
			t.Errorf("got (%q, %v), want (%q, true)", got, redirected, "anthony-albanese")
		}
	})

	t.Run("merge depth bounded at 8 hops", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		got, redirected, err := resolveCanonicalPoliticianSlug(ctx, db, "depth-8")
		if err != nil {
			t.Fatalf("depth-8 unexpected error: %v", err)
		}
		if got != "depth-live" || !redirected {
			t.Errorf("depth-8 = (%q, %v), want (%q, true)", got, redirected, "depth-live")
		}
		if _, _, err := resolveCanonicalPoliticianSlug(ctx, db, "depth-9"); !errors.Is(err, pgx.ErrNoRows) {
			t.Errorf("depth-9 error = %v, want pgx.ErrNoRows", err)
		}
	})

	t.Run("merge cycle terminates safely with ErrNoRows", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		if _, _, err := resolveCanonicalPoliticianSlug(ctx, db, "cycle-a"); !errors.Is(err, pgx.ErrNoRows) {
			t.Errorf("cycle-a error = %v, want pgx.ErrNoRows", err)
		}
	})

	t.Run("slug alias redirects to live politician", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		got, redirected, err := resolveCanonicalPoliticianSlug(ctx, db, "OLD-ALBANESE-SLUG")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got != "anthony-albanese" || !redirected {
			t.Errorf("got (%q, %v), want (%q, true)", got, redirected, "anthony-albanese")
		}
		if db.directCalls != 1 || db.aliasCalls != 1 {
			t.Errorf("calls = (direct=%d, alias=%d), want (1, 1)", db.directCalls, db.aliasCalls)
		}
	})

	t.Run("slug alias pointing at a merged row follows merge chain to live target", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		got, redirected, err := resolveCanonicalPoliticianSlug(ctx, db, "alias-to-merged")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got != "anthony-albanese" || !redirected {
			t.Errorf("got (%q, %v), want (%q, true)", got, redirected, "anthony-albanese")
		}
	})

	t.Run("slug alias matches alias_raw as well as alias_key", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		got, redirected, err := resolveCanonicalPoliticianSlug(ctx, db, "raw-only-slug")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got != "anthony-albanese" || !redirected {
			t.Errorf("got (%q, %v), want (%q, true)", got, redirected, "anthony-albanese")
		}
	})

	t.Run("non-slug aliases do not redirect", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		for _, nonSlug := range []string{"albanese-pdf", "observed-name"} {
			if _, _, err := resolveCanonicalPoliticianSlug(ctx, db, nonSlug); !errors.Is(err, pgx.ErrNoRows) {
				t.Errorf("non-slug alias %q error = %v, want pgx.ErrNoRows", nonSlug, err)
			}
		}
	})

	t.Run("unknown or blank slug returns ErrNoRows", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		if _, _, err := resolveCanonicalPoliticianSlug(ctx, db, "nobody-here"); !errors.Is(err, pgx.ErrNoRows) {
			t.Errorf("unknown slug error = %v, want pgx.ErrNoRows", err)
		}
		db2 := newFakeSlugDB(nodes, aliases)
		if _, _, err := resolveCanonicalPoliticianSlug(ctx, db2, "   "); !errors.Is(err, pgx.ErrNoRows) {
			t.Errorf("blank slug error = %v, want pgx.ErrNoRows", err)
		}
		if db2.directCalls != 0 || db2.aliasCalls != 0 {
			t.Errorf("blank slug should not query DB: calls=(%d,%d)", db2.directCalls, db2.aliasCalls)
		}
	})

	t.Run("database error on direct lookup propagates without falling back", func(t *testing.T) {
		db := newFakeSlugDB(nodes, aliases)
		boom := errors.New("connection reset")
		db.directErr = boom
		if _, _, err := resolveCanonicalPoliticianSlug(ctx, db, "anthony-albanese"); !errors.Is(err, boom) {
			t.Errorf("error = %v, want %v", err, boom)
		}
		if db.aliasCalls != 0 {
			t.Errorf("must not fall back to alias lookup on non-NoRows error: aliasCalls=%d", db.aliasCalls)
		}
	})
}

// TestResolveCanonicalPoliticianSlugAgainstPostgres runs the exact SQL CTEs
// against a real disposable Postgres database when SHORTS_TEST_POSTGRES_URL is set.
func TestResolveCanonicalPoliticianSlugAgainstPostgres(t *testing.T) {
	adminURL := os.Getenv("SHORTS_TEST_POSTGRES_URL")
	if adminURL == "" {
		t.Skip("SHORTS_TEST_POSTGRES_URL not set; skipping real-Postgres slug resolution test")
	}
	for _, shared := range []string{"supabase", "pooler", ":6543"} {
		if strings.Contains(adminURL, shared) {
			t.Fatalf("refusing a shared or pooled database (%q)", shared)
		}
	}

	ctx := context.Background()
	pool := fundamentalsTestDatabase(t, ctx, adminURL)
	_, err := pool.Exec(ctx, `
		CREATE TABLE politicians (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			person_key TEXT NOT NULL UNIQUE,
			surname TEXT NOT NULL,
			display_name TEXT NOT NULL,
			slug TEXT NOT NULL UNIQUE,
			merged_into_id UUID REFERENCES politicians(id)
		);
		CREATE TABLE politician_aliases (
			alias_key TEXT PRIMARY KEY,
			politician_id UUID NOT NULL REFERENCES politicians(id) ON DELETE CASCADE,
			alias_raw TEXT NOT NULL,
			alias_kind TEXT NOT NULL DEFAULT 'observed',
			created_at TIMESTAMPTZ NOT NULL DEFAULT now()
		);
	`)
	if err != nil {
		t.Fatalf("create schema: %v", err)
	}

	var liveID, midID, leafID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO politicians (person_key, surname, display_name, slug)
		VALUES ('LIVE|PERSON', 'Person', 'Live Person', 'live-person')
		RETURNING id::text`).Scan(&liveID); err != nil {
		t.Fatalf("insert live: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO politicians (person_key, surname, display_name, slug, merged_into_id)
		VALUES ('MID|PERSON', 'Person', 'Mid Person', 'mid-person', $1::uuid)
		RETURNING id::text`, liveID).Scan(&midID); err != nil {
		t.Fatalf("insert mid: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO politicians (person_key, surname, display_name, slug, merged_into_id)
		VALUES ('LEAF|PERSON', 'Person', 'Leaf Person', 'leaf-person', $1::uuid)
		RETURNING id::text`, midID).Scan(&leafID); err != nil {
		t.Fatalf("insert leaf: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO politician_aliases (alias_key, politician_id, alias_raw, alias_kind)
		VALUES
			('retired-slug', $1::uuid, 'retired-slug', 'slug'),
			('ignored-file', $2::uuid, 'ignored-file', 'filename')`, midID, liveID); err != nil {
		t.Fatalf("insert aliases: %v", err)
	}

	store := &postgresStore{db: pool}

	cases := []struct {
		in         string
		wantSlug   string
		wantRedir  bool
		wantNoRows bool
	}{
		{"live-person", "live-person", false, false},
		{"mid-person", "live-person", true, false},
		{"leaf-person", "live-person", true, false},
		{"retired-slug", "live-person", true, false},
		{"ignored-file", "", false, true},
		{"unknown-person", "", false, true},
	}
	for _, tc := range cases {
		got, redir, err := store.ResolveCanonicalPoliticianSlug(ctx, tc.in)
		if tc.wantNoRows {
			if !errors.Is(err, pgx.ErrNoRows) {
				t.Errorf("Resolve(%q) err = %v, want pgx.ErrNoRows", tc.in, err)
			}
			continue
		}
		if err != nil {
			t.Errorf("Resolve(%q) unexpected err: %v", tc.in, err)
			continue
		}
		if got != tc.wantSlug || redir != tc.wantRedir {
			t.Errorf("Resolve(%q) = (%q, %v), want (%q, %v)", tc.in, got, redir, tc.wantSlug, tc.wantRedir)
		}
	}
}
