package ledger

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

// ErrReuseAllowanceExceeded rejects zero-network reuse when the exact artifact
// charge does not fit this exploration's remaining byte allowance.
var ErrReuseAllowanceExceeded = errors.New("archive allowance exceeded")

// CommitObservation persists a diagnostic/failed detail observation under the
// current fenced owner. Successful raw bodies instead use CAS Put's transaction
// and InsertObservation so the durable object always precedes that transaction.
func CommitObservation(ctx context.Context, db *DB, runID string, owner Owner, observation *proto.FetchObservation) error {
	if db == nil {
		return errors.New("invalid observation ledger")
	}
	return db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, runID, owner); err != nil {
			return err
		}
		return InsertObservation(ctx, tx, observation)
	})
}

// InsertObservation inserts one immutable attempt in an already fenced
// transaction. It deliberately performs no update or upsert.
func InsertObservation(ctx context.Context, tx *sql.Tx, observation *proto.FetchObservation) error {
	if tx == nil || observation == nil || observation.GetObservationId() == "" || observation.GetRunId() == "" ||
		observation.GetTargetId() == "" || observation.GetRequestCorrelationId() == "" ||
		observation.GetFinishedAtUnixMs() < observation.GetStartedAtUnixMs() {
		return errors.New("invalid fetch observation commit")
	}
	outcome, ok := fetchOutcomeNames[observation.GetOutcome()]
	if !ok {
		return errors.New("invalid fetch observation outcome")
	}
	bodyKind, ok := bodyKindNames[observation.GetBodyKind()]
	if !ok {
		return errors.New("invalid fetch observation body kind")
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO fetch_observations (
		observation_id, run_id, target_id, request_correlation_id, requested_url, final_url,
		started_at_unix_ms, finished_at_unix_ms, http_status, outcome, body_kind,
		content_encoding, cdp_base64_encoded, cdp_from_cache, decoded_sha256, error_class
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		observation.GetObservationId(), observation.GetRunId(), observation.GetTargetId(),
		observation.GetRequestCorrelationId(), observation.GetRequestedUrl(), observation.GetFinalUrl(),
		observation.GetStartedAtUnixMs(), observation.GetFinishedAtUnixMs(), observation.HttpStatus,
		outcome, bodyKind, observation.GetContentEncoding(), observation.GetCdpBase64Encoded(),
		observation.GetCdpFromCache(), observation.GetDecodedSha256(), observation.GetErrorClass())
	if err != nil {
		return fmt.Errorf("insert immutable fetch observation: %w", err)
	}
	return nil
}

// InsertExtraction links recognized metadata to the already committed raw
// observation, then inserts snapshot, price and relations in that same
// transaction. Any provenance or relation failure rolls back the whole graph.
func InsertExtraction(ctx context.Context, tx *sql.Tx, rawSHA256, metadataSHA256 string, snapshot *proto.ListingSnapshot, price *proto.AskingPriceObservation, relations []*proto.PropertyRelation) error {
	if tx == nil || snapshot == nil || price == nil || snapshot.RecognizedMetadata == nil ||
		snapshot.GetSnapshotId() == "" || snapshot.GetDetailObservationId() == "" ||
		snapshot.GetRawBodyArtifactSha256() != rawSHA256 || snapshot.GetMetadataArtifactSha256() != metadataSHA256 ||
		price.GetSnapshotId() != snapshot.GetSnapshotId() {
		return errors.New("invalid extraction commit")
	}
	var targetID, decodedSHA256 string
	if err := tx.QueryRowContext(ctx, `SELECT target_id, decoded_sha256 FROM fetch_observations WHERE observation_id = ?`,
		snapshot.GetDetailObservationId()).Scan(&targetID, &decodedSHA256); err != nil {
		return fmt.Errorf("read extraction observation provenance: %w", err)
	}
	if decodedSHA256 == "" || decodedSHA256 != rawSHA256 {
		return errors.New("raw artifact does not match detail observation")
	}
	discovery, ok := mediaDiscoveryNames[snapshot.GetMediaDiscovery()]
	if !ok {
		return errors.New("invalid snapshot media discovery")
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO detail_observation_artifacts (
		detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256
	) VALUES (?, ?, ?, ?)`, snapshot.GetDetailObservationId(), targetID, rawSHA256, metadataSHA256); err != nil {
		return fmt.Errorf("link detail observation artifacts: %w", err)
	}
	metadata := snapshot.GetRecognizedMetadata()
	if _, err := tx.ExecContext(ctx, `INSERT INTO listing_snapshots (
		snapshot_id, target_id, source, listing_id, listing_pk, parser_version,
		detail_observation_id, display_address, suburb, state, postcode, property_type,
		bedrooms, bathrooms, car_spaces, land_size_sqm, building_size_sqm, latitude, longitude,
		raw_body_artifact_sha256, metadata_artifact_sha256, media_discovery, observed_at_unix_ms
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		snapshot.GetSnapshotId(), targetID, sourceNames[snapshot.GetSource()], snapshot.GetListingId(), snapshot.ListingPk,
		snapshot.GetParserVersion(), snapshot.GetDetailObservationId(), metadata.GetDisplayAddress(), metadata.GetSuburb(),
		metadata.GetState(), metadata.GetPostcode(), metadata.GetPropertyType(), metadata.Bedrooms, metadata.Bathrooms,
		metadata.CarSpaces, metadata.LandSizeSqm, metadata.BuildingSizeSqm, metadata.Latitude, metadata.Longitude,
		rawSHA256, metadataSHA256, discovery, snapshot.GetObservedAtUnixMs()); err != nil {
		return fmt.Errorf("insert listing snapshot: %w", err)
	}
	kind, ok := askingPriceKindNames[price.GetKind()]
	if !ok {
		return errors.New("invalid asking price kind")
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO asking_price_observations (
		snapshot_id, observed_at_unix_ms, source_vintage_unix_ms, display, price_range,
		kind, currency, low, high, single
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, price.GetSnapshotId(), price.GetObservedAtUnixMs(),
		price.SourceVintageUnixMs, price.GetDisplay(), price.GetRange(), kind, price.GetCurrency(), price.Low, price.High, price.Single); err != nil {
		return fmt.Errorf("insert asking price observation: %w", err)
	}
	for _, relation := range relations {
		if relation == nil || relation.GetSnapshotId() != snapshot.GetSnapshotId() ||
			relation.GetSource() != snapshot.GetSource() || relation.GetListingId() != snapshot.GetListingId() {
			return errors.New("invalid property relation identity")
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO property_relations (
			snapshot_id, source, listing_id, address_key, profile_url, ambiguous, exact, building
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, relation.GetSnapshotId(), sourceNames[relation.GetSource()], relation.GetListingId(),
			relation.GetAddressKey(), relation.GetProfileUrl(), relation.GetAmbiguous(), relation.GetExact(), relation.GetBuilding()); err != nil {
			return fmt.Errorf("insert property relation: %w", err)
		}
	}
	return nil
}

// CommitMedia commits terminal/retryable relationships that have no new CAS
// artifact (policy skips, HTTP classifications and transport failures).
func CommitMedia(ctx context.Context, db *DB, explorationID, runID string, owner Owner, links []*proto.MediaLink, nowUnixMS int64) error {
	if db == nil {
		return errors.New("invalid media ledger")
	}
	return db.WriteTx(ctx, func(tx *sql.Tx) error {
		return InsertMedia(ctx, tx, explorationID, runID, owner, links, nowUnixMS)
	})
}

// InsertMedia inserts each immutable relationship exactly once and maintains
// one mutable, target-local resume row per stable asset key. CAS Put has already
// performed its own owner check; repeating it here also covers direct callers.
func InsertMedia(ctx context.Context, tx *sql.Tx, explorationID, runID string, owner Owner, links []*proto.MediaLink, nowUnixMS int64) error {
	if err := CheckOwner(ctx, tx, runID, owner); err != nil {
		return err
	}
	var runExploration, runTarget string
	if err := tx.QueryRowContext(ctx, `SELECT exploration_id, target_id FROM runs WHERE run_id = ?`, runID).Scan(&runExploration, &runTarget); err != nil {
		return fmt.Errorf("read media run identity: %w", err)
	}
	if runExploration != explorationID || len(links) == 0 {
		return ErrFenced
	}
	type mediaState struct {
		targetID      string
		mediaKey      string
		observationID string
		artifact      string
		outcome       proto.DownloadOutcome
	}
	states := make(map[string]mediaState)
	for _, link := range links {
		if link == nil || link.GetTargetId() != runTarget || link.GetDetailObservationId() == "" || link.GetMediaKey() == "" {
			return errors.New("invalid media relationship identity")
		}
		kind, kindOK := mediaKindNames[link.GetKind()]
		outcome, outcomeOK := downloadOutcomeNames[link.GetDownloadOutcome()]
		if !kindOK || !outcomeOK {
			return errors.New("invalid media relationship enum")
		}
		var artifact any
		if link.GetArtifactSha256() != "" {
			artifact = link.GetArtifactSha256()
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO media_links (
			detail_observation_id, target_id, media_key, kind, ordinal, original_url,
			caption, variant, width, height, artifact_sha256, download_outcome
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, link.GetDetailObservationId(), link.GetTargetId(),
			link.GetMediaKey(), kind, link.GetOrdinal(), link.GetOriginalUrl(), link.GetCaption(), link.GetVariant(),
			link.Width, link.Height, artifact, outcome); err != nil {
			return fmt.Errorf("insert immutable media relationship: %w", err)
		}
		stateKey := link.GetTargetId() + "\x00" + link.GetMediaKey()
		state := mediaState{targetID: link.GetTargetId(), mediaKey: link.GetMediaKey(), observationID: link.GetDetailObservationId(), artifact: link.GetArtifactSha256(), outcome: link.GetDownloadOutcome()}
		if previous, exists := states[stateKey]; exists && (previous.observationID != state.observationID || previous.artifact != state.artifact || previous.outcome != state.outcome) {
			// Exact duplicate links may distinguish downloaded from reused, but their
			// shared state remains the successful downloaded class.
			if successfulMediaOutcome(previous.outcome) && successfulMediaOutcome(state.outcome) && previous.artifact == state.artifact {
				state.outcome = proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED
			} else if previous.outcome == state.outcome && previous.artifact == state.artifact {
				// Identical terminal/retryable duplicates are expected.
			} else {
				return errors.New("conflicting outcomes for one target media key")
			}
		}
		states[stateKey] = state
	}
	for _, state := range states {
		outcome := downloadOutcomeNames[state.outcome]
		var artifact any
		if state.artifact != "" {
			artifact = state.artifact
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO target_media_state (
			target_id, media_key, artifact_sha256, download_outcome, latest_observation_id, updated_at_unix_ms
		) VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT(target_id, media_key) DO UPDATE SET
			artifact_sha256 = excluded.artifact_sha256,
			download_outcome = excluded.download_outcome,
			latest_observation_id = excluded.latest_observation_id,
			updated_at_unix_ms = excluded.updated_at_unix_ms`,
			state.targetID, state.mediaKey, artifact, outcome, state.observationID, nowUnixMS); err != nil {
			return fmt.Errorf("upsert target media resume state: %w", err)
		}
	}
	return nil
}

// ReuseMedia links a validated existing artifact without network I/O. If this
// exploration has not charged the global artifact yet, its exact decoded size
// is admitted under the current cap in the same fenced transaction.
func ReuseMedia(ctx context.Context, db *DB, explorationID, runID string, owner Owner, links []*proto.MediaLink, nowUnixMS int64) error {
	if db == nil {
		return errors.New("invalid media reuse ledger")
	}
	return db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, runID, owner); err != nil {
			return err
		}
		charged := make(map[string]struct{})
		for _, link := range links {
			if link == nil || link.GetArtifactSha256() == "" || !successfulMediaOutcome(link.GetDownloadOutcome()) {
				continue
			}
			digest := link.GetArtifactSha256()
			if _, done := charged[digest]; done {
				continue
			}
			charged[digest] = struct{}{}
			var original, compressed int64
			if err := tx.QueryRowContext(ctx, `SELECT original_size_bytes, compressed_size_bytes FROM artifacts WHERE sha256 = ?`, digest).
				Scan(&original, &compressed); err != nil {
				return fmt.Errorf("read reused artifact accounting: %w", err)
			}
			var existingOriginal, existingCompressed int64
			err := tx.QueryRowContext(ctx, `SELECT original_size_bytes, compressed_size_bytes FROM exploration_artifacts
				WHERE exploration_id = ? AND artifact_sha256 = ?`, explorationID, digest).Scan(&existingOriginal, &existingCompressed)
			switch {
			case err == nil:
				if existingOriginal != original || existingCompressed != compressed {
					return errors.New("reused artifact accounting mismatch")
				}
				continue
			case !errors.Is(err, sql.ErrNoRows):
				return fmt.Errorf("read exploration reused artifact: %w", err)
			}
			var capBytes, committedBytes, reservedBytes int64
			if err := tx.QueryRowContext(ctx, `SELECT e.exploration_bytes,
				COALESCE((SELECT sum(ea.original_size_bytes) FROM exploration_artifacts ea WHERE ea.exploration_id = e.exploration_id), 0),
				COALESCE((SELECT sum(br.reserved_bytes) FROM byte_reservations br WHERE br.exploration_id = e.exploration_id), 0)
				FROM explorations e WHERE e.exploration_id = ?`, explorationID).Scan(&capBytes, &committedBytes, &reservedBytes); err != nil {
				return fmt.Errorf("read reused artifact cap: %w", err)
			}
			if original > capBytes-committedBytes-reservedBytes || capBytes-committedBytes-reservedBytes < 0 {
				return ErrReuseAllowanceExceeded
			}
			if _, err := tx.ExecContext(ctx, `INSERT INTO exploration_artifacts (
				exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
			) VALUES (?, ?, ?, ?)`, explorationID, digest, original, compressed); err != nil {
				return fmt.Errorf("charge reused exploration artifact: %w", err)
			}
		}
		return InsertMedia(ctx, tx, explorationID, runID, owner, links, nowUnixMS)
	})
}

// Complete atomically persists only the current target's evidence, assigns the
// exploration-local first/second distinct-target sequence, and succeeds the run.
func Complete(ctx context.Context, db *DB, explorationID, runID string, owner Owner, evidence *proto.TargetSmokeEvidence, nowUnixMS int64) error {
	if db == nil || evidence == nil || !evidence.GetSmokePassed() {
		return errors.New("invalid smoke completion")
	}
	return db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, runID, owner); err != nil {
			return err
		}
		var runExploration, runTarget string
		if err := tx.QueryRowContext(ctx, `SELECT exploration_id, target_id FROM runs WHERE run_id = ?`, runID).Scan(&runExploration, &runTarget); err != nil {
			return fmt.Errorf("read smoke run identity: %w", err)
		}
		if runExploration != explorationID || runTarget != evidence.GetTargetId() || evidence.GetSmokeRunId() != runID {
			return ErrFenced
		}
		var alreadyPassed, photosExpected, floorplanExpected bool
		if err := tx.QueryRowContext(ctx, `SELECT smoke_passed, photos_expected, floorplan_expected
			FROM exploration_targets WHERE exploration_id = ? AND target_id = ?`, explorationID, runTarget).
			Scan(&alreadyPassed, &photosExpected, &floorplanExpected); err != nil {
			return fmt.Errorf("read current target smoke expectations: %w", err)
		}
		if alreadyPassed || photosExpected != evidence.GetPhotosExpected() || floorplanExpected != evidence.GetFloorplanExpected() {
			return errors.New("target smoke expectations changed")
		}
		var passedTargets int
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM exploration_targets
			WHERE exploration_id = ? AND smoke_passed = 1`, explorationID).Scan(&passedTargets); err != nil {
			return fmt.Errorf("read exploration smoke sequence: %w", err)
		}
		if passedTargets < 0 || passedTargets >= 2 {
			return errors.New("exploration smoke sequence exhausted")
		}
		evidence.SmokeSequence = uint32(passedTargets + 1)
		discovery := mediaDiscoveryNames[evidence.GetMediaDiscovery()]
		result, err := tx.ExecContext(ctx, `UPDATE exploration_targets SET
			smoke_run_id = ?, smoke_sequence = ?, exact_identity = ?, non_empty_body = ?,
			non_empty_metadata = ?, media_discovery = ?, photos_satisfied = ?,
			floorplan_satisfied = ?, required_assets_terminal = ?, smoke_passed = 1
			WHERE exploration_id = ? AND target_id = ? AND smoke_passed = 0`,
			runID, evidence.GetSmokeSequence(), evidence.GetExactIdentity(), evidence.GetNonEmptyBody(),
			evidence.GetNonEmptyMetadata(), discovery, evidence.GetPhotosSatisfied(), evidence.GetFloorplanSatisfied(),
			evidence.GetRequiredAssetsTerminal(), explorationID, runTarget)
		if err != nil {
			return fmt.Errorf("persist current target smoke evidence: %w", err)
		}
		if changed, err := result.RowsAffected(); err != nil || changed != 1 {
			return errors.New("current target smoke evidence was not committed")
		}
		return finishRun(ctx, tx, runID, "succeeded", nowUnixMS)
	})
}

// Fail closes only the current fenced run. Immutable observations and committed
// media remain available to the next resume attempt.
func Fail(ctx context.Context, db *DB, runID string, owner Owner, nowUnixMS int64) error {
	if db == nil {
		return errors.New("invalid failed-run ledger")
	}
	return db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, runID, owner); err != nil {
			return err
		}
		return finishRun(ctx, tx, runID, "failed", nowUnixMS)
	})
}

// CommitDelisted preserves the classification, marks only this target inactive,
// and completes the requested work without manufacturing smoke evidence.
func CommitDelisted(ctx context.Context, db *DB, explorationID, runID string, owner Owner, observation *proto.FetchObservation, nowUnixMS int64) error {
	if db == nil || observation == nil || observation.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_DELISTED {
		return errors.New("invalid delisted completion")
	}
	return db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, runID, owner); err != nil {
			return err
		}
		var runExploration string
		if err := tx.QueryRowContext(ctx, `SELECT exploration_id FROM runs WHERE run_id = ?`, runID).Scan(&runExploration); err != nil {
			return err
		}
		if runExploration != explorationID {
			return ErrFenced
		}
		if err := InsertObservation(ctx, tx, observation); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE targets SET active = 0 WHERE target_id = ?`, observation.GetTargetId()); err != nil {
			return fmt.Errorf("mark delisted target inactive: %w", err)
		}
		return finishRun(ctx, tx, runID, "succeeded", nowUnixMS)
	})
}

func finishRun(ctx context.Context, tx *sql.Tx, runID, state string, nowUnixMS int64) error {
	result, err := tx.ExecContext(ctx, `UPDATE runs SET state = ?, finished_at_unix_ms = ?
		WHERE run_id = ? AND state = 'running'`, state, nowUnixMS, runID)
	if err != nil {
		return fmt.Errorf("finish fenced run: %w", err)
	}
	if changed, err := result.RowsAffected(); err != nil || changed != 1 {
		return ErrFenced
	}
	return nil
}

func successfulMediaOutcome(outcome proto.DownloadOutcome) bool {
	return outcome == proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED || outcome == proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED
}

var sourceNames = map[proto.Source]string{
	proto.Source_SOURCE_REA: "rea", proto.Source_SOURCE_DOMAIN: "domain",
}

var fetchOutcomeNames = map[proto.FetchOutcome]string{
	proto.FetchOutcome_FETCH_OUTCOME_SUCCESS: "success", proto.FetchOutcome_FETCH_OUTCOME_DELISTED: "delisted",
	proto.FetchOutcome_FETCH_OUTCOME_BLOCKED: "blocked", proto.FetchOutcome_FETCH_OUTCOME_TIMEOUT: "timeout",
	proto.FetchOutcome_FETCH_OUTCOME_BODY_EMPTY: "body_empty", proto.FetchOutcome_FETCH_OUTCOME_BODY_UNAVAILABLE: "body_unavailable",
	proto.FetchOutcome_FETCH_OUTCOME_BODY_AMBIGUOUS: "body_ambiguous", proto.FetchOutcome_FETCH_OUTCOME_BODY_TOO_LARGE: "body_too_large",
	proto.FetchOutcome_FETCH_OUTCOME_TOO_MANY_REDIRECTS: "too_many_redirects", proto.FetchOutcome_FETCH_OUTCOME_IDENTITY_MISMATCH: "identity_mismatch",
	proto.FetchOutcome_FETCH_OUTCOME_IDENTITY_AMBIGUOUS: "identity_ambiguous", proto.FetchOutcome_FETCH_OUTCOME_MEDIA_DISCOVERY_UNCERTAIN: "media_discovery_uncertain",
	proto.FetchOutcome_FETCH_OUTCOME_HOST_REFUSED: "host_refused", proto.FetchOutcome_FETCH_OUTCOME_DNS_REFUSED: "dns_refused",
	proto.FetchOutcome_FETCH_OUTCOME_HTTP_STATUS: "http_status", proto.FetchOutcome_FETCH_OUTCOME_FAILED: "failed",
}

var bodyKindNames = map[proto.BodyKind]string{
	proto.BodyKind_BODY_KIND_HTTP_ENTITY: "http_entity", proto.BodyKind_BODY_KIND_SERIALIZED_DOM: "serialized_dom",
	proto.BodyKind_BODY_KIND_METADATA_ONLY: "metadata_only", proto.BodyKind_BODY_KIND_UNKNOWN: "unknown",
}

var mediaDiscoveryNames = map[proto.MediaDiscovery]string{
	proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE: "complete", proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN: "uncertain",
}

var askingPriceKindNames = map[proto.AskingPriceKind]string{
	proto.AskingPriceKind_ASKING_PRICE_KIND_FIXED: "fixed", proto.AskingPriceKind_ASKING_PRICE_KIND_RANGE: "range",
	proto.AskingPriceKind_ASKING_PRICE_KIND_OFFERS_OVER: "offers_over", proto.AskingPriceKind_ASKING_PRICE_KIND_UNDER: "under",
	proto.AskingPriceKind_ASKING_PRICE_KIND_AUCTION: "auction", proto.AskingPriceKind_ASKING_PRICE_KIND_POA: "poa",
	proto.AskingPriceKind_ASKING_PRICE_KIND_UNKNOWN: "unknown",
}

var mediaKindNames = map[proto.MediaKind]string{
	proto.MediaKind_MEDIA_KIND_PHOTO: "photo", proto.MediaKind_MEDIA_KIND_FLOORPLAN: "floorplan",
	proto.MediaKind_MEDIA_KIND_DOCUMENT: "document", proto.MediaKind_MEDIA_KIND_VIDEO: "video",
	proto.MediaKind_MEDIA_KIND_VIRTUAL_TOUR: "virtual_tour",
}

var downloadOutcomeNames = map[proto.DownloadOutcome]string{
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_PENDING: "pending", proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED: "downloaded",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED: "reused", proto.DownloadOutcome_DOWNLOAD_OUTCOME_POLICY_SKIP: "policy_skip",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_ASSET_NOT_FOUND: "asset_not_found", proto.DownloadOutcome_DOWNLOAD_OUTCOME_BLOCKED: "blocked",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_TIMEOUT: "timeout", proto.DownloadOutcome_DOWNLOAD_OUTCOME_HOST_REFUSED: "host_refused",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_DNS_REFUSED: "dns_refused", proto.DownloadOutcome_DOWNLOAD_OUTCOME_HTTP_STATUS: "http_status",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_MIME_MISMATCH: "mime_mismatch", proto.DownloadOutcome_DOWNLOAD_OUTCOME_MALFORMED_MEDIA: "malformed_media",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_OVERSIZE: "oversize", proto.DownloadOutcome_DOWNLOAD_OUTCOME_CAP_EXCEEDED: "cap_exceeded",
	proto.DownloadOutcome_DOWNLOAD_OUTCOME_FAILED: "failed",
}
