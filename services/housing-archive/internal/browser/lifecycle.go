package browser

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	_ "github.com/mattn/go-sqlite3"
)

// ErrDedicatedPurgeRefused is the closed lifecycle failure. Process paths,
// profile names, hosts and inspector details are never exposed by this error.
var ErrDedicatedPurgeRefused = errors.New("dedicated_purge_refused")

// LifecycleLock is the independent archive exclusion held while Chrome is
// identified, stopped, confirmed gone and pruned.
type LifecycleLock interface {
	Acquire(context.Context) error
	Release() error
}

// DedicatedProcess is one exact process-inspector result. Main distinguishes
// the browser process from helpers; only a validated main PID can be signalled.
type DedicatedProcess struct {
	PID            int
	ExecutablePath string
	ProfileDir     string
	Main           bool
}

// DedicatedCDPInspection binds a running loopback CDP endpoint to its exact
// dedicated profile and owning main process.
type DedicatedCDPInspection struct {
	Running    bool
	Loopback   bool
	Browser    string
	ProfileDir string
	OwnerPID   int
}

// DedicatedPurgeInspectors are bounded injected process/CDP/profile adapters.
// No launch or auto-warm operation exists in this lifecycle API.
type DedicatedPurgeInspectors struct {
	Profile   func(context.Context, string) (ProfileInspection, error)
	Processes func(context.Context) ([]DedicatedProcess, error)
	CDP       func(context.Context) (DedicatedCDPInspection, error)
	CloseCDP  func(context.Context) error
	Signal    func(context.Context, int) error
}

// DedicatedPurgeRequest selects one existing dedicated profile and exact
// source/CDN hosts. Hosts are DNS names without schemes, ports or paths.
type DedicatedPurgeRequest struct {
	ProfileDir  string
	SourceHosts []string
	CDNHosts    []string
	Lock        LifecycleLock
	Inspectors  DedicatedPurgeInspectors
	Writer      io.Writer
}

// DedicatedPurgeSummary and its log representation contain counts only.
type DedicatedPurgeSummary struct {
	CacheDirectories int
	HistoryVisits    int
	HistoryURLs      int
}

var dedicatedCacheAllowlist = []string{
	"Default/Cache",
	"Default/Code Cache",
	"Default/GPUCache",
	"GPUCache",
	"ShaderCache",
	"GrShaderCache",
	"GraphiteDawnCache",
	"Default/DawnGraphiteCache",
	"Default/DawnWebGPUCache",
}

// PurgeDedicated refuses personal, symlinked, foreign and unknown browser
// state. It never signals a foreign process and never prunes until the exact
// dedicated Chrome is confirmed stopped under the independent lock.
func PurgeDedicated(ctx context.Context, request DedicatedPurgeRequest) (DedicatedPurgeSummary, error) {
	summary, err := purgeDedicated(ctx, request)
	if err != nil {
		return summary, ErrDedicatedPurgeRefused
	}
	return summary, nil
}

func purgeDedicated(ctx context.Context, request DedicatedPurgeRequest) (DedicatedPurgeSummary, error) {
	var summary DedicatedPurgeSummary
	if !validDedicatedProfilePath(request.ProfileDir) || request.Lock == nil ||
		request.Inspectors.Profile == nil || request.Inspectors.Processes == nil || request.Inspectors.CDP == nil ||
		len(request.SourceHosts)+len(request.CDNHosts) == 0 {
		return summary, errors.New("invalid dedicated purge request")
	}
	for _, host := range append(append([]string{}, request.SourceHosts...), request.CDNHosts...) {
		if !validDedicatedHistoryHost(host) {
			return summary, errors.New("invalid exact history host")
		}
	}
	info, err := os.Lstat(request.ProfileDir)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return summary, errors.New("dedicated profile is not a real directory")
	}
	if err := request.Lock.Acquire(ctx); err != nil {
		return summary, err
	}
	owned := true
	defer func() {
		if owned {
			_ = request.Lock.Release()
		}
	}()

	profile, err := request.Inspectors.Profile(ctx, request.ProfileDir)
	if err != nil || !profile.Found || profile.ExactPath != request.ProfileDir || !profile.Dedicated || profile.Personal {
		return summary, errors.New("profile is not confirmed dedicated")
	}
	if err := stopDedicatedChrome(ctx, request); err != nil {
		return summary, err
	}
	summary.CacheDirectories, err = pruneDedicatedCaches(request.ProfileDir)
	if err != nil {
		return summary, err
	}
	summary.HistoryVisits, summary.HistoryURLs, err = purgeDedicatedHistory(ctx, request.ProfileDir, request.SourceHosts, request.CDNHosts)
	if err != nil {
		return summary, err
	}
	if err := request.Lock.Release(); err != nil {
		owned = false
		return summary, err
	}
	owned = false
	writer := request.Writer
	if writer == nil {
		writer = io.Discard
	}
	_, _ = fmt.Fprintf(writer, "cache_directories=%d history_visits=%d history_urls=%d\n",
		summary.CacheDirectories, summary.HistoryVisits, summary.HistoryURLs)
	return summary, nil
}

func stopDedicatedChrome(ctx context.Context, request DedicatedPurgeRequest) error {
	processes, err := request.Inspectors.Processes(ctx)
	if err != nil {
		return err
	}
	exact, err := exactDedicatedProcesses(processes, request.ProfileDir)
	if err != nil {
		return err
	}
	cdp, err := request.Inspectors.CDP(ctx)
	if err != nil {
		return err
	}
	if cdp.Running {
		main, found := dedicatedMainProcess(exact, cdp.OwnerPID)
		if !cdp.Loopback || !nativeChromeBrowser(cdp.Browser) || cdp.ProfileDir != request.ProfileDir || !found ||
			request.Inspectors.CloseCDP == nil {
			return errors.New("CDP endpoint is not exactly dedicated")
		}
		_ = main
		if err := request.Inspectors.CloseCDP(ctx); err != nil {
			return err
		}
	} else if len(exact) != 0 {
		main, found := dedicatedMainProcess(exact, 0)
		if !found || request.Inspectors.Signal == nil {
			return errors.New("no unique exact dedicated main process")
		}
		if err := request.Inspectors.Signal(ctx, main.PID); err != nil {
			return err
		}
	}

	// A close/signal request is not proof of exit. Reinspect both surfaces and
	// fail closed before touching any cache or history state.
	remaining, err := request.Inspectors.Processes(ctx)
	if err != nil {
		return err
	}
	exactRemaining, err := exactDedicatedProcesses(remaining, request.ProfileDir)
	if err != nil || len(exactRemaining) != 0 {
		return errors.New("dedicated Chrome process remains")
	}
	remainingCDP, err := request.Inspectors.CDP(ctx)
	if err != nil || remainingCDP.Running {
		return errors.New("dedicated CDP endpoint remains")
	}
	return ctx.Err()
}

func exactDedicatedProcesses(processes []DedicatedProcess, profileDir string) ([]DedicatedProcess, error) {
	var exact []DedicatedProcess
	for _, process := range processes {
		if process.ProfileDir != profileDir {
			continue
		}
		if process.PID <= 0 || process.ExecutablePath != nativeMacOSChromePath {
			return nil, errors.New("unknown process uses the dedicated profile")
		}
		exact = append(exact, process)
	}
	return exact, nil
}

func dedicatedMainProcess(processes []DedicatedProcess, ownerPID int) (DedicatedProcess, bool) {
	var main DedicatedProcess
	found := false
	for _, process := range processes {
		if !process.Main || ownerPID != 0 && process.PID != ownerPID {
			continue
		}
		if found {
			return DedicatedProcess{}, false
		}
		main = process
		found = true
	}
	return main, found
}

func pruneDedicatedCaches(profileDir string) (int, error) {
	removed := 0
	for _, relative := range dedicatedCacheAllowlist {
		present, err := realDedicatedPath(profileDir, relative, true)
		if err != nil {
			return removed, err
		}
		if !present {
			continue
		}
		if err := os.RemoveAll(filepath.Join(profileDir, filepath.FromSlash(relative))); err != nil {
			return removed, err
		}
		removed++
	}
	return removed, nil
}

// realDedicatedPath checks every component with Lstat and never follows a
// symlink. A non-directory cache or a symlink anywhere in its chain is refused.
func realDedicatedPath(profileDir, relative string, wantDirectory bool) (bool, error) {
	current := profileDir
	components := strings.Split(relative, "/")
	for index, component := range components {
		current = filepath.Join(current, component)
		info, err := os.Lstat(current)
		if errors.Is(err, fs.ErrNotExist) {
			return false, nil
		}
		if err != nil || info.Mode()&os.ModeSymlink != 0 {
			return false, errors.New("unsafe dedicated profile path")
		}
		last := index == len(components)-1
		if !last || wantDirectory {
			if !info.IsDir() {
				return false, errors.New("dedicated path component is not a directory")
			}
		} else if !info.Mode().IsRegular() {
			return false, errors.New("dedicated history is not a regular file")
		}
	}
	return true, nil
}

func purgeDedicatedHistory(ctx context.Context, profileDir string, sourceHosts, cdnHosts []string) (int, int, error) {
	present, err := realDedicatedPath(profileDir, "Default/History", false)
	if err != nil || !present {
		return 0, 0, err
	}
	historyPath := filepath.Join(profileDir, "Default", "History")
	query := make(url.Values)
	query.Set("mode", "rw")
	query.Set("_foreign_keys", "on")
	query.Set("_secure_delete", "on")
	query.Set("_busy_timeout", "5000")
	query.Set("_journal_mode", "wal")
	historyURL := (&url.URL{Scheme: "file", Path: historyPath, RawQuery: query.Encode()}).String()
	db, err := sql.Open("sqlite3", historyURL)
	if err != nil {
		return 0, 0, err
	}
	db.SetMaxOpenConns(1)
	defer func() { _ = db.Close() }()
	if err := db.PingContext(ctx); err != nil {
		return 0, 0, err
	}
	if _, err := db.ExecContext(ctx, `PRAGMA secure_delete = ON`); err != nil {
		return 0, 0, err
	}
	var secureDelete int
	if err := db.QueryRowContext(ctx, `PRAGMA secure_delete`).Scan(&secureDelete); err != nil || secureDelete != 1 {
		return 0, 0, errors.New("history secure_delete is not enabled")
	}

	predicate, arguments := dedicatedHistoryPredicate(append(append([]string{}, sourceHosts...), cdnHosts...))
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return 0, 0, err
	}
	defer func() { _ = tx.Rollback() }()
	visitResult, err := tx.ExecContext(ctx, `DELETE FROM visits WHERE url IN (SELECT id FROM urls WHERE `+predicate+`)`, arguments...)
	if err != nil {
		return 0, 0, err
	}
	visits, err := visitResult.RowsAffected()
	if err != nil {
		return 0, 0, err
	}
	// Visits are deleted before their URL rows, preserving Chrome's history
	// relationship throughout the transaction.
	urlResult, err := tx.ExecContext(ctx, `DELETE FROM urls WHERE `+predicate, arguments...)
	if err != nil {
		return 0, 0, err
	}
	urls, err := urlResult.RowsAffected()
	if err != nil {
		return 0, 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, 0, err
	}
	var busy, logFrames, checkpointed int
	if err := db.QueryRowContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`).Scan(&busy, &logFrames, &checkpointed); err != nil || busy != 0 {
		return 0, 0, errors.New("history WAL checkpoint failed")
	}
	if _, err := realDedicatedPath(profileDir, "Default/History", false); err != nil {
		return 0, 0, err
	}
	return int(visits), int(urls), nil
}

func dedicatedHistoryPredicate(hosts []string) (string, []any) {
	var hostPredicates []string
	var arguments []any
	for _, host := range hosts {
		for _, scheme := range []string{"https", "http"} {
			prefix := scheme + "://" + host
			hostPredicates = append(hostPredicates,
				`(lower(urls.url) = ? OR lower(urls.url) LIKE ? OR lower(urls.url) LIKE ? OR lower(urls.url) LIKE ?)`)
			arguments = append(arguments, strings.ToLower(prefix), strings.ToLower(prefix)+"/%", strings.ToLower(prefix)+"?%", strings.ToLower(prefix)+"#%")
		}
	}
	return `(` + strings.Join(hostPredicates, ` OR `) + `)`, arguments
}

func validDedicatedHistoryHost(host string) bool {
	if host == "" || len(host) > 253 || host != strings.ToLower(host) || host != strings.TrimSpace(host) || strings.Contains(host, "..") {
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
