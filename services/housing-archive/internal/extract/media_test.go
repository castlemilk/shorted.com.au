package extract

import (
	"errors"
	"fmt"
	"reflect"
	"testing"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

func TestMediaREAOrderedRelationshipsAndDuplicateURLs(t *testing.T) {
	listing := readREAFixture(t)
	listing["images"] = []any{
		map[string]any{
			"url": "https://rea-media.invalid/front.jpg", "caption": "Synthetic front",
			"variant": "large", "width": 1200, "height": 800,
		},
		map[string]any{
			"url": "https://rea-media.invalid/front.jpg", "caption": "Synthetic front thumbnail",
			"variant": "thumbnail", "width": 300, "height": 200,
		},
	}
	listing["floorplans"] = []any{
		map[string]any{
			"url": "https://rea-media.invalid/floorplan.jpg", "caption": "Synthetic ground floor",
			"variant": "large", "width": 900, "height": 600,
		},
	}

	target, detail := mustDiscoverREA(t, listing)
	if detail.Discovery != proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE || detail.Snapshot.GetMediaDiscovery() != detail.Discovery {
		t.Fatalf("discovery = %v / %v, want complete in Detail and snapshot", detail.Discovery, detail.Snapshot.GetMediaDiscovery())
	}
	if len(detail.Media) != 3 {
		t.Fatalf("media count = %d, want three relationships", len(detail.Media))
	}
	wantKinds := []proto.MediaKind{
		proto.MediaKind_MEDIA_KIND_PHOTO,
		proto.MediaKind_MEDIA_KIND_PHOTO,
		proto.MediaKind_MEDIA_KIND_FLOORPLAN,
	}
	wantCaptions := []string{"Synthetic front", "Synthetic front thumbnail", "Synthetic ground floor"}
	wantVariants := []string{"large", "thumbnail", "large"}
	wantWidths := []uint32{1200, 300, 900}
	wantHeights := []uint32{800, 200, 600}
	keys := make(map[string]bool)
	for index, link := range detail.Media {
		if link.GetDetailObservationId() != "observation-rea" || link.GetTargetId() != target.GetTargetId() {
			t.Errorf("link %d observation/target = %q / %q", index, link.GetDetailObservationId(), link.GetTargetId())
		}
		if link.GetKind() != wantKinds[index] || link.GetOrdinal() != uint32(index) {
			t.Errorf("link %d kind/ordinal = %v / %d", index, link.GetKind(), link.GetOrdinal())
		}
		if link.GetCaption() != wantCaptions[index] || link.GetVariant() != wantVariants[index] {
			t.Errorf("link %d caption/variant = %q / %q", index, link.GetCaption(), link.GetVariant())
		}
		assertOptionalUint32(t, "width", link.Width, wantWidths[index])
		assertOptionalUint32(t, "height", link.Height, wantHeights[index])
		if link.GetDownloadOutcome() != proto.DownloadOutcome_DOWNLOAD_OUTCOME_PENDING {
			t.Errorf("link %d outcome = %v, want pending download", index, link.GetDownloadOutcome())
		}
		if link.GetMediaKey() == "" || keys[link.GetMediaKey()] {
			t.Errorf("link %d media key is empty or duplicated: %q", index, link.GetMediaKey())
		}
		keys[link.GetMediaKey()] = true
	}
	if detail.Media[0].GetOriginalUrl() != detail.Media[1].GetOriginalUrl() {
		t.Fatal("test must retain two relationships to the same source URL")
	}

	// Byte-level CAS deduplication may subsequently give both relationships the
	// same artifact hash. It must not collapse either discovered relationship.
	detail.Media[0].ArtifactSha256 = "shared-synthetic-artifact"
	detail.Media[1].ArtifactSha256 = "shared-synthetic-artifact"
	if len(detail.Media) != 3 || detail.Media[0].GetMediaKey() == detail.Media[1].GetMediaKey() {
		t.Fatal("shared artifact hash erased or merged a media relationship")
	}
}

func TestMediaDomainDocumentVideoAndVirtualTour(t *testing.T) {
	listing := domainListing(t)
	listing["media"] = []any{
		map[string]any{
			"category": "photo", "url": "https://domain-media.invalid/living.jpg",
			"caption": "Synthetic living room", "variant": "hero", "width": 1600, "height": 1067,
		},
		map[string]any{
			"category": "video", "url": "https://domain-media.invalid/walkthrough.mp4",
			"caption": "Synthetic walkthrough", "variant": "mp4", "width": 1920, "height": 1080,
		},
		map[string]any{
			"category": "virtualTour", "url": "https://domain-media.invalid/tour",
			"caption": "Synthetic virtual tour", "variant": "matterport",
		},
	}
	listing["documents"] = []any{
		map[string]any{
			"url": "https://domain-media.invalid/brochure.pdf", "title": "Synthetic brochure",
			"mimeType": "application/pdf",
		},
	}

	target, detail := mustDiscoverDomain(t, listing)
	if detail.Discovery != proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE {
		t.Fatalf("discovery = %v, want complete", detail.Discovery)
	}
	if len(detail.Media) != 4 {
		t.Fatalf("media count = %d, want photo/video/tour/document", len(detail.Media))
	}
	wantKinds := []proto.MediaKind{
		proto.MediaKind_MEDIA_KIND_PHOTO,
		proto.MediaKind_MEDIA_KIND_VIDEO,
		proto.MediaKind_MEDIA_KIND_VIRTUAL_TOUR,
		proto.MediaKind_MEDIA_KIND_DOCUMENT,
	}
	wantOutcomes := []proto.DownloadOutcome{
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_PENDING,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_POLICY_SKIP,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_POLICY_SKIP,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_PENDING,
	}
	for index, link := range detail.Media {
		if link.GetKind() != wantKinds[index] || link.GetDownloadOutcome() != wantOutcomes[index] {
			t.Errorf("link %d kind/outcome = %v / %v, want %v / %v", index, link.GetKind(), link.GetDownloadOutcome(), wantKinds[index], wantOutcomes[index])
		}
		if link.GetTargetId() != target.GetTargetId() || link.GetDetailObservationId() != "observation-domain" {
			t.Errorf("link %d target/observation = %q / %q", index, link.GetTargetId(), link.GetDetailObservationId())
		}
	}
	if got := detail.Media[3]; got.GetCaption() != "Synthetic brochure" || got.GetVariant() != "application/pdf" || got.GetOriginalUrl() != "https://domain-media.invalid/brochure.pdf" {
		t.Errorf("PDF metadata = %+v", got)
	}
	if got := detail.Media[2]; got.GetCaption() != "Synthetic virtual tour" || got.GetVariant() != "matterport" {
		t.Errorf("virtual-tour metadata was erased by policy skip: %+v", got)
	}
	if got := detail.Media[1]; got.Width == nil || got.GetWidth() != 1920 || got.Height == nil || got.GetHeight() != 1080 {
		t.Errorf("video dimensions were erased by policy skip: %+v", got)
	}

	requests := 0
	for _, link := range detail.Media {
		if MediaDownloadRequired(link.GetKind()) {
			requests++
		}
	}
	if requests != 2 {
		t.Fatalf("download requests = %d, want only photo and PDF document", requests)
	}
}

func TestMediaKeyStablePerTargetAndSourceOrder(t *testing.T) {
	listing := readREAFixture(t)
	listing["images"] = []any{
		map[string]any{"url": "https://rea-media.invalid/one.jpg", "variant": "large"},
		map[string]any{"url": "https://rea-media.invalid/two.jpg", "variant": "large"},
	}
	_, first := mustDiscoverREA(t, listing)
	_, second := mustDiscoverREA(t, listing)
	if len(first.Media) != 2 || len(second.Media) != 2 {
		t.Fatal("non-vacuous stable-order fixture did not produce two photos")
	}
	for index := range first.Media {
		if first.Media[index].GetMediaKey() != second.Media[index].GetMediaKey() || first.Media[index].GetOriginalUrl() != second.Media[index].GetOriginalUrl() {
			t.Errorf("relationship %d changed across identical discovery passes", index)
		}
	}

	target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
	target.TargetId = "another-synthetic-target"
	parsed, err := ParseDetail(target, observation, []byte(reaHTML(t, listing)))
	if err != nil {
		t.Fatal(err)
	}
	if err := DiscoverMedia(&parsed, target); err != nil {
		t.Fatal(err)
	}
	for index := range first.Media {
		if first.Media[index].GetMediaKey() == parsed.Media[index].GetMediaKey() {
			t.Errorf("relationship %d key is not target-local", index)
		}
	}
}

func TestDiscoveryUnknownContainerAndEntryShapesRemainNonVacuous(t *testing.T) {
	root := readJSONFixture(t, "testdata/synthetic-media-unknown.json")
	target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
	detail, err := ParseDetail(target, observation, []byte(domainHTML(t, root)))
	if err != nil {
		t.Fatal(err)
	}
	if err := DiscoverMedia(&detail, target); err != nil {
		t.Fatal(err)
	}
	if detail.Discovery != proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN || detail.Snapshot.GetMediaDiscovery() != detail.Discovery {
		t.Fatalf("unknown shapes discovery = %v / %v, want uncertain", detail.Discovery, detail.Snapshot.GetMediaDiscovery())
	}
	if len(detail.Media) != 1 || detail.Media[0].GetKind() != proto.MediaKind_MEDIA_KIND_PHOTO || detail.Media[0].GetOriginalUrl() != "https://domain-media.invalid/understood.jpg" {
		t.Fatalf("understood media was not retained beside unknown shapes: %+v", detail.Media)
	}
}

func TestDiscoveryMalformedRecognizedEntriesAreUncertain(t *testing.T) {
	tests := []struct {
		name      string
		container string
		value     any
	}{
		{name: "container is object", container: "images", value: map[string]any{"url": "https://domain-media.invalid/hidden.jpg"}},
		{name: "entry is scalar", container: "images", value: []any{"not-an-entry"}},
		{name: "entry missing URL", container: "images", value: []any{map[string]any{"caption": "missing URL"}}},
		{name: "entry malformed URL", container: "images", value: []any{map[string]any{"url": "://bad"}}},
		{name: "entry URL wrong type", container: "images", value: []any{map[string]any{"url": 7}}},
		{name: "entry caption wrong type", container: "images", value: []any{map[string]any{"url": "https://domain-media.invalid/photo.jpg", "caption": false}}},
		{name: "entry fractional dimension", container: "images", value: []any{map[string]any{"url": "https://domain-media.invalid/photo.jpg", "width": 1.5}}},
		{name: "unknown generic kind", container: "media", value: []any{map[string]any{"category": "hologram", "url": "https://domain-media.invalid/unknown"}}},
		{name: "generic kind missing", container: "media", value: []any{map[string]any{"url": "https://domain-media.invalid/unknown"}}},
		{name: "non PDF document", container: "documents", value: []any{map[string]any{"url": "https://domain-media.invalid/document.html", "mimeType": "text/html"}}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			listing := domainListing(t)
			listing[test.container] = test.value
			target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
			detail, err := ParseDetail(target, observation, []byte(domainHTMLForListing(t, listing)))
			if err != nil {
				t.Fatal(err)
			}
			if err := DiscoverMedia(&detail, target); err != nil {
				t.Fatal(err)
			}
			if detail.Discovery != proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN || len(detail.Media) != 0 {
				t.Fatalf("discovery/media = %v / %+v, want uncertain with malformed entry excluded", detail.Discovery, detail.Media)
			}
		})
	}
}

func TestDiscoveryRejectsMoreThan100EntriesBeforeAnyRequest(t *testing.T) {
	for _, test := range []struct {
		name    string
		entries int
		wantErr bool
	}{
		{name: "exact cap", entries: 100},
		{name: "above cap", entries: 101, wantErr: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			listing := domainListing(t)
			entries := make([]any, test.entries)
			for index := range entries {
				entries[index] = map[string]any{"url": fmt.Sprintf("https://domain-media.invalid/%03d.jpg", index)}
			}
			listing["images"] = entries
			target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
			detail, err := ParseDetail(target, observation, []byte(domainHTMLForListing(t, listing)))
			if err != nil {
				t.Fatal(err)
			}

			requests := 0
			err = DiscoverMedia(&detail, target)
			if test.wantErr {
				if !errors.Is(err, ErrMediaEntryCap) {
					t.Fatalf("error = %v, want ErrMediaEntryCap", err)
				}
				// The runner's request loop is reachable only after successful
				// discovery. A cap failure must leave no partial work to iterate.
				for _, link := range detail.Media {
					if MediaDownloadRequired(link.GetKind()) {
						requests++
					}
				}
				if requests != 0 || len(detail.Media) != 0 || detail.Discovery != proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN {
					t.Fatalf("cap failure left requests/media/discovery = %d / %d / %v", requests, len(detail.Media), detail.Discovery)
				}
				return
			}
			if err != nil || len(detail.Media) != 100 {
				t.Fatalf("exact cap discovery error/count = %v / %d", err, len(detail.Media))
			}
		})
	}
}

func TestDiscoveryNeverAddsPageDerivedHost(t *testing.T) {
	listing := domainListing(t)
	listing["images"] = []any{map[string]any{"url": "https://page-derived.invalid/photo.jpg"}}
	target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
	target.MediaHosts = []string{"predeclared.invalid"}
	before := append([]string(nil), target.MediaHosts...)
	detail, err := ParseDetail(target, observation, []byte(domainHTMLForListing(t, listing)))
	if err != nil {
		t.Fatal(err)
	}
	if err := DiscoverMedia(&detail, target); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(target.MediaHosts, before) {
		t.Fatalf("page data changed target media hosts: before %v after %v", before, target.MediaHosts)
	}
	if len(detail.Media) != 1 || detail.Media[0].GetOriginalUrl() != "https://page-derived.invalid/photo.jpg" {
		t.Fatalf("original URL metadata not retained for later exact-host enforcement: %+v", detail.Media)
	}
}

func TestMediaVerifiedExactTarget404RetainsRelationship(t *testing.T) {
	link := &proto.MediaLink{
		DetailObservationId: "observation-rea",
		TargetId:            "synthetic-target",
		MediaKey:            "stable-media-key",
		Kind:                proto.MediaKind_MEDIA_KIND_FLOORPLAN,
		Ordinal:             4,
		OriginalUrl:         "https://rea-media.invalid/missing-floorplan.jpg",
		Caption:             "Synthetic floorplan",
		Variant:             "large",
		Width:               uint32Pointer(800),
		Height:              uint32Pointer(600),
		DownloadOutcome:     proto.DownloadOutcome_DOWNLOAD_OUTCOME_PENDING,
	}
	ApplyMediaHTTPStatus(link, "synthetic-target", 404, true)
	if link.GetDownloadOutcome() != proto.DownloadOutcome_DOWNLOAD_OUTCOME_ASSET_NOT_FOUND {
		t.Fatalf("verified exact-target 404 outcome = %v", link.GetDownloadOutcome())
	}
	if link.GetMediaKey() != "stable-media-key" || link.GetOriginalUrl() != "https://rea-media.invalid/missing-floorplan.jpg" ||
		link.GetCaption() != "Synthetic floorplan" || link.GetVariant() != "large" || link.GetWidth() != 800 || link.GetHeight() != 600 || link.GetOrdinal() != 4 {
		t.Fatalf("asset-not-found erased relationship metadata: %+v", link)
	}

	for _, test := range []struct {
		name        string
		targetID    string
		exactTarget bool
	}{
		{name: "wrong target", targetID: "another-target", exactTarget: true},
		{name: "unverified target", targetID: "synthetic-target", exactTarget: false},
	} {
		t.Run(test.name, func(t *testing.T) {
			other := &proto.MediaLink{TargetId: "synthetic-target", Kind: proto.MediaKind_MEDIA_KIND_PHOTO, OriginalUrl: "https://rea-media.invalid/photo.jpg", DownloadOutcome: proto.DownloadOutcome_DOWNLOAD_OUTCOME_PENDING}
			ApplyMediaHTTPStatus(other, test.targetID, 404, test.exactTarget)
			if other.GetDownloadOutcome() != proto.DownloadOutcome_DOWNLOAD_OUTCOME_HTTP_STATUS || other.GetOriginalUrl() == "" {
				t.Fatalf("unverified 404 became terminal asset-not-found or erased metadata: %+v", other)
			}
		})
	}

	tour := &proto.MediaLink{TargetId: "synthetic-target", Kind: proto.MediaKind_MEDIA_KIND_VIRTUAL_TOUR, OriginalUrl: "https://rea-media.invalid/tour", DownloadOutcome: proto.DownloadOutcome_DOWNLOAD_OUTCOME_POLICY_SKIP}
	ApplyMediaHTTPStatus(tour, "synthetic-target", 404, true)
	if tour.GetDownloadOutcome() != proto.DownloadOutcome_DOWNLOAD_OUTCOME_POLICY_SKIP || tour.GetOriginalUrl() == "" {
		t.Fatalf("policy-skipped tour should never be requested or reclassified: %+v", tour)
	}
}

func TestSmokeEvidenceRequiresPositiveAssetsAndTerminalDownloads(t *testing.T) {
	tests := []struct {
		name             string
		kinds            []proto.MediaKind
		outcomes         []proto.DownloadOutcome
		discovery        proto.MediaDiscovery
		expectPhotos     bool
		expectFloorplan  bool
		exactIdentity    bool
		nonEmptyBody     bool
		nonEmptyMetadata bool
		wantPass         bool
	}{
		{
			name: "complete expected photo and floorplan", kinds: []proto.MediaKind{proto.MediaKind_MEDIA_KIND_PHOTO, proto.MediaKind_MEDIA_KIND_FLOORPLAN},
			outcomes:  []proto.DownloadOutcome{proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED, proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED},
			discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE, expectPhotos: true, expectFloorplan: true,
			exactIdentity: true, nonEmptyBody: true, nonEmptyMetadata: true, wantPass: true,
		},
		{
			name: "zero assets cannot pass", discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
			exactIdentity: true, nonEmptyBody: true, nonEmptyMetadata: true,
		},
		{
			name: "missing expected photo", kinds: []proto.MediaKind{proto.MediaKind_MEDIA_KIND_FLOORPLAN},
			outcomes: []proto.DownloadOutcome{proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED}, discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
			expectPhotos: true, expectFloorplan: true, exactIdentity: true, nonEmptyBody: true, nonEmptyMetadata: true,
		},
		{
			name: "missing expected floorplan", kinds: []proto.MediaKind{proto.MediaKind_MEDIA_KIND_PHOTO},
			outcomes: []proto.DownloadOutcome{proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED}, discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
			expectPhotos: true, expectFloorplan: true, exactIdentity: true, nonEmptyBody: true, nonEmptyMetadata: true,
		},
		{
			name: "photos only target does not need floorplan", kinds: []proto.MediaKind{proto.MediaKind_MEDIA_KIND_PHOTO},
			outcomes: []proto.DownloadOutcome{proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED}, discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
			expectPhotos: true, exactIdentity: true, nonEmptyBody: true, nonEmptyMetadata: true, wantPass: true,
		},
		{
			name: "uncertain discovery", kinds: []proto.MediaKind{proto.MediaKind_MEDIA_KIND_PHOTO},
			outcomes: []proto.DownloadOutcome{proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED}, discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN,
			expectPhotos: true, exactIdentity: true, nonEmptyBody: true, nonEmptyMetadata: true,
		},
		{
			name: "pending required asset", kinds: []proto.MediaKind{proto.MediaKind_MEDIA_KIND_PHOTO},
			outcomes: []proto.DownloadOutcome{proto.DownloadOutcome_DOWNLOAD_OUTCOME_PENDING}, discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
			expectPhotos: true, exactIdentity: true, nonEmptyBody: true, nonEmptyMetadata: true,
		},
		{
			name: "verified not found is terminal relationship evidence", kinds: []proto.MediaKind{proto.MediaKind_MEDIA_KIND_PHOTO},
			outcomes: []proto.DownloadOutcome{proto.DownloadOutcome_DOWNLOAD_OUTCOME_ASSET_NOT_FOUND}, discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
			expectPhotos: true, exactIdentity: true, nonEmptyBody: true, nonEmptyMetadata: true, wantPass: true,
		},
		{
			name: "empty body", kinds: []proto.MediaKind{proto.MediaKind_MEDIA_KIND_PHOTO},
			outcomes: []proto.DownloadOutcome{proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED}, discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
			expectPhotos: true, exactIdentity: true, nonEmptyMetadata: true,
		},
		{
			name: "empty metadata", kinds: []proto.MediaKind{proto.MediaKind_MEDIA_KIND_PHOTO},
			outcomes: []proto.DownloadOutcome{proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED}, discovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
			expectPhotos: true, exactIdentity: true, nonEmptyBody: true,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			target := &proto.ArchiveTarget{TargetId: "synthetic-target", ExpectPhotos: test.expectPhotos, ExpectFloorplan: test.expectFloorplan}
			detail := &Detail{Discovery: test.discovery, Snapshot: &proto.ListingSnapshot{MediaDiscovery: test.discovery}}
			for index, kind := range test.kinds {
				detail.Media = append(detail.Media, &proto.MediaLink{TargetId: target.GetTargetId(), Kind: kind, DownloadOutcome: test.outcomes[index]})
			}
			evidence := BuildSmokeEvidence(target, detail, test.exactIdentity, test.nonEmptyBody, test.nonEmptyMetadata)
			if evidence.GetPhotosExpected() != test.expectPhotos || evidence.GetFloorplanExpected() != test.expectFloorplan {
				t.Errorf("positive expectations did not travel to evidence: %+v", evidence)
			}
			if evidence.GetSmokePassed() != test.wantPass {
				t.Errorf("smoke pass = %v, want %v; evidence %+v", evidence.GetSmokePassed(), test.wantPass, evidence)
			}
			if len(test.kinds) == 0 && evidence.GetSmokePassed() {
				t.Fatal("zero discovered assets produced a smoke pass")
			}
		})
	}
}

func mustDiscoverREA(t *testing.T, listing map[string]any) (*proto.ArchiveTarget, Detail) {
	t.Helper()
	target, observation := testTargetAndObservation(proto.Source_SOURCE_REA)
	detail, err := ParseDetail(target, observation, []byte(reaHTML(t, listing)))
	if err != nil {
		t.Fatal(err)
	}
	if err := DiscoverMedia(&detail, target); err != nil {
		t.Fatal(err)
	}
	return target, detail
}

func mustDiscoverDomain(t *testing.T, listing map[string]any) (*proto.ArchiveTarget, Detail) {
	t.Helper()
	target, observation := testTargetAndObservation(proto.Source_SOURCE_DOMAIN)
	detail, err := ParseDetail(target, observation, []byte(domainHTMLForListing(t, listing)))
	if err != nil {
		t.Fatal(err)
	}
	if err := DiscoverMedia(&detail, target); err != nil {
		t.Fatal(err)
	}
	return target, detail
}

func assertOptionalUint32(t *testing.T, name string, got *uint32, want uint32) {
	t.Helper()
	if got == nil || *got != want {
		t.Errorf("%s = %v, want explicit %d", name, got, want)
	}
}

func uint32Pointer(value uint32) *uint32 {
	return &value
}
