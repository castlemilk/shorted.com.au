package housingarchivev1

import (
	"bytes"
	"context"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/descriptorpb"
	"sigs.k8s.io/yaml"
)

func TestArchiveProtoGenerationDrift(t *testing.T) {
	for _, tool := range []string{"buf", "protoc-gen-go"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Fatalf("required local archive proto generator %q is unavailable: %v", tool, err)
		}
	}

	sourceDir := archiveProtoDir(t)
	assertGoOnlyGenerationConfig(t, filepath.Join(sourceDir, "buf.gen.yaml"))

	temporaryDir := t.TempDir()
	for _, name := range []string{"archive.proto", "buf.yaml", "buf.gen.yaml"} {
		copyTestFile(t, filepath.Join(sourceDir, name), filepath.Join(temporaryDir, name))
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, "buf", "generate")
	command.Dir = temporaryDir
	command.Env = append(os.Environ(), "GOWORK=off")
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("local buf generate failed: %v\n%s", err, output)
	}

	regenerated, err := os.ReadFile(filepath.Join(temporaryDir, "archive.pb.go"))
	if err != nil {
		t.Fatalf("read regenerated archive.pb.go: %v", err)
	}
	committed, err := os.ReadFile(filepath.Join(sourceDir, "archive.pb.go"))
	if err != nil {
		t.Fatalf("read committed archive.pb.go: %v", err)
	}
	if !bytes.Equal(regenerated, committed) {
		t.Fatalf("archive.pb.go is stale: run GOWORK=off buf generate in %s and commit the exact local protoc-gen-go output", sourceDir)
	}
}

func TestArchiveProtoLint(t *testing.T) {
	if _, err := exec.LookPath("buf"); err != nil {
		t.Fatalf("required local archive proto linter %q is unavailable: %v", "buf", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, "buf", "lint")
	command.Dir = archiveProtoDir(t)
	command.Env = append(os.Environ(), "GOWORK=off")
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("local buf lint failed: %v\n%s", err, output)
	}
}

func TestArchiveProtoStaysInternal(t *testing.T) {
	root := repositoryRoot(t)
	for _, relativeRoot := range []string{"proto", "services/gen", "web", "sdks", "api", "web/public"} {
		if err := scanArchivePublicSurface(root, relativeRoot); err != nil {
			t.Fatalf("archive public-surface isolation failed under %s: %v", relativeRoot, err)
		}
	}

	for _, relativePath := range []string{"proto/buf.yaml", "proto/buf.gen.yaml"} {
		path := filepath.Join(root, filepath.FromSlash(relativePath))
		contents, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("read root Buf config %s: %v", relativePath, err)
		}
		var parsed any
		if err := yaml.Unmarshal(contents, &parsed); err != nil {
			t.Fatalf("parse root Buf config %s: %v", relativePath, err)
		}
		if err := rejectParsedInternalReferences(parsed); err != nil {
			t.Fatalf("root Buf config %s references the private archive: %v", relativePath, err)
		}
	}
}

func TestArchivePublicSurfaceScanCacheExclusions(t *testing.T) {
	for _, test := range []struct {
		name         string
		relativePath string
		wantError    string
	}{
		{name: "Next.js cache content is ignored", relativePath: "web/.next/cache/eslint/.cache_test"},
		{
			name:         "Next.js build output remains isolated",
			relativePath: "web/.next/server/app.js",
			wantError:    `private archive token "ArchiveTarget" appears in public file web/.next/server/app.js`,
		},
		{
			name:         "public content remains isolated",
			relativePath: "web/public/archive.txt",
			wantError:    `private archive token "ArchiveTarget" appears in public file web/public/archive.txt`,
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			root := t.TempDir()
			path := filepath.Join(root, filepath.FromSlash(test.relativePath))
			if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
				t.Fatalf("create test directory: %v", err)
			}
			if err := os.WriteFile(path, []byte("ArchiveTarget"), 0o600); err != nil {
				t.Fatalf("write test file: %v", err)
			}

			err := scanArchivePublicSurface(root, "web")
			if test.wantError == "" {
				if err != nil {
					t.Fatalf("scan generated cache: %v", err)
				}
				return
			}
			if err == nil {
				t.Fatalf("scan %s succeeded, want public-surface isolation failure", test.relativePath)
			}
			if !strings.Contains(err.Error(), test.wantError) {
				t.Fatalf("scan error = %q, want it to contain %q", err, test.wantError)
			}
		})
	}
}

func scanArchivePublicSurface(root, relativeRoot string) error {
	walkRoot := filepath.Join(root, filepath.FromSlash(relativeRoot))
	return filepath.WalkDir(walkRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() && (entry.Name() == "node_modules" ||
			(entry.Name() == "cache" && filepath.Base(filepath.Dir(path)) == ".next")) {
			return filepath.SkipDir
		}

		relativePath, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		if token := forbiddenArchiveToken(filepath.ToSlash(relativePath)); token != "" {
			return fmt.Errorf("private archive token %q appears in public path %s", token, relativePath)
		}
		if entry.IsDir() || !entry.Type().IsRegular() {
			return nil
		}
		contents, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if token := forbiddenArchiveToken(string(contents)); token != "" {
			return fmt.Errorf("private archive token %q appears in public file %s", token, relativePath)
		}
		return nil
	})
}

func TestArchiveProtoContract(t *testing.T) {
	descriptor := File_archive_proto
	if got, want := string(descriptor.Package()), "housingarchive.v1"; got != want {
		t.Fatalf("proto package = %q, want %q", got, want)
	}
	options, ok := descriptor.Options().(*descriptorpb.FileOptions)
	if !ok {
		t.Fatalf("archive.proto options have type %T, want *descriptorpb.FileOptions", descriptor.Options())
	}
	if got, want := options.GetGoPackage(), "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1;housingarchivev1"; got != want {
		t.Fatalf("go_package = %q, want %q", got, want)
	}
	if got := descriptor.Imports().Len(); got != 0 {
		t.Fatalf("archive.proto has %d imports; internal records must remain dependency-free", got)
	}

	for _, name := range []protoreflect.Name{
		"Source", "BodyKind", "FetchOutcome", "DownloadOutcome", "MediaKind", "Codec", "MediaDiscovery", "AskingPriceKind",
	} {
		if descriptor.Enums().ByName(name) == nil {
			t.Errorf("required enum %s is absent", name)
		}
	}

	requiredFields := map[protoreflect.Name][]string{
		"ArchiveTarget":          {"target_id", "source", "listing_id", "listing_pk", "address_key", "requested_url", "canonical_url", "active", "licence_warning", "identity_warning", "expect_photos", "expect_floorplan", "media_hosts"},
		"FetchObservation":       {"observation_id", "run_id", "target_id", "request_correlation_id", "requested_url", "final_url", "started_at_unix_ms", "finished_at_unix_ms", "http_status", "outcome", "body_kind", "content_encoding", "cdp_base64_encoded", "cdp_from_cache", "decoded_sha256", "error_class"},
		"ListingSnapshot":        {"snapshot_id", "source", "listing_id", "listing_pk", "parser_version", "detail_observation_id", "recognized_metadata", "raw_body_artifact_sha256", "metadata_artifact_sha256", "media_discovery", "observed_at_unix_ms"},
		"RecognizedMetadata":     {"property_type", "bedrooms", "bathrooms", "car_spaces", "land_size_sqm", "building_size_sqm", "latitude", "longitude"},
		"AskingPriceObservation": {"snapshot_id", "observed_at_unix_ms", "source_vintage_unix_ms", "display", "range", "kind", "currency", "low", "high", "single"},
		"Artifact":               {"sha256", "media_type", "original_size_bytes", "compressed_size_bytes", "codec", "relative_path"},
		"MediaLink":              {"detail_observation_id", "target_id", "media_key", "kind", "ordinal", "original_url", "caption", "variant", "width", "height", "artifact_sha256", "download_outcome"},
		"PropertyRelation":       {"snapshot_id", "source", "listing_id", "address_key", "profile_url", "ambiguous", "exact", "building"},
		"ArchiveCaps":            {"detail_bytes", "max_redirects", "navigation_timeout_ms", "invocation_timeout_ms", "media_bytes", "max_discovered_entries", "exploration_bytes"},
		"TargetSmokeEvidence":    {"target_id", "smoke_run_id", "smoke_sequence", "exact_identity", "non_empty_body", "non_empty_metadata", "media_discovery", "photos_expected", "photos_satisfied", "floorplan_expected", "floorplan_satisfied", "required_assets_terminal", "smoke_passed"},
		"TargetRunOutcome":       {"target_id", "run_id", "outcome", "outcome_counts", "smoke_evidence"},
		"Exploration":            {"exploration_id", "targets", "allowed_media_hosts", "caps", "smoke_evidence", "completion_revision", "created_at_unix_ms"},
		"RunManifest":            {"run_id", "exploration_id", "contributing_run_ids", "targets", "caps", "target_outcomes", "outcome_counts", "object_count", "original_bytes", "compressed_bytes", "completion_revision"},
	}
	for messageName, fields := range requiredFields {
		message := descriptor.Messages().ByName(messageName)
		if message == nil {
			t.Errorf("required message %s is absent", messageName)
			continue
		}
		for _, field := range fields {
			if message.Fields().ByName(protoreflect.Name(field)) == nil {
				t.Errorf("required field %s.%s is absent", messageName, field)
			}
		}
	}

	optionalNumerics := []struct {
		message protoreflect.Name
		field   protoreflect.Name
		kind    protoreflect.Kind
	}{
		{"ArchiveTarget", "listing_pk", protoreflect.Int64Kind},
		{"FetchObservation", "http_status", protoreflect.Int32Kind},
		{"ListingSnapshot", "listing_pk", protoreflect.Int64Kind},
		{"RecognizedMetadata", "bedrooms", protoreflect.Uint32Kind},
		{"RecognizedMetadata", "bathrooms", protoreflect.Uint32Kind},
		{"RecognizedMetadata", "car_spaces", protoreflect.Uint32Kind},
		{"RecognizedMetadata", "land_size_sqm", protoreflect.DoubleKind},
		{"RecognizedMetadata", "building_size_sqm", protoreflect.DoubleKind},
		{"RecognizedMetadata", "latitude", protoreflect.DoubleKind},
		{"RecognizedMetadata", "longitude", protoreflect.DoubleKind},
		{"AskingPriceObservation", "source_vintage_unix_ms", protoreflect.Int64Kind},
		{"AskingPriceObservation", "low", protoreflect.Uint64Kind},
		{"AskingPriceObservation", "high", protoreflect.Uint64Kind},
		{"AskingPriceObservation", "single", protoreflect.Uint64Kind},
		{"MediaLink", "width", protoreflect.Uint32Kind},
		{"MediaLink", "height", protoreflect.Uint32Kind},
	}
	for _, requirement := range optionalNumerics {
		message := descriptor.Messages().ByName(requirement.message)
		if message == nil {
			continue
		}
		field := message.Fields().ByName(requirement.field)
		if field == nil {
			continue
		}
		if !field.HasOptionalKeyword() {
			t.Errorf("%s.%s must use explicit optional presence", requirement.message, requirement.field)
		}
		if field.Kind() != requirement.kind {
			t.Errorf("%s.%s kind = %s, want %s", requirement.message, requirement.field, field.Kind(), requirement.kind)
		}
	}

	for _, messageName := range []protoreflect.Name{"FetchObservation", "ListingSnapshot", "AskingPriceObservation", "Exploration"} {
		message := descriptor.Messages().ByName(messageName)
		if message == nil {
			continue
		}
		fields := message.Fields()
		for index := 0; index < fields.Len(); index++ {
			field := fields.Get(index)
			if strings.HasSuffix(string(field.Name()), "_unix_ms") && field.Kind() != protoreflect.Int64Kind {
				t.Errorf("timestamp %s.%s kind = %s, want int64 Unix milliseconds", messageName, field.Name(), field.Kind())
			}
		}
	}
}

func TestOptionalNumericPresenceRoundTrip(t *testing.T) {
	absent := &ListingSnapshot{RecognizedMetadata: &RecognizedMetadata{}}
	explicitZero := &ListingSnapshot{RecognizedMetadata: &RecognizedMetadata{
		Bedrooms:    proto.Uint32(0),
		LandSizeSqm: proto.Float64(0),
		Latitude:    proto.Float64(0),
	}}

	for name, original := range map[string]*ListingSnapshot{"absent": absent, "explicit_zero": explicitZero} {
		wire, err := proto.Marshal(original)
		if err != nil {
			t.Fatalf("marshal %s snapshot: %v", name, err)
		}
		var decoded ListingSnapshot
		if err := proto.Unmarshal(wire, &decoded); err != nil {
			t.Fatalf("unmarshal %s snapshot: %v", name, err)
		}
		metadata := decoded.GetRecognizedMetadata()
		if metadata == nil {
			t.Fatalf("%s snapshot lost recognized metadata", name)
		}
		switch name {
		case "absent":
			if metadata.Bedrooms != nil || metadata.LandSizeSqm != nil || metadata.Latitude != nil {
				t.Fatalf("absent optional numerics became present after round trip: %+v", metadata)
			}
		case "explicit_zero":
			if metadata.Bedrooms == nil || metadata.GetBedrooms() != 0 || metadata.LandSizeSqm == nil || metadata.GetLandSizeSqm() != 0 || metadata.Latitude == nil || metadata.GetLatitude() != 0 {
				t.Fatalf("explicit-zero optional numerics lost presence after round trip: %+v", metadata)
			}
		}
	}
	if proto.Equal(absent, explicitZero) {
		t.Fatal("absent and explicit-zero optional numerics must remain distinguishable")
	}
}

func archiveProtoDir(t *testing.T) string {
	t.Helper()
	_, file, _, _ := runtime.Caller(0)
	workingDirectory, err := os.Getwd()
	if err != nil {
		t.Fatalf("resolve archive proto working directory: %v", err)
	}
	directory, err := resolveArchiveProtoDir(file, workingDirectory)
	if err != nil {
		t.Fatal(err)
	}
	return directory
}

func resolveArchiveProtoDir(callerFile, workingDirectory string) (string, error) {
	if filepath.IsAbs(callerFile) {
		candidate := filepath.Dir(callerFile)
		if regularArchiveTestFile(filepath.Join(candidate, "archive.proto")) {
			return candidate, nil
		}
	}
	const checkoutPath = "services/housing-archive/internal/proto/housingarchive/v1"
	for directory := filepath.Clean(workingDirectory); ; directory = filepath.Dir(directory) {
		candidate := filepath.Join(directory, filepath.FromSlash(checkoutPath))
		if regularArchiveTestFile(filepath.Join(candidate, "archive.proto")) {
			return candidate, nil
		}
		parent := filepath.Dir(directory)
		if parent == directory {
			break
		}
	}
	return "", fmt.Errorf("resolve archive proto directory from caller %q and working directory %q", callerFile, workingDirectory)
}

func regularArchiveTestFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

func TestResolveArchiveProtoDirWithTrimmedCaller(t *testing.T) {
	root := t.TempDir()
	want := filepath.Join(root, "services", "housing-archive", "internal", "proto", "housingarchive", "v1")
	if err := os.MkdirAll(want, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(want, "archive.proto"), []byte("syntax = \"proto3\";"), 0o600); err != nil {
		t.Fatal(err)
	}
	workingDirectory := filepath.Join(root, "services", "housing-archive", "internal", "app")
	if err := os.MkdirAll(workingDirectory, 0o700); err != nil {
		t.Fatal(err)
	}
	got, err := resolveArchiveProtoDir("github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1/proto_test.go", workingDirectory)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("archive proto directory = %q, want %q", got, want)
	}
}

func repositoryRoot(t *testing.T) string {
	t.Helper()
	return filepath.Clean(filepath.Join(archiveProtoDir(t), "..", "..", "..", "..", "..", ".."))
}

func copyTestFile(t *testing.T, source, destination string) {
	t.Helper()
	contents, err := os.ReadFile(source)
	if err != nil {
		t.Fatalf("read generation input %s: %v", source, err)
	}
	if err := os.WriteFile(destination, contents, 0o600); err != nil {
		t.Fatalf("copy generation input %s: %v", source, err)
	}
}

func assertGoOnlyGenerationConfig(t *testing.T, path string) {
	t.Helper()
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read internal Buf generation config: %v", err)
	}
	var config struct {
		Version string `json:"version"`
		Plugins []struct {
			Local  string   `json:"local"`
			Plugin string   `json:"plugin"`
			Out    string   `json:"out"`
			Opt    []string `json:"opt"`
		} `json:"plugins"`
	}
	if err := yaml.Unmarshal(contents, &config); err != nil {
		t.Fatalf("parse internal Buf generation config: %v", err)
	}
	if config.Version != "v2" || len(config.Plugins) != 1 {
		t.Fatalf("internal Buf config must be v2 with exactly one plugin: %+v", config)
	}
	plugin := config.Plugins[0]
	if plugin.Local != "protoc-gen-go" || plugin.Plugin != "" || plugin.Out != "." || len(plugin.Opt) != 1 || plugin.Opt[0] != "paths=source_relative" {
		t.Fatalf("internal generation must use only local protoc-gen-go with out=. and paths=source_relative: %+v", plugin)
	}
}

func forbiddenArchiveToken(value string) string {
	for _, token := range []string{"housingarchive", "ArchiveTarget", "housing-property-archive"} {
		if strings.Contains(value, token) {
			return token
		}
	}
	return ""
}

func rejectParsedInternalReferences(value any) error {
	switch typed := value.(type) {
	case string:
		if token := forbiddenArchiveToken(typed); token != "" {
			return fmt.Errorf("value contains %q", token)
		}
	case map[string]any:
		for key, child := range typed {
			if token := forbiddenArchiveToken(key); token != "" {
				return fmt.Errorf("key contains %q", token)
			}
			if err := rejectParsedInternalReferences(child); err != nil {
				return err
			}
		}
	case []any:
		for _, child := range typed {
			if err := rejectParsedInternalReferences(child); err != nil {
				return err
			}
		}
	}
	return nil
}
