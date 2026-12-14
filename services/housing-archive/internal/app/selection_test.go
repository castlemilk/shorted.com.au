package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	housingarchivev1 "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

var syntheticSelectionHosts = selectionHostPolicy{
	reaPortalHost:    "rea.portal.invalid",
	domainPortalHost: "domain.portal.invalid",
}

func TestSelectionSyntheticFixtureUsesOnlyInternalTestHostPolicy(t *testing.T) {
	data := syntheticSelectionJSON(t)
	exploration, err := parseSelection(bytes.NewReader(data), syntheticSelectionHosts)
	if err != nil {
		t.Fatalf("parse synthetic selection: %v", err)
	}
	if exploration.GetExplorationId() != "synthetic-exploration-001" {
		t.Fatalf("exploration ID = %q", exploration.GetExplorationId())
	}
	if len(exploration.GetTargets()) != 2 {
		t.Fatalf("target count = %d, want 2", len(exploration.GetTargets()))
	}
	if got, want := exploration.GetAllowedMediaHosts(), []string{"photos.domain.invalid", "photos.rea.invalid"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("allowed media hosts = %v, want %v", got, want)
	}
	wantCaps := &housingarchivev1.ArchiveCaps{
		DetailBytes:          10 * 1024 * 1024,
		MaxRedirects:         5,
		NavigationTimeoutMs:  120000,
		InvocationTimeoutMs:  3600000,
		MediaBytes:           25 * 1024 * 1024,
		MaxDiscoveredEntries: 100,
		ExplorationBytes:     500 * 1024 * 1024,
	}
	if !reflect.DeepEqual(exploration.GetCaps(), wantCaps) {
		t.Fatalf("caps = %#v, want %#v", exploration.GetCaps(), wantCaps)
	}
	if exploration.GetCompletionRevision() != 0 || len(exploration.GetSmokeEvidence()) != 0 {
		t.Fatalf("new selection has completion or smoke evidence: %#v", exploration)
	}

	bySource := make(map[housingarchivev1.Source]*housingarchivev1.ArchiveTarget)
	for _, target := range exploration.GetTargets() {
		bySource[target.GetSource()] = target
	}
	rea := bySource[housingarchivev1.Source_SOURCE_REA]
	domain := bySource[housingarchivev1.Source_SOURCE_DOMAIN]
	if rea == nil || domain == nil {
		t.Fatalf("sources = %v, want exactly one REA and one Domain", bySource)
	}
	if rea.GetTargetId() != "synthetic-rea-001" || rea.GetListingId() != "101001" ||
		rea.GetRequestedUrl() != "https://rea.portal.invalid/property/synthetic-rea-101001" ||
		rea.GetCanonicalUrl() != rea.GetRequestedUrl() || !rea.GetActive() ||
		rea.GetAddressKey() != "synthetic-address-rea" ||
		rea.GetLicenceWarning() == "" || rea.GetIdentityWarning() == "" ||
		!rea.GetExpectPhotos() || !rea.GetExpectFloorplan() ||
		!reflect.DeepEqual(rea.GetMediaHosts(), []string{"photos.rea.invalid"}) {
		t.Fatalf("unexpected REA target: %#v", rea)
	}
	if domain.GetTargetId() != "synthetic-domain-001" || domain.GetListingId() != "202002" ||
		!domain.GetExpectPhotos() || domain.GetExpectFloorplan() ||
		!reflect.DeepEqual(domain.GetMediaHosts(), []string{"photos.domain.invalid"}) {
		t.Fatalf("Domain target must independently be photos-only: %#v", domain)
	}

	if _, err := ParseSelection(bytes.NewReader(data)); !errors.Is(err, ErrInvalidSelection) {
		t.Fatalf("production parser accepted synthetic portal hosts: %v", err)
	}
}

func TestSelectionNormalizesExactTargetMediaHosts(t *testing.T) {
	document := syntheticSelectionDocument(t)
	document["allowed_media_hosts"] = []string{"photos.domain.invalid", "floorplans.rea.invalid", "photos.rea.invalid"}
	selectionTargetMap(t, document, 0)["media_hosts"] = []string{"photos.rea.invalid", "floorplans.rea.invalid"}
	exploration, err := parseSelection(bytes.NewReader(selectionJSONBytes(t, document)), syntheticSelectionHosts)
	if err != nil {
		t.Fatal(err)
	}
	rea := exploration.GetTargets()[0]
	if got, want := rea.GetMediaHosts(), []string{"floorplans.rea.invalid", "photos.rea.invalid"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("REA media hosts = %v, want normalized %v", got, want)
	}
	if got, want := exploration.GetTargets()[1].GetMediaHosts(), []string{"photos.domain.invalid"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("Domain media hosts = %v, want distinct set %v", got, want)
	}
}

func TestSelectionProductionRequiresExactPortalHostAndListingAgreement(t *testing.T) {
	for _, test := range []struct {
		name        string
		targetIndex int
		targetID    string
		host        string
		path        string
	}{
		{name: "REA", targetIndex: 0, targetID: "synthetic-rea-001", host: "www.realestate.com.au", path: "/property/synthetic-101001"},
		{name: "Domain", targetIndex: 1, targetID: "synthetic-domain-001", host: "www.domain.com.au", path: "/listing/synthetic-202002"},
	} {
		t.Run(test.name, func(t *testing.T) {
			document := productionSelectionDocument(t)
			target := selectionTargetMap(t, document, test.targetIndex)
			target["requested_url"] = "https://" + test.host + test.path
			target["canonical_url"] = "HTTPS://" + strings.ToUpper(test.host) + test.path + "/"

			exploration, err := ParseSelection(bytes.NewReader(selectionJSONBytes(t, document)))
			if err != nil {
				t.Fatalf("ParseSelection production target: %v", err)
			}
			var got *housingarchivev1.ArchiveTarget
			for _, candidate := range exploration.GetTargets() {
				if candidate.GetTargetId() == test.targetID {
					got = candidate
				}
			}
			if got == nil {
				t.Fatal("normalized target missing")
			}
			want := "https://" + test.host + test.path
			if got.GetRequestedUrl() != want || got.GetCanonicalUrl() != want {
				t.Fatalf("normalized URLs = %q, %q; want %q", got.GetRequestedUrl(), got.GetCanonicalUrl(), want)
			}
		})
	}

	for _, test := range []struct {
		name  string
		host  string
		path  string
		field string
	}{
		{name: "parent portal host is not exact", host: "realestate.com.au", path: "/property/synthetic-101001"},
		{name: "portal subdomain is not exact", host: "www.realestate.com.au.evil.invalid", path: "/property/synthetic-101001"},
		{name: "listing ID substring is not agreement", host: "www.realestate.com.au", path: "/property/synthetic-9101001"},
		{name: "listing ID in query does not count", host: "www.realestate.com.au", path: "/property/synthetic"},
		{name: "canonical URL must agree", host: "www.realestate.com.au", path: "/property/synthetic-101002", field: "canonical_url"},
	} {
		t.Run(test.name, func(t *testing.T) {
			document := productionSelectionDocument(t)
			target := selectionTargetMap(t, document, 0)
			field := test.field
			if field == "" {
				field = "requested_url"
			}
			raw := "https://" + test.host + test.path
			if strings.Contains(test.name, "query") {
				raw += "?listing_id=101001"
			}
			target[field] = raw
			if _, err := ParseSelection(bytes.NewReader(selectionJSONBytes(t, document))); !errors.Is(err, ErrInvalidSelection) {
				t.Fatalf("ParseSelection accepted %s: %v", test.name, err)
			}
		})
	}
}

func TestSelectionRejectsInvalidDocuments(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(map[string]any)
	}{
		{name: "missing version", mutate: func(document map[string]any) { delete(document, "version") }},
		{name: "wrong version", mutate: func(document map[string]any) { document["version"] = 2 }},
		{name: "unknown field", mutate: func(document map[string]any) { document["unexpected"] = true }},
		{name: "missing exploration ID", mutate: func(document map[string]any) { document["exploration_id"] = "" }},
		{name: "malformed exploration ID", mutate: func(document map[string]any) { document["exploration_id"] = "Synthetic/Exploration" }},
		{name: "missing targets", mutate: func(document map[string]any) { document["targets"] = []any{} }},
		{name: "one target", mutate: func(document map[string]any) { document["targets"] = []any{document["targets"].([]any)[0]} }},
		{name: "extra target", mutate: func(document map[string]any) {
			targets := document["targets"].([]any)
			document["targets"] = append(targets, targets[0])
		}},
		{name: "duplicate target", mutate: func(document map[string]any) {
			document["targets"].([]any)[1] = document["targets"].([]any)[0]
		}},
		{name: "two from one source", mutate: func(document map[string]any) { selectionTargetMap(t, document, 1)["source"] = "rea" }},
		{name: "duplicate listing identity", mutate: func(document map[string]any) {
			target := selectionTargetMap(t, document, 1)
			target["source"] = "rea"
			target["listing_id"] = "101001"
		}},
		{name: "missing target ID", mutate: func(document map[string]any) { selectionTargetMap(t, document, 0)["target_id"] = "" }},
		{name: "malformed target ID", mutate: func(document map[string]any) { selectionTargetMap(t, document, 0)["target_id"] = "target/with/slashes" }},
		{name: "missing listing ID", mutate: func(document map[string]any) { delete(selectionTargetMap(t, document, 0), "listing_id") }},
		{name: "nonnumeric listing ID", mutate: func(document map[string]any) { selectionTargetMap(t, document, 0)["listing_id"] = "rea-101001" }},
		{name: "leading zero listing ID", mutate: func(document map[string]any) { selectionTargetMap(t, document, 0)["listing_id"] = "0101001" }},
		{name: "overlong listing ID", mutate: func(document map[string]any) {
			selectionTargetMap(t, document, 0)["listing_id"] = "123456789012345678901"
		}},
		{name: "missing requested URL", mutate: func(document map[string]any) { selectionTargetMap(t, document, 0)["requested_url"] = "" }},
		{name: "missing canonical URL", mutate: func(document map[string]any) { delete(selectionTargetMap(t, document, 0), "canonical_url") }},
		{name: "inactive target", mutate: func(document map[string]any) { selectionTargetMap(t, document, 0)["active"] = false }},
		{name: "missing active flag", mutate: func(document map[string]any) { delete(selectionTargetMap(t, document, 0), "active") }},
		{name: "missing photo expectation", mutate: func(document map[string]any) { delete(selectionTargetMap(t, document, 0), "expect_photos") }},
		{name: "missing floorplan expectation", mutate: func(document map[string]any) { delete(selectionTargetMap(t, document, 1), "expect_floorplan") }},
		{name: "cap override object", mutate: func(document map[string]any) { document["caps"] = map[string]any{"detail_bytes": 1} }},
		{name: "single cap override", mutate: func(document map[string]any) { document["detail_bytes"] = 1 }},
		{name: "listing PK is forbidden", mutate: func(document map[string]any) { selectionTargetMap(t, document, 0)["listing_pk"] = 42 }},
		{name: "property.com.au PID is forbidden", mutate: func(document map[string]any) { selectionTargetMap(t, document, 0)["property_com_au_pid"] = "42" }},
		{name: "missing media allowlist", mutate: func(document map[string]any) { document["allowed_media_hosts"] = []string{} }},
		{name: "duplicate media host", mutate: func(document map[string]any) {
			document["allowed_media_hosts"] = []string{"photos.domain.invalid", "photos.domain.invalid", "photos.rea.invalid"}
		}},
		{name: "media host URL is not a host", mutate: func(document map[string]any) {
			document["allowed_media_hosts"] = []string{"https://photos.domain.invalid", "photos.rea.invalid"}
		}},
		{name: "wildcard media host", mutate: func(document map[string]any) {
			document["allowed_media_hosts"] = []string{"*.domain.invalid", "photos.rea.invalid"}
		}},
		{name: "noncanonical media host", mutate: func(document map[string]any) {
			document["allowed_media_hosts"] = []string{"PHOTS.DOMAIN.INVALID", "photos.rea.invalid"}
		}},
		{name: "non-predeclared target media host", mutate: func(document map[string]any) {
			selectionTargetMap(t, document, 0)["media_hosts"] = []string{"not-predeclared.invalid"}
		}},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			document := syntheticSelectionDocument(t)
			test.mutate(document)
			_, err := parseSelection(bytes.NewReader(selectionJSONBytes(t, document)), syntheticSelectionHosts)
			if !errors.Is(err, ErrInvalidSelection) {
				t.Fatalf("parseSelection accepted %s: %v", test.name, err)
			}
			if strings.Contains(err.Error(), "https://") || strings.Contains(err.Error(), "synthetic-address") {
				t.Fatalf("selection error leaked private input: %q", err)
			}
		})
	}
}

func TestSelectionRejectsUnsafeURLForms(t *testing.T) {
	for _, test := range []struct {
		name string
		raw  string
	}{
		{name: "HTTP", raw: "http://rea.portal.invalid/property/synthetic-rea-101001"},
		{name: "credentials", raw: "https://user:secret@rea.portal.invalid/property/synthetic-rea-101001"},
		{name: "fragment", raw: "https://rea.portal.invalid/property/synthetic-rea-101001#private-fragment"},
		{name: "query", raw: "https://rea.portal.invalid/property/synthetic-rea-101001?private=query"},
		{name: "port", raw: "https://rea.portal.invalid:443/property/synthetic-rea-101001"},
		{name: "encoded slash", raw: "https://rea.portal.invalid/property%2Fsynthetic-rea-101001"},
		{name: "backslash", raw: "https://rea.portal.invalid/property\\synthetic-rea-101001"},
		{name: "path traversal", raw: "https://rea.portal.invalid/property/../synthetic-rea-101001"},
		{name: "no path", raw: "https://rea.portal.invalid"},
	} {
		t.Run(test.name, func(t *testing.T) {
			document := syntheticSelectionDocument(t)
			selectionTargetMap(t, document, 0)["requested_url"] = test.raw
			if _, err := parseSelection(bytes.NewReader(selectionJSONBytes(t, document)), syntheticSelectionHosts); !errors.Is(err, ErrInvalidSelection) {
				t.Fatalf("parseSelection accepted %s: %v", test.name, err)
			}
		})
	}
}

func TestSelectionSeedCommandHasNoSyntheticSeamOrPrivateLogs(t *testing.T) {
	t.Setenv("SHORTED_ARCHIVE_SYNTHETIC_HOSTS", "1")
	for _, args := range [][]string{
		{"seed", "--selection", "private.json", "--synthetic-hosts"},
		{"seed", "--selection", "private.json", "--host-policy", "synthetic"},
		{"seed", "--selection", "private.json", "--discover"},
		{"seed", "--selection", "private.json", "--worklist", "private-worklist"},
		{"seed", "--selection", "private.json", "--replace"},
	} {
		dependencies := panicDependencies()
		dependencies.Seed = func(context.Context, SelectionRequest) error {
			t.Fatal("Seed called for forbidden selection input")
			return nil
		}
		if code := Run(context.Background(), args, dependencies); code == 0 {
			t.Fatalf("Run accepted forbidden seed arguments %v", args)
		}
	}

	document := syntheticSelectionDocument(t)
	selectionTargetMap(t, document, 0)["address_key"] = "synthetic-private-address-marker"
	selectionTargetMap(t, document, 0)["requested_url"] = "https://user:secret@rea.portal.invalid/property/synthetic-rea-101001"
	path := filepath.Join(t.TempDir(), "private-selection.json")
	if err := os.WriteFile(path, selectionJSONBytes(t, document), 0o600); err != nil {
		t.Fatal(err)
	}
	dependencies := panicDependencies()
	dependencies.Seed = func(_ context.Context, request SelectionRequest) error {
		data, err := os.ReadFile(request.SelectionPath)
		if err != nil {
			return err
		}
		_, err = parseSelection(bytes.NewReader(data), syntheticSelectionHosts)
		return err
	}
	var output bytes.Buffer
	dependencies.Writer = &output
	if code := Run(context.Background(), []string{"seed", "--selection", path}, dependencies); code == 0 {
		t.Fatal("Run accepted invalid private selection")
	}
	if output.String() != "class=operation_failed\n" {
		t.Fatalf("seed output = %q, want one closed class", output.String())
	}
	for _, private := range []string{"https://", "rea.portal.invalid", "synthetic-private-address-marker", "101001", "secret", path} {
		if strings.Contains(output.String(), private) {
			t.Fatalf("seed output leaked %q: %q", private, output.String())
		}
	}
}

func syntheticSelectionJSON(t *testing.T) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "..", "testdata", "synthetic-selection.json"))
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func syntheticSelectionDocument(t *testing.T) map[string]any {
	t.Helper()
	var document map[string]any
	if err := json.Unmarshal(syntheticSelectionJSON(t), &document); err != nil {
		t.Fatal(err)
	}
	return document
}

func productionSelectionDocument(t *testing.T) map[string]any {
	t.Helper()
	document := syntheticSelectionDocument(t)
	rea := selectionTargetMap(t, document, 0)
	rea["requested_url"] = "https://" + reaProductionHost + "/property/synthetic-rea-101001"
	rea["canonical_url"] = rea["requested_url"]
	domain := selectionTargetMap(t, document, 1)
	domain["requested_url"] = "https://" + domainProductionHost + "/listing/synthetic-domain-202002"
	domain["canonical_url"] = domain["requested_url"]
	return document
}

func selectionTargetMap(t *testing.T, document map[string]any, index int) map[string]any {
	t.Helper()
	targets, ok := document["targets"].([]any)
	if !ok || index >= len(targets) {
		t.Fatalf("invalid test targets: %#v", document["targets"])
	}
	target, ok := targets[index].(map[string]any)
	if !ok {
		t.Fatalf("invalid test target %d: %#v", index, targets[index])
	}
	return target
}

func selectionJSONBytes(t *testing.T, document map[string]any) []byte {
	t.Helper()
	data, err := json.Marshal(document)
	if err != nil {
		t.Fatal(err)
	}
	return data
}
