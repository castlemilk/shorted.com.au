package archive

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path"
	"strings"
	"sync"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/cas"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/extract"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/klauspost/compress/zstd"
	"golang.org/x/sys/unix"
	protobuf "google.golang.org/protobuf/proto"
)

type targetMember struct {
	explorationID string
	target        *proto.ArchiveTarget
	caps          *proto.ArchiveCaps
	allowedHosts  []string
	smoke         *proto.TargetSmokeEvidence
	delisted      bool
	delistedRunID string
}

func loadTargetMember(ctx context.Context, db *ledger.DB, explorationID, targetID string) (targetMember, error) {
	if db == nil {
		return targetMember{}, &attemptFailure{class: fetch.ClassVerificationFailed}
	}
	if db.DB == nil {
		return targetMember{}, &attemptFailure{class: fetch.ClassSQLiteFailure}
	}
	if explorationID == "" || targetID == "" {
		return targetMember{}, &attemptFailure{class: fetch.ClassVerificationFailed}
	}
	member := targetMember{
		explorationID: explorationID,
		target:        &proto.ArchiveTarget{TargetId: targetID},
		caps:          &proto.ArchiveCaps{},
		smoke:         &proto.TargetSmokeEvidence{TargetId: targetID},
	}
	var source, mediaHostsJSON, allowedHostsJSON, discovery string
	var listingPK, smokeRunID, smokeSequence any
	var active bool
	err := db.QueryRowContext(ctx, `SELECT
		t.source, t.listing_id, t.listing_pk, t.address_key, t.requested_url, t.canonical_url,
		t.active, t.licence_warning, t.identity_warning, t.media_hosts_json,
		m.photos_expected, m.floorplan_expected, m.smoke_run_id, m.smoke_sequence,
		m.exact_identity, m.non_empty_body, m.non_empty_metadata, m.media_discovery,
		m.photos_satisfied, m.floorplan_satisfied, m.required_assets_terminal, m.smoke_passed,
		e.allowed_media_hosts_json, e.detail_bytes, e.max_redirects, e.navigation_timeout_ms,
		e.invocation_timeout_ms, e.media_bytes, e.max_discovered_entries, e.exploration_bytes
		FROM exploration_targets m
		JOIN targets t ON t.target_id = m.target_id
		JOIN explorations e ON e.exploration_id = m.exploration_id
		WHERE m.exploration_id = ? AND m.target_id = ?`, explorationID, targetID).Scan(
		&source, &member.target.ListingId, &listingPK, &member.target.AddressKey,
		&member.target.RequestedUrl, &member.target.CanonicalUrl, &active, &member.target.LicenceWarning,
		&member.target.IdentityWarning, &mediaHostsJSON, &member.smoke.PhotosExpected,
		&member.smoke.FloorplanExpected, &smokeRunID, &smokeSequence, &member.smoke.ExactIdentity,
		&member.smoke.NonEmptyBody, &member.smoke.NonEmptyMetadata, &discovery,
		&member.smoke.PhotosSatisfied, &member.smoke.FloorplanSatisfied,
		&member.smoke.RequiredAssetsTerminal, &member.smoke.SmokePassed, &allowedHostsJSON,
		&member.caps.DetailBytes, &member.caps.MaxRedirects, &member.caps.NavigationTimeoutMs,
		&member.caps.InvocationTimeoutMs, &member.caps.MediaBytes, &member.caps.MaxDiscoveredEntries,
		&member.caps.ExplorationBytes)
	if err != nil {
		return targetMember{}, err
	}
	member.target.Active = active
	member.target.ExpectPhotos = member.smoke.GetPhotosExpected()
	member.target.ExpectFloorplan = member.smoke.GetFloorplanExpected()
	switch source {
	case "rea":
		member.target.Source = proto.Source_SOURCE_REA
	case "domain":
		member.target.Source = proto.Source_SOURCE_DOMAIN
	default:
		return targetMember{}, &attemptFailure{class: fetch.ClassVerificationFailed}
	}
	if value, ok := listingPK.(int64); ok {
		member.target.ListingPk = protobuf.Int64(value)
	}
	if value, ok := smokeRunID.(string); ok {
		member.smoke.SmokeRunId = value
	}
	if value, ok := smokeSequence.(int64); ok {
		member.smoke.SmokeSequence = uint32(value)
	}
	switch discovery {
	case "complete":
		member.smoke.MediaDiscovery = proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE
	default:
		member.smoke.MediaDiscovery = proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN
	}
	if err := json.Unmarshal([]byte(mediaHostsJSON), &member.target.MediaHosts); err != nil {
		return targetMember{}, &attemptFailure{class: fetch.ClassVerificationFailed, cause: err}
	}
	if err := json.Unmarshal([]byte(allowedHostsJSON), &member.allowedHosts); err != nil {
		return targetMember{}, &attemptFailure{class: fetch.ClassVerificationFailed, cause: err}
	}
	if !active {
		err := db.QueryRowContext(ctx, `SELECT run_id FROM fetch_observations
			WHERE target_id = ? AND outcome = 'delisted' ORDER BY finished_at_unix_ms DESC, observation_id DESC LIMIT 1`, targetID).
			Scan(&member.delistedRunID)
		switch {
		case err == nil:
			member.delisted = true
		case !errors.Is(err, sql.ErrNoRows):
			return targetMember{}, err
		}
	}
	return member, nil
}

func groupMediaLinks(links []*proto.MediaLink) [][]*proto.MediaLink {
	groups := make([][]*proto.MediaLink, 0, len(links))
	indexes := make(map[string]int)
	for _, link := range links {
		if link == nil {
			groups = append(groups, []*proto.MediaLink{nil})
			continue
		}
		key := link.GetTargetId() + "\x00" + link.GetMediaKey()
		if index, exists := indexes[key]; exists {
			groups[index] = append(groups[index], link)
			continue
		}
		indexes[key] = len(groups)
		groups = append(groups, []*proto.MediaLink{link})
	}
	return groups
}

// resumeMediaGroup resolves policy and durable terminal state without network.
// A known successful artifact is fully decoded and hash-checked before reuse.
func (runner *Runner) resumeMediaGroup(ctx context.Context, member targetMember, runID string, owner ledger.Owner, links []*proto.MediaLink) (bool, error) {
	if len(links) == 0 || links[0] == nil {
		return false, &attemptFailure{class: fetch.ClassVerificationFailed}
	}
	first := links[0]
	if !extract.MediaDownloadRequired(first.GetKind()) {
		for _, link := range links {
			link.DownloadOutcome = proto.DownloadOutcome_DOWNLOAD_OUTCOME_POLICY_SKIP
			link.ArtifactSha256 = ""
		}
		return true, ledger.CommitMedia(ctx, runner.DB, member.explorationID, runID, owner, links, runner.now().UnixMilli())
	}
	var outcomeName, artifact string
	err := runner.DB.QueryRowContext(ctx, `SELECT download_outcome, COALESCE(artifact_sha256, '')
		FROM target_media_state WHERE target_id = ? AND media_key = ?`, first.GetTargetId(), first.GetMediaKey()).Scan(&outcomeName, &artifact)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	outcome, ok := downloadOutcomeByName[outcomeName]
	if !ok {
		return false, &attemptFailure{class: fetch.ClassVerificationFailed}
	}
	if outcome == proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED || outcome == proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED {
		if artifact == "" {
			return false, fmt.Errorf("%w: successful media state has no artifact", cas.ErrArtifactMismatch)
		}
		if err := validateKnownArtifact(ctx, runner.Store.Root, runner.DB, artifact); err != nil {
			return false, err
		}
		for _, link := range links {
			link.ArtifactSha256 = artifact
			link.DownloadOutcome = proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED
		}
		return true, ledger.ReuseMedia(ctx, runner.DB, member.explorationID, runID, owner, links, runner.now().UnixMilli())
	}
	if terminalMediaState(outcome) {
		for _, link := range links {
			link.ArtifactSha256 = ""
			link.DownloadOutcome = outcome
		}
		return true, ledger.CommitMedia(ctx, runner.DB, member.explorationID, runID, owner, links, runner.now().UnixMilli())
	}
	// Pending, blocked, timeout, host/DNS refusal and ordinary HTTP status remain
	// eligible for exactly one new download attempt in this run.
	return false, nil
}

func terminalMediaState(outcome proto.DownloadOutcome) bool {
	switch outcome {
	case proto.DownloadOutcome_DOWNLOAD_OUTCOME_POLICY_SKIP,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_ASSET_NOT_FOUND,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_MIME_MISMATCH,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_MALFORMED_MEDIA,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_OVERSIZE,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_CAP_EXCEEDED:
		return true
	default:
		return false
	}
}

type sharedMediaResult struct {
	sync.Mutex
	result fetch.MediaResult
	err    error
}

func (runner *Runner) downloadMediaGroup(ctx context.Context, member targetMember, runID string, owner ledger.Owner, links []*proto.MediaLink) error {
	first := links[0]
	declaredMIME, safeExt, err := mediaMIMEAndExtension(first)
	if err != nil {
		return runner.commitMediaFailure(ctx, member, runID, owner, links, fetch.ClassMIMEMismatch, fetch.MediaResult{})
	}
	mediaRequest := fetch.MediaRequest{
		RunID: runID, TargetID: first.GetTargetId(), ObservationID: first.GetDetailObservationId(),
		URL: first.GetOriginalUrl(), Referer: member.target.GetCanonicalUrl(), DeclaredMIME: declaredMIME,
	}
	if !allowedSyntheticOrLiveMediaURL(mediaRequest.URL, member) {
		return runner.commitMediaFailure(ctx, member, runID, owner, links, fetch.ClassHostRefused, fetch.MediaResult{})
	}

	reader, writer := io.Pipe()
	shared := &sharedMediaResult{}
	done := make(chan struct{})
	go func() {
		defer close(done)
		result, fetchErr := runner.Media.FetchMedia(ctx, mediaRequest, writer)
		shared.Lock()
		shared.result = result
		shared.err = fetchErr
		shared.Unlock()
		_ = writer.CloseWithError(fetchErr)
	}()
	_, putErr := runner.Store.Put(ctx, reader, cas.PutRequest{
		ExplorationID: member.explorationID, RunID: runID, SafeExt: safeExt, MediaType: declaredMIME,
		Owner: owner, Limit: member.caps.GetMediaBytes(),
	}, func(commitContext context.Context, tx *sql.Tx, result cas.Result) error {
		shared.Lock()
		downloadResult, downloadErr := shared.result, shared.err
		shared.Unlock()
		if downloadErr != nil {
			return downloadErr
		}
		if downloadResult.Status == 404 {
			return &attemptFailure{class: fetch.ClassHTTPStatus}
		}
		if downloadResult.Status != 200 {
			return &attemptFailure{class: fetch.ClassHTTPStatus}
		}
		if !sameMIME(downloadResult.MIME, declaredMIME) || (downloadResult.ContentEncoding != "" && !strings.EqualFold(downloadResult.ContentEncoding, "identity")) {
			return &attemptFailure{class: fetch.ClassMIMEMismatch}
		}
		for index, link := range links {
			link.ArtifactSha256 = result.SHA256
			if result.Reused || index > 0 {
				link.DownloadOutcome = proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED
			} else {
				link.DownloadOutcome = proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED
			}
		}
		return ledger.InsertMedia(commitContext, tx, member.explorationID, runID, owner, links, runner.now().UnixMilli())
	})
	_ = reader.CloseWithError(putErr)
	<-done
	if putErr == nil {
		return nil
	}
	// Cleanup failure has its own recovery contract and may wrap a simultaneous
	// fetch error. It must never be converted into an asset outcome.
	if errors.Is(putErr, cas.ErrReservationCleanup) {
		return putErr
	}
	if errors.Is(putErr, cas.ErrFileTooLarge) {
		return runner.commitMediaFailure(ctx, member, runID, owner, links, fetch.ClassOversize, fetch.MediaResult{})
	}
	if errors.Is(putErr, cas.ErrArtifactMismatch) || errors.Is(putErr, cas.ErrAllowanceExceeded) || errors.Is(putErr, ledger.ErrFenced) {
		return putErr
	}
	shared.Lock()
	downloadResult, downloadErr := shared.result, shared.err
	shared.Unlock()
	var attempt *attemptFailure
	if errors.As(putErr, &attempt) {
		// attemptFailure is created only by the response-validation callback, so
		// this is response-originated rather than an independent storage error.
		return runner.commitMediaFailure(ctx, member, runID, owner, links, attempt.class, downloadResult)
	}
	if downloadErr != nil && errors.Is(putErr, downloadErr) {
		// A 404 or transport class is actionable only when Put actually returned
		// the fetcher's error. Reservation, filesystem and SQLite failures retain
		// their own classification even if the concurrent response was a 404.
		class := fetch.PublicErrorOfForOperation(downloadErr, fetch.OperationMedia).Class()
		return runner.commitMediaFailure(ctx, member, runID, owner, links, class, downloadResult)
	}
	return putErr
}

func (runner *Runner) commitMediaFailure(ctx context.Context, member targetMember, runID string, owner ledger.Owner, links []*proto.MediaLink, class fetch.Class, result fetch.MediaResult) error {
	outcome := downloadOutcomeForClass(class)
	if result.Status == 404 && class == fetch.ClassHTTPStatus {
		outcome = proto.DownloadOutcome_DOWNLOAD_OUTCOME_ASSET_NOT_FOUND
	}
	for _, link := range links {
		link.ArtifactSha256 = ""
		link.DownloadOutcome = outcome
	}
	if err := ledger.CommitMedia(ctx, runner.DB, member.explorationID, runID, owner, links, runner.now().UnixMilli()); err != nil {
		return err
	}
	if outcome == proto.DownloadOutcome_DOWNLOAD_OUTCOME_ASSET_NOT_FOUND {
		return nil
	}
	return &attemptFailure{class: class}
}

func downloadOutcomeForClass(class fetch.Class) proto.DownloadOutcome {
	switch class {
	case fetch.ClassBlocked:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_BLOCKED
	case fetch.ClassTimeout:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_TIMEOUT
	case fetch.ClassHostRefused:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_HOST_REFUSED
	case fetch.ClassDNSRefused:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_DNS_REFUSED
	case fetch.ClassMIMEMismatch:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_MIME_MISMATCH
	case fetch.ClassMalformedMedia:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_MALFORMED_MEDIA
	case fetch.ClassOversize:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_OVERSIZE
	case fetch.ClassCapExceeded:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_CAP_EXCEEDED
	case fetch.ClassHTTPStatus:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_HTTP_STATUS
	default:
		return proto.DownloadOutcome_DOWNLOAD_OUTCOME_FAILED
	}
}

func allowedSyntheticOrLiveMediaURL(raw string, member targetMember) bool {
	parsed, err := url.Parse(raw)
	if err != nil || !strings.EqualFold(parsed.Scheme, "https") || parsed.User != nil || parsed.Fragment != "" || parsed.Port() != "" {
		return false
	}
	host := strings.TrimSuffix(strings.ToLower(parsed.Hostname()), ".")
	targetAllowed := false
	for _, allowed := range member.target.GetMediaHosts() {
		if host == allowed {
			targetAllowed = true
			break
		}
	}
	if !targetAllowed {
		return false
	}
	for _, allowed := range member.allowedHosts {
		if host == allowed {
			return true
		}
	}
	return false
}

func mediaMIMEAndExtension(link *proto.MediaLink) (string, string, error) {
	variant := strings.ToLower(strings.TrimSpace(strings.SplitN(link.GetVariant(), ";", 2)[0]))
	switch variant {
	case "jpg", "jpeg", "image/jpg", "image/jpeg":
		return "image/jpeg", "jpg", nil
	case "png", "image/png":
		return "image/png", "png", nil
	case "webp", "image/webp":
		return "image/webp", "webp", nil
	case "gif", "image/gif":
		return "image/gif", "gif", nil
	case "pdf", "application/pdf":
		return "application/pdf", "pdf", nil
	}
	parsed, _ := url.Parse(link.GetOriginalUrl())
	extension := strings.ToLower(path.Ext(parsed.Path))
	if link.GetKind() == proto.MediaKind_MEDIA_KIND_DOCUMENT || extension == ".pdf" {
		return "application/pdf", "pdf", nil
	}
	switch extension {
	case ".jpg", ".jpeg":
		return "image/jpeg", "jpg", nil
	case ".png":
		return "image/png", "png", nil
	case ".webp":
		return "image/webp", "webp", nil
	case ".gif":
		return "image/gif", "gif", nil
	default:
		return "", "", errors.New("unknown synthetic media MIME")
	}
}

func sameMIME(left, right string) bool {
	left = strings.ToLower(strings.TrimSpace(strings.SplitN(left, ";", 2)[0]))
	right = strings.ToLower(strings.TrimSpace(strings.SplitN(right, ";", 2)[0]))
	if left == "image/jpg" {
		left = "image/jpeg"
	}
	return left == right
}

var downloadOutcomeByName = func() map[string]proto.DownloadOutcome {
	result := make(map[string]proto.DownloadOutcome, len(downloadOutcomeNames))
	for outcome, name := range downloadOutcomeNames {
		result[name] = outcome
	}
	return result
}()

// validateKnownArtifact performs zero-network dedup validation against both the
// artifact row and the decoded zstd object under the pinned private root.
func validateKnownArtifact(ctx context.Context, root *privatefs.Root, db *ledger.DB, digest string) error {
	var relative string
	var original, compressed int64
	if err := db.QueryRowContext(ctx, `SELECT relative_path, original_size_bytes, compressed_size_bytes
		FROM artifacts WHERE sha256 = ?`, digest).Scan(&relative, &original, &compressed); err != nil {
		return fmt.Errorf("%w: read known artifact: %v", cas.ErrArtifactMismatch, err)
	}
	components := strings.Split(relative, "/")
	if len(components) != 5 || components[0] != "objects" || components[1] != "sha256" ||
		components[2] != digest[:2] || components[3] != digest[2:4] || !strings.HasPrefix(components[4], digest+".") || !strings.HasSuffix(components[4], ".zst") {
		return fmt.Errorf("%w: unsafe known artifact path", cas.ErrArtifactMismatch)
	}
	rootFile, err := root.Duplicate()
	if err != nil {
		return fmt.Errorf("%w: duplicate known artifact root", cas.ErrArtifactMismatch)
	}
	defer func() { _ = rootFile.Close() }()
	chain := []*os.File{rootFile}
	defer func() {
		for index := 1; index < len(chain); index++ {
			_ = chain[index].Close()
		}
	}()
	parent := rootFile
	for _, component := range components[:4] {
		fd, err := unix.Openat(int(parent.Fd()), component, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
		if err != nil {
			return fmt.Errorf("%w: open known artifact parent", cas.ErrArtifactMismatch)
		}
		file := os.NewFile(uintptr(fd), component)
		if file == nil {
			_ = unix.Close(fd)
			return fmt.Errorf("%w: wrap known artifact parent", cas.ErrArtifactMismatch)
		}
		if err := requireKnownPrivate(file, true); err != nil {
			_ = file.Close()
			return err
		}
		chain = append(chain, file)
		parent = file
	}
	fd, err := unix.Openat(int(parent.Fd()), components[4], unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return fmt.Errorf("%w: open known artifact object", cas.ErrArtifactMismatch)
	}
	file := os.NewFile(uintptr(fd), components[4])
	if file == nil {
		_ = unix.Close(fd)
		return fmt.Errorf("%w: wrap known artifact object", cas.ErrArtifactMismatch)
	}
	defer func() { _ = file.Close() }()
	if err := requireKnownPrivate(file, false); err != nil {
		return err
	}
	info, err := file.Stat()
	if err != nil || info.Size() != compressed {
		return fmt.Errorf("%w: known artifact compressed size", cas.ErrArtifactMismatch)
	}
	decoder, err := zstd.NewReader(file)
	if err != nil {
		return fmt.Errorf("%w: decode known artifact", cas.ErrArtifactMismatch)
	}
	defer decoder.Close()
	hash := sha256.New()
	written, err := io.Copy(hash, io.LimitReader(decoder, original+1))
	if err != nil || written != original || hex.EncodeToString(hash.Sum(nil)) != digest {
		return fmt.Errorf("%w: known artifact decoded hash/size", cas.ErrArtifactMismatch)
	}
	return ctx.Err()
}

func requireKnownPrivate(file *os.File, directory bool) error {
	var stat unix.Stat_t
	if err := unix.Fstat(int(file.Fd()), &stat); err != nil {
		return fmt.Errorf("%w: stat known artifact", cas.ErrArtifactMismatch)
	}
	wantType := uint16(unix.S_IFREG)
	wantMode := uint16(0o600)
	if directory {
		wantType = unix.S_IFDIR
		wantMode = 0o700
	}
	if uint32(stat.Mode)&uint32(unix.S_IFMT) != uint32(wantType) || uint32(stat.Mode)&0o7777 != uint32(wantMode) || stat.Uid != uint32(os.Getuid()) {
		return fmt.Errorf("%w: unsafe known artifact mode/owner", cas.ErrArtifactMismatch)
	}
	return nil
}
