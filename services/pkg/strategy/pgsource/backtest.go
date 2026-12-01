package pgsource

import (
	"context"
	"fmt"
	"slices"
	"time"

	"cloud.google.com/go/civil"

	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/backtest"
	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/features"
)

// BacktestHistoryFrom is the first date a backtest reads. Every stored row is
// read from here: a run's windows, its two-pass universe and its short history
// all depend on rows the window's own start would cut off.
var BacktestHistoryFrom = civil.Date{Year: 2000, Month: time.January, Day: 1}

// BacktestIndexBenchmark is the index a backtest benchmarks against (XJT).
const BacktestIndexBenchmark = "XJT"

// BacktestWindowEnd is the newest session whose features phase completed:
// the last day the snapshot's stored rows describe. ok is false when no session
// has completed yet, or the strategy tables are absent.
func BacktestWindowEnd(ctx context.Context, db DB) (civil.Date, bool, error) {
	ctx, cancel := queryContext(ctx)
	defer cancel()
	var t *time.Time
	err := db.QueryRow(ctx, `
		SELECT max(as_of) FROM strategy_daily_runs
		 WHERE phase = 'features' AND status = 'completed'`).Scan(&t)
	if isUndefinedTable(err) {
		logMissingRelationOnce("BacktestWindowEnd", err)
		return civil.Date{}, false, nil
	}
	if err != nil {
		return civil.Date{}, false, fmt.Errorf("read the window end: %w", err)
	}
	if t == nil {
		return civil.Date{}, false, nil
	}
	return civil.DateOf(*t), true, nil
}

// relationExists reports whether a relation is in the catalog. The backtest
// loader checks before each optional read instead of relying on the readers'
// 42P01 tolerance: inside its one transaction a failed statement aborts every
// read after it (SQLSTATE 25P02), so an older database would fail the whole
// batch rather than see an empty object. name is as it is written in SQL, quoted
// where it needs quotes.
func relationExists(ctx context.Context, db DB, name string) (bool, error) {
	var ok bool
	if err := db.QueryRow(ctx, `SELECT to_regclass($1::text) IS NOT NULL`, name).Scan(&ok); err != nil {
		return false, fmt.Errorf("look up %s: %w", name, err)
	}
	return ok, nil
}

// allRelationsExist reports whether every named relation exists.
func allRelationsExist(ctx context.Context, db DB, names ...string) (bool, error) {
	for _, n := range names {
		ok, err := relationExists(ctx, db, n)
		if err != nil || !ok {
			return false, err
		}
	}
	return true, nil
}

// BacktestStatements reads the statement periods the strict computable_from
// derivation reads, up to and including to, on the bases 000132's views use:
// an annual or half row with a revenue or NPAT line is a flow period, an annual
// row with both lines is the full-year flow basis, and any annual, half or
// quarter row that carries total equity is a balance point. A missing table is
// no statements, so the derivation reports not computable.
func BacktestStatements(ctx context.Context, db DB, to civil.Date) (map[string][]backtest.Statement, error) {
	ok, err := relationExists(ctx, db, "stock_fundamentals")
	if err != nil {
		return nil, err
	}
	if !ok {
		logMissingSchemaOnce("BacktestStatements", fmt.Errorf("stock_fundamentals is absent"))
		return map[string][]backtest.Statement{}, nil
	}
	ctx, cancel := queryContext(ctx)
	defer cancel()
	rows, err := db.Query(ctx, `
		SELECT stock_code::text, period_type::text, period_end::date,
		       (revenue IS NOT NULL OR net_income IS NOT NULL) AS has_flow,
		       (revenue IS NOT NULL AND net_income IS NOT NULL) AS has_both,
		       (total_equity IS NOT NULL) AS has_equity
		  FROM stock_fundamentals
		 WHERE period_end <= $1::date
		   AND period_type IN ('annual', 'half', 'quarter')
		 ORDER BY stock_code, period_end`, to.String())
	if err != nil {
		if isMissingSchema(err) {
			logMissingSchemaOnce("BacktestStatements", err)
			return map[string][]backtest.Statement{}, nil
		}
		return nil, fmt.Errorf("read statement periods: %w", err)
	}
	defer rows.Close()
	out := map[string][]backtest.Statement{}
	for rows.Next() {
		var code, periodType string
		var end time.Time
		var hasFlow, hasBoth, hasEquity bool
		if err := rows.Scan(&code, &periodType, &end, &hasFlow, &hasBoth, &hasEquity); err != nil {
			return nil, fmt.Errorf("scan statement period: %w", err)
		}
		s := backtest.Statement{PeriodEnd: civil.DateOf(end), Balance: hasEquity}
		switch periodType {
		case "annual":
			s.Span, s.Flow, s.Full = 12, hasFlow, hasBoth
		case "half":
			s.Span, s.Flow = 6, hasFlow
		case "quarter":
			s.Span = 3
		}
		if s.Span == 0 {
			continue
		}
		if !s.Flow && !s.Balance {
			continue
		}
		out[code] = append(out[code], s)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read statement periods: %w", err)
	}
	return out, nil
}

// LoadBacktestInputs reads every row a backtest over the sessions up to to reads,
// into the in-memory form the pure package runs on. It issues only SELECTs, so
// a caller holding a REPEATABLE READ, READ ONLY transaction gets one snapshot
// for the whole load: db is then that transaction. Each read has the bulk
// budget (backtestBulkQueryTimeout), not the request budget; a timeout is an
// error, never a shorter history.
func LoadBacktestInputs(ctx context.Context, db DB, to civil.Date) (*backtest.MemoryInputs, error) {
	ctx = withQueryBudget(ctx, backtestBulkQueryTimeout)
	from := BacktestHistoryFrom
	bars, err := backtestBars(ctx, db, from, to)
	if err != nil {
		return nil, err
	}
	m := &backtest.MemoryInputs{BarsByCode: bars}
	xjo, err := IndexBars(ctx, db, "XJO", from, to)
	if err != nil {
		return nil, fmt.Errorf("read the XJO bars: %w", err)
	}
	xjt, err := IndexBars(ctx, db, BacktestIndexBenchmark, from, to)
	if err != nil {
		return nil, fmt.Errorf("read the XJT bars: %w", err)
	}
	// Reserve the long-lived slice once. Growing it while scanning millions
	// of rows briefly retains both backing arrays alongside the price history.
	countCtx, cancel := queryContext(ctx)
	var n int
	err = db.QueryRow(countCtx, `SELECT count(*) FROM shorts `+asicRowsFilter, from.String(), to.String()).Scan(&n)
	cancel()
	if err != nil {
		return nil, fmt.Errorf("count short positions: %w", err)
	}
	asic, err := asicRows(ctx, db, from, to, n)
	if err != nil {
		return nil, fmt.Errorf("read the short positions: %w", err)
	}
	ingests, err := ReportIngests(ctx, db, from, to)
	if err != nil {
		return nil, fmt.Errorf("read the report ingests: %w", err)
	}
	// The optional objects are checked first (see relationExists): a missing one
	// reads as empty, as the readers' own tolerance would have it.
	etp := map[string]bool{}
	if ok, err := relationExists(ctx, db, "ownership_funds"); err != nil {
		return nil, err
	} else if ok {
		if etp, err = ETPSet(ctx, db); err != nil {
			return nil, fmt.Errorf("read the ETP set: %w", err)
		}
	}
	names := map[string]string{}
	meta := map[string]CompanyMeta{}
	hasMeta, err := relationExists(ctx, db, `"company-metadata"`)
	if err != nil {
		return nil, err
	}
	if hasMeta {
		if names, err = CompanyNames(ctx, db); err != nil {
			return nil, fmt.Errorf("read the company names: %w", err)
		}
		if meta, err = Metadata(ctx, db); err != nil {
			return nil, fmt.Errorf("read the company metadata: %w", err)
		}
	}
	divs, err := Dividends(ctx, db, from)
	if err != nil {
		return nil, fmt.Errorf("read the dividends: %w", err)
	}
	var rates []features.RatePoint
	if ok, err := allRelationsExist(ctx, db, "economic_series", "economic_observations"); err != nil {
		return nil, err
	} else if ok {
		if rates, err = CashRate(ctx, db, to); err != nil {
			return nil, fmt.Errorf("read the cash rate: %w", err)
		}
	}
	// The fundamentals views are not read here. They hold today's figures, and a
	// strict run must not hash them into its input (every refresh would change it).
	// The strict path never simulates a fundamentals strategy: it stores the
	// derivation's outcome (see the job). Approximate runs supply their own as-of
	// figures.
	industry := make(map[string]string, len(meta))
	for code, cm := range meta {
		industry[code] = cm.Industry
	}
	m.Divs = divs
	m.Mkt = backtest.Market{
		XJO: xjo, XJT: xjt, ASIC: asic, Ingests: ingests,
		ETPs: etp, Names: names, Industry: industry, CashRate: rates,
	}
	return m, nil
}

// backtestBars sizes each series from the same snapshot, then streams groups of
// codes sequentially. The query budget applies separately to each group.
func backtestBars(ctx context.Context, db DB, from, to civil.Date) (map[string][]features.Bar, error) {
	countCtx, cancel := queryContext(ctx)
	defer cancel()
	rows, err := db.Query(countCtx, `SELECT stock_code, count(*) FROM stock_prices
		WHERE date BETWEEN $1::date AND $2::date GROUP BY stock_code ORDER BY stock_code`, from.String(), to.String())
	if err != nil {
		return nil, fmt.Errorf("count price history by code: %w", err)
	}
	defer rows.Close()
	bars := make(map[string][]features.Bar)
	var codes []string
	for rows.Next() {
		var code string
		var count int
		if err := rows.Scan(&code, &count); err != nil {
			return nil, err
		}
		bars[code] = make([]features.Bar, 0, count)
		codes = append(codes, code)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	for batch := range slices.Chunk(codes, 32) {
		if err := loadBarBatch(ctx, db, batch, from, to, bars); err != nil {
			return nil, fmt.Errorf("read price history: %w", err)
		}
	}
	return bars, nil
}

func loadBarBatch(ctx context.Context, db DB, codes []string, from, to civil.Date, bars map[string][]features.Bar) error {
	ctx, cancel := queryContext(ctx)
	defer cancel()
	// Match Bars' nullable-price and volume semantics without a nullable
	// allocation per price field on every row in the bulk stream.
	rows, err := db.Query(ctx, `SELECT stock_code, date::date,
		COALESCE(open::float8, 'NaN'::float8), COALESCE(high::float8, 'NaN'::float8),
		COALESCE(low::float8, 'NaN'::float8), COALESCE(close::float8, 'NaN'::float8),
		COALESCE(adjusted_close::float8, 'NaN'::float8), COALESCE(volume, 0)::float8 FROM stock_prices
		WHERE stock_code = ANY($1) AND date BETWEEN $2::date AND $3::date
		ORDER BY stock_code, date`, codes, from.String(), to.String())
	if err != nil {
		return err
	}
	defer rows.Close()
	var code string
	var day time.Time
	var b features.Bar
	for rows.Next() {
		if err := rows.Scan(&code, &day, &b.Open, &b.High, &b.Low, &b.Close, &b.AdjClose, &b.Volume); err != nil {
			return err
		}
		b.Date = dateOf(day)
		bars[code] = append(bars[code], b)
	}
	return rows.Err()
}
