package extract

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"strconv"
	"strings"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

const MaxDiscoveredMediaEntries = 100

var (
	// ErrMediaEntryCap rejects the whole current discovery set before a runner
	// can start any media requests. No partial set is returned for processing.
	ErrMediaEntryCap = errors.New("discovered media entry cap exceeded")
	// ErrMediaUnavailable closes attempts to discover without the exact parsed
	// candidate and observation identity retained by ParseDetail.
	ErrMediaUnavailable = errors.New("parsed detail media unavailable")
)

type mediaContainer struct {
	name    string
	kind    proto.MediaKind
	generic bool
}

// Container precedence is explicit; map iteration can never reorder links.
// Entries within each container retain their source-array order.
var recognizedMediaContainers = []mediaContainer{
	{name: "media", generic: true},
	{name: "images", kind: proto.MediaKind_MEDIA_KIND_PHOTO},
	{name: "photos", kind: proto.MediaKind_MEDIA_KIND_PHOTO},
	{name: "floorplans", kind: proto.MediaKind_MEDIA_KIND_FLOORPLAN},
	{name: "documents", kind: proto.MediaKind_MEDIA_KIND_DOCUMENT},
	{name: "videos", kind: proto.MediaKind_MEDIA_KIND_VIDEO},
	{name: "virtualtours", kind: proto.MediaKind_MEDIA_KIND_VIRTUAL_TOUR},
}

// DiscoverMedia normalizes the exact candidate retained by ParseDetail. Unknown
// recognized shapes make discovery uncertain without discarding other understood
// relationships. It performs no I/O and never changes target media-host policy.
func DiscoverMedia(detail *Detail, target *proto.ArchiveTarget) error {
	if detail == nil || detail.Snapshot == nil {
		return ErrMediaUnavailable
	}

	// Never leave a prior complete result behind after a failed or uncertain pass.
	detail.Media = nil
	detail.Discovery = proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN
	detail.Snapshot.MediaDiscovery = detail.Discovery
	if detail.candidate == nil || target == nil ||
		strings.TrimSpace(target.GetTargetId()) == "" || strings.TrimSpace(detail.Snapshot.GetDetailObservationId()) == "" ||
		target.GetSource() == proto.Source_SOURCE_UNSPECIFIED || detail.Snapshot.GetSource() != target.GetSource() ||
		strings.TrimSpace(target.GetListingId()) == "" || detail.Snapshot.GetListingId() != target.GetListingId() {
		return ErrMediaUnavailable
	}

	collector := mediaCollector{
		targetID:      target.GetTargetId(),
		observationID: detail.Snapshot.GetDetailObservationId(),
	}
	for _, container := range recognizedMediaContainers {
		value, present := detail.candidate[container.name]
		if !present {
			continue
		}
		if err := collector.collect(container, value); err != nil {
			return err
		}
	}

	detail.Media = collector.links
	if !collector.uncertain {
		detail.Discovery = proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE
	}
	detail.Snapshot.MediaDiscovery = detail.Discovery
	return nil
}

type mediaCollector struct {
	targetID      string
	observationID string
	entries       int
	uncertain     bool
	links         []*proto.MediaLink
}

func (collector *mediaCollector) collect(container mediaContainer, value any) error {
	entries, ok := value.([]any)
	if !ok {
		collector.uncertain = true
		return nil
	}
	for _, raw := range entries {
		collector.entries++
		if collector.entries > MaxDiscoveredMediaEntries {
			return ErrMediaEntryCap
		}
		link, understood := collector.normalize(container, raw)
		if !understood {
			collector.uncertain = true
			continue
		}
		collector.links = append(collector.links, link)
	}
	return nil
}

func (collector *mediaCollector) normalize(container mediaContainer, raw any) (*proto.MediaLink, bool) {
	object, ok := raw.(map[string]any)
	if !ok {
		return nil, false
	}
	entry, collision := lowerKeys(object)
	if collision {
		return nil, false
	}

	kind := container.kind
	declared, present, valid := mediaString(entry, "category", "kind", "type")
	if !valid {
		return nil, false
	}
	if container.generic {
		if !present {
			return nil, false
		}
		kind = parseMediaKind(declared)
		if kind == proto.MediaKind_MEDIA_KIND_UNSPECIFIED {
			return nil, false
		}
	} else if present && parseMediaKind(declared) != kind {
		return nil, false
	}

	originalURL, present, valid := mediaString(entry, "url", "uri", "originalurl", "src")
	if !valid || !present {
		return nil, false
	}
	parsedURL, err := url.Parse(originalURL)
	if err != nil || parsedURL.Host == "" || parsedURL.Hostname() == "" || parsedURL.User != nil || (parsedURL.Scheme != "https" && parsedURL.Scheme != "http") {
		return nil, false
	}
	caption, _, valid := mediaString(entry, "caption", "title", "alt")
	if !valid {
		return nil, false
	}
	variant, _, valid := mediaString(entry, "variant", "mimetype", "format")
	if !valid {
		return nil, false
	}
	width, valid, err := mediaDimension(entry, "width")
	if err != nil || !valid {
		return nil, false
	}
	height, valid, err := mediaDimension(entry, "height")
	if err != nil || !valid {
		return nil, false
	}
	if kind == proto.MediaKind_MEDIA_KIND_DOCUMENT && !isPDFDocument(parsedURL, variant) {
		return nil, false
	}

	ordinal := uint32(len(collector.links))
	outcome := proto.DownloadOutcome_DOWNLOAD_OUTCOME_PENDING
	if !MediaDownloadRequired(kind) {
		outcome = proto.DownloadOutcome_DOWNLOAD_OUTCOME_POLICY_SKIP
	}
	return &proto.MediaLink{
		DetailObservationId: collector.observationID,
		TargetId:            collector.targetID,
		MediaKey:            stableMediaKey(collector.targetID, kind, normalizedMediaURL(parsedURL), caption, variant, width, height),
		Kind:                kind,
		Ordinal:             ordinal,
		OriginalUrl:         originalURL,
		Caption:             caption,
		Variant:             variant,
		Width:               width,
		Height:              height,
		DownloadOutcome:     outcome,
	}, true
}

// mediaString reads recognized aliases without guessing between conflicting
// values. Repeated aliases are accepted only when their strings agree.
func mediaString(object map[string]any, keys ...string) (value string, present, valid bool) {
	for _, key := range keys {
		raw, found := object[key]
		if !found {
			continue
		}
		text, ok := raw.(string)
		if !ok {
			return "", true, false
		}
		if present && value != text {
			return "", true, false
		}
		value = text
		present = true
	}
	return value, present, true
}

func parseMediaKind(value string) proto.MediaKind {
	normalized := strings.ToLower(strings.TrimSpace(value))
	normalized = strings.NewReplacer("_", "", "-", "", " ", "").Replace(normalized)
	switch normalized {
	case "image", "photo", "photograph":
		return proto.MediaKind_MEDIA_KIND_PHOTO
	case "floorplan":
		return proto.MediaKind_MEDIA_KIND_FLOORPLAN
	case "document", "pdf", "brochure":
		return proto.MediaKind_MEDIA_KIND_DOCUMENT
	case "video":
		return proto.MediaKind_MEDIA_KIND_VIDEO
	case "virtualtour", "tour", "3dtour":
		return proto.MediaKind_MEDIA_KIND_VIRTUAL_TOUR
	default:
		return proto.MediaKind_MEDIA_KIND_UNSPECIFIED
	}
}

func mediaDimension(object map[string]any, key string) (*uint32, bool, error) {
	raw, present := object[key]
	if !present {
		return nil, true, nil
	}
	number, ok := raw.(json.Number)
	if !ok {
		return nil, false, errors.New("media dimension is not numeric")
	}
	value, err := strconv.ParseUint(number.String(), 10, 32)
	if err != nil {
		return nil, false, err
	}
	converted := uint32(value)
	return &converted, true, nil
}

func isPDFDocument(parsedURL *url.URL, variant string) bool {
	if strings.HasSuffix(strings.ToLower(parsedURL.Path), ".pdf") {
		return true
	}
	normalized := strings.ToLower(strings.TrimSpace(strings.SplitN(variant, ";", 2)[0]))
	return normalized == "pdf" || normalized == "application/pdf"
}

func normalizedMediaURL(parsedURL *url.URL) string {
	normalized := *parsedURL
	normalized.Scheme = strings.ToLower(normalized.Scheme)
	hostname := strings.TrimSuffix(strings.ToLower(parsedURL.Hostname()), ".")
	port := parsedURL.Port()
	if (normalized.Scheme == "https" && port == "443") || (normalized.Scheme == "http" && port == "80") {
		port = ""
	}
	if strings.Contains(hostname, ":") {
		if port == "" {
			normalized.Host = "[" + hostname + "]"
		} else {
			normalized.Host = net.JoinHostPort(hostname, port)
		}
	} else {
		normalized.Host = hostname
		if port != "" {
			normalized.Host = net.JoinHostPort(hostname, port)
		}
	}
	if normalized.Path == "" {
		normalized.Path = "/"
		normalized.RawPath = ""
	}
	// Fragments never participate in the HTTP asset request.
	normalized.Fragment = ""
	normalized.RawFragment = ""
	return normalized.String()
}

func stableMediaKey(targetID string, kind proto.MediaKind, normalizedURL, caption, variant string, width, height *uint32) string {
	hash := sha256.Sum256([]byte(strings.Join([]string{
		targetID,
		strconv.Itoa(int(kind)),
		normalizedURL,
		caption,
		variant,
		mediaDimensionIdentity(width),
		mediaDimensionIdentity(height),
	}, "\x00")))
	return hex.EncodeToString(hash[:])
}

func mediaDimensionIdentity(dimension *uint32) string {
	if dimension == nil {
		return "absent"
	}
	return strconv.FormatUint(uint64(*dimension), 10)
}

// MediaDownloadRequired separates byte retrieval from metadata-only policy
// skips. Videos and virtual tours are never sent to the media fetcher.
func MediaDownloadRequired(kind proto.MediaKind) bool {
	switch kind {
	case proto.MediaKind_MEDIA_KIND_PHOTO, proto.MediaKind_MEDIA_KIND_FLOORPLAN, proto.MediaKind_MEDIA_KIND_DOCUMENT:
		return true
	default:
		return false
	}
}

// ApplyMediaHTTPStatus retains the relationship while recording a terminal 404
// only when verification binds that response to the link's exact target. Other
// non-200 responses remain ordinary HTTP-status outcomes; a 200 alone is not a
// downloaded result because MIME/magic validation and durable CAS still follow.
func ApplyMediaHTTPStatus(link *proto.MediaLink, targetID string, status int, exactTarget bool) {
	if link == nil || !MediaDownloadRequired(link.GetKind()) {
		return
	}
	if status == 404 && exactTarget && targetID != "" && targetID == link.GetTargetId() {
		link.DownloadOutcome = proto.DownloadOutcome_DOWNLOAD_OUTCOME_ASSET_NOT_FOUND
		return
	}
	if status != 200 {
		link.DownloadOutcome = proto.DownloadOutcome_DOWNLOAD_OUTCOME_HTTP_STATUS
	}
}

// BuildSmokeEvidence evaluates target-local positive expectations. Run IDs and
// exploration-local sequence numbers are deliberately assigned later by the
// fenced runner transaction.
func BuildSmokeEvidence(target *proto.ArchiveTarget, detail *Detail, exactIdentity, nonEmptyBody, nonEmptyMetadata bool) *proto.TargetSmokeEvidence {
	evidence := &proto.TargetSmokeEvidence{
		ExactIdentity:    exactIdentity,
		NonEmptyBody:     nonEmptyBody,
		NonEmptyMetadata: nonEmptyMetadata,
		MediaDiscovery:   proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN,
	}
	targetID := ""
	if target != nil {
		targetID = target.GetTargetId()
		evidence.TargetId = targetID
		evidence.PhotosExpected = target.GetExpectPhotos()
		evidence.FloorplanExpected = target.GetExpectFloorplan()
	}
	if detail == nil {
		return evidence
	}

	observationID := ""
	identityValid := strings.TrimSpace(targetID) != "" && detail.Snapshot != nil
	if detail.Snapshot != nil {
		observationID = detail.Snapshot.GetDetailObservationId()
		identityValid = identityValid && strings.TrimSpace(observationID) != ""
	}
	evidence.MediaDiscovery = detail.Discovery
	if detail.Snapshot == nil || detail.Snapshot.GetMediaDiscovery() != detail.Discovery {
		evidence.MediaDiscovery = proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN
	}
	evidence.RequiredAssetsTerminal = identityValid && len(detail.Media) > 0
	for _, link := range detail.Media {
		if link == nil {
			identityValid = false
			evidence.RequiredAssetsTerminal = false
			continue
		}
		if link.GetTargetId() != targetID || link.GetDetailObservationId() != observationID ||
			strings.TrimSpace(link.GetTargetId()) == "" || strings.TrimSpace(link.GetDetailObservationId()) == "" {
			identityValid = false
			evidence.RequiredAssetsTerminal = false
			continue
		}
		switch link.GetKind() {
		case proto.MediaKind_MEDIA_KIND_PHOTO:
			evidence.PhotosSatisfied = true
		case proto.MediaKind_MEDIA_KIND_FLOORPLAN:
			evidence.FloorplanSatisfied = true
		}
		if MediaDownloadRequired(link.GetKind()) && !terminalRequiredAssetOutcome(link.GetDownloadOutcome()) {
			evidence.RequiredAssetsTerminal = false
		}
	}

	evidence.SmokePassed = identityValid &&
		evidence.GetExactIdentity() &&
		evidence.GetNonEmptyBody() &&
		evidence.GetNonEmptyMetadata() &&
		evidence.GetMediaDiscovery() == proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE &&
		len(detail.Media) > 0 &&
		(!evidence.GetPhotosExpected() || evidence.GetPhotosSatisfied()) &&
		(!evidence.GetFloorplanExpected() || evidence.GetFloorplanSatisfied()) &&
		evidence.GetRequiredAssetsTerminal()
	return evidence
}

func terminalRequiredAssetOutcome(outcome proto.DownloadOutcome) bool {
	switch outcome {
	case proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED,
		proto.DownloadOutcome_DOWNLOAD_OUTCOME_ASSET_NOT_FOUND:
		return true
	default:
		return false
	}
}
