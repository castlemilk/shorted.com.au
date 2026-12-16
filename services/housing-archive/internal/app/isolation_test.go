package app

import (
	"bytes"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

const archiveServiceModule = "github.com/castlemilk/shorted.com.au/services"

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
			case strings.HasPrefix(lower, "cloud.google.com/") || strings.HasPrefix(lower, "gocloud.dev/") ||
				strings.HasPrefix(lower, "github.com/aws/") || strings.HasPrefix(lower, "github.com/!azure/") ||
				strings.HasPrefix(lower, "google.golang.org/api/"):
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

func archiveRepoRoot(t *testing.T) string {
	t.Helper()
	_, filename, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("resolve archive isolation test source")
	}
	root := filepath.Clean(filepath.Join(filepath.Dir(filename), "..", "..", "..", ".."))
	if info, err := os.Stat(filepath.Join(root, "services", "housing-archive")); err != nil || !info.IsDir() {
		t.Fatalf("resolve repository root from runtime.Caller: %s", root)
	}
	return root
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
