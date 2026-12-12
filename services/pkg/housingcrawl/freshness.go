package housingcrawl

import (
	"context"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const defaultDeltaTTL = 24 * time.Hour

// FreshnessQuerier is the narrow read-only pgx surface used by the catalog
// freshness query. Both *pgxpool.Pool and pgx.Tx implement it.
type FreshnessQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

// FreshnessRow pairs a catalog Target with its listing-derived freshness and
// churn signals. LastCrawled is nil when no persisted property_listings row
// matches the target; queued, failed or accepted work does not change that.
type FreshnessRow struct {
	Target      Target
	LastCrawled *time.Time
	Active      int
	Churn7d     int
}

// FreshnessConfig controls catalog classification. TTL is the stale/due
// boundary; AlarmAfter applies only to the oldest observed target.
type FreshnessConfig struct {
	TTL        time.Duration
	AlarmAfter time.Duration
}

// StateFreshness is the catalog coverage for one state. Its counts include
// states whose targets are all never observed.
type StateFreshness struct {
	Catalog       int
	Observed      int
	NeverObserved int
	Fresh         int
	Stale         int
}

// FreshnessReport is the pure classification of catalog freshness at an
// instant. Observed counts targets with at least one matching persisted
// listing, Fresh+Stale equals Observed, and ByState sums to the catalog totals.
type FreshnessReport struct {
	Catalog       int
	Observed      int
	NeverObserved int
	Fresh         int
	Stale         int
	FreshestAge   time.Duration
	MedianAge     time.Duration
	OldestAge     time.Duration
	OldestSuburb  Target
	Alarm         bool
	ByState       map[string]StateFreshness
}

// DeltaTTL parses CRAWL_DELTA_TTL_HOURS. Empty and invalid values retain the
// existing 24h default; integer hour overrides retain the collector's behavior.
func DeltaTTL(raw string) time.Duration {
	if raw == "" {
		return defaultDeltaTTL
	}
	hours, err := strconv.Atoi(raw)
	if err != nil {
		return defaultDeltaTTL
	}
	return time.Duration(hours) * time.Hour
}

// QueryCatalogFreshness reads listing-derived freshness and optional churn for
// the supplied catalog targets. It preserves the two aggregate SELECTs used by
// the collector and performs no writes. A zero churnDays omits the price-event
// query entirely, so that table need not exist for coverage-only reads.
func QueryCatalogFreshness(ctx context.Context, db FreshnessQuerier, targets []Target, churnDays int) ([]FreshnessRow, error) {
	type agg struct {
		last   *time.Time
		active int
	}
	byKey := map[string]agg{}

	frows, err := db.Query(ctx, `
		SELECT lower(suburb) AS s, upper(state_code) AS st, trim(postcode) AS pc,
		       max(last_seen_at) AS last_crawled,
		       count(*) FILTER (WHERE is_active) AS active
		FROM property_listings
		WHERE suburb IS NOT NULL AND state_code IS NOT NULL AND postcode IS NOT NULL
		GROUP BY 1, 2, 3`)
	if err != nil {
		return nil, err
	}
	for frows.Next() {
		var s, st, pc string
		var last *time.Time
		var active int
		if err := frows.Scan(&s, &st, &pc, &last, &active); err != nil {
			frows.Close()
			return nil, err
		}
		byKey[freshnessKey(s, st, pc)] = agg{last: last, active: active}
	}
	frows.Close()
	if err := frows.Err(); err != nil {
		return nil, err
	}

	churnByKey := map[string]int{}
	if churnDays > 0 {
		crows, err := db.Query(ctx, `
			SELECT lower(pl.suburb) AS s, upper(pl.state_code) AS st, trim(pl.postcode) AS pc,
			       count(*) AS churn
			FROM property_price_events e
			JOIN property_listings pl ON pl.id = e.listing_pk
			WHERE e.observed_at >= now() - ($1 * interval '1 day')
			  AND pl.suburb IS NOT NULL AND pl.state_code IS NOT NULL AND pl.postcode IS NOT NULL
			GROUP BY 1, 2, 3`, churnDays)
		if err != nil {
			return nil, err
		}
		for crows.Next() {
			var s, st, pc string
			var churn int
			if err := crows.Scan(&s, &st, &pc, &churn); err != nil {
				crows.Close()
				return nil, err
			}
			churnByKey[freshnessKey(s, st, pc)] = churn
		}
		crows.Close()
		if err := crows.Err(); err != nil {
			return nil, err
		}
	}

	out := make([]FreshnessRow, 0, len(targets))
	for _, target := range targets {
		key := freshnessKey(target.Display, target.State, target.Postcode)
		row := FreshnessRow{Target: target}
		if a, ok := byKey[key]; ok {
			row.LastCrawled = a.last
			row.Active = a.active
		}
		row.Churn7d = churnByKey[key]
		out = append(out, row)
	}
	return out, nil
}

// ClassifyFreshness reduces listing-derived rows to overall and per-state
// coverage. A target is stale at age >= TTL and fresh only when observed and
// below TTL. Never-observed targets are coverage gaps and deliberately do not
// fire the oldest-observed alarm. Future timestamps clamp to age zero.
func ClassifyFreshness(rows []FreshnessRow, cfg FreshnessConfig, now time.Time) FreshnessReport {
	report := FreshnessReport{
		Catalog: len(rows),
		ByState: make(map[string]StateFreshness),
	}
	ages := make([]time.Duration, 0, len(rows))
	var oldest time.Duration
	var oldestSuburb Target
	for _, row := range rows {
		state := report.ByState[row.Target.State]
		state.Catalog++
		if row.LastCrawled == nil {
			report.NeverObserved++
			state.NeverObserved++
			report.ByState[row.Target.State] = state
			continue
		}

		age := max(now.Sub(*row.LastCrawled), 0)
		report.Observed++
		state.Observed++
		if age >= cfg.TTL {
			report.Stale++
			state.Stale++
		}
		state.Fresh = state.Observed - state.Stale
		report.ByState[row.Target.State] = state

		if len(ages) == 0 || age > oldest {
			oldest = age
			oldestSuburb = row.Target
		}
		ages = append(ages, age)
	}
	report.Fresh = report.Observed - report.Stale
	if report.Observed == 0 {
		return report
	}
	slices.Sort(ages)
	report.FreshestAge = ages[0]
	report.OldestAge = ages[len(ages)-1]
	report.MedianAge = ages[len(ages)/2]
	report.OldestSuburb = oldestSuburb
	report.Alarm = report.OldestAge > cfg.AlarmAfter
	return report
}

// freshnessKey is the case/space-insensitive join between a catalog target and
// property_listings. It mirrors the SQL lower/upper/trim normalization.
func freshnessKey(suburb, state, postcode string) string {
	return strings.ToLower(strings.TrimSpace(suburb)) + "|" +
		strings.ToUpper(strings.TrimSpace(state)) + "|" +
		strings.TrimSpace(postcode)
}
