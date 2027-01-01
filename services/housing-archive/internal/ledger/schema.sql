PRAGMA foreign_keys = ON;
PRAGMA secure_delete = ON;

CREATE TABLE IF NOT EXISTS targets (
    target_id TEXT NOT NULL PRIMARY KEY CHECK (length(target_id) > 0),
    source TEXT NOT NULL CHECK (source IN ('rea', 'domain')),
    listing_id TEXT NOT NULL CHECK (length(listing_id) > 0),
    listing_pk INTEGER,
    address_key TEXT NOT NULL DEFAULT '',
    requested_url TEXT NOT NULL,
    canonical_url TEXT NOT NULL,
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    licence_warning TEXT NOT NULL DEFAULT '',
    identity_warning TEXT NOT NULL DEFAULT '',
    expect_photos INTEGER NOT NULL CHECK (expect_photos IN (0, 1)),
    expect_floorplan INTEGER NOT NULL CHECK (expect_floorplan IN (0, 1)),
    media_hosts_json TEXT NOT NULL DEFAULT '[]' CHECK (
        json_valid(media_hosts_json) AND json_type(media_hosts_json) = 'array'
    ),
    UNIQUE (source, listing_id),
    UNIQUE (target_id, source, listing_id)
);

CREATE TABLE IF NOT EXISTS explorations (
    exploration_id TEXT NOT NULL PRIMARY KEY CHECK (length(exploration_id) > 0),
    allowed_media_hosts_json TEXT NOT NULL,
    detail_bytes INTEGER NOT NULL CHECK (detail_bytes >= 0),
    max_redirects INTEGER NOT NULL CHECK (max_redirects >= 0),
    navigation_timeout_ms INTEGER NOT NULL CHECK (navigation_timeout_ms >= 0),
    invocation_timeout_ms INTEGER NOT NULL CHECK (invocation_timeout_ms >= 0),
    media_bytes INTEGER NOT NULL CHECK (media_bytes >= 0),
    max_discovered_entries INTEGER NOT NULL CHECK (max_discovered_entries >= 0),
    exploration_bytes INTEGER NOT NULL CHECK (exploration_bytes >= 0),
    completion_revision INTEGER NOT NULL DEFAULT 0 CHECK (completion_revision >= 0),
    fencing_revision INTEGER NOT NULL DEFAULT 0 CHECK (fencing_revision >= 0),
    created_at_unix_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS exploration_targets (
    exploration_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    smoke_run_id TEXT,
    smoke_sequence INTEGER CHECK (smoke_sequence IN (1, 2)),
    exact_identity INTEGER NOT NULL DEFAULT 0 CHECK (exact_identity IN (0, 1)),
    non_empty_body INTEGER NOT NULL DEFAULT 0 CHECK (non_empty_body IN (0, 1)),
    non_empty_metadata INTEGER NOT NULL DEFAULT 0 CHECK (non_empty_metadata IN (0, 1)),
    media_discovery TEXT NOT NULL DEFAULT 'uncertain'
        CHECK (media_discovery IN ('complete', 'uncertain')),
    photos_expected INTEGER NOT NULL CHECK (photos_expected IN (0, 1)),
    photos_satisfied INTEGER NOT NULL DEFAULT 0 CHECK (photos_satisfied IN (0, 1)),
    floorplan_expected INTEGER NOT NULL DEFAULT 0 CHECK (floorplan_expected IN (0, 1)),
    floorplan_satisfied INTEGER NOT NULL DEFAULT 0 CHECK (floorplan_satisfied IN (0, 1)),
    required_assets_terminal INTEGER NOT NULL DEFAULT 0 CHECK (required_assets_terminal IN (0, 1)),
    smoke_passed INTEGER NOT NULL DEFAULT 0 CHECK (smoke_passed IN (0, 1)),
    PRIMARY KEY (exploration_id, target_id),
    UNIQUE (exploration_id, smoke_sequence),
    FOREIGN KEY (exploration_id) REFERENCES explorations(exploration_id) ON DELETE CASCADE,
    FOREIGN KEY (target_id) REFERENCES targets(target_id) ON DELETE CASCADE,
    FOREIGN KEY (smoke_run_id) REFERENCES runs(run_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT NOT NULL PRIMARY KEY CHECK (length(run_id) > 0),
    exploration_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    owner_id TEXT NOT NULL CHECK (length(owner_id) > 0),
    fencing_token INTEGER NOT NULL CHECK (fencing_token > 0),
    pid INTEGER NOT NULL CHECK (pid > 0),
    process_start_unix_ns INTEGER NOT NULL CHECK (process_start_unix_ns > 0),
    boot_id TEXT NOT NULL CHECK (length(boot_id) > 0),
    heartbeat_at_unix_ms INTEGER NOT NULL,
    expires_at_unix_ms INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('running', 'succeeded', 'failed', 'interrupted')),
    completion_revision INTEGER NOT NULL DEFAULT 0 CHECK (completion_revision >= 0),
    created_at_unix_ms INTEGER NOT NULL,
    finished_at_unix_ms INTEGER,
    UNIQUE (run_id, target_id),
    UNIQUE (run_id, exploration_id, owner_id, fencing_token),
    UNIQUE (exploration_id, fencing_token),
    CHECK (expires_at_unix_ms >= heartbeat_at_unix_ms),
    FOREIGN KEY (exploration_id) REFERENCES explorations(exploration_id) ON DELETE CASCADE,
    FOREIGN KEY (target_id) REFERENCES targets(target_id) ON DELETE CASCADE,
    FOREIGN KEY (exploration_id, target_id)
        REFERENCES exploration_targets(exploration_id, target_id) ON DELETE CASCADE
);

-- This index documents the lookup used by finalization and takedown.
CREATE INDEX IF NOT EXISTS exploration_targets_smoke_run ON exploration_targets(smoke_run_id);

CREATE TRIGGER IF NOT EXISTS runs_fencing_must_increase
BEFORE INSERT ON runs
WHEN NEW.fencing_token <= (
    SELECT fencing_revision FROM explorations WHERE exploration_id = NEW.exploration_id
)
BEGIN
    SELECT RAISE(ABORT, 'fencing token must increase');
END;

CREATE TRIGGER IF NOT EXISTS runs_fencing_record_revision
AFTER INSERT ON runs
BEGIN
    UPDATE explorations SET fencing_revision = NEW.fencing_token
    WHERE exploration_id = NEW.exploration_id;
END;

CREATE TRIGGER IF NOT EXISTS runs_owner_identity_immutable
BEFORE UPDATE OF run_id, exploration_id, target_id, owner_id, fencing_token,
    pid, process_start_unix_ns, boot_id ON runs
BEGIN
    SELECT RAISE(ABORT, 'run owner and process identity are immutable');
END;

CREATE TABLE IF NOT EXISTS fetch_observations (
    observation_id TEXT NOT NULL PRIMARY KEY CHECK (length(observation_id) > 0),
    run_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    request_correlation_id TEXT NOT NULL,
    requested_url TEXT NOT NULL,
    final_url TEXT NOT NULL,
    started_at_unix_ms INTEGER NOT NULL,
    finished_at_unix_ms INTEGER NOT NULL,
    http_status INTEGER,
    outcome TEXT NOT NULL CHECK (outcome IN (
        'success', 'delisted', 'blocked', 'timeout', 'body_empty',
        'body_unavailable', 'body_ambiguous', 'body_too_large',
        'too_many_redirects', 'identity_mismatch', 'identity_ambiguous',
        'media_discovery_uncertain', 'host_refused', 'dns_refused',
        'http_status', 'failed'
    )),
    body_kind TEXT NOT NULL CHECK (body_kind IN (
        'http_entity', 'serialized_dom', 'metadata_only', 'unknown'
    )),
    content_encoding TEXT NOT NULL DEFAULT '',
    cdp_base64_encoded INTEGER NOT NULL CHECK (cdp_base64_encoded IN (0, 1)),
    cdp_from_cache INTEGER NOT NULL CHECK (cdp_from_cache IN (0, 1)),
    decoded_sha256 TEXT NOT NULL DEFAULT '' CHECK (
        decoded_sha256 = '' OR
        (length(decoded_sha256) = 64 AND decoded_sha256 NOT GLOB '*[^0-9a-f]*')
    ),
    error_class TEXT NOT NULL DEFAULT '',
    UNIQUE (observation_id, target_id),
    UNIQUE (observation_id, target_id, decoded_sha256),
    CHECK (finished_at_unix_ms >= started_at_unix_ms),
    FOREIGN KEY (run_id, target_id) REFERENCES runs(run_id, target_id) ON DELETE CASCADE
);

CREATE TRIGGER IF NOT EXISTS fetch_observations_immutable
BEFORE UPDATE ON fetch_observations
BEGIN
    SELECT RAISE(ABORT, 'fetch observations are insert-only');
END;

CREATE TABLE IF NOT EXISTS artifacts (
    sha256 TEXT NOT NULL PRIMARY KEY CHECK (
        length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    media_type TEXT NOT NULL,
    original_size_bytes INTEGER NOT NULL CHECK (original_size_bytes >= 0),
    compressed_size_bytes INTEGER NOT NULL CHECK (compressed_size_bytes >= 0),
    codec TEXT NOT NULL CHECK (codec IN ('none', 'zstd')),
    relative_path TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS detail_observation_artifacts (
    detail_observation_id TEXT NOT NULL PRIMARY KEY,
    target_id TEXT NOT NULL,
    raw_body_artifact_sha256 TEXT NOT NULL CHECK (
        length(raw_body_artifact_sha256) = 64 AND raw_body_artifact_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    metadata_artifact_sha256 TEXT NOT NULL CHECK (
        length(metadata_artifact_sha256) = 64 AND metadata_artifact_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    UNIQUE (detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256),
    FOREIGN KEY (detail_observation_id, target_id, raw_body_artifact_sha256)
        REFERENCES fetch_observations(observation_id, target_id, decoded_sha256) ON DELETE CASCADE,
    FOREIGN KEY (raw_body_artifact_sha256) REFERENCES artifacts(sha256) ON DELETE RESTRICT,
    FOREIGN KEY (metadata_artifact_sha256) REFERENCES artifacts(sha256) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS listing_snapshots (
    snapshot_id TEXT NOT NULL PRIMARY KEY CHECK (length(snapshot_id) > 0),
    target_id TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('rea', 'domain')),
    listing_id TEXT NOT NULL,
    listing_pk INTEGER,
    parser_version TEXT NOT NULL,
    detail_observation_id TEXT NOT NULL,
    display_address TEXT NOT NULL DEFAULT '',
    suburb TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT '',
    postcode TEXT NOT NULL DEFAULT '',
    property_type TEXT NOT NULL DEFAULT '',
    bedrooms INTEGER CHECK (bedrooms >= 0),
    bathrooms INTEGER CHECK (bathrooms >= 0),
    car_spaces INTEGER CHECK (car_spaces >= 0),
    land_size_sqm REAL CHECK (land_size_sqm >= 0),
    building_size_sqm REAL CHECK (building_size_sqm >= 0),
    latitude REAL,
    longitude REAL,
    raw_body_artifact_sha256 TEXT NOT NULL CHECK (
        length(raw_body_artifact_sha256) = 64 AND raw_body_artifact_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    metadata_artifact_sha256 TEXT NOT NULL CHECK (
        length(metadata_artifact_sha256) = 64 AND metadata_artifact_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    media_discovery TEXT NOT NULL CHECK (media_discovery IN ('complete', 'uncertain')),
    observed_at_unix_ms INTEGER NOT NULL,
    UNIQUE (snapshot_id, source, listing_id),
    FOREIGN KEY (detail_observation_id, target_id)
        REFERENCES fetch_observations(observation_id, target_id) ON DELETE CASCADE,
    FOREIGN KEY (target_id, source, listing_id)
        REFERENCES targets(target_id, source, listing_id) ON DELETE CASCADE,
    FOREIGN KEY (detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256)
        REFERENCES detail_observation_artifacts(
            detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256
        ) ON DELETE CASCADE,
    FOREIGN KEY (raw_body_artifact_sha256) REFERENCES artifacts(sha256) ON DELETE RESTRICT,
    FOREIGN KEY (metadata_artifact_sha256) REFERENCES artifacts(sha256) ON DELETE RESTRICT
);

CREATE TRIGGER IF NOT EXISTS listing_snapshots_immutable
BEFORE UPDATE ON listing_snapshots
BEGIN
    SELECT RAISE(ABORT, 'listing snapshots are immutable');
END;

CREATE TABLE IF NOT EXISTS asking_price_observations (
    snapshot_id TEXT NOT NULL,
    observed_at_unix_ms INTEGER NOT NULL,
    source_vintage_unix_ms INTEGER,
    display TEXT NOT NULL DEFAULT '',
    price_range TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL CHECK (kind IN (
        'fixed', 'range', 'offers_over', 'under', 'auction', 'poa', 'unknown'
    )),
    currency TEXT NOT NULL DEFAULT '',
    low INTEGER CHECK (low >= 0),
    high INTEGER CHECK (high >= 0),
    single INTEGER CHECK (single >= 0),
    PRIMARY KEY (snapshot_id, observed_at_unix_ms),
    FOREIGN KEY (snapshot_id) REFERENCES listing_snapshots(snapshot_id) ON DELETE CASCADE
);

CREATE TRIGGER IF NOT EXISTS asking_price_observations_immutable
BEFORE UPDATE ON asking_price_observations
BEGIN
    SELECT RAISE(ABORT, 'asking price observations are immutable');
END;

CREATE TABLE IF NOT EXISTS media_links (
    detail_observation_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    media_key TEXT NOT NULL CHECK (length(media_key) > 0),
    kind TEXT NOT NULL CHECK (kind IN ('photo', 'floorplan', 'document', 'video', 'virtual_tour')),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    original_url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    variant TEXT NOT NULL DEFAULT '',
    width INTEGER CHECK (width >= 0),
    height INTEGER CHECK (height >= 0),
    artifact_sha256 TEXT CHECK (
        artifact_sha256 IS NULL OR
        (length(artifact_sha256) = 64 AND artifact_sha256 NOT GLOB '*[^0-9a-f]*')
    ),
    download_outcome TEXT NOT NULL CHECK (download_outcome IN (
        'pending', 'downloaded', 'reused', 'policy_skip', 'asset_not_found',
        'blocked', 'timeout', 'host_refused', 'dns_refused', 'http_status',
        'mime_mismatch', 'malformed_media', 'oversize', 'cap_exceeded', 'failed'
    )),
    PRIMARY KEY (detail_observation_id, media_key, ordinal),
    FOREIGN KEY (detail_observation_id, target_id)
        REFERENCES fetch_observations(observation_id, target_id) ON DELETE CASCADE,
    FOREIGN KEY (artifact_sha256) REFERENCES artifacts(sha256) ON DELETE RESTRICT
);

CREATE TRIGGER IF NOT EXISTS media_links_immutable
BEFORE UPDATE ON media_links
BEGIN
    SELECT RAISE(ABORT, 'per-observation media links are immutable');
END;

CREATE TABLE IF NOT EXISTS property_relations (
    snapshot_id TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('rea', 'domain')),
    listing_id TEXT NOT NULL,
    address_key TEXT NOT NULL DEFAULT '',
    profile_url TEXT NOT NULL DEFAULT '',
    ambiguous INTEGER NOT NULL CHECK (ambiguous IN (0, 1)),
    exact INTEGER NOT NULL CHECK (exact IN (0, 1)),
    building INTEGER NOT NULL CHECK (building IN (0, 1)),
    PRIMARY KEY (snapshot_id, address_key, profile_url),
    FOREIGN KEY (snapshot_id, source, listing_id)
        REFERENCES listing_snapshots(snapshot_id, source, listing_id) ON DELETE CASCADE
);

CREATE TRIGGER IF NOT EXISTS property_relations_immutable
BEFORE UPDATE ON property_relations
BEGIN
    SELECT RAISE(ABORT, 'property relations are immutable');
END;

CREATE TABLE IF NOT EXISTS target_media_state (
    target_id TEXT NOT NULL,
    media_key TEXT NOT NULL CHECK (length(media_key) > 0),
    artifact_sha256 TEXT CHECK (
        artifact_sha256 IS NULL OR
        (length(artifact_sha256) = 64 AND artifact_sha256 NOT GLOB '*[^0-9a-f]*')
    ),
    download_outcome TEXT NOT NULL CHECK (download_outcome IN (
        'pending', 'downloaded', 'reused', 'policy_skip', 'asset_not_found',
        'blocked', 'timeout', 'host_refused', 'dns_refused', 'http_status',
        'mime_mismatch', 'malformed_media', 'oversize', 'cap_exceeded', 'failed'
    )),
    latest_observation_id TEXT,
    updated_at_unix_ms INTEGER NOT NULL,
    PRIMARY KEY (target_id, media_key),
    FOREIGN KEY (target_id) REFERENCES targets(target_id) ON DELETE CASCADE,
    FOREIGN KEY (artifact_sha256) REFERENCES artifacts(sha256) ON DELETE RESTRICT,
    FOREIGN KEY (latest_observation_id, target_id)
        REFERENCES fetch_observations(observation_id, target_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS exploration_artifacts (
    exploration_id TEXT NOT NULL,
    artifact_sha256 TEXT NOT NULL CHECK (
        length(artifact_sha256) = 64 AND artifact_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    original_size_bytes INTEGER NOT NULL CHECK (original_size_bytes >= 0),
    compressed_size_bytes INTEGER NOT NULL CHECK (compressed_size_bytes >= 0),
    PRIMARY KEY (exploration_id, artifact_sha256),
    FOREIGN KEY (exploration_id) REFERENCES explorations(exploration_id) ON DELETE CASCADE,
    FOREIGN KEY (artifact_sha256) REFERENCES artifacts(sha256) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS byte_reservations (
    reservation_id TEXT NOT NULL PRIMARY KEY CHECK (length(reservation_id) > 0),
    exploration_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    fencing_token INTEGER NOT NULL CHECK (fencing_token > 0),
    reserved_bytes INTEGER NOT NULL CHECK (reserved_bytes > 0),
    created_at_unix_ms INTEGER NOT NULL,
    FOREIGN KEY (exploration_id) REFERENCES explorations(exploration_id) ON DELETE CASCADE,
    FOREIGN KEY (run_id, exploration_id, owner_id, fencing_token)
        REFERENCES runs(run_id, exploration_id, owner_id, fencing_token) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS run_finalizations (
    exploration_id TEXT NOT NULL PRIMARY KEY,
    final_run_id TEXT NOT NULL UNIQUE,
    first_run_id TEXT NOT NULL,
    second_run_id TEXT NOT NULL UNIQUE,
    manifest_sha256 TEXT NOT NULL CHECK (
        length(manifest_sha256) = 64 AND manifest_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    finalized_at_unix_ms INTEGER NOT NULL,
    CHECK (final_run_id = second_run_id),
    CHECK (first_run_id <> second_run_id),
    FOREIGN KEY (exploration_id) REFERENCES explorations(exploration_id) ON DELETE CASCADE,
    FOREIGN KEY (final_run_id) REFERENCES runs(run_id) ON DELETE CASCADE,
    FOREIGN KEY (first_run_id) REFERENCES runs(run_id) ON DELETE CASCADE,
    FOREIGN KEY (second_run_id) REFERENCES runs(run_id) ON DELETE CASCADE
);

CREATE TRIGGER IF NOT EXISTS run_finalizations_require_ordered_successful_pair
BEFORE INSERT ON run_finalizations
WHEN NOT EXISTS (
    SELECT 1
    FROM exploration_targets first_member
    JOIN runs first_run ON first_run.run_id = first_member.smoke_run_id
    JOIN exploration_targets second_member
        ON second_member.exploration_id = first_member.exploration_id
    JOIN runs second_run ON second_run.run_id = second_member.smoke_run_id
    WHERE first_member.exploration_id = NEW.exploration_id
      AND first_member.smoke_sequence = 1
      AND first_member.smoke_run_id = NEW.first_run_id
      AND first_member.smoke_passed = 1
      AND first_run.exploration_id = NEW.exploration_id
      AND first_run.state = 'succeeded'
      AND second_member.smoke_sequence = 2
      AND second_member.smoke_run_id = NEW.second_run_id
      AND second_member.smoke_passed = 1
      AND second_run.run_id = NEW.final_run_id
      AND second_run.exploration_id = NEW.exploration_id
      AND second_run.state = 'succeeded'
      AND first_run.target_id <> second_run.target_id
)
BEGIN
    SELECT RAISE(ABORT, 'final run must be the second successful target run');
END;

CREATE TRIGGER IF NOT EXISTS run_finalizations_immutable
BEFORE UPDATE ON run_finalizations
BEGIN
    SELECT RAISE(ABORT, 'run finalizations are immutable');
END;

-- Exact-target takedown recovery survives deletion of targets and completion
-- markers. It is operational state for one explicit delete, not a work queue.
CREATE TABLE IF NOT EXISTS deletion_recovery (
    target_id TEXT NOT NULL PRIMARY KEY CHECK (length(target_id) > 0),
    source TEXT NOT NULL CHECK (source IN ('rea', 'domain')),
    listing_id TEXT NOT NULL CHECK (length(listing_id) > 0),
    exploration_ids_json TEXT NOT NULL CHECK (
        json_valid(exploration_ids_json) AND json_type(exploration_ids_json) = 'array'
    ),
    marker_run_ids_json TEXT NOT NULL CHECK (
        json_valid(marker_run_ids_json) AND json_type(marker_run_ids_json) = 'array'
    ),
    stage TEXT NOT NULL CHECK (stage IN ('pending_archive', 'pending_browser')),
    created_at_unix_ms INTEGER NOT NULL CHECK (created_at_unix_ms >= 0),
    updated_at_unix_ms INTEGER NOT NULL CHECK (updated_at_unix_ms >= 0),
    UNIQUE (source, listing_id)
);

-- Candidate objects are recorded before their artifact rows disappear, so a
-- retry can unlink every exact target candidate even after partial cleanup.
CREATE TABLE IF NOT EXISTS deletion_recovery_artifacts (
    target_id TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('rea', 'domain')),
    listing_id TEXT NOT NULL CHECK (length(listing_id) > 0),
    artifact_sha256 TEXT NOT NULL CHECK (
        length(artifact_sha256) = 64 AND artifact_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    relative_path TEXT NOT NULL CHECK (length(relative_path) > 0),
    PRIMARY KEY (target_id, artifact_sha256),
    UNIQUE (source, listing_id, artifact_sha256),
    FOREIGN KEY (target_id) REFERENCES deletion_recovery(target_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS runs_target ON runs(target_id);
CREATE INDEX IF NOT EXISTS runs_exploration ON runs(exploration_id, fencing_token);
CREATE INDEX IF NOT EXISTS fetch_observations_run ON fetch_observations(run_id, target_id);
CREATE INDEX IF NOT EXISTS fetch_observations_target ON fetch_observations(target_id);
CREATE INDEX IF NOT EXISTS listing_snapshots_observation ON listing_snapshots(detail_observation_id);
CREATE INDEX IF NOT EXISTS media_links_target ON media_links(target_id, media_key);
CREATE INDEX IF NOT EXISTS media_links_artifact ON media_links(artifact_sha256);
CREATE INDEX IF NOT EXISTS target_media_state_artifact ON target_media_state(artifact_sha256);
CREATE INDEX IF NOT EXISTS exploration_artifacts_artifact ON exploration_artifacts(artifact_sha256);
CREATE INDEX IF NOT EXISTS byte_reservations_owner ON byte_reservations(exploration_id, owner_id, fencing_token);
