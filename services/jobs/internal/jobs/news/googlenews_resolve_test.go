package news

import "testing"

func TestIsBlockedGoogleRedirectURL(t *testing.T) {
	blocked := []string{
		"",
		"javascript:alert(1)",
		"https://news.google.com/rss/articles/CBMi...",
		"https://consent.google.com/m?continue=https://news.google.com/...",
		"https://consent.google.com.au/m?continue=https://news.google.com/...",
		"https://accounts.google.com/ServiceLogin",
		"https://www.google.com/sorry/index",
		"https://www.afr.com/",
		"https://www.abc.net.au",
	}
	for _, u := range blocked {
		if !isBlockedGoogleRedirectURL(u) {
			t.Errorf("expected %q to be blocked as interstitial/invalid redirect", u)
		}
	}

	allowed := []string{
		"https://www.afr.com/markets/equity-markets/asx-shorts-surge-20261217",
		"https://www.abc.net.au/news/2026-12-17/asx-market-update/104501234",
		"https://stockhead.com.au/resources/lithium-shorts-climb/",
	}
	for _, u := range allowed {
		if isBlockedGoogleRedirectURL(u) {
			t.Errorf("expected valid publisher article URL %q to be allowed", u)
		}
	}
}
