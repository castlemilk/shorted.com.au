package news

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/castlemilk/shorted.com.au/services/jobs/internal/runner"
	"github.com/castlemilk/shorted.com.au/services/pkg/stealthhttp"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// googleNewsCandidate is a news_articles row whose url is a Google News
// redirect that we want to resolve to its source article URL.
type googleNewsCandidate struct {
	id  string
	url string
}

// ResolveGoogleNewsOpts controls the resolve run.
type ResolveGoogleNewsOpts struct {
	Limit       int
	Concurrency int
	DryRun      bool
	UpdateURL   bool // If true, replace url with resolved URL too (not just image)
}

// ResolveGoogleNews finds news_articles rows with googlenews URLs that
// lack an image_url, follows the redirect to the publisher's article,
// scrapes og:image, and updates the row. By default also rewrites the
// url to the resolved publisher URL so future visits hit the source
// directly rather than Google's redirector.
func ResolveGoogleNews(ctx context.Context, db *pgxpool.Pool, opts ResolveGoogleNewsOpts) error {
	if opts.Concurrency <= 0 {
		opts.Concurrency = 4
	}
	opts.Concurrency = runner.Workers(ctx, opts.Concurrency)
	if opts.Limit <= 0 {
		opts.Limit = 500
	}

	// Pull candidates: googlenews-source rows still missing image_url.
	rows, err := db.Query(ctx, `
		SELECT id::text, url
		FROM news_articles
		WHERE source = 'googlenews'
		  AND image_url IS NULL
		  AND url LIKE 'https://news.google.com/%'
		ORDER BY published_at DESC
		LIMIT $1
	`, opts.Limit)
	if err != nil {
		return fmt.Errorf("query candidates: %w", err)
	}
	defer rows.Close()

	var candidates []googleNewsCandidate
	for rows.Next() {
		var c googleNewsCandidate
		if err := rows.Scan(&c.id, &c.url); err != nil {
			return fmt.Errorf("scan candidate: %w", err)
		}
		candidates = append(candidates, c)
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate candidates: %w", err)
	}

	log.Printf("ResolveGoogleNews: %d candidates, concurrency=%d, dry_run=%v, update_url=%v",
		len(candidates), opts.Concurrency, opts.DryRun, opts.UpdateURL)
	if len(candidates) == 0 {
		return nil
	}

	// Stealth client with redirect-follow enabled.
	client, err := stealthhttp.New(
		stealthhttp.WithTimeout(20*time.Second),
		stealthhttp.WithMaxRedirects(8),
	)
	if err != nil {
		return fmt.Errorf("init stealth client: %w", err)
	}
	defer func() { _ = client.Close() }()

	var (
		mu           sync.Mutex
		processed    int
		resolved     int
		withImage    int
		urlUpdated   int
		duplicateURL int
		failed       int
	)

	work := make(chan googleNewsCandidate, opts.Concurrency*2)
	var wg sync.WaitGroup
	for i := 0; i < opts.Concurrency; i++ {
		wg.Add(1)
		go func(workerID int) {
			defer wg.Done()
			for c := range work {
				fetchCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
				body, finalURL, fetchErr := client.FetchBytes(fetchCtx, c.url, "text/html, */*")
				cancel()

				mu.Lock()
				processed++
				p := processed
				mu.Unlock()

				if fetchErr != nil {
					mu.Lock()
					failed++
					mu.Unlock()
					if p%50 == 0 {
						log.Printf("  [%d/%d] worker %d: fetch %s: %v",
							p, len(candidates), workerID, c.url, fetchErr)
					}
					continue
				}

				// finalURL is the URL after redirects. Reject Google News and
				// Google consent/interstitial redirects so we never overwrite a
				// row's URL with consent.google.com or accounts.google.com.
				resolvedURL := strings.TrimSpace(finalURL)
				if isBlockedGoogleRedirectURL(resolvedURL) {
					// Try to parse the resolved URL from a meta refresh on
					// the body before giving up.
					if alt := metaRefreshURL(body); alt != "" {
						resolvedURL = alt
					}
				}

				if isBlockedGoogleRedirectURL(resolvedURL) {
					mu.Lock()
					failed++
					mu.Unlock()
					continue
				}

				mu.Lock()
				resolved++
				mu.Unlock()

				img := extractOGImage(body)
				if img == "" && resolvedURL != c.url {
					// If the first body was an interstitial, re-fetch the
					// resolved URL directly to find the og:image.
					fetchCtx2, cancel2 := context.WithTimeout(ctx, 20*time.Second)
					body2, _, err2 := client.FetchBytes(fetchCtx2, resolvedURL, "text/html, */*")
					cancel2()
					if err2 == nil {
						img = extractOGImage(body2)
					}
				}

				// Even when no og:image was found, still persist the canonical
				// publisher URL when UpdateURL is enabled so opaque
				// news.google.com redirect links are replaced by direct sources.
				if img == "" && (!opts.UpdateURL || resolvedURL == c.url) {
					continue
				}

				if opts.DryRun {
					log.Printf("  [%d/%d] %s -> %s (img=%s)", p, len(candidates), c.url, resolvedURL, img)
					if img != "" {
						mu.Lock()
						withImage++
						mu.Unlock()
					}
					continue
				}

				updateCtx, updateCancel := context.WithTimeout(ctx, 5*time.Second)
				var qErr error
				switch {
				case img != "" && opts.UpdateURL:
					_, qErr = db.Exec(updateCtx,
						`UPDATE news_articles
						 SET image_url = $1, image_pulled_at = NOW(), url = $2
						 WHERE id = $3 AND image_url IS NULL`,
						img, resolvedURL, c.id,
					)
				case img != "":
					_, qErr = db.Exec(updateCtx,
						`UPDATE news_articles
						 SET image_url = $1, image_pulled_at = NOW()
						 WHERE id = $2 AND image_url IS NULL`,
						img, c.id,
					)
				default:
					_, qErr = db.Exec(updateCtx,
						`UPDATE news_articles
						 SET url = $1
						 WHERE id = $2 AND url LIKE '%news.google.com%'`,
						resolvedURL, c.id,
					)
				}
				updateCancel()
				if qErr != nil {
					var pgErr *pgconn.PgError
					if errors.As(qErr, &pgErr) && pgErr.Code == "23505" {
						// Direct RSS already ingested this canonical publisher URL.
						mu.Lock()
						duplicateURL++
						mu.Unlock()
						continue
					}
					log.Printf("  [%d/%d] update failed for %s: %v", p, len(candidates), c.id, qErr)
					continue
				}

				mu.Lock()
				if img != "" {
					withImage++
				}
				if opts.UpdateURL && resolvedURL != c.url {
					urlUpdated++
				}
				mu.Unlock()
				if p%50 == 0 {
					log.Printf("  [%d/%d] resolved=%d urlUpdated=%d withImage=%d duplicateURL=%d", p, len(candidates), resolved, urlUpdated, withImage, duplicateURL)
				}
			}
		}(i)
	}

	for _, c := range candidates {
		work <- c
	}
	close(work)
	wg.Wait()

	log.Printf("ResolveGoogleNews done: processed=%d resolved=%d urlUpdated=%d withImage=%d duplicateURL=%d failed=%d",
		processed, resolved, urlUpdated, withImage, duplicateURL, failed)
	return nil
}

// isBlockedGoogleRedirectURL reports whether rawURL is blank, non-HTTP(S),
// still on a Google/consent interstitial domain, or a bare homepage URL.
func isBlockedGoogleRedirectURL(rawURL string) bool {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return true
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return true
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return true
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "" {
		return true
	}
	if host == "google.com" ||
		strings.HasSuffix(host, ".google.com") ||
		strings.Contains(host, ".google.com.") ||
		host == "gstatic.com" ||
		strings.HasSuffix(host, ".gstatic.com") ||
		host == "googleusercontent.com" ||
		strings.HasSuffix(host, ".googleusercontent.com") ||
		strings.HasPrefix(host, "consent.") {
		return true
	}
	// Reject bare root homepage redirects (e.g. https://example.com/).
	if parsed.Path == "" || parsed.Path == "/" {
		return true
	}
	return false
}

// metaRefreshURL extracts the destination URL from an HTML meta refresh
// tag, used by some interstitial pages.
func metaRefreshURL(body []byte) string {
	const headLimit = 32 * 1024
	if len(body) > headLimit {
		body = body[:headLimit]
	}
	lower := strings.ToLower(string(body))
	idx := strings.Index(lower, "http-equiv=\"refresh\"")
	if idx < 0 {
		return ""
	}
	rest := string(body[idx:])
	urlIdx := strings.Index(strings.ToLower(rest), "url=")
	if urlIdx < 0 {
		return ""
	}
	tail := rest[urlIdx+4:]
	end := strings.IndexAny(tail, "\"'>")
	if end < 0 {
		return ""
	}
	u := strings.TrimSpace(tail[:end])
	if _, err := url.Parse(u); err != nil {
		return ""
	}
	return u
}
