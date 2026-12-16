package extract

import (
	"encoding/json"
	"math"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"google.golang.org/protobuf/encoding/protojson"
)

type metadataScope struct {
	object           map[string]any
	depth            int
	propertyRelation bool
}

// metadataScopes is deliberately shallow and excludes related/recommended
// branches. It accommodates portal wrappers without harvesting a different
// listing's more attractive metadata.
func metadataScopes(root map[string]any) []metadataScope {
	scopes := []metadataScope{{object: root}}
	for index := 0; index < len(scopes); index++ {
		scope := scopes[index]
		if scope.depth >= 3 {
			continue
		}
		keys := make([]string, 0, len(scope.object))
		for key := range scope.object {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			if excludedMetadataBranch(key) {
				continue
			}
			child, ok := scope.object[key].(map[string]any)
			if !ok {
				continue
			}
			lowered, collision := lowerKeys(child)
			if collision || len(embeddedListingIDs(lowered)) > 0 {
				continue
			}
			scopes = append(scopes, metadataScope{
				object:           lowered,
				depth:            scope.depth + 1,
				propertyRelation: scope.propertyRelation || propertyRelationContainer(key),
			})
		}
	}
	return scopes
}

func excludedMetadataBranch(key string) bool {
	for _, marker := range []string{"related", "similar", "recommend", "nearby", "otherlistings", "morelistings"} {
		if strings.Contains(key, marker) {
			return true
		}
	}
	return false
}

func propertyRelationContainer(key string) bool {
	switch key {
	case "propertyrelation", "propertyprofile", "addressrelation", "addressprofile":
		return true
	default:
		return false
	}
}

func harvestMetadata(root map[string]any) (*proto.RecognizedMetadata, error) {
	scopes := metadataScopes(root)
	metadata := &proto.RecognizedMetadata{
		DisplayAddress: firstMetadataString(scopes, "displayaddress", "fulladdress", "formattedaddress", "streetaddress", "addressline", "address"),
		Suburb:         firstMetadataString(scopes, "suburb", "suburbname"),
		State:          firstMetadataString(scopes, "state", "statecode"),
		Postcode:       firstMetadataString(scopes, "postcode", "postalcode", "postcodevalue"),
		PropertyType:   firstMetadataString(scopes, "propertytypeformatted", "propertytype", "dwellingtype", "propertycategory", "subtype"),
	}
	metadata.Bedrooms = firstUint32(scopes, "bedrooms", "beds", "bedroomcount", "bed")
	metadata.Bathrooms = firstUint32(scopes, "bathrooms", "baths", "bathroomcount", "bath")
	metadata.CarSpaces = firstUint32(scopes, "carspaces", "carspacecount", "parkingspaces", "parking", "garages")
	metadata.LandSizeSqm = firstArea(scopes, "land")
	metadata.BuildingSizeSqm = firstArea(scopes, "building")
	metadata.Latitude = firstCoordinate(scopes, true)
	metadata.Longitude = firstCoordinate(scopes, false)
	if !metadataNonempty(metadata) {
		return nil, ErrMetadataEmpty
	}
	return metadata, nil
}

func metadataNonempty(metadata *proto.RecognizedMetadata) bool {
	return metadata.GetDisplayAddress() != "" || metadata.GetSuburb() != "" || metadata.GetState() != "" ||
		metadata.GetPostcode() != "" || metadata.GetPropertyType() != "" || metadata.Bedrooms != nil ||
		metadata.Bathrooms != nil || metadata.CarSpaces != nil || metadata.LandSizeSqm != nil ||
		metadata.BuildingSizeSqm != nil || metadata.Latitude != nil || metadata.Longitude != nil
}

func marshalRecognizedMetadata(metadata *proto.RecognizedMetadata) ([]byte, error) {
	return protojson.MarshalOptions{UseProtoNames: true}.Marshal(metadata)
}

func firstMetadataString(scopes []metadataScope, aliases ...string) string {
	for _, alias := range aliases {
		for _, scope := range scopes {
			value, present := scope.object[alias]
			if !present {
				continue
			}
			if text, ok := value.(string); ok {
				if cleaned := cleanMetadataString(text); cleaned != "" {
					return cleaned
				}
			}
		}
	}
	return ""
}

func cleanMetadataString(value string) string {
	value = strings.ToValidUTF8(value, "")
	cleaned := strings.Map(func(character rune) rune {
		if character == 0 || (character < 32 && character != '\t') || character == utf8.RuneError {
			return -1
		}
		return character
	}, value)
	return strings.TrimSpace(cleaned)
}

func firstUint32(scopes []metadataScope, aliases ...string) *uint32 {
	for _, alias := range aliases {
		for _, scope := range scopes {
			value, present := scope.object[alias]
			if !present {
				continue
			}
			number, ok := finiteNumber(value)
			if !ok || number < 0 || number > math.MaxUint32 || math.Trunc(number) != number {
				continue
			}
			converted := uint32(number)
			return &converted
		}
	}
	return nil
}

func finiteNumber(value any) (float64, bool) {
	var number float64
	switch typed := value.(type) {
	case json.Number:
		parsed, err := strconv.ParseFloat(typed.String(), 64)
		if err != nil {
			return 0, false
		}
		number = parsed
	case float64:
		number = typed
	case string:
		parsed, err := strconv.ParseFloat(strings.TrimSpace(typed), 64)
		if err != nil {
			return 0, false
		}
		number = parsed
	default:
		return 0, false
	}
	return number, !math.IsNaN(number) && !math.IsInf(number, 0)
}

var areaPattern = regexp.MustCompile(`(?i)^\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(ha|hectares?|m²|sqm|m2|sq\s?m)?\s*$`)

func firstArea(scopes []metadataScope, kind string) *float64 {
	aliases := []string{kind + "sizesqm", kind + "areasqm", kind + "size", kind + "area", kind}
	for _, alias := range aliases {
		for _, scope := range scopes {
			value, present := scope.object[alias]
			if !present {
				continue
			}
			if area, ok := parseAreaValue(value); ok {
				return &area
			}
		}
	}
	return nil
}

func parseAreaValue(value any) (float64, bool) {
	if object, ok := value.(map[string]any); ok {
		lowered, collision := lowerKeys(object)
		if collision {
			return 0, false
		}
		for _, key := range []string{"value", "sizeinsqm", "sqm", "size", "displayvalue", "display", "label", "text"} {
			if nested, present := lowered[key]; present {
				if area, ok := parseAreaValue(nested); ok {
					return area, true
				}
			}
		}
		return 0, false
	}
	if text, ok := value.(string); ok {
		matches := areaPattern.FindStringSubmatch(text)
		if len(matches) != 3 {
			return 0, false
		}
		number, err := strconv.ParseFloat(strings.ReplaceAll(matches[1], ",", ""), 64)
		if err != nil || number < 0 || math.IsNaN(number) || math.IsInf(number, 0) {
			return 0, false
		}
		unit := strings.ToLower(matches[2])
		if strings.HasPrefix(unit, "ha") || strings.HasPrefix(unit, "hectare") {
			number *= 10000
		}
		return number, true
	}
	number, ok := finiteNumber(value)
	return number, ok && number >= 0
}

func firstCoordinate(scopes []metadataScope, latitude bool) *float64 {
	aliases := []string{"longitude", "lng", "lon", "long"}
	minimum, maximum := -180.0, 180.0
	if latitude {
		aliases = []string{"latitude", "lat"}
		minimum, maximum = -90, 90
	}
	for _, alias := range aliases {
		for _, scope := range scopes {
			value, present := scope.object[alias]
			if !present {
				continue
			}
			number, ok := finiteNumber(value)
			if ok && number >= minimum && number <= maximum {
				return &number
			}
		}
	}
	return nil
}

func harvestListingPK(root map[string]any, seeded *int64) (*int64, error) {
	if seeded != nil && *seeded < 0 {
		return nil, ErrIdentityMismatch
	}
	var embedded *int64
	for _, key := range []string{"listingpk", "listing_pk"} {
		if value, present := root[key]; present {
			converted, err := parseListingPK(value)
			if err != nil {
				return nil, err
			}
			embedded = &converted
			break
		}
	}
	if seeded != nil && embedded != nil && *seeded != *embedded {
		return nil, ErrIdentityMismatch
	}
	if seeded != nil {
		converted := *seeded
		return &converted, nil
	}
	return embedded, nil
}

func parseListingPK(value any) (int64, error) {
	var text string
	switch typed := value.(type) {
	case json.Number:
		text = typed.String()
	case string:
		text = strings.TrimSpace(typed)
	default:
		return 0, ErrIdentityMismatch
	}
	converted, err := strconv.ParseInt(text, 10, 64)
	if err != nil || converted < 0 {
		return 0, ErrIdentityMismatch
	}
	return converted, nil
}

func harvestRelations(root map[string]any, target *proto.ArchiveTarget, snapshotID string) []*proto.PropertyRelation {
	relations := make([]*proto.PropertyRelation, 0, 1)
	indexes := make(map[string]int)
	for _, scope := range metadataScopes(root) {
		if scope.depth > 0 && !scope.propertyRelation {
			continue
		}
		addressKey := firstMetadataString([]metadataScope{scope}, "addresskey")
		profileURL := firstMetadataString([]metadataScope{scope}, "propertyprofileurl")
		if scope.propertyRelation {
			if genericProfile := firstMetadataString([]metadataScope{scope}, "profileurl"); profileURL == "" {
				profileURL = genericProfile
			}
		}
		if addressKey == "" && profileURL == "" {
			continue
		}
		if addressKey != "" && target.GetAddressKey() != "" && addressKey != target.GetAddressKey() {
			continue
		}
		if addressKey == "" {
			addressKey = target.GetAddressKey()
		}
		if profileURL != "" && !validProfileURL(profileURL) {
			continue
		}
		relation := &proto.PropertyRelation{
			SnapshotId: snapshotID,
			Source:     target.GetSource(),
			ListingId:  target.GetListingId(),
			AddressKey: addressKey,
			ProfileUrl: profileURL,
			Exact:      relationBool(scope.object, "exact", "isexact"),
			Building:   relationBool(scope.object, "building", "isbuilding"),
			Ambiguous:  relationBool(scope.object, "ambiguous", "isambiguous"),
		}
		switch strings.ToLower(firstMetadataString([]metadataScope{scope}, "matchtype", "addressmatch")) {
		case "exact":
			relation.Exact = true
		case "building":
			relation.Building = true
		case "ambiguous":
			relation.Ambiguous = true
		}
		key := addressKey + "\x00" + profileURL
		if index, duplicate := indexes[key]; duplicate {
			existing := relations[index]
			existing.Exact = existing.Exact && relation.Exact
			existing.Building = existing.Building || relation.Building
			existing.Ambiguous = existing.Ambiguous || relation.Ambiguous
			continue
		}
		indexes[key] = len(relations)
		relations = append(relations, relation)
	}
	sort.Slice(relations, func(left, right int) bool {
		if relations[left].GetAddressKey() == relations[right].GetAddressKey() {
			return relations[left].GetProfileUrl() < relations[right].GetProfileUrl()
		}
		return relations[left].GetAddressKey() < relations[right].GetAddressKey()
	})
	return relations
}

func relationBool(object map[string]any, keys ...string) bool {
	for _, key := range keys {
		if value, present := object[key]; present {
			if boolean, ok := value.(bool); ok {
				return boolean
			}
		}
	}
	return false
}

func validProfileURL(raw string) bool {
	parsed, err := url.Parse(raw)
	return err == nil && strings.EqualFold(parsed.Scheme, "https") && parsed.Hostname() != "" && parsed.User == nil && parsed.Fragment == ""
}
