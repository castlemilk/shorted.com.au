package ledger

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"time"

	housingarchivev1 "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"google.golang.org/protobuf/proto"
)

var (
	// ErrInvalidExploration rejects anything other than a new, fixed-cap pair.
	ErrInvalidExploration = errors.New("invalid exploration selection")
	// ErrSeedChanged refuses mutation of durable membership or its requirements.
	ErrSeedChanged = errors.New("exploration selection is immutable")
)

// SeedExploration durably imports exactly one REA and one Domain target. It is
// transactional, performs no discovery or I/O beyond SQLite, and never copies
// smoke evidence between explorations.
func SeedExploration(ctx context.Context, db *DB, exploration *housingarchivev1.Exploration) error {
	return db.WriteTx(ctx, func(tx *sql.Tx) error {
		canonical, err := canonicalSeedExploration(exploration)
		if err != nil {
			if exploration != nil && exploration.GetExplorationId() != "" {
				var exists int
				if lookupErr := tx.QueryRow(`SELECT 1 FROM explorations WHERE exploration_id = ?`, exploration.GetExplorationId()).Scan(&exists); lookupErr == nil {
					return ErrSeedChanged
				} else if !errors.Is(lookupErr, sql.ErrNoRows) {
					return fmt.Errorf("inspect invalid exploration seed: %w", lookupErr)
				}
			}
			return err
		}
		allowedHostsJSON, err := json.Marshal(canonical.GetAllowedMediaHosts())
		if err != nil {
			return ErrInvalidExploration
		}

		stored, err := loadStoredSeed(tx, canonical.GetExplorationId())
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return fmt.Errorf("inspect existing exploration seed: %w", err)
		}
		if err == nil {
			if stored.allowedHostsJSON != string(allowedHostsJSON) || !proto.Equal(stored.caps, canonical.GetCaps()) {
				return ErrSeedChanged
			}
			matches, matchErr := storedMembershipMatches(tx, canonical)
			if matchErr != nil {
				return matchErr
			}
			if !matches {
				return ErrSeedChanged
			}
			return nil
		}

		caps := canonical.GetCaps()
		if _, err := tx.ExecContext(ctx, `INSERT INTO explorations (
			exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects,
			navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
			exploration_bytes, completion_revision, fencing_revision, created_at_unix_ms
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
			canonical.GetExplorationId(), string(allowedHostsJSON), caps.GetDetailBytes(), caps.GetMaxRedirects(),
			caps.GetNavigationTimeoutMs(), caps.GetInvocationTimeoutMs(), caps.GetMediaBytes(),
			caps.GetMaxDiscoveredEntries(), caps.GetExplorationBytes(), time.Now().UTC().UnixMilli(),
		); err != nil {
			return fmt.Errorf("insert exploration seed: %w", err)
		}
		for _, target := range canonical.GetTargets() {
			source := seedSourceName(target.GetSource())
			if _, err := tx.ExecContext(ctx, `INSERT INTO targets (
				target_id, source, listing_id, listing_pk, address_key, requested_url, canonical_url,
				active, licence_warning, identity_warning, expect_photos, expect_floorplan
			) VALUES (?, ?, ?, NULL, ?, ?, ?, 1, ?, ?, ?, ?)`,
				target.GetTargetId(), source, target.GetListingId(), target.GetAddressKey(),
				target.GetRequestedUrl(), target.GetCanonicalUrl(), target.GetLicenceWarning(),
				target.GetIdentityWarning(), target.GetExpectPhotos(), target.GetExpectFloorplan(),
			); err != nil {
				return fmt.Errorf("insert exploration target: %w", err)
			}
			if _, err := tx.ExecContext(ctx, `INSERT INTO exploration_targets (
				exploration_id, target_id, smoke_run_id, smoke_sequence, exact_identity,
				non_empty_body, non_empty_metadata, media_discovery, photos_expected,
				photos_satisfied, floorplan_expected, floorplan_satisfied,
				required_assets_terminal, smoke_passed
			) VALUES (?, ?, NULL, NULL, 0, 0, 0, 'uncertain', ?, 0, ?, 0, 0, 0)`,
				canonical.GetExplorationId(), target.GetTargetId(), target.GetExpectPhotos(), target.GetExpectFloorplan(),
			); err != nil {
				return fmt.Errorf("insert exploration membership: %w", err)
			}
		}
		return nil
	})
}

type storedSeed struct {
	allowedHostsJSON string
	caps             *housingarchivev1.ArchiveCaps
}

func loadStoredSeed(tx *sql.Tx, explorationID string) (*storedSeed, error) {
	stored := &storedSeed{caps: &housingarchivev1.ArchiveCaps{}}
	if err := tx.QueryRow(`SELECT allowed_media_hosts_json, detail_bytes, max_redirects,
		navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
		exploration_bytes FROM explorations WHERE exploration_id = ?`, explorationID).Scan(
		&stored.allowedHostsJSON, &stored.caps.DetailBytes, &stored.caps.MaxRedirects,
		&stored.caps.NavigationTimeoutMs, &stored.caps.InvocationTimeoutMs,
		&stored.caps.MediaBytes, &stored.caps.MaxDiscoveredEntries, &stored.caps.ExplorationBytes,
	); err != nil {
		return nil, err
	}
	return stored, nil
}

func storedMembershipMatches(tx *sql.Tx, exploration *housingarchivev1.Exploration) (bool, error) {
	rows, err := tx.Query(`SELECT t.target_id, t.source, t.listing_id, t.listing_pk,
		t.address_key, t.requested_url, t.canonical_url, t.active, t.licence_warning,
		t.identity_warning, t.expect_photos, t.expect_floorplan,
		m.photos_expected, m.floorplan_expected
		FROM exploration_targets m JOIN targets t ON t.target_id = m.target_id
		WHERE m.exploration_id = ?`, exploration.GetExplorationId())
	if err != nil {
		return false, fmt.Errorf("read exploration membership: %w", err)
	}
	defer func() { _ = rows.Close() }()

	storedTargets := make([]*housingarchivev1.ArchiveTarget, 0, 2)
	for rows.Next() {
		target := &housingarchivev1.ArchiveTarget{}
		var source string
		var listingPK sql.NullInt64
		var photosExpected, floorplanExpected bool
		if err := rows.Scan(&target.TargetId, &source, &target.ListingId, &listingPK,
			&target.AddressKey, &target.RequestedUrl, &target.CanonicalUrl, &target.Active,
			&target.LicenceWarning, &target.IdentityWarning, &target.ExpectPhotos, &target.ExpectFloorplan,
			&photosExpected, &floorplanExpected); err != nil {
			return false, fmt.Errorf("decode exploration membership: %w", err)
		}
		if listingPK.Valid || photosExpected != target.GetExpectPhotos() || floorplanExpected != target.GetExpectFloorplan() {
			return false, nil
		}
		switch source {
		case "rea":
			target.Source = housingarchivev1.Source_SOURCE_REA
		case "domain":
			target.Source = housingarchivev1.Source_SOURCE_DOMAIN
		default:
			return false, nil
		}
		storedTargets = append(storedTargets, target)
	}
	if err := rows.Err(); err != nil {
		return false, fmt.Errorf("read exploration membership rows: %w", err)
	}
	if len(storedTargets) != 2 {
		return false, nil
	}
	sort.Slice(storedTargets, func(i, j int) bool {
		return storedTargets[i].GetSource() < storedTargets[j].GetSource()
	})
	for index, target := range storedTargets {
		if !proto.Equal(target, exploration.GetTargets()[index]) {
			return false, nil
		}
	}
	return true, nil
}

func canonicalSeedExploration(exploration *housingarchivev1.Exploration) (*housingarchivev1.Exploration, error) {
	if exploration == nil || exploration.GetExplorationId() == "" || exploration.GetCompletionRevision() != 0 ||
		exploration.GetCreatedAtUnixMs() != 0 || len(exploration.GetSmokeEvidence()) != 0 ||
		len(exploration.GetAllowedMediaHosts()) == 0 || len(exploration.GetTargets()) != 2 ||
		!fixedSeedCaps(exploration.GetCaps()) {
		return nil, ErrInvalidExploration
	}
	canonical := proto.Clone(exploration).(*housingarchivev1.Exploration)
	sort.Strings(canonical.AllowedMediaHosts)
	hosts := make(map[string]struct{}, len(canonical.GetAllowedMediaHosts()))
	for _, host := range canonical.GetAllowedMediaHosts() {
		if host == "" {
			return nil, ErrInvalidExploration
		}
		if _, duplicate := hosts[host]; duplicate {
			return nil, ErrInvalidExploration
		}
		hosts[host] = struct{}{}
	}

	targetIDs := make(map[string]struct{}, 2)
	listingIdentities := make(map[string]struct{}, 2)
	sources := make(map[housingarchivev1.Source]struct{}, 2)
	for _, target := range canonical.GetTargets() {
		if target == nil || target.GetTargetId() == "" || target.GetListingId() == "" ||
			target.GetRequestedUrl() == "" || target.GetCanonicalUrl() == "" || !target.GetActive() ||
			target.ListingPk != nil || (target.GetSource() != housingarchivev1.Source_SOURCE_REA &&
			target.GetSource() != housingarchivev1.Source_SOURCE_DOMAIN) {
			return nil, ErrInvalidExploration
		}
		if _, duplicate := targetIDs[target.GetTargetId()]; duplicate {
			return nil, ErrInvalidExploration
		}
		targetIDs[target.GetTargetId()] = struct{}{}
		if _, duplicate := sources[target.GetSource()]; duplicate {
			return nil, ErrInvalidExploration
		}
		sources[target.GetSource()] = struct{}{}
		identity := seedSourceName(target.GetSource()) + "\x00" + target.GetListingId()
		if _, duplicate := listingIdentities[identity]; duplicate {
			return nil, ErrInvalidExploration
		}
		listingIdentities[identity] = struct{}{}
	}
	if len(sources) != 2 {
		return nil, ErrInvalidExploration
	}
	sort.Slice(canonical.Targets, func(i, j int) bool {
		return canonical.Targets[i].GetSource() < canonical.Targets[j].GetSource()
	})
	return canonical, nil
}

func fixedSeedCaps(caps *housingarchivev1.ArchiveCaps) bool {
	return caps != nil && caps.GetDetailBytes() == 10*1024*1024 && caps.GetMaxRedirects() == 5 &&
		caps.GetNavigationTimeoutMs() == 120000 && caps.GetInvocationTimeoutMs() == 3600000 &&
		caps.GetMediaBytes() == 25*1024*1024 && caps.GetMaxDiscoveredEntries() == 100 &&
		caps.GetExplorationBytes() == 500*1024*1024
}

func seedSourceName(source housingarchivev1.Source) string {
	if source == housingarchivev1.Source_SOURCE_REA {
		return "rea"
	}
	if source == housingarchivev1.Source_SOURCE_DOMAIN {
		return "domain"
	}
	return ""
}
