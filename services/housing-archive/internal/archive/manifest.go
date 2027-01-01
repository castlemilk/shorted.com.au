package archive

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/klauspost/compress/zstd"
	"google.golang.org/protobuf/encoding/protojson"
	protobuf "google.golang.org/protobuf/proto"
)

// FinalizeRequest binds one exploration's completion to its persisted second
// successful target run. Lock is the independent archive writer lock; DB writes
// additionally use SQLite's BEGIN IMMEDIATE fencing transaction.
type FinalizeRequest struct {
	Root          *privatefs.Root
	DB            *ledger.DB
	Lock          WriterExclusion
	ExplorationID string
	RunID         string
	Now           func() time.Time

	// These boundaries support synthetic crash/failure tests. Production leaves
	// them nil. AfterPreFinal runs before finalized state is committed; AfterDone
	// runs after atomic done publication and before final verification.
	AfterPreFinal func() error
	AfterDone     func() error
}

type manifestMember struct {
	target      *proto.ArchiveTarget
	evidence    *proto.TargetSmokeEvidence
	outcome     *proto.TargetRunOutcome
	runToken    int64
	runRevision int64
}

// Finalize publishes manifest -> finalized ledger state -> done in that order.
// The independent writer lock is held across filesystem and ledger operations.
// A finalized ledger row without its done marker deliberately fails every later
// ordinary verification mode rather than being silently repaired.
func Finalize(ctx context.Context, request FinalizeRequest) (VerifyReport, error) {
	return finalizeWithDependencies(ctx, request, finalizeDependencies{})
}

type finalizeDependencies struct {
	verifyIntegrity func(context.Context, verificationQuerier) error
}

func finalizeWithDependencies(ctx context.Context, request FinalizeRequest, dependencies finalizeDependencies) (VerifyReport, error) {
	if dependencies.verifyIntegrity == nil {
		dependencies.verifyIntegrity = verifyManifestLedgerIntegrity
	}
	var report VerifyReport
	if request.Root == nil || request.DB == nil || request.DB.DB == nil || request.Lock == nil ||
		request.ExplorationID == "" || request.RunID == "" {
		return report, verificationFailed()
	}
	if err := request.Lock.Acquire(ctx); err != nil {
		return report, verificationFailed()
	}
	owned := true
	defer func() {
		if owned {
			_ = request.Lock.Release()
		}
	}()
	if err := ledger.VerifyIntegrity(ctx, request.DB); err != nil {
		return report, verificationFailed()
	}
	now := request.Now
	if now == nil {
		now = time.Now
	}

	var manifest *proto.RunManifest
	var manifestSHA string
	err := request.DB.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := checkCleanupExclusion(ctx, tx); err != nil {
			return err
		}
		var err error
		manifest, err = buildRunManifest(ctx, tx, request.ExplorationID, request.RunID)
		if err != nil {
			return err
		}
		var secondRunToken int64
		if err := tx.QueryRowContext(ctx, `SELECT fencing_token FROM runs WHERE run_id = ? AND exploration_id = ?`,
			request.RunID, request.ExplorationID).Scan(&secondRunToken); err != nil {
			return err
		}
		compressed, err := encodeManifest(manifest)
		if err != nil {
			return err
		}
		digest := sha256.Sum256(compressed)
		manifestSHA = hex.EncodeToString(digest[:])
		if err := privatefs.WriteAtomic(request.Root, "manifests/"+request.RunID+".protojson.zst", compressed); err != nil {
			return err
		}
		report, err = verifyArchive(ctx, VerifyRequest{
			Root: request.Root, ExplorationID: request.ExplorationID, RunID: request.RunID, Mode: VerifyPreFinal,
		}, tx)
		if err != nil {
			return err
		}
		if err := dependencies.verifyIntegrity(ctx, tx); err != nil {
			return err
		}
		if request.AfterPreFinal != nil {
			if err := request.AfterPreFinal(); err != nil {
				return err
			}
		}
		revision := int64(manifest.GetCompletionRevision())
		result, err := tx.ExecContext(ctx, `UPDATE runs SET completion_revision = ?
			WHERE run_id = ? AND exploration_id = ? AND fencing_token = ?
			AND state = 'succeeded' AND completion_revision = 0`,
			revision, request.RunID, request.ExplorationID, secondRunToken)
		if err != nil {
			return err
		}
		if changed, err := result.RowsAffected(); err != nil || changed != 1 {
			return ledger.ErrFenced
		}
		result, err = tx.ExecContext(ctx, `UPDATE explorations SET completion_revision = ?
			WHERE exploration_id = ? AND completion_revision = 0 AND fencing_revision = ?`,
			revision, request.ExplorationID, secondRunToken)
		if err != nil {
			return err
		}
		if changed, err := result.RowsAffected(); err != nil || changed != 1 {
			return ledger.ErrFenced
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO run_finalizations (
			exploration_id, final_run_id, first_run_id, second_run_id,
			manifest_sha256, revision, finalized_at_unix_ms
		) VALUES (?, ?, ?, ?, ?, ?, ?)`, request.ExplorationID, request.RunID,
			manifest.GetContributingRunIds()[0], request.RunID, manifestSHA, revision, now().UTC().UnixMilli())
		return err
	})
	if err != nil {
		return report, verificationFailed()
	}

	revision := manifest.GetCompletionRevision()
	done, err := json.Marshal(runDone{
		RunID: request.RunID, ManifestSHA256: manifestSHA, CompletionRevision: &revision,
	})
	if err != nil {
		return report, verificationFailed()
	}
	if err := privatefs.WriteAtomic(request.Root, "runs/"+request.RunID+".done", done); err != nil {
		return report, verificationFailed()
	}
	if request.AfterDone != nil {
		if err := request.AfterDone(); err != nil {
			return report, verificationFailed()
		}
	}
	if err := dependencies.verifyIntegrity(ctx, request.DB); err != nil {
		return report, verificationFailed()
	}
	report, err = verifyArchive(ctx, VerifyRequest{
		Root: request.Root, ExplorationID: request.ExplorationID, RunID: request.RunID, Mode: VerifyFinal,
	}, request.DB)
	if err != nil {
		return report, verificationFailed()
	}
	if err := request.Lock.Release(); err != nil {
		owned = false
		return report, verificationFailed()
	}
	owned = false
	return report, nil
}

// verifyManifestLedgerIntegrity runs through the caller's transaction or
// committed ledger handle. It deliberately performs no repair or checkpoint.
func verifyManifestLedgerIntegrity(ctx context.Context, db verificationQuerier) error {
	if db == nil {
		return errors.New("nil manifest ledger integrity querier")
	}
	rows, err := db.QueryContext(ctx, `PRAGMA integrity_check`)
	if err != nil {
		return fmt.Errorf("run manifest SQLite integrity_check: %w", err)
	}
	valid := false
	for rows.Next() {
		var result string
		if err := rows.Scan(&result); err != nil {
			_ = rows.Close()
			return fmt.Errorf("read manifest SQLite integrity_check: %w", err)
		}
		if result != "ok" {
			_ = rows.Close()
			return errors.New("manifest SQLite integrity_check failed")
		}
		if valid {
			_ = rows.Close()
			return errors.New("manifest SQLite integrity_check returned multiple successful rows")
		}
		valid = true
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return fmt.Errorf("finish manifest SQLite integrity_check: %w", err)
	}
	if !valid {
		return errors.New("manifest SQLite integrity_check returned no result")
	}

	foreignRows, err := db.QueryContext(ctx, `PRAGMA foreign_key_check`)
	if err != nil {
		return fmt.Errorf("run manifest SQLite foreign_key_check: %w", err)
	}
	if foreignRows.Next() {
		_ = foreignRows.Close()
		return errors.New("manifest SQLite foreign_key_check failed")
	}
	if err := errors.Join(foreignRows.Err(), foreignRows.Close()); err != nil {
		return fmt.Errorf("finish manifest SQLite foreign_key_check: %w", err)
	}
	return nil
}

func encodeManifest(manifest *proto.RunManifest, options ...protojson.MarshalOptions) ([]byte, error) {
	if manifest == nil || len(options) > 1 {
		return nil, errors.New("invalid run manifest encoding options")
	}
	marshalOptions := protojson.MarshalOptions{UseProtoNames: true}
	if len(options) == 1 {
		marshalOptions = options[0]
	}
	encoded, err := marshalOptions.Marshal(manifest)
	if err != nil {
		return nil, err
	}
	// Protojson whitespace is not a durable encoding contract. Compact the JSON
	// before compression so build-dependent indentation cannot change the SHA.
	var normalized bytes.Buffer
	if err := json.Compact(&normalized, encoded); err != nil {
		return nil, err
	}
	var compressed bytes.Buffer
	encoder, err := zstd.NewWriter(&compressed, zstd.WithEncoderConcurrency(1))
	if err != nil {
		return nil, err
	}
	if _, err := encoder.Write(normalized.Bytes()); err != nil {
		_ = encoder.Close()
		return nil, err
	}
	if err := encoder.Close(); err != nil {
		return nil, err
	}
	return compressed.Bytes(), nil
}

func buildRunManifest(ctx context.Context, db verificationQuerier, explorationID, runID string) (*proto.RunManifest, error) {
	manifest := &proto.RunManifest{
		RunId: runID, ExplorationId: explorationID, Caps: &proto.ArchiveCaps{}, OutcomeCounts: map[string]uint64{},
	}
	var fencingRevision, completionRevision int64
	if err := db.QueryRowContext(ctx, `SELECT detail_bytes, max_redirects, navigation_timeout_ms,
		invocation_timeout_ms, media_bytes, max_discovered_entries, exploration_bytes,
		fencing_revision, completion_revision FROM explorations WHERE exploration_id = ?`, explorationID).Scan(
		&manifest.Caps.DetailBytes, &manifest.Caps.MaxRedirects, &manifest.Caps.NavigationTimeoutMs,
		&manifest.Caps.InvocationTimeoutMs, &manifest.Caps.MediaBytes, &manifest.Caps.MaxDiscoveredEntries,
		&manifest.Caps.ExplorationBytes, &fencingRevision, &completionRevision); err != nil {
		return nil, err
	}
	if completionRevision != 0 || !fixedManifestCaps(manifest.GetCaps()) {
		return nil, errors.New("exploration is already finalized or has non-fixed caps")
	}
	var existingFinalizations int
	if err := db.QueryRowContext(ctx, `SELECT count(*) FROM run_finalizations WHERE exploration_id = ?`, explorationID).Scan(&existingFinalizations); err != nil {
		return nil, err
	}
	if existingFinalizations != 0 {
		return nil, errors.New("exploration already has a finalization")
	}
	manifest.CompletionRevision = uint64(completionRevision + 1)

	rows, err := db.QueryContext(ctx, `SELECT
		t.target_id, t.source, t.listing_id, t.listing_pk, t.address_key, t.requested_url,
		t.canonical_url, t.active, t.licence_warning, t.identity_warning,
		t.expect_photos, t.expect_floorplan, t.media_hosts_json,
		m.smoke_run_id, m.smoke_sequence, m.exact_identity, m.non_empty_body,
		m.non_empty_metadata, m.media_discovery, m.photos_expected, m.photos_satisfied,
		m.floorplan_expected, m.floorplan_satisfied, m.required_assets_terminal, m.smoke_passed
		FROM exploration_targets m JOIN targets t ON t.target_id = m.target_id
		WHERE m.exploration_id = ? ORDER BY m.smoke_sequence, t.target_id`, explorationID)
	if err != nil {
		return nil, err
	}
	var members []manifestMember
	for rows.Next() {
		member := manifestMember{
			target: &proto.ArchiveTarget{}, evidence: &proto.TargetSmokeEvidence{}, outcome: &proto.TargetRunOutcome{OutcomeCounts: map[string]uint64{}},
		}
		var source, mediaHostsJSON, discovery string
		var listingPK sql.NullInt64
		var smokeRunID sql.NullString
		var smokeSequence sql.NullInt64
		var targetPhotosExpected, targetFloorplanExpected bool
		if err := rows.Scan(&member.target.TargetId, &source, &member.target.ListingId, &listingPK,
			&member.target.AddressKey, &member.target.RequestedUrl, &member.target.CanonicalUrl,
			&member.target.Active, &member.target.LicenceWarning, &member.target.IdentityWarning,
			&targetPhotosExpected, &targetFloorplanExpected, &mediaHostsJSON, &smokeRunID, &smokeSequence,
			&member.evidence.ExactIdentity, &member.evidence.NonEmptyBody, &member.evidence.NonEmptyMetadata,
			&discovery, &member.evidence.PhotosExpected, &member.evidence.PhotosSatisfied,
			&member.evidence.FloorplanExpected, &member.evidence.FloorplanSatisfied,
			&member.evidence.RequiredAssetsTerminal, &member.evidence.SmokePassed); err != nil {
			_ = rows.Close()
			return nil, err
		}
		if listingPK.Valid {
			member.target.ListingPk = protobuf.Int64(listingPK.Int64)
		}
		switch source {
		case "rea":
			member.target.Source = proto.Source_SOURCE_REA
		case "domain":
			member.target.Source = proto.Source_SOURCE_DOMAIN
		default:
			_ = rows.Close()
			return nil, errors.New("invalid manifest target source")
		}
		if err := json.Unmarshal([]byte(mediaHostsJSON), &member.target.MediaHosts); err != nil || member.target.MediaHosts == nil {
			_ = rows.Close()
			return nil, errors.New("invalid manifest target media hosts")
		}
		member.target.ExpectPhotos = targetPhotosExpected
		member.target.ExpectFloorplan = targetFloorplanExpected
		member.evidence.TargetId = member.target.GetTargetId()
		member.evidence.SmokeRunId = smokeRunID.String
		if smokeSequence.Valid {
			member.evidence.SmokeSequence = uint32(smokeSequence.Int64)
		}
		switch discovery {
		case "complete":
			member.evidence.MediaDiscovery = proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE
		case "uncertain":
			member.evidence.MediaDiscovery = proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN
		default:
			_ = rows.Close()
			return nil, errors.New("invalid manifest media discovery")
		}
		members = append(members, member)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, err
	}
	if len(members) != 2 {
		return nil, errors.New("manifest requires exactly two exploration members")
	}

	targetIDs := make(map[string]struct{}, 2)
	sources := make(map[proto.Source]struct{}, 2)
	pairFloorplan := false
	for index := range members {
		member := &members[index]
		evidence := member.evidence
		if evidence.GetSmokeSequence() != uint32(index+1) || evidence.GetSmokeRunId() == "" ||
			evidence.GetTargetId() != member.target.GetTargetId() || !member.target.GetActive() ||
			member.target.GetExpectPhotos() != evidence.GetPhotosExpected() ||
			member.target.GetExpectFloorplan() != evidence.GetFloorplanExpected() ||
			!evidence.GetExactIdentity() || !evidence.GetNonEmptyBody() || !evidence.GetNonEmptyMetadata() ||
			evidence.GetMediaDiscovery() != proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE ||
			!evidence.GetRequiredAssetsTerminal() || !evidence.GetSmokePassed() ||
			(evidence.GetPhotosExpected() && !evidence.GetPhotosSatisfied()) ||
			(evidence.GetFloorplanExpected() && !evidence.GetFloorplanSatisfied()) {
			return nil, errors.New("invalid or unsatisfied manifest smoke evidence")
		}
		if _, duplicate := targetIDs[member.target.GetTargetId()]; duplicate {
			return nil, errors.New("duplicate manifest target")
		}
		targetIDs[member.target.GetTargetId()] = struct{}{}
		sources[member.target.GetSource()] = struct{}{}
		pairFloorplan = pairFloorplan || evidence.GetFloorplanSatisfied()

		var runTarget, state string
		if err := db.QueryRowContext(ctx, `SELECT target_id, state, fencing_token, completion_revision
			FROM runs WHERE run_id = ? AND exploration_id = ?`, evidence.GetSmokeRunId(), explorationID).
			Scan(&runTarget, &state, &member.runToken, &member.runRevision); err != nil {
			return nil, err
		}
		if runTarget != member.target.GetTargetId() || state != "succeeded" || member.runRevision != 0 {
			return nil, errors.New("manifest contributor is not an unfinalized successful target run")
		}
		member.outcome.TargetId = member.target.GetTargetId()
		member.outcome.RunId = evidence.GetSmokeRunId()
		member.outcome.Outcome = proto.FetchOutcome_FETCH_OUTCOME_SUCCESS
		member.outcome.SmokeEvidence = protobuf.Clone(evidence).(*proto.TargetSmokeEvidence)
		if err := addManifestOutcomeCounts(ctx, db, manifest, member); err != nil {
			return nil, err
		}
	}
	if len(sources) != 2 || !pairFloorplan || members[0].evidence.GetSmokeRunId() == members[1].evidence.GetSmokeRunId() ||
		members[1].evidence.GetSmokeRunId() != runID || members[1].runToken != fencingRevision || members[0].runToken >= members[1].runToken {
		return nil, errors.New("manifest requires an ordered distinct pair with pair-wide floorplan evidence")
	}
	manifest.ContributingRunIds = []string{members[0].evidence.GetSmokeRunId(), members[1].evidence.GetSmokeRunId()}
	for _, member := range members {
		manifest.Targets = append(manifest.Targets, protobuf.Clone(member.target).(*proto.ArchiveTarget))
		manifest.TargetOutcomes = append(manifest.TargetOutcomes, member.outcome)
	}
	sort.Slice(manifest.Targets, func(i, j int) bool {
		return manifest.Targets[i].GetTargetId() < manifest.Targets[j].GetTargetId()
	})
	if err := db.QueryRowContext(ctx, `SELECT count(*), COALESCE(sum(original_size_bytes), 0),
		COALESCE(sum(compressed_size_bytes), 0) FROM exploration_artifacts WHERE exploration_id = ?`, explorationID).
		Scan(&manifest.ObjectCount, &manifest.OriginalBytes, &manifest.CompressedBytes); err != nil {
		return nil, err
	}
	return manifest, nil
}

func fixedManifestCaps(caps *proto.ArchiveCaps) bool {
	return caps != nil && caps.GetDetailBytes() == 10*1024*1024 && caps.GetMaxRedirects() == 5 &&
		caps.GetNavigationTimeoutMs() == 120000 && caps.GetInvocationTimeoutMs() == 3600000 &&
		caps.GetMediaBytes() == 25*1024*1024 && caps.GetMaxDiscoveredEntries() == 100 &&
		caps.GetExplorationBytes() == 500*1024*1024
}

func addManifestOutcomeCounts(ctx context.Context, db verificationQuerier, manifest *proto.RunManifest, member *manifestMember) error {
	rows, err := db.QueryContext(ctx, `SELECT ml.download_outcome, count(*)
		FROM media_links ml JOIN fetch_observations fo
		ON fo.observation_id = ml.detail_observation_id AND fo.target_id = ml.target_id
		WHERE fo.run_id = ? AND ml.target_id = ? GROUP BY ml.download_outcome ORDER BY ml.download_outcome`,
		member.outcome.GetRunId(), member.outcome.GetTargetId())
	if err != nil {
		return err
	}
	for rows.Next() {
		var name string
		var count uint64
		if err := rows.Scan(&name, &count); err != nil {
			_ = rows.Close()
			return err
		}
		if _, known := downloadOutcomeByName[name]; !known {
			_ = rows.Close()
			return fmt.Errorf("unknown stored media outcome %q", name)
		}
		member.outcome.OutcomeCounts[name] = count
		manifest.OutcomeCounts[name] += count
	}
	return errors.Join(rows.Err(), rows.Close())
}
