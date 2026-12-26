package mcp

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
)

// Tool descriptions and error messages routinely tell the model to call a
// different tool instead — "use screen_stocks when the question has criteria",
// "call list_reports to see which periods exist". That cross-referencing is the
// main defence against a model picking the wrong tool, so it is load-bearing
// prose rather than decoration.
//
// It is also unverified prose. Task 3 shipped descriptions and not-found
// messages naming search_stocks, screen_stocks and get_stock_news a full task
// before those tools existed: a model following the advertised remedy would
// have called a tool that wasn't there and got a protocol error instead of an
// answer. Renaming a tool later would reintroduce exactly that, silently.
//
// Tool names are verb-prefixed (get_/list_/search_/screen_), which is what
// separates them from the snake_case FIELD names that also appear in prose
// (days_to_cover, summary_only, product_codes). Scanning the source rather than
// only Registry() descriptions catches the error strings too, since those live
// in handler code.
var toolNameLike = regexp.MustCompile(`\b(?:get|list|search|screen)_[a-z][a-z_]*\b`)

func TestEveryToolNameMentionedInSourceExists(t *testing.T) {
	registered := map[string]bool{}
	for _, tool := range Registry() {
		registered[tool.Name] = true
	}
	if len(registered) == 0 {
		t.Fatal("no tools registered — this test would pass vacuously")
	}

	files, err := filepath.Glob("tools_*.go")
	if err != nil {
		t.Fatalf("glob: %v", err)
	}
	if len(files) == 0 {
		t.Fatal("no tool source files found — this test would pass vacuously")
	}

	// Field and helper names that share the verb prefix but are not tools.
	// Keep this list short: every entry is a place the heuristic gave up.
	notATool := map[string]bool{
		"get_stock_page": true, // an operationId in the OpenAPI doc, not an MCP tool
	}

	missing := map[string][]string{}
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		src, err := os.ReadFile(file)
		if err != nil {
			t.Fatalf("read %s: %v", file, err)
		}
		for _, name := range toolNameLike.FindAllString(string(src), -1) {
			if registered[name] || notATool[name] {
				continue
			}
			missing[name] = append(missing[name], file)
		}
	}

	for name, files := range missing {
		t.Errorf(
			"%s is named in %s but is not a registered tool — a model following that "+
				"advice calls a tool that does not exist",
			name, strings.Join(dedupe(files), ", "),
		)
	}
}

func dedupe(in []string) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, v := range in {
		if !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	sort.Strings(out)
	return out
}

// The tools/list response is preamble: every client pays it, in full, at the
// start of every session, before the user has asked anything. It was 23.4KB at
// 9 tools, 46KB at 14, 72KB at 24, 75.8KB at 25 and 84.0KB at 28.
//
// The ceiling was raised from 64KB (set when there were 14 tools) after the
// surface was measured at ~3.0KB per tool. Getting 24 tools under 64KB was
// tried and rejected: it required deleting output fields that carry meaning —
// the coverage lists that stop an empty register reading as "this member
// declared nothing", and the per-series source/licence that carries the CC-BY
// credit we are obliged to pass on. Losing those is worse than the bytes.
//
// It was raised again from 76KB to 88KB for the stock picker's three tools —
// list_strategies, get_strategy_picks and get_stock_fundamentals — which took
// tools/list from 77,571 bytes (253 under the old ceiling) to 86,030. They were
// trimmed first, from 10,328 bytes to 8,617 (2.9KB per tool, under the 3.1KB
// surface average): int32 fields became int (jsonschema-go emits a 45-byte
// min/max pair for every int32), and field descriptions that restated the tool
// description or the field name went. What is left is load-bearing: the four
// strategy ids a model must type, "absent when unknown, never zero", the
// reporting-currency warning (BHP reports in USD, and a USD revenue figure
// read as AUD understates it by about a third), and "false also when unknown" on
// the one boolean that cannot carry absence. Fitting 28 tools under 76KB would
// have meant deleting ~10KB of exactly that kind of prose from tools that
// already exist.
//
// The fundamentals-coverage extension (docs/plans/fundamentals-coverage.md §8)
// took it from 86,371 bytes to 89,495 inside the same 88KB ceiling:
// get_stock_fundamentals gained the quality block, coverage, four statement
// lines and per-field provenance (3,429 to 5,794 bytes), get_strategy_picks
// gained sort_by, two ratios, a fundamentals source and the rows count. The
// quality block's own currency was dropped (the view only aligns a balance
// sheet in the flow row's currency, so balance_currency already says it) and
// field descriptions were cut to the unit or caveat before the ceiling was
// reached. About 600 bytes remain.
//
// WHEN THIS FAILS, THE LEVER IS FEWER FIELDS AND FEWER FIELD DESCRIPTIONS.
// It is NOT flattening or type reuse, and this is counter-intuitive enough to
// be worth stating: **the SDK emits no $defs and no $ref** — every nested
// struct is fully INLINED at every use site (verified on the emitted schema:
// no $defs key, no $ref, and a shared 14-field row type appearing once per
// field that uses it). So sharing a type across four fields costs four copies.
// Merging get_report's three ranked-section types into one shared row type was
// measured to make tools/list 2,229 bytes WORSE and was reverted.
//
// Deleting a field description where the field NAME already says it is nearly
// free and was worth ~2.7KB across two tools. Deleting the descriptions that
// differentiate similar tools, or that carry a unit, a caveat or an
// LLM-provenance label, is not on the table — those are what make tool
// selection and honest citation work.
//
// It was raised from 90KB to 93KB on 11 Oct 2026 for get_stock_briefing, which
// serves what the stock-report video runs found no MCP tool could: one stock's
// strategy fit, its signals, its dividend history and its latest parsed filing.
// One tool for all four instead of four tools saves three descriptions and input
// schemas. tools/list went from 91,006 bytes (29 tools) to 93,700 (30). The
// ceiling is the smallest whole KiB at least 1,024 bytes over that.
//
// It was raised from 93KB to 99KB on 21 Oct 2026 for ownership: no tool could
// answer who owns a stock or what an institution holds, which the substantial
// holding notices, index ETF files and super fund disclosures now answer.
// get_stock_ownership and get_institution_holdings took tools/list from 94,502
// bytes (30 tools) to 99,833 (32), after the trims: counts as int (an int32
// schema carries 55 bytes of bounds), omitted counts in the note, and no field
// another tool already serves.
func TestToolsListPreambleStaysWithinBudget(t *testing.T) {
	// One bounded mention tool and the market entrypoint metadata add 2 KiB.
	//
	// 99 KiB still holds. The anonymous list measures 100,395 bytes with the discovery tool
	// manage_my_alerts (about 0.5 KiB of it), against 99,833 before it, so the ceiling is
	// unchanged. Headroom is 981 bytes: the next tool that adds more than that needs a
	// deliberate look at this number, not a silent raise.
	// Explicit destructiveHint/openWorldHint booleans are required by the
	// public review importer. They take the wire catalog to 101,858 bytes;
	// retain a tight 100 KiB ceiling without dropping data provenance.
	//
	// 5 Nov 2026, PR-04b (viewer context; no schema change, no new tool): tools/list
	// measures 101,858 bytes across 33 tools, 542 bytes under the 102,400-byte ceiling.
	// Rules versions (rules_version on list_strategies, one per strategy, and
	// on get_strategy_picks) take the list to 102,034 bytes, 366 under the
	// ceiling: the next strategy tool field needs a trim elsewhere first.
	//
	// 5 Nov 2026, PR-06b (the anonymous clause in get_strategy_picks' description; no
	// schema change): tools/list measures 102,087 bytes, 313 under the ceiling. The
	// clause says that without sign-in the list is the top 10 and that OAuth reaches 25.
	//
	// 5 Nov 2026, PR-06b review round 1: the clause is paid for by dropping the
	// rules_version field's description (it restated the field name), and the
	// missing space before "list_strategies" is restored. tools/list measures
	// 102,020 bytes, 380 under the ceiling: 14 bytes below the figure before PR-06b.
	//
	// PR-18 (backtest resource template, no tool; backtest_resource on each list_strategies row and one
	// description sentence): tools/list measures 101,906 bytes, 494 under the ceiling. The template is listed by
	// resources/templates/list (1,029 bytes, budget 2 KiB).
	//
	// PR-12 (rules v1, status unknown): the unknown status and the sort text, with
	// PR-06b's anonymous clause kept in get_strategy_picks' description, take the list
	// to 101,813 bytes (587 under the ceiling). The briefing's status schema adds
	// "unknown" from that headroom.
	//
	// Cards (24 Dec 2026): naming ui://shorted/cards-v1.html on four tools costs 60 bytes
	// each. It is paid for by leaving out the default visibility and the descriptions of
	// code and name on get_stock, get_stock_history and list_top_shorts, whose names say it.
	const budget = 100 * 1024

	ctx := context.Background()
	// The list an anonymous session pays for: the base server, including the discovery tool.
	server := anonymousServer(&fakeDataSource{}, &recordingAlerts{})

	clientTransport, serverTransport := sdk.NewInMemoryTransports()
	serverSession, err := server.Connect(ctx, serverTransport, nil)
	if err != nil {
		t.Fatalf("server connect: %v", err)
	}
	defer func() { _ = serverSession.Close() }()

	client := sdk.NewClient(&sdk.Implementation{Name: "budget-probe", Version: "0.0.1"}, nil)
	session, err := client.Connect(ctx, clientTransport, nil)
	if err != nil {
		t.Fatalf("client connect: %v", err)
	}
	defer func() { _ = session.Close() }()

	res, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("tools/list: %v", err)
	}

	encoded, err := json.Marshal(res)
	if err != nil {
		t.Fatalf("marshal tools/list: %v", err)
	}
	size := len(encoded)
	t.Logf("tools/list is %d bytes across %d tools (%d bytes/tool average)",
		size, len(res.Tools), size/max(1, len(res.Tools)))

	if size > budget {
		t.Errorf(
			"tools/list is %d bytes, over the %d-byte budget — every session pays this "+
				"before the first question. Cut FIELDS or field descriptions whose name "+
				"already says it; do NOT flatten or share output types (the SDK inlines "+
				"every nested struct at every use site, so reuse costs more, not less).",
			size, budget,
		)
	}
}
