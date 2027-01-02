package news

import (
	"context"
	"errors"
	"strings"
	"testing"
)

type fakeFetcher struct {
	articles []*NewsArticleRaw
	err      error
	calls    int
}

func (f *fakeFetcher) Fetch(context.Context, NewsSource, int) ([]*NewsArticleRaw, error) {
	f.calls++
	return f.articles, f.err
}

type fakeStore struct {
	err error
}

func (s fakeStore) StoreArticles(context.Context, []*NewsArticleRaw) (int, error) {
	return 0, s.err
}

func TestAggregateSourcesFailsWhenAllSourcesFail(t *testing.T) {
	fetcher := &fakeFetcher{err: errors.New("feed unavailable")}
	sources := []NewsSource{
		{Name: "Source A", URL: "https://example.com/a.xml"},
		{Name: "Source B", URL: "https://example.com/b.xml"},
	}

	_, err := aggregateSources(
		context.Background(),
		fetcher,
		newTestMatcher(),
		fakeStore{},
		sources,
		100,
		false,
		false,
	)

	if err == nil {
		t.Fatal("expected all-source fetch failure to fail the aggregation")
	}
	if !strings.Contains(err.Error(), "all 2 news sources failed") {
		t.Fatalf("unexpected error: %v", err)
	}
	if fetcher.calls != len(sources) {
		t.Fatalf("fetch calls = %d, want %d", fetcher.calls, len(sources))
	}
}

func TestAggregateSourcesFailsWhenAllStoreWritesFail(t *testing.T) {
	fetcher := &fakeFetcher{
		articles: []*NewsArticleRaw{{Headline: "BHP update", Source: "Source A"}},
	}
	sources := []NewsSource{
		{Name: "Source A", URL: "https://example.com/a.xml"},
		{Name: "Source B", URL: "https://example.com/b.xml"},
	}

	_, err := aggregateSources(
		context.Background(),
		fetcher,
		newTestMatcher(),
		fakeStore{err: errors.New("db unavailable")},
		sources,
		100,
		false,
		false,
	)

	if err == nil {
		t.Fatal("expected all-source store failure to fail the aggregation")
	}
	if !strings.Contains(err.Error(), "failed to store") {
		t.Fatalf("unexpected error: %v", err)
	}
}
