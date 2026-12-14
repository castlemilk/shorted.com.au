package news

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Exercise the feed reader, database-built index and article upserts on one
// PostgreSQL session. Temporary tables disappear when its connection closes.
func TestAggregateFeedToPostgres(t *testing.T) {
	dsn := os.Getenv("NEWS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set NEWS_TEST_DATABASE_URL to run the RSS to PostgreSQL test")
	}
	ctx := t.Context()
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 1
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, err = db.Exec(ctx, `CREATE TEMP TABLE "company-metadata" (stock_code text, company_name text);
        INSERT INTO "company-metadata" VALUES ('LOT', 'Lotus Resources'), ('LYC', 'Lynas Rare Earths');
        CREATE TEMP TABLE news_articles (
            url text PRIMARY KEY, stock_code text, source text, headline text, published_at timestamptz,
            sentiment text, relevance_score real, is_price_sensitive boolean, summary text, image_url text, image_pulled_at timestamptz)`)
	if err != nil {
		t.Fatal(err)
	}
	m, err := NewStockMatcher(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	feed := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/rss+xml")
		_, _ = fmt.Fprint(w, `<rss><channel>
        <item><title>Lynas Rare Earths expands</title><link>https://example.test/n/1</link></item>
        <item><title>Lotus rallies with ASX:LYC</title><link>https://example.test/n/2</link></item>
        <item><title>A lot of market chatter</title><link>https://example.test/n/3</link></item>
        </channel></rss>`)
	}))
	defer feed.Close()
	fetch, err := NewRSSFetcher(false)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := fetch.Close(); err != nil {
			t.Error(err)
		}
	})
	sources := []NewsSource{{Name: "test", SourceID: "test", URL: feed.URL}}
	for _, wantStored := range []int{3, 0} {
		stats, err := aggregateSources(ctx, fetch, m, NewNewsStore(db, false, nil), sources, 10, false, false)
		if err != nil || stats.stored != wantStored {
			t.Fatalf("aggregate: %+v, %v; want %d stored", stats, err, wantStored)
		}
	}
	var codes []string
	if err := db.QueryRow(ctx, "SELECT array_agg(stock_code ORDER BY url) FROM news_articles").Scan(&codes); err != nil {
		t.Fatal(err)
	}
	if len(codes) != 3 || codes[0] != "LYC" || codes[1] != "LYC" || codes[2] != "MARKET" {
		t.Fatalf("stored codes %v", codes)
	}
}
