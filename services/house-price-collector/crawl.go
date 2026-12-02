package main

import (
	"context"
	"errors"
	"log"
	"math/rand"
	"os"
	"strconv"
	"time"
)

// The Tier-3 crawl is supplementary. The official ABS/RBA backbone is the
// source of truth. Publisher access denials stop requests to that source;
// nothing in this tier attempts to clear a challenge or switch fetch services.

// htmlFetcher fetches a fully-rendered page and returns its HTML, the final URL
// after any redirects, and an error. The orchestration depends only on this seam
// (not on any concrete engine), which keeps the crawl flow unit-testable.
type htmlFetcher interface {
	fetch(ctx context.Context, url string) (html []byte, finalURL string, err error)
}

// crawlFetcher is the lifecycle-owning fetcher returned by newCrawlFetcher: a
// concrete browser-backed fetcher that the run owns and must Close().
type crawlFetcher interface {
	htmlFetcher
	Close()
}

// fetcherMode names the browser-execution model selected for a run.
type fetcherMode int

const (
	// fetcherModePlaywright launches an isolated background Chromium.
	fetcherModePlaywright fetcherMode = iota
	// fetcherModeCDP denotes the retired host Chrome mode.
	fetcherModeCDP
	fetcherModeUnsupported
)

var errUnsupportedCrawlBrowser = errors.New("unsupported crawl browser configuration: remove the gateway setting or use CRAWL_FETCH_MODE=playwright for isolated headless Chromium")

// Check legacy configuration before any browser preflight, including cycle
// paths which used to launch or probe a desktop Chrome before creating a fetcher.
func selectFetcherMode(cfg crawlConfig) fetcherMode {
	if cfg.gatewayURL != "" || (cfg.fetchModeOverride != "" && cfg.fetchModeOverride != "playwright") {
		return fetcherModeUnsupported
	}
	return fetcherModePlaywright
}

func crawlFetcherMode(cfg crawlConfig) string {
	if selectFetcherMode(cfg) == fetcherModeUnsupported {
		return "unsupported-browser-config"
	}
	return "headless-playwright"
}

func newCrawlFetcher(cfg crawlConfig) (crawlFetcher, error) {
	if selectFetcherMode(cfg) == fetcherModeUnsupported {
		return nil, errUnsupportedCrawlBrowser
	}
	if cfg.cdpURL != "" || cfg.profileDir != "" || os.Getenv("HOUSING_CRAWL_CHROME_PROFILE") != "" {
		log.Print("[crawl] legacy CDP endpoint and profile settings are deprecated and ignored; using isolated headless Chromium")
	}
	return newPlaywrightFetcher(cfg)
}

type crawlConfig struct {
	maxSuburbs      int
	minDelay        time.Duration
	maxDelay        time.Duration
	dryRun          bool
	maxConsecBlocks int
	fetchTimeout    time.Duration
	profileDir      string // legacy profile setting; ignored by the background browser
	cdpURL          string // legacy endpoint retained for the deprecation notice
	// Static sharding for multi-rig distribution: each residential Mac runs a
	// disjoint modulo-slice of crawlTargets (shardIndex of shardCount). The
	// partition stays balanced as the list grows. shardCount<=1 disables it.
	shardIndex        int
	shardCount        int
	gatewayURL        string // rejected legacy route
	gatewayToken      string // used only by the legacy gateway adapter's tests
	gatewayWaitMS     int
	fetchModeOverride string // empty or playwright

}

func loadCrawlConfig() crawlConfig {
	return crawlConfig{
		maxSuburbs: envInt("CRAWL_MAX_SUBURBS", len(crawlTargets)),
		// Retain existing limits on request frequency for permitted sources.
		minDelay: time.Duration(envInt("CRAWL_MIN_DELAY_MS", 20000)) * time.Millisecond,
		maxDelay: time.Duration(envInt("CRAWL_MAX_DELAY_MS", 45000)) * time.Millisecond,
		// Default to dry-run ON for this ToS-restricted tier: it only WRITES to
		// house_prices when CRAWL_DRY_RUN is explicitly "false". An accidental
		// `-mode crawl` is then a no-op harvest, never a silent persist of
		// proprietary REA/Domain medians.
		dryRun:            os.Getenv("CRAWL_DRY_RUN") != "false",
		maxConsecBlocks:   envInt("CRAWL_MAX_CONSEC_BLOCKS", 3),
		fetchTimeout:      time.Duration(envInt("CRAWL_FETCH_TIMEOUT_S", 60)) * time.Second,
		profileDir:        os.Getenv("CRAWL_PROFILE_DIR"),
		cdpURL:            os.Getenv("CRAWL_CDP_URL"),
		shardIndex:        envInt("CRAWL_SHARD_INDEX", 0),
		shardCount:        envInt("CRAWL_SHARD_COUNT", 1),
		gatewayURL:        os.Getenv("CRAWL_GATEWAY_URL"),
		gatewayToken:      os.Getenv("CRAWL_GATEWAY_TOKEN"),
		gatewayWaitMS:     envInt("CRAWL_GATEWAY_WAIT_MS", 8000),
		fetchModeOverride: os.Getenv("CRAWL_FETCH_MODE"),
	}
}

// selectTargets applies static sharding then the maxSuburbs cap, deterministically.
// With shardCount>1 each rig takes the targets whose index ≡ shardIndex (mod
// shardCount) — disjoint across rigs and balanced as the list grows. An
// out-of-range shardIndex yields an empty set (callers already log an empty run).
func selectTargets(all []CrawlTarget, cfg crawlConfig) []CrawlTarget {
	targets := all
	if cfg.shardCount > 1 {
		shard := make([]CrawlTarget, 0, len(all)/cfg.shardCount+1)
		for i, t := range all {
			if i%cfg.shardCount == cfg.shardIndex {
				shard = append(shard, t)
			}
		}
		targets = shard
	}
	if cfg.maxSuburbs >= 0 && cfg.maxSuburbs < len(targets) {
		targets = targets[:cfg.maxSuburbs]
	}
	return targets
}

func envInt(key string, def int) int {
	v := os.Getenv(key)
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		// Don't silently swallow a typo: a SET-but-unparseable value used to fall
		// through to the default with no signal, so a misconfigured rig ran with a
		// silently-wrong knob. Warn loudly and keep the default.
		log.Printf("[config] %s=%q is not a valid integer — using default %d", key, v, def)
		return def
	}
	return n
}

func envStr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

type fetchOutcome int

const (
	outcomeOK fetchOutcome = iota
	outcomeBlocked
	outcomeError
)

type crawler struct {
	fetcher   htmlFetcher
	baselines map[string]float64 // capital GCCSA region_code -> trusted ABS median
	cfg       crawlConfig
}

// fetchPage fetches one URL via the injected htmlFetcher and classifies the
// outcome. A block (Kasada/Akamai 403/429-style) trips the circuit breaker; any
// other error is transient and simply skips this source for this run.
func (cr *crawler) fetchPage(ctx context.Context, url string) ([]byte, string, fetchOutcome) {
	html, finalURL, err := cr.fetcher.fetch(ctx, url)
	if err != nil {
		if isBlockError(err) {
			return nil, "", outcomeBlocked
		}
		return nil, "", outcomeError
	}
	if looksBlocked(html, finalURL) {
		return nil, "", outcomeBlocked
	}
	return html, finalURL, outcomeOK
}

// needsRewarm reports whether a source's circuit breaker tripped — every recent
// fetch to that source was blocked, the signature of an expired Kasada/Akamai
// clearance that a human must re-warm on the dedicated Chrome profile. It drives
// the re-warm alert (process exit code 3). A disabled breaker (maxConsec<=0) never
// signals.
func needsRewarm(maxConsecBlocks, reaBlocks, domBlocks int) bool {
	if maxConsecBlocks <= 0 {
		return false
	}
	return reaBlocks >= maxConsecBlocks || domBlocks >= maxConsecBlocks
}

func (cr *crawler) sleepJitter(ctx context.Context) {
	d := cr.cfg.minDelay
	if cr.cfg.maxDelay > cr.cfg.minDelay {
		d += time.Duration(rand.Int63n(int64(cr.cfg.maxDelay - cr.cfg.minDelay)))
	}
	select {
	case <-time.After(d):
	case <-ctx.Done():
	}
}
