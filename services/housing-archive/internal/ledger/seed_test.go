package ledger

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	housingarchivev1 "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"google.golang.org/protobuf/proto"
)

func TestSeedPersistsExactlyTwoTargetsWithFixedCapsAndEmptyEvidence(t *testing.T) {
	db, _, _ := newTestLedger(t)
	exploration := validSeedExploration("synthetic-exploration-001", 0)
	if err := SeedExploration(context.Background(), db, exploration); err != nil {
		t.Fatalf("SeedExploration: %v", err)
	}

	var allowedJSON string
	var detailBytes, navigationMS, invocationMS, mediaBytes, explorationBytes int64
	var redirects, discovered int
	var completion, fencing, created int64
	if err := db.QueryRow(`SELECT allowed_media_hosts_json, detail_bytes, max_redirects,
		navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
		exploration_bytes, completion_revision, fencing_revision, created_at_unix_ms
		FROM explorations WHERE exploration_id = ?`, exploration.GetExplorationId()).Scan(
		&allowedJSON, &detailBytes, &redirects, &navigationMS, &invocationMS,
		&mediaBytes, &discovered, &explorationBytes, &completion, &fencing, &created,
	); err != nil {
		t.Fatal(err)
	}
	var allowedHosts []string
	if err := json.Unmarshal([]byte(allowedJSON), &allowedHosts); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(allowedHosts, exploration.GetAllowedMediaHosts()) {
		t.Fatalf("persisted media hosts = %v, want %v", allowedHosts, exploration.GetAllowedMediaHosts())
	}
	if detailBytes != 10*1024*1024 || redirects != 5 || navigationMS != 120000 ||
		invocationMS != 3600000 || mediaBytes != 25*1024*1024 || discovered != 100 ||
		explorationBytes != 500*1024*1024 {
		t.Fatalf("persisted caps differ: detail=%d redirects=%d navigation=%d invocation=%d media=%d entries=%d exploration=%d",
			detailBytes, redirects, navigationMS, invocationMS, mediaBytes, discovered, explorationBytes)
	}
	if completion != 0 || fencing != 0 || created <= 0 {
		t.Fatalf("new exploration state completion=%d fencing=%d created=%d", completion, fencing, created)
	}

	rows, err := db.Query(`SELECT t.target_id, t.source, t.listing_id, t.listing_pk,
		t.address_key, t.requested_url, t.canonical_url, t.active, t.licence_warning,
		t.identity_warning, t.expect_photos, t.expect_floorplan,
		m.photos_expected, m.floorplan_expected,
		m.smoke_run_id, m.smoke_sequence, m.exact_identity, m.non_empty_body,
		m.non_empty_metadata, m.media_discovery, m.photos_satisfied,
		m.floorplan_satisfied, m.required_assets_terminal, m.smoke_passed
		FROM exploration_targets m JOIN targets t ON t.target_id = m.target_id
		WHERE m.exploration_id = ? ORDER BY t.source`, exploration.GetExplorationId())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = rows.Close() }()
	members := 0
	sources := map[string]bool{}
	for rows.Next() {
		members++
		var targetID, source, listingID, addressKey, requestedURL, canonicalURL string
		var licenceWarning, identityWarning, mediaDiscovery string
		var listingPK sql.NullInt64
		var smokeRunID sql.NullString
		var smokeSequence sql.NullInt64
		var active, expectPhotos, expectFloorplan, photosExpected, floorplanExpected bool
		var exactIdentity, nonEmptyBody, nonEmptyMetadata, photosSatisfied bool
		var floorplanSatisfied, assetsTerminal, smokePassed bool
		if err := rows.Scan(&targetID, &source, &listingID, &listingPK, &addressKey,
			&requestedURL, &canonicalURL, &active, &licenceWarning, &identityWarning,
			&expectPhotos, &expectFloorplan, &photosExpected, &floorplanExpected,
			&smokeRunID, &smokeSequence, &exactIdentity, &nonEmptyBody, &nonEmptyMetadata,
			&mediaDiscovery, &photosSatisfied, &floorplanSatisfied, &assetsTerminal, &smokePassed); err != nil {
			t.Fatal(err)
		}
		// listing_pk is checked separately to prove no property PID was persisted.
		_ = listingPK
		sources[source] = true
		want := findSeedTarget(t, exploration, source)
		if targetID != want.GetTargetId() || listingID != want.GetListingId() ||
			addressKey != want.GetAddressKey() || requestedURL != want.GetRequestedUrl() ||
			canonicalURL != want.GetCanonicalUrl() || !active ||
			licenceWarning != want.GetLicenceWarning() || identityWarning != want.GetIdentityWarning() ||
			expectPhotos != want.GetExpectPhotos() || expectFloorplan != want.GetExpectFloorplan() ||
			photosExpected != want.GetExpectPhotos() || floorplanExpected != want.GetExpectFloorplan() {
			t.Fatalf("persisted %s target differs: target=%q listing=%q expectations=(%v,%v)/(%v,%v)",
				source, targetID, listingID, expectPhotos, expectFloorplan, photosExpected, floorplanExpected)
		}
		if smokeRunID.Valid || smokeSequence.Valid || exactIdentity || nonEmptyBody || nonEmptyMetadata ||
			mediaDiscovery != "uncertain" || photosSatisfied || floorplanSatisfied || assetsTerminal || smokePassed {
			t.Fatalf("new %s member has smoke evidence", source)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if members != 2 || !sources["rea"] || !sources["domain"] {
		t.Fatalf("members = %d sources = %v, want exactly one REA and one Domain", members, sources)
	}

	var domainFloorplan bool
	if err := db.QueryRow(`SELECT m.floorplan_expected FROM exploration_targets m
		JOIN targets t ON t.target_id = m.target_id
		WHERE m.exploration_id = ? AND t.source = 'domain'`, exploration.GetExplorationId()).Scan(&domainFloorplan); err != nil {
		t.Fatal(err)
	}
	if domainFloorplan {
		t.Fatal("photos-only Domain target inherited a pair-wide floorplan requirement")
	}
	var listingPKs int
	if err := db.QueryRow(`SELECT count(*) FROM targets WHERE listing_pk IS NOT NULL`).Scan(&listingPKs); err != nil {
		t.Fatal(err)
	}
	if listingPKs != 0 {
		t.Fatalf("seed persisted %d property PIDs", listingPKs)
	}
	for _, table := range []string{"runs", "fetch_observations", "listing_snapshots", "artifacts", "media_links"} {
		var count int
		if err := db.QueryRow(`SELECT count(*) FROM ` + table).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 0 {
			t.Fatalf("seed created %d rows in %s", count, table)
		}
	}
}

func TestSeedRepeatedIdenticalSelectionIsIdempotent(t *testing.T) {
	db, _, _ := newTestLedger(t)
	exploration := validSeedExploration("synthetic-exploration-001", 0)
	if err := SeedExploration(context.Background(), db, exploration); err != nil {
		t.Fatal(err)
	}
	var createdBefore int64
	if err := db.QueryRow(`SELECT created_at_unix_ms FROM explorations WHERE exploration_id = ?`, exploration.GetExplorationId()).Scan(&createdBefore); err != nil {
		t.Fatal(err)
	}
	for range 3 {
		if err := SeedExploration(context.Background(), db, cloneSeedExploration(exploration)); err != nil {
			t.Fatalf("identical SeedExploration: %v", err)
		}
	}
	var explorations, targets, members int
	var createdAfter int64
	if err := db.QueryRow(`SELECT (SELECT count(*) FROM explorations),
		(SELECT count(*) FROM targets), (SELECT count(*) FROM exploration_targets),
		(SELECT created_at_unix_ms FROM explorations WHERE exploration_id = ?)`, exploration.GetExplorationId()).Scan(
		&explorations, &targets, &members, &createdAfter,
	); err != nil {
		t.Fatal(err)
	}
	if explorations != 1 || targets != 2 || members != 2 || createdAfter != createdBefore {
		t.Fatalf("idempotent counts exploration=%d targets=%d members=%d created=%d/%d",
			explorations, targets, members, createdBefore, createdAfter)
	}
}

func TestSeedRefusesChangedMembershipWithoutMutatingExploration(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(*housingarchivev1.Exploration)
	}{
		{name: "target ID", mutate: func(e *housingarchivev1.Exploration) { findSeedTarget(t, e, "rea").TargetId = "replacement-rea" }},
		{name: "listing identity", mutate: func(e *housingarchivev1.Exploration) { findSeedTarget(t, e, "rea").ListingId = "999001" }},
		{name: "source membership", mutate: func(e *housingarchivev1.Exploration) {
			findSeedTarget(t, e, "rea").Source = housingarchivev1.Source_SOURCE_DOMAIN
		}},
		{name: "canonical URL", mutate: func(e *housingarchivev1.Exploration) { findSeedTarget(t, e, "rea").CanonicalUrl += "-changed" }},
		{name: "photo expectation", mutate: func(e *housingarchivev1.Exploration) { findSeedTarget(t, e, "domain").ExpectPhotos = false }},
		{name: "floorplan expectation", mutate: func(e *housingarchivev1.Exploration) { findSeedTarget(t, e, "domain").ExpectFloorplan = true }},
		{name: "licence warning", mutate: func(e *housingarchivev1.Exploration) { findSeedTarget(t, e, "rea").LicenceWarning = "changed" }},
		{name: "identity warning", mutate: func(e *housingarchivev1.Exploration) { findSeedTarget(t, e, "rea").IdentityWarning = "changed" }},
		{name: "media hosts", mutate: func(e *housingarchivev1.Exploration) {
			e.AllowedMediaHosts = append(e.AllowedMediaHosts, "other.invalid")
		}},
		{name: "caps", mutate: func(e *housingarchivev1.Exploration) { e.Caps.DetailBytes++ }},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			db, _, _ := newTestLedger(t)
			original := validSeedExploration("synthetic-exploration-001", 0)
			if err := SeedExploration(context.Background(), db, original); err != nil {
				t.Fatal(err)
			}
			changed := cloneSeedExploration(original)
			test.mutate(changed)
			if err := SeedExploration(context.Background(), db, changed); !errors.Is(err, ErrSeedChanged) {
				t.Fatalf("changed membership error = %v, want ErrSeedChanged", err)
			}
			var targets, members int
			if err := db.QueryRow(`SELECT (SELECT count(*) FROM targets), (SELECT count(*) FROM exploration_targets)`).Scan(&targets, &members); err != nil {
				t.Fatal(err)
			}
			if targets != 2 || members != 2 {
				t.Fatalf("refused replacement mutated counts: targets=%d members=%d", targets, members)
			}
			var storedTargetID, storedListingID, storedCanonical, storedLicence, storedIdentity string
			var expectPhotos, expectFloorplan bool
			if err := db.QueryRow(`SELECT target_id, listing_id, canonical_url, licence_warning,
				identity_warning, expect_photos, expect_floorplan FROM targets WHERE source = 'rea'`).Scan(
				&storedTargetID, &storedListingID, &storedCanonical, &storedLicence, &storedIdentity, &expectPhotos, &expectFloorplan,
			); err != nil {
				t.Fatal(err)
			}
			want := findSeedTarget(t, original, "rea")
			if storedTargetID != want.GetTargetId() || storedListingID != want.GetListingId() ||
				storedCanonical != want.GetCanonicalUrl() || storedLicence != want.GetLicenceWarning() ||
				storedIdentity != want.GetIdentityWarning() || expectPhotos != want.GetExpectPhotos() ||
				expectFloorplan != want.GetExpectFloorplan() {
				t.Fatal("refused replacement mutated the durable REA target")
			}
		})
	}
}

func TestSeedReplacementUsesNewExplorationWithoutEvidenceTransfer(t *testing.T) {
	db, _, _ := newTestLedger(t)
	original := validSeedExploration("synthetic-exploration-001", 0)
	if err := SeedExploration(context.Background(), db, original); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE explorations SET completion_revision = 7 WHERE exploration_id = ?`, original.GetExplorationId()); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE exploration_targets SET smoke_passed = 1, exact_identity = 1,
		non_empty_body = 1, non_empty_metadata = 1, media_discovery = 'complete',
		photos_satisfied = 1, required_assets_terminal = 1 WHERE exploration_id = ?`, original.GetExplorationId()); err != nil {
		t.Fatal(err)
	}

	replacement := validSeedExploration("synthetic-exploration-002", 10)
	if err := SeedExploration(context.Background(), db, replacement); err != nil {
		t.Fatalf("explicit replacement exploration: %v", err)
	}
	var explorations, targets, members int
	if err := db.QueryRow(`SELECT (SELECT count(*) FROM explorations), (SELECT count(*) FROM targets),
		(SELECT count(*) FROM exploration_targets)`).Scan(&explorations, &targets, &members); err != nil {
		t.Fatal(err)
	}
	if explorations != 2 || targets != 4 || members != 4 {
		t.Fatalf("replacement counts explorations=%d targets=%d members=%d", explorations, targets, members)
	}
	var oldCompletion, newCompletion int64
	var oldEvidence, newEvidence int
	if err := db.QueryRow(`SELECT
		(SELECT completion_revision FROM explorations WHERE exploration_id = ?),
		(SELECT completion_revision FROM explorations WHERE exploration_id = ?),
		(SELECT count(*) FROM exploration_targets WHERE exploration_id = ? AND smoke_passed = 1),
		(SELECT count(*) FROM exploration_targets WHERE exploration_id = ? AND smoke_passed = 1)`,
		original.GetExplorationId(), replacement.GetExplorationId(), original.GetExplorationId(), replacement.GetExplorationId()).Scan(
		&oldCompletion, &newCompletion, &oldEvidence, &newEvidence,
	); err != nil {
		t.Fatal(err)
	}
	if oldCompletion != 7 || newCompletion != 0 || oldEvidence != 2 || newEvidence != 0 {
		t.Fatalf("evidence transferred or old evidence lost: completion=%d/%d evidence=%d/%d",
			oldCompletion, newCompletion, oldEvidence, newEvidence)
	}
}

func TestSeedRejectsInvalidExplorationBeforeWriting(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(*housingarchivev1.Exploration)
	}{
		{name: "missing caps", mutate: func(e *housingarchivev1.Exploration) { e.Caps = nil }},
		{name: "cap override", mutate: func(e *housingarchivev1.Exploration) { e.Caps.ExplorationBytes-- }},
		{name: "missing media hosts", mutate: func(e *housingarchivev1.Exploration) { e.AllowedMediaHosts = nil }},
		{name: "one target", mutate: func(e *housingarchivev1.Exploration) { e.Targets = e.Targets[:1] }},
		{name: "extra target", mutate: func(e *housingarchivev1.Exploration) { e.Targets = append(e.Targets, cloneSeedTarget(e.Targets[0])) }},
		{name: "two REA targets", mutate: func(e *housingarchivev1.Exploration) {
			findSeedTarget(t, e, "domain").Source = housingarchivev1.Source_SOURCE_REA
		}},
		{name: "inactive", mutate: func(e *housingarchivev1.Exploration) { findSeedTarget(t, e, "rea").Active = false }},
		{name: "property PID", mutate: func(e *housingarchivev1.Exploration) { findSeedTarget(t, e, "rea").ListingPk = proto.Int64(42) }},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			db, _, _ := newTestLedger(t)
			exploration := validSeedExploration("synthetic-exploration-001", 0)
			test.mutate(exploration)
			if err := SeedExploration(context.Background(), db, exploration); !errors.Is(err, ErrInvalidExploration) {
				t.Fatalf("SeedExploration invalid input error = %v", err)
			}
			var count int
			if err := db.QueryRow(`SELECT (SELECT count(*) FROM explorations) + (SELECT count(*) FROM targets)`).Scan(&count); err != nil {
				t.Fatal(err)
			}
			if count != 0 {
				t.Fatalf("invalid seed wrote %d exploration/target rows", count)
			}
		})
	}
}

func validSeedExploration(id string, offset int64) *housingarchivev1.Exploration {
	reaID := 101001 + offset
	domainID := 202002 + offset
	reaTargetID := "synthetic-rea-001"
	domainTargetID := "synthetic-domain-001"
	if offset != 0 {
		reaTargetID += "-" + int64String(offset)
		domainTargetID += "-" + int64String(offset)
	}
	return &housingarchivev1.Exploration{
		ExplorationId:     id,
		AllowedMediaHosts: []string{"photos.domain.invalid", "photos.rea.invalid"},
		Caps: &housingarchivev1.ArchiveCaps{
			DetailBytes:          10 * 1024 * 1024,
			MaxRedirects:         5,
			NavigationTimeoutMs:  120000,
			InvocationTimeoutMs:  3600000,
			MediaBytes:           25 * 1024 * 1024,
			MaxDiscoveredEntries: 100,
			ExplorationBytes:     500 * 1024 * 1024,
		},
		Targets: []*housingarchivev1.ArchiveTarget{
			{
				TargetId: reaTargetID, Source: housingarchivev1.Source_SOURCE_REA,
				ListingId: int64String(reaID), AddressKey: "synthetic-address-rea",
				RequestedUrl: "https://rea.portal.invalid/property/synthetic-rea-" + int64String(reaID),
				CanonicalUrl: "https://rea.portal.invalid/property/synthetic-rea-" + int64String(reaID),
				Active:       true, LicenceWarning: "synthetic REA licence warning", IdentityWarning: "synthetic REA identity warning",
				ExpectPhotos: true, ExpectFloorplan: true,
			},
			{
				TargetId: domainTargetID, Source: housingarchivev1.Source_SOURCE_DOMAIN,
				ListingId: int64String(domainID), AddressKey: "synthetic-address-domain",
				RequestedUrl: "https://domain.portal.invalid/listing/synthetic-domain-" + int64String(domainID),
				CanonicalUrl: "https://domain.portal.invalid/listing/synthetic-domain-" + int64String(domainID),
				Active:       true, LicenceWarning: "synthetic Domain licence warning", IdentityWarning: "synthetic Domain identity warning",
				ExpectPhotos: true, ExpectFloorplan: false,
			},
		},
	}
}

func cloneSeedExploration(exploration *housingarchivev1.Exploration) *housingarchivev1.Exploration {
	return proto.Clone(exploration).(*housingarchivev1.Exploration)
}

func cloneSeedTarget(target *housingarchivev1.ArchiveTarget) *housingarchivev1.ArchiveTarget {
	return proto.Clone(target).(*housingarchivev1.ArchiveTarget)
}

func findSeedTarget(t *testing.T, exploration *housingarchivev1.Exploration, source string) *housingarchivev1.ArchiveTarget {
	t.Helper()
	want := housingarchivev1.Source_SOURCE_REA
	if source == "domain" {
		want = housingarchivev1.Source_SOURCE_DOMAIN
	}
	for _, target := range exploration.GetTargets() {
		if target.GetSource() == want {
			return target
		}
	}
	t.Fatalf("source %s missing from %#v", source, exploration.GetTargets())
	return nil
}

func int64String(value int64) string {
	if value == 0 {
		return "0"
	}
	var buffer [32]byte
	position := len(buffer)
	for value > 0 {
		position--
		buffer[position] = byte('0' + value%10)
		value /= 10
	}
	return string(buffer[position:])
}
