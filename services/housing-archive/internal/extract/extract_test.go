package extract

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

const (
	testREAObservedAt = int64(1767225600123)
	testREAVintage    = int64(1796033472000)
)

func TestExtractREADoubleStringified(t *testing.T) {
	listing := readREAFixture(t)
	target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)

	detail, err := ParseDetail(target, observation, []byte(reaHTML(t, listing)))
	if err != nil {
		t.Fatalf("ParseDetail() error = %v", err)
	}
	snapshot := detail.Snapshot
	if snapshot == nil || snapshot.GetSource() != proto.Source_SOURCE_REA || snapshot.GetListingId() != "101001" {
		t.Fatalf("snapshot identity = %+v", snapshot)
	}
	if snapshot.GetListingPk() != 9101001 || snapshot.ListingPk == nil {
		t.Errorf("listing PK = %v, want explicit 9101001", snapshot.ListingPk)
	}
	if snapshot.GetParserVersion() == "" || snapshot.GetDetailObservationId() != "observation-rea" {
		t.Errorf("parser/observation = %q / %q", snapshot.GetParserVersion(), snapshot.GetDetailObservationId())
	}
	if snapshot.GetObservedAtUnixMs() != testREAObservedAt || snapshot.GetRawBodyArtifactSha256() != "decoded-body-sha" {
		t.Errorf("observation time/raw hash = %d / %q", snapshot.GetObservedAtUnixMs(), snapshot.GetRawBodyArtifactSha256())
	}
	if snapshot.GetMetadataArtifactSha256() != "" {
		t.Errorf("metadata artifact hash must be linked by the runner, got %q", snapshot.GetMetadataArtifactSha256())
	}
	if detail.Discovery != proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN || snapshot.GetMediaDiscovery() != detail.Discovery {
		t.Errorf("media discovery = %v / %v, fail-closed uncertainty required before media parsing", detail.Discovery, snapshot.GetMediaDiscovery())
	}
	if len(detail.Media) != 0 {
		t.Errorf("Task 9 must not discover media, got %d links", len(detail.Media))
	}

	metadata := snapshot.GetRecognizedMetadata()
	if metadata == nil || metadata.GetDisplayAddress() != "0 Synthetic Street, Nowhere VIC 0000" ||
		metadata.GetSuburb() != "Nowhere" || metadata.GetState() != "VIC" || metadata.GetPostcode() != "0000" ||
		metadata.GetPropertyType() != "House" {
		t.Fatalf("recognized metadata = %+v", metadata)
	}
	assertUint32(t, "bedrooms", metadata.Bedrooms, 3)
	assertUint32(t, "bathrooms", metadata.Bathrooms, 2)
	assertUint32(t, "car spaces", metadata.CarSpaces, 1)
	assertFloat64(t, "zero land", metadata.LandSizeSqm, 0)
	assertFloat64(t, "building", metadata.BuildingSizeSqm, 180)
	assertFloat64(t, "latitude", metadata.Latitude, -33.125)
	assertFloat64(t, "longitude", metadata.Longitude, 151.25)

	if detail.Price == nil || detail.Price.GetKind() != proto.AskingPriceKind_ASKING_PRICE_KIND_FIXED {
		t.Fatalf("price = %+v, want fixed", detail.Price)
	}
	assertUint64(t, "fixed single", detail.Price.Single, 1250000)
	if detail.Price.Low != nil || detail.Price.High != nil || detail.Price.GetCurrency() != "AUD" {
		t.Errorf("fixed numeric/currency presence = %+v", detail.Price)
	}
	if detail.Price.GetObservedAtUnixMs() != testREAObservedAt || detail.Price.SourceVintageUnixMs == nil ||
		detail.Price.GetSourceVintageUnixMs() != testREAVintage {
		t.Errorf("price timestamps = observed %d, vintage %v", detail.Price.GetObservedAtUnixMs(), detail.Price.SourceVintageUnixMs)
	}
	if detail.Price.GetSnapshotId() != snapshot.GetSnapshotId() {
		t.Errorf("price snapshot ID = %q, want %q", detail.Price.GetSnapshotId(), snapshot.GetSnapshotId())
	}

	var artifact map[string]json.RawMessage
	if err := json.Unmarshal(detail.MetadataJSON, &artifact); err != nil {
		t.Fatalf("metadata artifact is not JSON: %v", err)
	}
	if raw, present := artifact["land_size_sqm"]; !present || !bytes.Equal(raw, []byte("0")) {
		t.Errorf("metadata artifact must retain explicit zero land: %s", detail.MetadataJSON)
	}
	for _, key := range []string{"description", "price", "relatedListings", "propertyRelation", "source", "id"} {
		if _, present := artifact[key]; present {
			t.Errorf("metadata artifact contains unrecognized key %q: %s", key, detail.MetadataJSON)
		}
	}

	if len(detail.Relations) != 1 {
		t.Fatalf("relations = %+v, want one explicit exact relation", detail.Relations)
	}
	relation := detail.Relations[0]
	if relation.GetAddressKey() != "synthetic-address-rea" || relation.GetProfileUrl() != "https://profiles.invalid/rea/exact" ||
		!relation.GetExact() || relation.GetBuilding() || relation.GetAmbiguous() || relation.GetSnapshotId() != snapshot.GetSnapshotId() {
		t.Errorf("relation = %+v", relation)
	}
}

func TestExtractDomainNextData(t *testing.T) {
	target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
	detail, err := ParseDetail(target, observation, []byte(domainHTML(t, readDomainFixture(t))))
	if err != nil {
		t.Fatalf("ParseDetail() error = %v", err)
	}
	metadata := detail.Snapshot.GetRecognizedMetadata()
	if metadata.GetPropertyType() != "Unit" || metadata.GetDisplayAddress() != "0/0 Synthetic Parade, Nowhere VIC 0000" {
		t.Errorf("Domain metadata = %+v", metadata)
	}
	assertUint32(t, "zero car spaces", metadata.CarSpaces, 0)
	if metadata.LandSizeSqm != nil {
		t.Errorf("absent land = %v, want nil", metadata.LandSizeSqm)
	}
	assertFloat64(t, "building", metadata.BuildingSizeSqm, 95)
	if detail.Price.GetKind() != proto.AskingPriceKind_ASKING_PRICE_KIND_RANGE {
		t.Fatalf("Domain price = %+v", detail.Price)
	}
	assertUint64(t, "range low", detail.Price.Low, 850000)
	assertUint64(t, "range high", detail.Price.High, 950000)
	if detail.Price.Single != nil || detail.Price.GetRange() != "Guide $850k - $950k" {
		t.Errorf("range numeric/display presence = %+v", detail.Price)
	}
	wantVintage := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC).UnixMilli()
	if detail.Price.SourceVintageUnixMs == nil || detail.Price.GetSourceVintageUnixMs() != wantVintage {
		t.Errorf("listed-date source vintage = %v, want %d", detail.Price.SourceVintageUnixMs, wantVintage)
	}
	if len(detail.Relations) != 1 || !detail.Relations[0].GetBuilding() || !detail.Relations[0].GetAmbiguous() || detail.Relations[0].GetExact() {
		t.Errorf("building/ambiguity qualifiers not preserved: %+v", detail.Relations)
	}
}

func TestIdentityRequiresSeedFinalAndEmbeddedAgreement(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(target *proto.ArchiveTarget, observation *proto.FetchObservation, listing map[string]any)
	}{
		{name: "wrong embedded source", mutate: func(_ *proto.ArchiveTarget, _ *proto.FetchObservation, listing map[string]any) {
			listing["source"] = "domain"
		}},
		{name: "redirect to another listing", mutate: func(_ *proto.ArchiveTarget, observation *proto.FetchObservation, _ map[string]any) {
			observation.FinalUrl = "https://www.realestate.com.au/property-house-vic-synthetic-101002"
		}},
		{name: "redirect to another source", mutate: func(_ *proto.ArchiveTarget, observation *proto.FetchObservation, _ map[string]any) {
			observation.FinalUrl = "https://www.domain.com.au/synthetic-listing-101001"
		}},
		{name: "seed canonical identifies another listing", mutate: func(target *proto.ArchiveTarget, _ *proto.FetchObservation, _ map[string]any) {
			target.CanonicalUrl = "https://www.realestate.com.au/property-house-vic-synthetic-101002"
		}},
		{name: "capture request does not match seed", mutate: func(_ *proto.ArchiveTarget, observation *proto.FetchObservation, _ map[string]any) {
			observation.RequestedUrl = "https://www.realestate.com.au/property-house-vic-synthetic-101002"
		}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
			listing := readREAFixture(t)
			test.mutate(target, observation, listing)
			_, err := ParseDetail(target, observation, []byte(reaHTML(t, listing)))
			if !errors.Is(err, ErrIdentityMismatch) {
				t.Fatalf("error = %v, want ErrIdentityMismatch", err)
			}
		})
	}
}

func TestIdentityRelatedOnlyAndRicherRelatedNeverWin(t *testing.T) {
	t.Run("related only", func(t *testing.T) {
		related := readREAFixture(t)["relatedListings"].([]any)[0].(map[string]any)
		target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
		_, err := ParseDetail(target, observation, []byte(reaHTML(t, related)))
		if !errors.Is(err, ErrIdentityMismatch) {
			t.Fatalf("error = %v, want ErrIdentityMismatch", err)
		}
	})
	t.Run("richer related ignored", func(t *testing.T) {
		target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
		detail, err := ParseDetail(target, observation, []byte(reaHTML(t, readREAFixture(t))))
		if err != nil {
			t.Fatal(err)
		}
		if detail.Snapshot.GetListingId() != "101001" || detail.Snapshot.GetRecognizedMetadata().GetBedrooms() != 3 || detail.Price.GetSingle() != 1250000 {
			t.Fatalf("related object displaced exact object: %+v / %+v", detail.Snapshot, detail.Price)
		}
	})
}

func TestIdentityAmbiguous(t *testing.T) {
	t.Run("multiple equal candidates", func(t *testing.T) {
		listing := readREAFixture(t)
		target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
		body := "<html><body>" + reaScript(t, listing) + reaScript(t, listing) + "</body></html>"
		_, err := ParseDetail(target, observation, []byte(body))
		if !errors.Is(err, ErrIdentityAmbiguous) {
			t.Fatalf("error = %v, want ErrIdentityAmbiguous", err)
		}
	})
	t.Run("conflicting embedded listing IDs", func(t *testing.T) {
		listing := readREAFixture(t)
		listing["listingId"] = "101002"
		target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
		_, err := ParseDetail(target, observation, []byte(reaHTML(t, listing)))
		if !errors.Is(err, ErrIdentityAmbiguous) {
			t.Fatalf("error = %v, want ErrIdentityAmbiguous", err)
		}
	})
}

func TestIdentitySourceAliasesMustAgree(t *testing.T) {
	for _, test := range []struct {
		name   string
		nested bool
	}{
		{name: "direct object"},
		{name: "nested object", nested: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			listing := readREAFixture(t)
			listing["source"] = "rea"
			listing["portal"] = "domain"
			if test.nested {
				listing = map[string]any{"wrapper": listing}
			}
			target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
			_, err := ParseDetail(target, observation, []byte(reaHTML(t, listing)))
			if !errors.Is(err, ErrIdentityMismatch) && !errors.Is(err, ErrIdentityAmbiguous) {
				t.Fatalf("error = %v, want closed identity mismatch/ambiguity", err)
			}
		})
	}

	t.Run("equivalent aliases remain valid", func(t *testing.T) {
		listing := readREAFixture(t)
		listing["source"] = "rea"
		listing["portal"] = "realestate.com.au"
		listing["provider"] = "www.realestate.com.au"
		listing["site"] = "REA"
		target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
		if _, err := ParseDetail(target, observation, []byte(reaHTML(t, listing))); err != nil {
			t.Fatalf("equivalent source aliases must agree: %v", err)
		}
	})
}

func TestExtractMetadataAbsentVersusZero(t *testing.T) {
	t.Run("bedrooms", func(t *testing.T) {
		listing := domainListing(t)
		delete(listing, "bedrooms")
		detail := mustParseDomain(t, listing)
		if detail.Snapshot.GetRecognizedMetadata().Bedrooms != nil {
			t.Fatal("absent bedrooms became zero")
		}
		listing["bedrooms"] = 0
		detail = mustParseDomain(t, listing)
		assertUint32(t, "zero bedrooms", detail.Snapshot.GetRecognizedMetadata().Bedrooms, 0)
	})
	t.Run("land", func(t *testing.T) {
		listing := domainListing(t)
		detail := mustParseDomain(t, listing)
		if detail.Snapshot.GetRecognizedMetadata().LandSizeSqm != nil {
			t.Fatal("absent land became zero")
		}
		listing["propertySizes"].(map[string]any)["land"] = map[string]any{"value": 0}
		detail = mustParseDomain(t, listing)
		assertFloat64(t, "zero land", detail.Snapshot.GetRecognizedMetadata().LandSizeSqm, 0)
	})
	t.Run("building", func(t *testing.T) {
		listing := domainListing(t)
		delete(listing["propertySizes"].(map[string]any), "building")
		detail := mustParseDomain(t, listing)
		if detail.Snapshot.GetRecognizedMetadata().BuildingSizeSqm != nil {
			t.Fatal("absent building became zero")
		}
		listing["propertySizes"].(map[string]any)["building"] = map[string]any{"displayValue": "0m²"}
		detail = mustParseDomain(t, listing)
		assertFloat64(t, "zero building", detail.Snapshot.GetRecognizedMetadata().BuildingSizeSqm, 0)
	})
	t.Run("geo", func(t *testing.T) {
		listing := domainListing(t)
		delete(listing["geoLocation"].(map[string]any), "latitude")
		detail := mustParseDomain(t, listing)
		metadata := detail.Snapshot.GetRecognizedMetadata()
		if metadata.Latitude != nil || metadata.Longitude == nil {
			t.Fatalf("absent latitude/present longitude = %v / %v", metadata.Latitude, metadata.Longitude)
		}
		listing["geoLocation"].(map[string]any)["latitude"] = 0
		detail = mustParseDomain(t, listing)
		assertFloat64(t, "zero latitude", detail.Snapshot.GetRecognizedMetadata().Latitude, 0)
	})
}

func TestExtractRejectsEmptyRecognizedMetadata(t *testing.T) {
	listing := map[string]any{
		"source":    "domain",
		"listingId": "202002",
		"price":     map[string]any{"display": "Auction"},
	}
	_, err := parseDomain(listing)
	if !errors.Is(err, ErrMetadataEmpty) {
		t.Fatalf("error = %v, want ErrMetadataEmpty", err)
	}
}

func TestExtractObservationTimestampFallbackAndAbsentVintage(t *testing.T) {
	listing := domainListing(t)
	delete(listing, "listedDate")
	target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
	observation.FinishedAtUnixMs = 0
	detail, err := ParseDetail(target, observation, []byte(domainHTMLForListing(t, listing)))
	if err != nil {
		t.Fatal(err)
	}
	if detail.Snapshot.GetObservedAtUnixMs() != observation.GetStartedAtUnixMs() || detail.Price.GetObservedAtUnixMs() != observation.GetStartedAtUnixMs() {
		t.Errorf("observation timestamps = %d / %d, want start %d", detail.Snapshot.GetObservedAtUnixMs(), detail.Price.GetObservedAtUnixMs(), observation.GetStartedAtUnixMs())
	}
	if detail.Price.SourceVintageUnixMs != nil {
		t.Errorf("absent source vintage = %v", detail.Price.SourceVintageUnixMs)
	}
}

func TestPriceAUClassifications(t *testing.T) {
	tests := []struct {
		name    string
		display string
		kind    proto.AskingPriceKind
		low     *uint64
		high    *uint64
		single  *uint64
	}{
		{name: "fixed", display: "$1.2m", kind: proto.AskingPriceKind_ASKING_PRICE_KIND_FIXED, single: uint64Pointer(1200000)},
		{name: "range", display: "$1.2m – $1.4m", kind: proto.AskingPriceKind_ASKING_PRICE_KIND_RANGE, low: uint64Pointer(1200000), high: uint64Pointer(1400000)},
		// The collector's minMaxFloat canonicalizes every range, independent of
		// source order; the archive-local implementation must do the same.
		{name: "descending range", display: "$1.4m-$1.2m", kind: proto.AskingPriceKind_ASKING_PRICE_KIND_RANGE, low: uint64Pointer(1200000), high: uint64Pointer(1400000)},
		{name: "offers over", display: "Offers over $985k", kind: proto.AskingPriceKind_ASKING_PRICE_KIND_OFFERS_OVER, low: uint64Pointer(985000)},
		{name: "under", display: "Under $1.1m", kind: proto.AskingPriceKind_ASKING_PRICE_KIND_UNDER, high: uint64Pointer(1100000)},
		{name: "auction", display: "Auction on Saturday", kind: proto.AskingPriceKind_ASKING_PRICE_KIND_AUCTION},
		{name: "POA", display: "Contact Agent", kind: proto.AskingPriceKind_ASKING_PRICE_KIND_POA},
		{name: "unknown", display: "Ask us", kind: proto.AskingPriceKind_ASKING_PRICE_KIND_UNKNOWN},
		{name: "empty unknown", display: "", kind: proto.AskingPriceKind_ASKING_PRICE_KIND_UNKNOWN},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			listing := domainListing(t)
			listing["price"].(map[string]any)["display"] = test.display
			detail := mustParseDomain(t, listing)
			price := detail.Price
			if price.GetKind() != test.kind || price.GetDisplay() != test.display {
				t.Fatalf("price kind/display = %v / %q, want %v / %q", price.GetKind(), price.GetDisplay(), test.kind, test.display)
			}
			assertOptionalUint64(t, "low", price.Low, test.low)
			assertOptionalUint64(t, "high", price.High, test.high)
			assertOptionalUint64(t, "single", price.Single, test.single)
			if price.GetCurrency() != "AUD" {
				t.Errorf("currency = %q, want explicit source AUD", price.GetCurrency())
			}
		})
	}
}

func TestRelationRequiresEvidenceAndNeverDerivesProfileIdentity(t *testing.T) {
	tests := []struct {
		name          string
		relation      any
		propertyID    string
		wantCount     int
		wantExact     bool
		wantBuilding  bool
		wantAmbiguous bool
		wantProfile   string
	}{
		{name: "address alone is insufficient", relation: nil, propertyID: "must-not-be-derived", wantCount: 0},
		{name: "address key evidence", relation: map[string]any{"addressKey": "synthetic-address-domain"}, wantCount: 1},
		{name: "exact qualifier", relation: map[string]any{"addressKey": "synthetic-address-domain", "exact": true}, wantCount: 1, wantExact: true},
		{name: "building qualifier", relation: map[string]any{"profileUrl": "https://profiles.invalid/building", "building": true}, wantCount: 1, wantBuilding: true, wantProfile: "https://profiles.invalid/building"},
		{name: "ambiguity qualifier", relation: map[string]any{"addressKey": "synthetic-address-domain", "ambiguous": true}, wantCount: 1, wantAmbiguous: true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			listing := domainListing(t)
			delete(listing, "propertyRelation")
			if test.relation != nil {
				listing["propertyRelation"] = test.relation
			}
			if test.propertyID != "" {
				listing["propertyId"] = test.propertyID
			}
			detail := mustParseDomain(t, listing)
			if len(detail.Relations) != test.wantCount {
				t.Fatalf("relations = %+v, want %d", detail.Relations, test.wantCount)
			}
			if test.wantCount == 0 {
				return
			}
			relation := detail.Relations[0]
			if relation.GetExact() != test.wantExact || relation.GetBuilding() != test.wantBuilding || relation.GetAmbiguous() != test.wantAmbiguous || relation.GetProfileUrl() != test.wantProfile {
				t.Errorf("relation qualifiers/profile = %+v", relation)
			}
			if strings.Contains(relation.GetProfileUrl(), "must-not-be-derived") {
				t.Errorf("derived profile URL from property ID: %q", relation.GetProfileUrl())
			}
		})
	}
}

func TestRelationIgnoresAgencyProfile(t *testing.T) {
	listing := domainListing(t)
	delete(listing, "propertyRelation")
	listing["listingCompany"] = map[string]any{
		"name":       "Synthetic Agency",
		"profileUrl": "https://profiles.invalid/agents/not-a-property",
	}
	detail := mustParseDomain(t, listing)
	if len(detail.Relations) != 0 {
		t.Fatalf("agency profile became a property relation: %+v", detail.Relations)
	}
}

func TestExtractListingPKExactIntegers(t *testing.T) {
	for _, test := range []struct {
		name  string
		value json.Number
		want  int64
	}{
		{name: "above float53 precision", value: json.Number("9007199254740993"), want: 9007199254740993},
		{name: "maximum int64", value: json.Number("9223372036854775807"), want: 9223372036854775807},
	} {
		t.Run(test.name, func(t *testing.T) {
			detail, err := parseREAWithListingPK(t, test.value, nil)
			if err != nil {
				t.Fatalf("ParseDetail() error = %v", err)
			}
			if detail.Snapshot.ListingPk == nil || detail.Snapshot.GetListingPk() != test.want {
				t.Fatalf("listing PK = %v, want exact %d", detail.Snapshot.ListingPk, test.want)
			}
		})
	}
}

func TestExtractListingPKSeededAgreement(t *testing.T) {
	t.Run("exact match", func(t *testing.T) {
		seeded := int64(9007199254740993)
		detail, err := parseREAWithListingPK(t, json.Number("9007199254740993"), &seeded)
		if err != nil {
			t.Fatalf("ParseDetail() error = %v", err)
		}
		if detail.Snapshot.GetListingPk() != seeded {
			t.Fatalf("listing PK = %d, want seeded exact %d", detail.Snapshot.GetListingPk(), seeded)
		}
	})
	t.Run("float-rounded mismatch remains a mismatch", func(t *testing.T) {
		seeded := int64(9007199254740992)
		_, err := parseREAWithListingPK(t, json.Number("9007199254740993"), &seeded)
		if !errors.Is(err, ErrIdentityMismatch) {
			t.Fatalf("error = %v, want ErrIdentityMismatch", err)
		}
	})
	t.Run("negative seed is rejected", func(t *testing.T) {
		listing := readREAFixture(t)
		delete(listing, "listingPk")
		seeded := int64(-1)
		target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
		target.ListingPk = &seeded
		_, err := ParseDetail(target, observation, []byte(reaHTML(t, listing)))
		if !errors.Is(err, ErrIdentityMismatch) {
			t.Fatalf("error = %v, want closed ErrIdentityMismatch", err)
		}
	})
}

func TestExtractListingPKRejectsInvalidClosed(t *testing.T) {
	for _, test := range []struct {
		name  string
		value any
	}{
		{name: "out of range", value: json.Number("9223372036854775808")},
		{name: "negative out of range", value: json.Number("-9223372036854775809")},
		{name: "negative", value: json.Number("-1")},
		{name: "fractional", value: json.Number("1.5")},
		{name: "invalid", value: "not-an-integer"},
		{name: "empty", value: ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			_, err := parseREAWithListingPK(t, test.value, nil)
			if !errors.Is(err, ErrIdentityMismatch) {
				t.Fatalf("error = %v, want closed ErrIdentityMismatch", err)
			}
		})
	}
}

func TestExtractIncompleteAssignmentsHaveBoundedWork(t *testing.T) {
	prefix := "<html><body><script>"
	suffix := "</script></body></html>"
	repetitions := (maxDetailBytes - len(prefix) - len(suffix) - 64) / len("x={")
	body := prefix + strings.Repeat("x={", repetitions) + suffix
	if len(body) < maxDetailBytes-1024 || len(body) > maxDetailBytes {
		t.Fatalf("adversarial body size = %d, want near %d", len(body), maxDetailBytes)
	}
	target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
	_, err := ParseDetail(target, observation, []byte(body))
	if !errors.Is(err, ErrDocumentTooComplex) {
		t.Fatalf("error = %v, want bounded ErrDocumentTooComplex", err)
	}
}

func TestExtractDocumentDepthAndNodeCaps(t *testing.T) {
	t.Run("depth", func(t *testing.T) {
		root := readDomainFixture(t)
		deep := any(map[string]any{"leaf": true})
		for index := 0; index < 50; index++ {
			deep = map[string]any{"nested": deep}
		}
		root["deep"] = deep
		target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
		_, err := ParseDetail(target, observation, []byte(domainHTML(t, root)))
		if !errors.Is(err, ErrDocumentTooComplex) {
			t.Fatalf("error = %v, want ErrDocumentTooComplex", err)
		}
	})
	t.Run("nodes", func(t *testing.T) {
		root := readDomainFixture(t)
		padding := make([]any, 100005)
		for index := range padding {
			padding[index] = index
		}
		root["padding"] = padding
		target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
		_, err := ParseDetail(target, observation, []byte(domainHTML(t, root)))
		if !errors.Is(err, ErrDocumentTooComplex) {
			t.Fatalf("error = %v, want ErrDocumentTooComplex", err)
		}
	})
}

func readREAFixture(t *testing.T) map[string]any {
	t.Helper()
	return readJSONFixture(t, "testdata/synthetic-rea-detail.json")
}

func readDomainFixture(t *testing.T) map[string]any {
	t.Helper()
	return readJSONFixture(t, "testdata/synthetic-domain-detail.json")
}

func readJSONFixture(t *testing.T, name string) map[string]any {
	t.Helper()
	body, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.UseNumber()
	var value map[string]any
	if err := decoder.Decode(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

func reaHTML(t *testing.T, listing map[string]any) string {
	t.Helper()
	return "<html><body>" + reaScript(t, listing) + "</body></html>"
}

func reaScript(t *testing.T, listing map[string]any) string {
	t.Helper()
	listingJSON, err := json.Marshal(listing)
	if err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(map[string]any{"data": string(listingJSON)})
	if err != nil {
		t.Fatal(err)
	}
	cache, err := json.Marshal(map[string]any{"listingResolver:synthetic-rea-101001": string(data)})
	if err != nil {
		t.Fatal(err)
	}
	argonaut, err := json.Marshal(map[string]any{"urqlClientCache": string(cache)})
	if err != nil {
		t.Fatal(err)
	}
	return "<script>window.ArgonautExchange = " + string(argonaut) + ";</script>"
}

func domainHTML(t *testing.T, root map[string]any) string {
	t.Helper()
	body, err := json.Marshal(root)
	if err != nil {
		t.Fatal(err)
	}
	return `<html><body><script id="__NEXT_DATA__" type="application/json">` + string(body) + `</script></body></html>`
}

func domainHTMLForListing(t *testing.T, listing map[string]any) string {
	t.Helper()
	return domainHTML(t, map[string]any{"props": map[string]any{"pageProps": map[string]any{"componentProps": listing}}})
}

func domainListing(t *testing.T) map[string]any {
	t.Helper()
	root := readDomainFixture(t)
	return root["props"].(map[string]any)["pageProps"].(map[string]any)["componentProps"].(map[string]any)
}

func mustParseDomain(t *testing.T, listing map[string]any) Detail {
	t.Helper()
	detail, err := parseDomain(listing)
	if err != nil {
		t.Fatalf("ParseDetail() error = %v", err)
	}
	return detail
}

func parseDomain(listing map[string]any) (Detail, error) {
	target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
	body, err := json.Marshal(map[string]any{"props": map[string]any{"pageProps": map[string]any{"componentProps": listing}}})
	if err != nil {
		return Detail{}, err
	}
	html := `<html><body><script id="__NEXT_DATA__" type="application/json">` + string(body) + `</script></body></html>`
	return ParseDetail(target, observation, []byte(html))
}

func parseREAWithListingPK(t *testing.T, embedded any, seeded *int64) (Detail, error) {
	t.Helper()
	listing := readREAFixture(t)
	listing["listingPk"] = embedded
	target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
	target.ListingPk = seeded
	return ParseDetail(target, observation, []byte(reaHTML(t, listing)))
}

func testTargetAndObservation(source proto.Source) (*proto.ArchiveTarget, *proto.FetchObservation) {
	target := &proto.ArchiveTarget{
		TargetId:   "synthetic-target",
		Source:     source,
		ListingId:  "101001",
		AddressKey: "synthetic-address-rea",
	}
	observation := &proto.FetchObservation{
		ObservationId:    "observation-rea",
		StartedAtUnixMs:  testREAObservedAt - 5000,
		FinishedAtUnixMs: testREAObservedAt,
		DecodedSha256:    "decoded-body-sha",
	}
	if source == proto.Source_SOURCE_DOMAIN {
		target.TargetId = "synthetic-domain-001"
		target.ListingId = "202002"
		target.AddressKey = "synthetic-address-domain"
		target.RequestedUrl = "https://www.domain.com.au/0-synthetic-parade-nowhere-vic-0000-202002"
		target.CanonicalUrl = target.RequestedUrl
		observation.ObservationId = "observation-domain"
	} else {
		target.RequestedUrl = "https://www.realestate.com.au/property-house-vic-synthetic-101001"
		target.CanonicalUrl = target.RequestedUrl
	}
	observation.RequestedUrl = target.RequestedUrl
	observation.FinalUrl = target.CanonicalUrl
	return target, observation
}

func assertUint32(t *testing.T, name string, got *uint32, want uint32) {
	t.Helper()
	if got == nil || *got != want {
		t.Errorf("%s = %v, want explicit %d", name, got, want)
	}
}

func assertUint64(t *testing.T, name string, got *uint64, want uint64) {
	t.Helper()
	if got == nil || *got != want {
		t.Errorf("%s = %v, want explicit %d", name, got, want)
	}
}

func assertOptionalUint64(t *testing.T, name string, got, want *uint64) {
	t.Helper()
	if (got == nil) != (want == nil) || (got != nil && want != nil && *got != *want) {
		t.Errorf("%s = %v, want %v", name, got, want)
	}
}

func assertFloat64(t *testing.T, name string, got *float64, want float64) {
	t.Helper()
	if got == nil || *got != want {
		t.Errorf("%s = %v, want explicit %v", name, got, want)
	}
}

func uint64Pointer(value uint64) *uint64 {
	return &value
}
