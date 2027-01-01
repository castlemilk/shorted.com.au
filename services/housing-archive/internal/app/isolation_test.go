package app

import (
	"bytes"
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

const archiveServiceModule = "github.com/castlemilk/shorted.com.au/services"

func TestIsolationRejectsAzureCloudImport(t *testing.T) {
	const importPath = "github.com/Azure/azure-sdk-for-go/storage/azblob"
	if !archiveCloudImport(importPath) {
		t.Fatalf("cloud import matcher did not reject %s", importPath)
	}
}

func archiveCloudImport(importPath string) bool {
	lower := strings.ToLower(importPath)
	return strings.HasPrefix(lower, "cloud.google.com/") || strings.HasPrefix(lower, "gocloud.dev/") ||
		strings.HasPrefix(lower, "github.com/aws/") || strings.HasPrefix(lower, "github.com/azure/") ||
		strings.HasPrefix(lower, "google.golang.org/api/")
}

func TestIsolationArchiveImports(t *testing.T) {
	root := archiveRepoRoot(t)
	serviceRoot := filepath.Join(root, "services", "housing-archive")
	collectorPackage := "house-price-" + "collector"
	enrichmentPackage := "brand" + "brain"
	testFixtureImport := archiveServiceModule + "/housing-archive/internal/testfixture"
	checked := 0

	err := filepath.WalkDir(serviceRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() || filepath.Ext(path) != ".go" {
			return nil
		}
		checked++
		parsed, err := parser.ParseFile(token.NewFileSet(), path, nil, 0)
		if err != nil {
			t.Fatalf("parse %s: %v", path, err)
		}
		relative, err := filepath.Rel(serviceRoot, path)
		if err != nil {
			return err
		}
		production := !strings.HasSuffix(path, "_test.go")
		for _, imported := range parsed.Imports {
			importPath, err := strconv.Unquote(imported.Path.Value)
			if err != nil {
				t.Fatalf("unquote import in %s: %v", relative, err)
			}
			lower := strings.ToLower(importPath)
			switch {
			case strings.Contains(lower, collectorPackage):
				t.Errorf("%s imports the retired collector package %s", relative, importPath)
			case strings.Contains(lower, enrichmentPackage):
				t.Errorf("%s imports a forbidden enrichment package %s", relative, importPath)
			case archiveCloudImport(importPath):
				t.Errorf("%s imports cloud storage or cloud queue package %s", relative, importPath)
			case strings.Contains(lower, "robfig/cron") || strings.Contains(lower, "gocron") ||
				strings.Contains(lower, "go-co-op/") || strings.Contains(lower, "launchd"):
				t.Errorf("%s imports scheduler package %s", relative, importPath)
			case importPath == "net/http/httptest":
				t.Errorf("%s imports an HTTP server test package", relative)
			case publicGeneratedProtoImport(importPath):
				t.Errorf("%s imports public generated proto package %s", relative, importPath)
			case production && importPath == testFixtureImport && filepath.Dir(relative) != "internal/testfixture":
				t.Errorf("production file %s imports test-only fixtures", relative)
			}
		}

		if production {
			source, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			lowerSource := strings.ToLower(string(source))
			for _, signature := range []string{"launchd", "crontab", "gocron", "robfig"} {
				if strings.Contains(lowerSource, signature) {
					t.Errorf("production file %s contains scheduler signature %q", relative, signature)
				}
			}
		}
		for _, alias := range httpImportAliases(parsed) {
			ast.Inspect(parsed, func(node ast.Node) bool {
				selector, ok := node.(*ast.SelectorExpr)
				if !ok || !isIdent(selector.X, alias) || !httpServerAPI(selector.Sel.Name) {
					return true
				}
				t.Errorf("%s uses HTTP server API %s.%s", relative, alias, selector.Sel.Name)
				return true
			})
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk archive imports: %v", err)
	}
	if checked == 0 {
		t.Fatal("archive import scan was vacuous")
	}

	// URLs and package references can occur outside import declarations. Build
	// the forbidden name at runtime so this gate does not trip over itself.
	err = filepath.WalkDir(serviceRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() || filepath.Ext(path) != ".go" {
			return nil
		}
		source, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if strings.Contains(strings.ToLower(string(source)), enrichmentPackage) {
			relative, _ := filepath.Rel(serviceRoot, path)
			t.Errorf("%s contains a forbidden enrichment package or URL reference", relative)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk archive source: %v", err)
	}
}

func TestIsolationTrackedArtifacts(t *testing.T) {
	root := archiveRepoRoot(t)
	tracked := archiveTrackedFiles(t, root)
	archiveInputs := 0
	for _, path := range tracked {
		lower := strings.ToLower(filepath.ToSlash(path))
		if strings.HasPrefix(lower, "services/housing-archive/") {
			archiveInputs++
			for _, suffix := range []string{
				".sqlite", ".sqlite3", ".sqlite-wal", ".sqlite-shm", ".zst", ".zstd",
				".html", ".htm", ".har", ".mhtml", ".snap", ".capture.json",
				".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf", ".mp4", ".mov", ".webm",
			} {
				if strings.HasSuffix(lower, suffix) {
					t.Errorf("tracked private capture, database, compressed object or media file: %s", path)
				}
			}
		}
		if publicArchivePath(lower) {
			t.Errorf("archive-generated file escaped into a public surface: %s", path)
		}
	}
	if archiveInputs == 0 {
		t.Fatal("tracked archive artifact scan was vacuous")
	}
}

func TestIsolationSyntheticFixturesPassProvenance(t *testing.T) {
	root := archiveRepoRoot(t)
	fixtureRoot := t.TempDir()
	fixtures := map[string]string{
		"services/housing-archive/internal/extract/testdata/synthetic-rea-status.json": `{
  "fixtureProvenance": "synthetic",
  "source": "rea",
  "listingId": "0",
  "requestedUrl": "https://rea.portal.invalid/listing/synthetic-0",
  "address": {"displayAddress": "Synthetic address", "state": "ZZ", "postcode": "0000"},
  "media": ["https://rea.media.invalid/synthetic-0.json"]
}`,
		"services/housing-archive/internal/extract/testdata/synthetic-domain-status.json": `{
  "fixtureProvenance": "synthetic",
  "source": "domain",
  "listingId": "0",
  "requestedUrl": "https://domain.portal.invalid/listing/synthetic-0",
  "address": {"displayAddress": "Synthetic address", "state": "ZZ", "postcode": "0000"},
  "media": ["https://domain.media.invalid/synthetic-0.json"]
}`,
	}
	for name, contents := range fixtures {
		path := filepath.Join(fixtureRoot, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(contents), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	checker := filepath.Join(root, "scripts", "check-portal-content-provenance.mjs")
	command := exec.Command("node", checker, "--root", fixtureRoot)
	command.Dir = root
	output, err := command.CombinedOutput()
	if err != nil {
		t.Fatalf("synthetic provenance checker failed: %v\n%s", err, output)
	}
	if !bytes.Contains(output, []byte("Portal content provenance check passed")) {
		t.Fatalf("synthetic provenance checker output = %q", output)
	}
}

func TestIsolationRawJSONFixtureProvenance(t *testing.T) {
	root := archiveRepoRoot(t)
	const fixturePrefix = "services/housing-archive/internal/extract/testdata/"
	fixtures := 0
	for _, path := range archiveTrackedFiles(t, root) {
		if !strings.HasPrefix(path, fixturePrefix) || !strings.HasSuffix(path, ".json") {
			continue
		}
		fixtures++
		source, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(path)))
		if err != nil {
			t.Fatal(err)
		}
		var document map[string]any
		if err := json.Unmarshal(source, &document); err != nil {
			t.Errorf("%s is not raw synthetic JSON: %v", path, err)
			continue
		}
		if document["fixtureProvenance"] != "synthetic" {
			t.Errorf("%s lacks fixtureProvenance=synthetic", path)
		}
		urlCount := 0
		validateSyntheticJSONValue(t, path, "", document, &urlCount)
		if urlCount == 0 {
			t.Errorf("%s has no invalid synthetic example URLs", path)
		}
	}
	if fixtures != 3 {
		t.Fatalf("tracked raw extractor JSON fixture count = %d, want all three fixtures", fixtures)
	}

	extractTest := filepath.Join(root, "services", "housing-archive", "internal", "extract", "extract_test.go")
	source, err := os.ReadFile(extractTest)
	if err != nil {
		t.Fatal(err)
	}
	portalListingPath := regexp.MustCompile(`(?i)https://www\.(?:realestate|domain)\.com\.au/[^"\s]*(?:property|listing|vic|nsw|[0-9]+-synthetic)[^"\s]*`)
	for _, match := range portalListingPath.FindAllString(string(source), -1) {
		t.Errorf("extract test retains a real-portal listing-shaped path: %s", match)
	}
}

func validateSyntheticJSONValue(t *testing.T, fixture, key string, value any, urlCount *int) {
	t.Helper()
	switch typed := value.(type) {
	case map[string]any:
		for childKey, child := range typed {
			validateSyntheticJSONValue(t, fixture, childKey, child, urlCount)
		}
	case []any:
		for _, child := range typed {
			validateSyntheticJSONValue(t, fixture, key, child, urlCount)
		}
	case string:
		lowerKey := strings.ToLower(key)
		upperValue := strings.ToUpper(typed)
		if strings.Contains(upperValue, "VIC") {
			t.Errorf("%s retains VIC locality text in %s", fixture, key)
		}
		switch lowerKey {
		case "state":
			if typed != "ZZ" {
				t.Errorf("%s state = %q, want ZZ", fixture, typed)
			}
		case "postcode":
			if typed != "0000" {
				t.Errorf("%s postcode = %q, want 0000", fixture, typed)
			}
		}
		if strings.Contains(lowerKey, "address") {
			numberedAddress := regexp.MustCompile(`(?i)(?:^|[, ])\d+(?:/\d+)?\s+[a-z]`)
			if numberedAddress.MatchString(typed) {
				t.Errorf("%s retains a numbered synthetic address in %s", fixture, key)
			}
		}
		if strings.Contains(lowerKey, "url") {
			*urlCount++
			parsed, err := url.Parse(typed)
			if err != nil || !strings.HasSuffix(strings.ToLower(parsed.Hostname()), ".invalid") || parsed.Path == "" || parsed.Path == "/" {
				t.Errorf("%s URL in %s is not an invalid-host example path", fixture, key)
			}
			lowerPath := strings.ToLower(parsed.Path)
			if strings.Contains(lowerPath, "/property-") || strings.Contains(lowerPath, "/listing-") {
				t.Errorf("%s URL in %s retains a listing-shaped path", fixture, key)
			}
		}
	}
}

func archiveRepoRoot(t *testing.T) string {
	t.Helper()
	_, filename, _, _ := runtime.Caller(0)
	workingDirectory, err := os.Getwd()
	if err != nil {
		t.Fatalf("resolve archive isolation working directory: %v", err)
	}
	root, err := resolveArchiveRepoRoot(filename, workingDirectory)
	if err != nil {
		t.Fatal(err)
	}
	return root
}

func resolveArchiveRepoRoot(callerFile, workingDirectory string) (string, error) {
	if filepath.IsAbs(callerFile) {
		candidate := filepath.Clean(filepath.Join(filepath.Dir(callerFile), "..", "..", "..", ".."))
		if archiveRepoRootExists(candidate) {
			return candidate, nil
		}
	}
	for directory := filepath.Clean(workingDirectory); ; directory = filepath.Dir(directory) {
		if archiveRepoRootExists(directory) {
			return directory, nil
		}
		parent := filepath.Dir(directory)
		if parent == directory {
			break
		}
	}
	return "", fmt.Errorf("resolve archive repository root from caller %q and working directory %q", callerFile, workingDirectory)
}

func archiveRepoRootExists(root string) bool {
	info, err := os.Stat(filepath.Join(root, "services", "housing-archive"))
	return err == nil && info.IsDir()
}

func TestResolveArchiveRepoRootWithTrimmedCaller(t *testing.T) {
	want := t.TempDir()
	workingDirectory := filepath.Join(want, "services", "housing-archive", "internal", "app")
	if err := os.MkdirAll(workingDirectory, 0o700); err != nil {
		t.Fatal(err)
	}
	got, err := resolveArchiveRepoRoot("github.com/castlemilk/shorted.com.au/services/housing-archive/internal/app/isolation_test.go", workingDirectory)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("archive repository root = %q, want %q", got, want)
	}
}

func publicGeneratedProtoImport(path string) bool {
	if strings.HasPrefix(path, archiveServiceModule+"/housing-archive/internal/proto/") {
		return false
	}
	lower := strings.ToLower(path)
	return strings.HasPrefix(lower, "github.com/castlemilk/shorted.com.au/proto/") ||
		strings.Contains(lower, "/gen/")
}

func httpImportAliases(file *ast.File) []string {
	var aliases []string
	for _, imported := range file.Imports {
		path, err := strconv.Unquote(imported.Path.Value)
		if err != nil || path != "net/http" {
			continue
		}
		alias := "http"
		if imported.Name != nil {
			alias = imported.Name.Name
		}
		if alias != "_" && alias != "." {
			aliases = append(aliases, alias)
		}
	}
	return aliases
}

func isIdent(expression ast.Expr, name string) bool {
	identifier, ok := expression.(*ast.Ident)
	return ok && identifier.Name == name
}

func httpServerAPI(name string) bool {
	switch name {
	case "ListenAndServe", "ListenAndServeTLS", "Serve", "ServeTLS", "Server", "Handle", "HandleFunc":
		return true
	default:
		return false
	}
}

func archiveTrackedFiles(t *testing.T, root string) []string {
	t.Helper()
	command := exec.Command("git", "-C", root, "ls-files", "-z")
	command.Env = withoutGitEnvironment(os.Environ())
	output, err := command.Output()
	if err != nil {
		t.Fatalf("list tracked repository files: %v", err)
	}
	paths := strings.Split(string(output), "\x00")
	result := paths[:0]
	for _, path := range paths {
		if path != "" {
			result = append(result, path)
		}
	}
	if len(result) == 0 {
		t.Fatal("tracked repository scan was vacuous")
	}
	return result
}

func withoutGitEnvironment(environment []string) []string {
	result := make([]string, 0, len(environment))
	for _, entry := range environment {
		if !strings.HasPrefix(entry, "GIT_") {
			result = append(result, entry)
		}
	}
	return result
}

func publicArchivePath(path string) bool {
	for _, prefix := range []string{"web/", "sdks/", "api/", "proto/", "protos/", "schemas/"} {
		if !strings.HasPrefix(path, prefix) {
			continue
		}
		base := filepath.Base(path)
		return strings.Contains(path, "housingarchive") || strings.Contains(path, "housing-archive") ||
			strings.Contains(path, "housing_archive") || base == "archive.proto" || base == "archive.pb.go" ||
			strings.HasPrefix(base, "archive_pb.") || strings.HasPrefix(base, "archive_connect.")
	}
	return false
}
