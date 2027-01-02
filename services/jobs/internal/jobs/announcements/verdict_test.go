package announcements

import (
	"errors"
	"strings"
	"testing"
)

func TestCrawlVerdictFailsWhenZeroStocksProcessedWithErrors(t *testing.T) {
	stats := &crawlStats{}
	stats.errors.Store(42)

	err := crawlVerdict(42, stats, nil)
	if err == nil {
		t.Fatal("expected error when 0 stocks processed and errors > 0")
	}
	if !strings.Contains(err.Error(), "failed for all 42 stocks") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestCrawlVerdictAllowsPartialSuccessAndEmptyUniverse(t *testing.T) {
	partial := &crawlStats{}
	partial.processed.Store(10)
	partial.errors.Store(2)
	if err := crawlVerdict(12, partial, nil); err != nil {
		t.Fatalf("partial success should not fail: %v", err)
	}

	empty := &crawlStats{}
	if err := crawlVerdict(0, empty, nil); err != nil {
		t.Fatalf("empty universe should not fail: %v", err)
	}

	want := errors.New("context canceled")
	if err := crawlVerdict(12, partial, want); !errors.Is(err, want) {
		t.Fatalf("got %v, want %v", err, want)
	}
}
