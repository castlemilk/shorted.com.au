package extract

import (
	"encoding/json"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

var dollarAmountPattern = regexp.MustCompile(`\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(m|million|k|thousand)?`)

var (
	poaMarkers = []string{
		"contact agent", "poa", "price on application", "by negotiation",
		"expressions of interest", "eoi", "under offer", "on request",
		"just listed", "new listing", "price guide available", "forthcoming",
	}
	offersOverMarkers = []string{"offers over", "offers above", "offers from", "starting", "from $", "guide over"}
	underMarkers      = []string{"under $", "below $", "up to $"}
	rangeSeparators   = []string{" - ", "-", "–", "—", " to "}
)

type priceEvidence struct {
	display     string
	priceObject map[string]any
}

func harvestPrice(root map[string]any, snapshotID string, observedAt int64) *proto.AskingPriceObservation {
	scopes := metadataScopes(root)
	evidence := findPriceEvidence(scopes)
	currency := ""
	var rangeDisplay string
	if evidence.priceObject != nil {
		singleScope := []metadataScope{{object: evidence.priceObject}}
		currency = firstMetadataString(singleScope, "currency", "pricecurrency")
		rangeDisplay = firstMetadataString(singleScope, "range", "displayrange")
	}
	if currency == "" {
		currency = firstMetadataString(scopes, "pricecurrency", "currency")
	}
	currency = strings.ToUpper(currency)
	if currency == "" && strings.Contains(evidence.display, "$") {
		currency = "AUD"
	}
	kind, low, high, single := classifyAUPrice(evidence.display)
	if kind == proto.AskingPriceKind_ASKING_PRICE_KIND_RANGE && rangeDisplay == "" {
		rangeDisplay = evidence.display
	}
	return &proto.AskingPriceObservation{
		SnapshotId:          snapshotID,
		ObservedAtUnixMs:    observedAt,
		SourceVintageUnixMs: priceSourceVintage(scopes, evidence.priceObject),
		Display:             evidence.display,
		Range:               rangeDisplay,
		Kind:                kind,
		Currency:            currency,
		Low:                 low,
		High:                high,
		Single:              single,
	}
}

func findPriceEvidence(scopes []metadataScope) priceEvidence {
	for _, alias := range []string{"pricedisplay", "displayprice", "priceguide", "pricetext", "pricelabel", "askingprice", "price"} {
		for _, scope := range scopes {
			value, present := scope.object[alias]
			if !present {
				continue
			}
			if evidence, ok := priceEvidenceFromValue(value); ok {
				return evidence
			}
		}
	}
	return priceEvidence{}
}

func priceEvidenceFromValue(value any) (priceEvidence, bool) {
	if text, ok := value.(string); ok {
		return priceEvidence{display: cleanMetadataString(text)}, true
	}
	if object, ok := value.(map[string]any); ok {
		lowered, collision := lowerKeys(object)
		if collision {
			return priceEvidence{}, false
		}
		singleScope := []metadataScope{{object: lowered}}
		for _, key := range []string{"display", "displayvalue", "text", "label", "pricedisplay"} {
			if _, present := lowered[key]; present {
				return priceEvidence{display: firstMetadataString(singleScope, key), priceObject: lowered}, true
			}
		}
	}
	if number, ok := finiteNumber(value); ok && number >= 0 && math.Trunc(number) == number {
		return priceEvidence{display: "$" + strconv.FormatFloat(number, 'f', 0, 64)}, true
	}
	return priceEvidence{}, false
}

// classifyAUPrice is archive-local by design: the collector is package main and
// must not be imported. Optional numeric fields distinguish fixed, lower-bound,
// upper-bound and true-range observations without inventing zero prices.
func classifyAUPrice(display string) (proto.AskingPriceKind, *uint64, *uint64, *uint64) {
	lower := strings.ToLower(strings.TrimSpace(display))
	if lower == "" {
		return proto.AskingPriceKind_ASKING_PRICE_KIND_UNKNOWN, nil, nil, nil
	}
	amounts := allDollarAmounts(lower)
	if len(amounts) == 0 {
		switch {
		case strings.Contains(lower, "auction"):
			return proto.AskingPriceKind_ASKING_PRICE_KIND_AUCTION, nil, nil, nil
		case containsPriceMarker(lower, poaMarkers):
			return proto.AskingPriceKind_ASKING_PRICE_KIND_POA, nil, nil, nil
		default:
			return proto.AskingPriceKind_ASKING_PRICE_KIND_UNKNOWN, nil, nil, nil
		}
	}
	if len(amounts) >= 2 && containsPriceMarker(lower, rangeSeparators) {
		low, high := amounts[0], amounts[0]
		for _, amount := range amounts[1:] {
			if amount < low {
				low = amount
			}
			if amount > high {
				high = amount
			}
		}
		return proto.AskingPriceKind_ASKING_PRICE_KIND_RANGE, &low, &high, nil
	}
	amount := amounts[0]
	switch {
	case containsPriceMarker(lower, offersOverMarkers):
		return proto.AskingPriceKind_ASKING_PRICE_KIND_OFFERS_OVER, &amount, nil, nil
	case containsPriceMarker(lower, underMarkers):
		return proto.AskingPriceKind_ASKING_PRICE_KIND_UNDER, nil, &amount, nil
	default:
		return proto.AskingPriceKind_ASKING_PRICE_KIND_FIXED, nil, nil, &amount
	}
}

func allDollarAmounts(display string) []uint64 {
	matches := dollarAmountPattern.FindAllStringSubmatch(display, -1)
	amounts := make([]uint64, 0, len(matches))
	for _, match := range matches {
		number, err := strconv.ParseFloat(strings.ReplaceAll(match[1], ",", ""), 64)
		if err != nil {
			continue
		}
		switch match[2] {
		case "m", "million":
			number *= 1000000
		case "k", "thousand":
			number *= 1000
		}
		number = math.Round(number)
		if number <= 0 || math.IsNaN(number) || math.IsInf(number, 0) || number >= math.Exp2(64) {
			continue
		}
		amounts = append(amounts, uint64(number))
	}
	return amounts
}

func containsPriceMarker(display string, markers []string) bool {
	for _, marker := range markers {
		if strings.Contains(display, marker) {
			return true
		}
	}
	return false
}

func priceSourceVintage(scopes []metadataScope, priceObject map[string]any) *int64 {
	if priceObject != nil {
		for _, key := range []string{"sourcevintage", "updatedat", "updateddate", "priceupdatedat", "pricedate", "date", "lastupdated", "timestamp"} {
			if value, present := priceObject[key]; present {
				if vintage, ok := parseSourceVintage(value); ok {
					return &vintage
				}
			}
		}
	}
	for _, key := range []string{"priceupdatedat", "priceupdateddate", "listeddate", "datelisted", "firstlisteddate", "publisheddate"} {
		for _, scope := range scopes {
			if value, present := scope.object[key]; present {
				if vintage, ok := parseSourceVintage(value); ok {
					return &vintage
				}
			}
		}
	}
	return nil
}

func parseSourceVintage(value any) (int64, bool) {
	if text, ok := value.(string); ok {
		text = strings.TrimSpace(text)
		for _, layout := range []string{time.RFC3339Nano, "2006-01-02", "2006-01-02 15:04:05", "2006-01-02T15:04:05"} {
			parsed, err := time.Parse(layout, text)
			if err == nil {
				return parsed.UnixMilli(), true
			}
		}
		if integer, err := strconv.ParseInt(text, 10, 64); err == nil {
			return unixIntegerMilliseconds(integer), true
		}
		return 0, false
	}
	if number, ok := value.(json.Number); ok {
		integer, err := strconv.ParseInt(number.String(), 10, 64)
		if err == nil {
			return unixIntegerMilliseconds(integer), true
		}
	}
	return 0, false
}

func unixIntegerMilliseconds(value int64) int64 {
	if value > -100000000000 && value < 100000000000 {
		return value * 1000
	}
	return value
}
