// Package extract parses recognized archive fields without retaining raw detail
// bytes or choosing listing objects by richness.
package extract

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"sort"
	"strings"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"golang.org/x/net/html"
)

const (
	// ParserVersion is persisted with every snapshot so extraction changes remain
	// attributable to the parser that observed them.
	ParserVersion = "housing-archive-extract-v1"

	maxDetailBytes  = 10 * 1024 * 1024
	maxJSONDepth    = 40
	maxJSONNodes    = 100000
	maxDOMNodes     = 100000
	maxScripts      = 256
	maxJSONBlobs    = 512
	maxJSONScanWork = 4 * maxDetailBytes
)

var (
	// ErrIdentityMismatch is returned when seed, final URL and embedded identity
	// do not agree. Its text deliberately contains no private URL or address.
	ErrIdentityMismatch = errors.New("listing identity mismatch")
	// ErrIdentityAmbiguous is returned when more than one exact object remains or
	// one object asserts conflicting listing identities.
	ErrIdentityAmbiguous = errors.New("listing identity ambiguous")
	// ErrMetadataEmpty prevents an identity-only shell becoming a smoke record.
	ErrMetadataEmpty = errors.New("recognized metadata empty")
	// ErrDocumentUnrecognized means no usable listing document was recognized.
	ErrDocumentUnrecognized = errors.New("detail document unrecognized")
	// ErrDocumentTooComplex closes depth, node and container-limit failures.
	ErrDocumentTooComplex = errors.New("detail document too complex")
)

// Detail contains only typed recognized extraction products. MetadataJSON is a
// separate recognized-metadata artifact; raw detail bytes and artifact storage
// remain the runner's responsibility.
type Detail struct {
	Snapshot     *proto.ListingSnapshot
	Price        *proto.AskingPriceObservation
	Media        []*proto.MediaLink
	Relations    []*proto.PropertyRelation
	Discovery    proto.MediaDiscovery
	MetadataJSON []byte

	// candidate is private normalized JSON retained for the focused media
	// extractor. It is never serialized into the metadata artifact.
	candidate map[string]any
}

type listingCandidate struct {
	object map[string]any
	source proto.Source
	id     string
}

type documentCandidates struct {
	matches     []listingCandidate
	sawListing  bool
	ambiguousID bool
	nodes       int
}

// ParseDetail performs fail-closed candidate selection before harvesting any
// fields. In particular, a richer related listing cannot displace an exact one.
func ParseDetail(target *proto.ArchiveTarget, observation *proto.FetchObservation, body []byte) (Detail, error) {
	if err := validateExactIdentity(target, observation); err != nil {
		return Detail{}, err
	}
	candidate, err := selectDetailCandidate(body, target.GetSource(), target.GetListingId())
	if err != nil {
		return Detail{}, err
	}

	observedAt := observation.GetFinishedAtUnixMs()
	if observedAt == 0 {
		observedAt = observation.GetStartedAtUnixMs()
	}
	snapshotID := observation.GetObservationId() + ":snapshot"
	metadata, err := harvestMetadata(candidate.object)
	if err != nil {
		return Detail{}, err
	}
	metadataJSON, err := marshalRecognizedMetadata(metadata)
	if err != nil {
		return Detail{}, ErrDocumentUnrecognized
	}
	listingPK, err := harvestListingPK(candidate.object, target.ListingPk)
	if err != nil {
		return Detail{}, err
	}

	// Media is deliberately uncertain until the separate strict media parser has
	// understood every recognized container and entry.
	discovery := proto.MediaDiscovery_MEDIA_DISCOVERY_UNCERTAIN
	snapshot := &proto.ListingSnapshot{
		SnapshotId:            snapshotID,
		Source:                target.GetSource(),
		ListingId:             target.GetListingId(),
		ListingPk:             listingPK,
		ParserVersion:         ParserVersion,
		DetailObservationId:   observation.GetObservationId(),
		RecognizedMetadata:    metadata,
		RawBodyArtifactSha256: observation.GetDecodedSha256(),
		MediaDiscovery:        discovery,
		ObservedAtUnixMs:      observedAt,
	}
	price := harvestPrice(candidate.object, snapshotID, observedAt)
	relations := harvestRelations(candidate.object, target, snapshotID)
	return Detail{
		Snapshot:     snapshot,
		Price:        price,
		Media:        nil,
		Relations:    relations,
		Discovery:    discovery,
		MetadataJSON: metadataJSON,
		candidate:    candidate.object,
	}, nil
}

func selectDetailCandidate(body []byte, source proto.Source, listingID string) (listingCandidate, error) {
	if len(body) == 0 {
		return listingCandidate{}, ErrDocumentUnrecognized
	}
	if len(body) > maxDetailBytes {
		return listingCandidate{}, ErrDocumentTooComplex
	}
	document, err := html.Parse(bytes.NewReader(body))
	if err != nil {
		return listingCandidate{}, ErrDocumentUnrecognized
	}
	scripts, err := detailScripts(document)
	if err != nil {
		return listingCandidate{}, err
	}
	var found documentCandidates
	scanner := jsonScanner{workRemaining: maxJSONScanWork}
	for _, script := range scripts {
		context := scriptSource(script)
		blobs, err := scanner.jsonBlobs(script.text)
		if err != nil {
			return listingCandidate{}, err
		}
		for _, blob := range blobs {
			value, err := decodeJSON(blob)
			if err != nil {
				continue
			}
			if err := found.walk(value, context, source, listingID, 0); err != nil {
				return listingCandidate{}, err
			}
		}
	}
	if found.ambiguousID || len(found.matches) > 1 {
		return listingCandidate{}, ErrIdentityAmbiguous
	}
	if len(found.matches) == 1 {
		return found.matches[0], nil
	}
	if found.sawListing {
		return listingCandidate{}, ErrIdentityMismatch
	}
	return listingCandidate{}, ErrDocumentUnrecognized
}

type detailScript struct {
	id   string
	text string
}

func detailScripts(document *html.Node) ([]detailScript, error) {
	var scripts []detailScript
	nodes := 0
	var visit func(*html.Node, int) error
	visit = func(node *html.Node, depth int) error {
		nodes++
		if nodes > maxDOMNodes || depth > maxJSONDepth {
			return ErrDocumentTooComplex
		}
		if node.Type == html.ElementNode && node.Data == "script" {
			if len(scripts) >= maxScripts {
				return ErrDocumentTooComplex
			}
			var script detailScript
			for _, attribute := range node.Attr {
				if attribute.Key == "id" {
					script.id = attribute.Val
				}
			}
			var text strings.Builder
			for child := node.FirstChild; child != nil; child = child.NextSibling {
				if child.Type == html.TextNode {
					text.WriteString(child.Data)
				}
			}
			script.text = text.String()
			scripts = append(scripts, script)
		}
		for child := node.FirstChild; child != nil; child = child.NextSibling {
			if err := visit(child, depth+1); err != nil {
				return err
			}
		}
		return nil
	}
	if err := visit(document, 0); err != nil {
		return nil, err
	}
	return scripts, nil
}

func scriptSource(script detailScript) proto.Source {
	nextData := script.id == "__NEXT_DATA__"
	argonaut := strings.Contains(script.text, "ArgonautExchange") || strings.Contains(script.text, "__PRERENDERED_STATE__")
	if nextData == argonaut {
		return proto.Source_SOURCE_UNSPECIFIED
	}
	if nextData {
		return proto.Source_SOURCE_DOMAIN
	}
	return proto.Source_SOURCE_REA
}

func decodeJSON(blob string) (any, error) {
	decoder := json.NewDecoder(strings.NewReader(blob))
	decoder.UseNumber()
	var value any
	if err := decoder.Decode(&value); err != nil {
		return nil, err
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return nil, errors.New("trailing JSON")
	}
	return value, nil
}

func (found *documentCandidates) walk(value any, context, targetSource proto.Source, targetID string, depth int) error {
	found.nodes++
	if found.nodes > maxJSONNodes || depth > maxJSONDepth {
		return ErrDocumentTooComplex
	}
	switch typed := value.(type) {
	case map[string]any:
		object, collision := lowerKeys(typed)
		identities := embeddedListingIDs(object)
		if len(identities) > 0 && hasDetailEvidence(object) {
			found.sawListing = true
			matchesID := false
			for _, identity := range identities {
				if identity == targetID {
					matchesID = true
					break
				}
			}
			if matchesID {
				if collision || len(identities) != 1 {
					found.ambiguousID = true
				} else if embeddedSource(object, context) == targetSource {
					found.matches = append(found.matches, listingCandidate{object: object, source: targetSource, id: targetID})
				}
			}
		}
		keys := make([]string, 0, len(typed))
		for key := range typed {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			if err := found.walk(typed[key], context, targetSource, targetID, depth+1); err != nil {
				return err
			}
		}
	case []any:
		for _, child := range typed {
			if err := found.walk(child, context, targetSource, targetID, depth+1); err != nil {
				return err
			}
		}
	case string:
		trimmed := strings.TrimSpace(typed)
		if len(trimmed) > 2 && len(trimmed) <= maxDetailBytes && (trimmed[0] == '{' || trimmed[0] == '[') {
			inner, err := decodeJSON(trimmed)
			if err == nil {
				return found.walk(inner, context, targetSource, targetID, depth+1)
			}
		}
	}
	return nil
}

func hasDetailEvidence(object map[string]any) bool {
	for _, key := range []string{
		"address", "displayaddress", "fulladdress", "formattedaddress", "listingsummary",
		"propertytype", "propertytypeformatted", "dwellingtype", "bedrooms", "beds", "bathrooms", "baths",
		"propertysizes", "landsizesqm", "landsize", "landarea", "buildingsizesqm", "buildingsize",
		"geolocation", "location", "latitude", "longitude", "price", "pricedisplay", "displayprice",
		"description", "listingdescription", "features", "images", "media", "propertyrelation", "propertyprofile",
	} {
		if _, present := object[key]; present {
			return true
		}
	}
	return false
}

func lowerKeys(object map[string]any) (map[string]any, bool) {
	lowered := make(map[string]any, len(object))
	collision := false
	for key, value := range object {
		normalized := strings.ToLower(key)
		if _, present := lowered[normalized]; present {
			collision = true
		}
		lowered[normalized] = value
	}
	return lowered, collision
}

// jsonScanner shares one work budget between assignment enumeration and every
// balanced-JSON scan. Incomplete candidates therefore cannot restart an
// unbounded scan-to-end for each assignment in the same script.
type jsonScanner struct {
	workRemaining int
	blobCount     int
}

func (scanner *jsonScanner) consume(work int) error {
	if work > scanner.workRemaining {
		return ErrDocumentTooComplex
	}
	scanner.workRemaining -= work
	return nil
}

func (scanner *jsonScanner) appendBlob(blobs []string, blob string) ([]string, error) {
	if scanner.blobCount >= maxJSONBlobs {
		return nil, ErrDocumentTooComplex
	}
	scanner.blobCount++
	return append(blobs, blob), nil
}

func (scanner *jsonScanner) jsonBlobs(text string) ([]string, error) {
	var blobs []string
	trimmed := strings.TrimSpace(text)
	if len(trimmed) > 0 && (trimmed[0] == '{' || trimmed[0] == '[') {
		blob, _, ok, err := scanner.balancedJSON(trimmed, 0)
		if err != nil {
			return nil, err
		}
		if ok {
			blobs, err = scanner.appendBlob(blobs, blob)
			if err != nil {
				return nil, err
			}
		}
	}
	for index := 0; index < len(text); index++ {
		if err := scanner.consume(1); err != nil {
			return nil, err
		}
		if text[index] != '=' {
			continue
		}
		open := index + 1
		for open < len(text) && jsonWhitespace(text[open]) {
			if err := scanner.consume(1); err != nil {
				return nil, err
			}
			open++
		}
		if open >= len(text) || (text[open] != '{' && text[open] != '[') {
			continue
		}
		blob, end, ok, err := scanner.balancedJSON(text, open)
		if err != nil {
			return nil, err
		}
		if ok {
			blobs, err = scanner.appendBlob(blobs, blob)
			if err != nil {
				return nil, err
			}
			index = end
		}
	}
	return blobs, nil
}

func jsonWhitespace(character byte) bool {
	switch character {
	case ' ', '\t', '\r', '\n':
		return true
	default:
		return false
	}
}

// balancedJSON understands nested mixed object/array containers and ignores
// brackets inside quoted strings. It never executes script text. Every scanned
// byte is charged to the same document-local budget as assignment enumeration.
func (scanner *jsonScanner) balancedJSON(text string, start int) (blob string, end int, ok bool, err error) {
	if start < 0 || start >= len(text) || (text[start] != '{' && text[start] != '[') {
		return "", start, false, nil
	}
	stack := make([]byte, 0, 16)
	inString := false
	escaped := false
	for index := start; index < len(text); index++ {
		if err := scanner.consume(1); err != nil {
			return "", index, false, err
		}
		character := text[index]
		if inString {
			switch {
			case escaped:
				escaped = false
			case character == '\\':
				escaped = true
			case character == '"':
				inString = false
			}
			continue
		}
		switch character {
		case '"':
			inString = true
		case '{':
			stack = append(stack, '}')
		case '[':
			stack = append(stack, ']')
		case '}', ']':
			if len(stack) == 0 || stack[len(stack)-1] != character {
				return "", index, false, nil
			}
			stack = stack[:len(stack)-1]
			if len(stack) == 0 {
				return text[start : index+1], index, true, nil
			}
		}
	}
	return "", len(text), false, nil
}
