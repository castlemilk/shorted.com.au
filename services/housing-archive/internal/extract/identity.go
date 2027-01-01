package extract

import (
	"encoding/json"
	"net/url"
	"path"
	"regexp"
	"strings"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

var (
	listingIDPattern    = regexp.MustCompile(`^[1-9][0-9]{0,18}$`)
	listingURLIDPattern = regexp.MustCompile(`(?:^|-)([1-9][0-9]{0,18})$`)
)

// ValidateExactIdentity requires the durable seed and captured request/final
// URLs to identify one normalized source+listing pair. Body extraction applies
// the same check before selecting its embedded object.
func ValidateExactIdentity(target *proto.ArchiveTarget, observation *proto.FetchObservation) error {
	if target == nil || observation == nil || !listingIDPattern.MatchString(target.GetListingId()) ||
		(target.GetSource() != proto.Source_SOURCE_REA && target.GetSource() != proto.Source_SOURCE_DOMAIN) {
		return ErrIdentityMismatch
	}
	for _, raw := range []string{target.GetRequestedUrl(), target.GetCanonicalUrl(), observation.GetRequestedUrl(), observation.GetFinalUrl()} {
		source, listingID, ok := canonicalURLIdentity(raw)
		if !ok || source != target.GetSource() || listingID != target.GetListingId() {
			return ErrIdentityMismatch
		}
	}
	return nil
}

func canonicalURLIdentity(raw string) (proto.Source, string, bool) {
	if raw == "" || len(raw) > 8192 || raw != strings.TrimSpace(raw) || strings.Contains(raw, `\`) {
		return proto.Source_SOURCE_UNSPECIFIED, "", false
	}
	parsed, err := url.Parse(raw)
	if err != nil || !strings.EqualFold(parsed.Scheme, "https") || parsed.Opaque != "" || parsed.User != nil ||
		parsed.Fragment != "" || !strings.HasPrefix(parsed.Path, "/") {
		return proto.Source_SOURCE_UNSPECIFIED, "", false
	}
	var source proto.Source
	switch strings.TrimSuffix(strings.ToLower(parsed.Hostname()), ".") {
	case "realestate.com.au", "www.realestate.com.au":
		source = proto.Source_SOURCE_REA
	case "domain.com.au", "www.domain.com.au":
		source = proto.Source_SOURCE_DOMAIN
	default:
		return proto.Source_SOURCE_UNSPECIFIED, "", false
	}
	if parsed.Port() != "" {
		return proto.Source_SOURCE_UNSPECIFIED, "", false
	}
	cleanPath := path.Clean(parsed.Path)
	for _, segment := range strings.Split(cleanPath, "/") {
		if segment == "." || segment == ".." || strings.Contains(segment, `\`) {
			return proto.Source_SOURCE_UNSPECIFIED, "", false
		}
	}
	matches := listingURLIDPattern.FindStringSubmatch(path.Base(cleanPath))
	if len(matches) != 2 {
		return proto.Source_SOURCE_UNSPECIFIED, "", false
	}
	return source, matches[1], true
}

// embeddedListingIDs returns every distinct identity asserted by recognized
// listing-ID keys. More than one distinct value is ambiguous, even when one of
// those values matches the target.
func embeddedListingIDs(object map[string]any) []string {
	seen := make(map[string]struct{}, 3)
	var identities []string
	for _, key := range []string{"listingid", "listing_id", "id"} {
		value, present := object[key]
		if !present {
			continue
		}
		identity, ok := listingIDString(value)
		if !ok {
			continue
		}
		if _, duplicate := seen[identity]; duplicate {
			continue
		}
		seen[identity] = struct{}{}
		identities = append(identities, identity)
	}
	return identities
}

func listingIDString(value any) (string, bool) {
	var identity string
	switch typed := value.(type) {
	case string:
		identity = strings.TrimSpace(typed)
	case json.Number:
		identity = typed.String()
	default:
		return "", false
	}
	return identity, listingIDPattern.MatchString(identity)
}

func embeddedSource(object map[string]any, context proto.Source) proto.Source {
	asserted := proto.Source_SOURCE_UNSPECIFIED
	hasAssertion := false
	for _, key := range []string{"source", "listingsource", "portal", "provider", "site"} {
		value, present := object[key]
		if !present {
			continue
		}
		text, ok := value.(string)
		if !ok {
			return proto.Source_SOURCE_UNSPECIFIED
		}
		var source proto.Source
		switch strings.ToLower(strings.TrimSpace(text)) {
		case "rea", "realestate", "realestate.com.au", "www.realestate.com.au":
			source = proto.Source_SOURCE_REA
		case "domain", "domain.com.au", "www.domain.com.au":
			source = proto.Source_SOURCE_DOMAIN
		default:
			return proto.Source_SOURCE_UNSPECIFIED
		}
		if hasAssertion && source != asserted {
			return proto.Source_SOURCE_UNSPECIFIED
		}
		asserted = source
		hasAssertion = true
	}
	if hasAssertion {
		return asserted
	}
	return context
}
