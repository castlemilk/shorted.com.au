package app

import (
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"path"
	"regexp"
	"sort"
	"strings"

	housingarchivev1 "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
)

const (
	selectionVersion     = 1
	reaProductionHost    = "www.realestate.com.au"
	domainProductionHost = "www.domain.com.au"
)

var (
	// ErrInvalidSelection is a closed error class. Selection errors never include
	// private URLs, address identity, credentials or listing field values.
	ErrInvalidSelection = errors.New("invalid selection")

	internalSelectionID = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$`)
	listingIdentity     = regexp.MustCompile(`^[1-9][0-9]{0,18}$`)
	listingPathSuffix   = regexp.MustCompile(`(?:^|-)([1-9][0-9]{0,18})$`)
)

// selectionHostPolicy is package-internal. Production callers receive only the
// fixed portal hosts; same-package tests can supply invalid synthetic hosts.
// It is deliberately not configurable through flags or the environment.
type selectionHostPolicy struct {
	reaPortalHost    string
	domainPortalHost string
}

var productionSelectionHostPolicy = selectionHostPolicy{
	reaPortalHost:    reaProductionHost,
	domainPortalHost: domainProductionHost,
}

type selectionDocument struct {
	Version           int                `json:"version"`
	ExplorationID     string             `json:"exploration_id"`
	AllowedMediaHosts []string           `json:"allowed_media_hosts"`
	Targets           []*selectionTarget `json:"targets"`
	Caps              json.RawMessage    `json:"caps"`
	Limits            json.RawMessage    `json:"limits"`
	DetailBytes       json.RawMessage    `json:"detail_bytes"`
}

type selectionTarget struct {
	TargetID         string          `json:"target_id"`
	Source           string          `json:"source"`
	ListingID        string          `json:"listing_id"`
	ListingPK        json.RawMessage `json:"listing_pk"`
	PropertyComAUPID json.RawMessage `json:"property_com_au_pid"`
	AddressKey       string          `json:"address_key"`
	RequestedURL     string          `json:"requested_url"`
	CanonicalURL     string          `json:"canonical_url"`
	Active           *bool           `json:"active"`
	LicenceWarning   string          `json:"licence_warning"`
	IdentityWarning  string          `json:"identity_warning"`
	ExpectPhotos     *bool           `json:"expect_photos"`
	ExpectFloorplan  *bool           `json:"expect_floorplan"`
	MediaHosts       []string        `json:"media_hosts"`
}

// ParseSelection imports one versioned local selection using only production
// portal hosts. It performs no network, DNS, browser or archive-root operation.
func ParseSelection(reader io.Reader) (*housingarchivev1.Exploration, error) {
	return parseSelection(reader, productionSelectionHostPolicy)
}

func parseSelection(reader io.Reader, hosts selectionHostPolicy) (*housingarchivev1.Exploration, error) {
	if reader == nil || hosts.reaPortalHost == "" || hosts.domainPortalHost == "" {
		return nil, ErrInvalidSelection
	}
	decoder := json.NewDecoder(reader)
	decoder.DisallowUnknownFields()
	var document selectionDocument
	if err := decoder.Decode(&document); err != nil {
		return nil, ErrInvalidSelection
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return nil, ErrInvalidSelection
	}
	if document.Version != selectionVersion || !internalSelectionID.MatchString(document.ExplorationID) ||
		len(document.Caps) != 0 || len(document.Limits) != 0 || len(document.DetailBytes) != 0 ||
		len(document.Targets) != 2 {
		return nil, ErrInvalidSelection
	}

	allowedHosts, err := normalizeSelectionMediaHosts(document.AllowedMediaHosts)
	if err != nil {
		return nil, err
	}
	allowed := make(map[string]struct{}, len(allowedHosts))
	for _, host := range allowedHosts {
		allowed[host] = struct{}{}
	}

	exploration := &housingarchivev1.Exploration{
		ExplorationId:     document.ExplorationID,
		AllowedMediaHosts: allowedHosts,
		Caps:              selectionCaps(),
	}
	targetIDs := make(map[string]struct{}, 2)
	listingIdentities := make(map[string]struct{}, 2)
	sources := make(map[housingarchivev1.Source]struct{}, 2)
	for _, selected := range document.Targets {
		if selected == nil || !internalSelectionID.MatchString(selected.TargetID) ||
			!listingIdentity.MatchString(selected.ListingID) || selected.Active == nil || !*selected.Active ||
			selected.ExpectPhotos == nil || selected.ExpectFloorplan == nil ||
			len(selected.ListingPK) != 0 || len(selected.PropertyComAUPID) != 0 {
			return nil, ErrInvalidSelection
		}
		if _, duplicate := targetIDs[selected.TargetID]; duplicate {
			return nil, ErrInvalidSelection
		}
		targetIDs[selected.TargetID] = struct{}{}

		var source housingarchivev1.Source
		var portalHost string
		switch selected.Source {
		case "rea":
			source = housingarchivev1.Source_SOURCE_REA
			portalHost = hosts.reaPortalHost
		case "domain":
			source = housingarchivev1.Source_SOURCE_DOMAIN
			portalHost = hosts.domainPortalHost
		default:
			return nil, ErrInvalidSelection
		}
		if _, duplicate := sources[source]; duplicate {
			return nil, ErrInvalidSelection
		}
		sources[source] = struct{}{}
		identityKey := selected.Source + "\x00" + selected.ListingID
		if _, duplicate := listingIdentities[identityKey]; duplicate {
			return nil, ErrInvalidSelection
		}
		listingIdentities[identityKey] = struct{}{}

		requestedURL, err := normalizeSelectionPortalURL(selected.RequestedURL, portalHost, selected.ListingID)
		if err != nil {
			return nil, err
		}
		canonicalURL, err := normalizeSelectionPortalURL(selected.CanonicalURL, portalHost, selected.ListingID)
		if err != nil {
			return nil, err
		}
		targetMediaHosts := append([]string{}, selected.MediaHosts...)
		sort.Strings(targetMediaHosts)
		for index, host := range targetMediaHosts {
			if !validSelectionMediaHost(host) {
				return nil, ErrInvalidSelection
			}
			if _, predeclared := allowed[host]; !predeclared {
				return nil, ErrInvalidSelection
			}
			if index > 0 && targetMediaHosts[index-1] == host {
				return nil, ErrInvalidSelection
			}
		}

		exploration.Targets = append(exploration.Targets, &housingarchivev1.ArchiveTarget{
			TargetId:        selected.TargetID,
			Source:          source,
			ListingId:       selected.ListingID,
			AddressKey:      selected.AddressKey,
			RequestedUrl:    requestedURL,
			CanonicalUrl:    canonicalURL,
			Active:          true,
			LicenceWarning:  selected.LicenceWarning,
			IdentityWarning: selected.IdentityWarning,
			ExpectPhotos:    *selected.ExpectPhotos,
			ExpectFloorplan: *selected.ExpectFloorplan,
			MediaHosts:      targetMediaHosts,
		})
	}
	if len(sources) != 2 {
		return nil, ErrInvalidSelection
	}
	sort.Slice(exploration.Targets, func(i, j int) bool {
		return exploration.Targets[i].GetSource() < exploration.Targets[j].GetSource()
	})
	return exploration, nil
}

func selectionCaps() *housingarchivev1.ArchiveCaps {
	limits := DefaultLimits()
	return &housingarchivev1.ArchiveCaps{
		DetailBytes:          limits.DetailBytes,
		MaxRedirects:         uint32(limits.MaxRedirects),
		NavigationTimeoutMs:  limits.NavigationTimeout.Milliseconds(),
		InvocationTimeoutMs:  limits.InvocationTimeout.Milliseconds(),
		MediaBytes:           limits.MediaBytes,
		MaxDiscoveredEntries: uint32(limits.MaxDiscoveredEntries),
		ExplorationBytes:     limits.ExplorationBytes,
	}
}

func normalizeSelectionPortalURL(raw, portalHost, listingID string) (string, error) {
	if raw == "" || len(raw) > 8192 || raw != strings.TrimSpace(raw) || strings.Contains(raw, `\`) {
		return "", ErrInvalidSelection
	}
	parsed, err := url.Parse(raw)
	if err != nil || !strings.EqualFold(parsed.Scheme, "https") || parsed.Opaque != "" ||
		parsed.User != nil || parsed.Fragment != "" || parsed.RawFragment != "" ||
		parsed.RawQuery != "" || parsed.ForceQuery || !strings.EqualFold(parsed.Host, portalHost) {
		return "", ErrInvalidSelection
	}
	escapedPath := strings.ToLower(parsed.EscapedPath())
	if strings.Contains(escapedPath, "%2f") || strings.Contains(escapedPath, "%5c") ||
		!strings.HasPrefix(parsed.Path, "/") || parsed.Path == "/" {
		return "", ErrInvalidSelection
	}
	for _, segment := range strings.Split(parsed.Path, "/") {
		if segment == "." || segment == ".." || strings.Contains(segment, `\`) {
			return "", ErrInvalidSelection
		}
	}
	normalizedPath := path.Clean(parsed.Path)
	matches := listingPathSuffix.FindStringSubmatch(path.Base(normalizedPath))
	if len(matches) != 2 || matches[1] != listingID {
		return "", ErrInvalidSelection
	}
	normalized := &url.URL{Scheme: "https", Host: strings.ToLower(portalHost), Path: normalizedPath}
	return normalized.String(), nil
}

func normalizeSelectionMediaHosts(rawHosts []string) ([]string, error) {
	if len(rawHosts) == 0 {
		return nil, ErrInvalidSelection
	}
	hosts := append([]string(nil), rawHosts...)
	sort.Strings(hosts)
	for index, host := range hosts {
		if !validSelectionMediaHost(host) || (index > 0 && hosts[index-1] == host) {
			return nil, ErrInvalidSelection
		}
	}
	return hosts, nil
}

func validSelectionMediaHost(host string) bool {
	if host == "" || len(host) > 253 || host != strings.ToLower(host) ||
		host != strings.TrimSpace(host) || strings.Contains(host, "..") {
		return false
	}
	labels := strings.Split(host, ".")
	if len(labels) < 2 {
		return false
	}
	for _, label := range labels {
		if label == "" || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, character := range label {
			if (character < 'a' || character > 'z') && (character < '0' || character > '9') && character != '-' {
				return false
			}
		}
	}
	return true
}
