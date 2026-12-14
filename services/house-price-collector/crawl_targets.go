package main

import (
	"github.com/castlemilk/shorted.com.au/services/pkg/housingcrawl"
)

// CrawlTarget is retained as a compatibility alias for the collector.
type CrawlTarget = housingcrawl.Target

var crawlTargets = housingcrawl.CatalogTargets

// regionCode is the canonical house_price_regions key for a suburb.
func regionCode(t CrawlTarget) string { return t.RegionCode() }

func regionName(t CrawlTarget) string { return t.Display + ", " + t.State + " " + t.Postcode }
