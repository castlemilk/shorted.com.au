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
	"time"

	_ "github.com/mattn/go-sqlite3"
	"golang.org/x/sys/unix"
)

// ErrDedicatedPurgeRefused is the closed lifecycle failure. Process paths,
// profile names, hosts and inspector details are never exposed by this error.
var ErrDedicatedPurgeRefused = errors.New("dedicated_purge_refused")

// ErrDedicatedPurgeTimeout reports that the dedicated process did not confirm
// stopped within the bounded graceful-stop interval. No prune follows it.
var ErrDedicatedPurgeTimeout = errors.New("dedicated_purge_timeout")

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

	// Zero selects production defaults. Tests may shorten the bounded stop
	// timeout and initial polling delay; backoff is capped by the implementation.
	StopTimeout  time.Duration
	PollInterval time.Duration
}

// DedicatedPurgeSummary and its log representation contain counts only.
type DedicatedPurgeSummary struct {
	CacheDirectories int
	HistoryVisits    int
	HistoryURLs      int
}

var openDedicatedHistorySQLite = sql.Open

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
	if errors.Is(err, ErrDedicatedPurgeTimeout) {
		return summary, errors.Join(ErrDedicatedPurgeRefused, ErrDedicatedPurgeTimeout)
	}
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
	const (
		defaultStopTimeout  = 15 * time.Second
		defaultPollInterval = 50 * time.Millisecond
		maxPollInterval     = 500 * time.Millisecond
	)
	timeout := request.StopTimeout
	if timeout == 0 {
		timeout = defaultStopTimeout
	}
	delay := request.PollInterval
	if delay == 0 {
		delay = defaultPollInterval
	}
	if timeout < 0 || delay < 0 {
		return errors.New("invalid dedicated stop bounds")
	}
	stopContext, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	processes, err := request.Inspectors.Processes(stopContext)
	if err != nil {
		return err
	}
	exact, err := exactDedicatedProcesses(processes, request.ProfileDir)
	if err != nil {
		return err
	}
	cdp, err := request.Inspectors.CDP(stopContext)
	if err != nil {
		return err
	}
	var stopResult chan error
	if cdp.Running {
		_, found := dedicatedMainProcess(exact, cdp.OwnerPID)
		if !cdp.Loopback || !nativeChromeBrowser(cdp.Browser) || cdp.ProfileDir != request.ProfileDir || !found ||
			request.Inspectors.CloseCDP == nil {
			return errors.New("CDP endpoint is not exactly dedicated")
		}
		stopResult = make(chan error, 1)
		go func() { stopResult <- request.Inspectors.CloseCDP(stopContext) }()
	} else if len(exact) != 0 {
		main, found := dedicatedMainProcess(exact, 0)
		if !found || request.Inspectors.Signal == nil {
			return errors.New("no unique exact dedicated main process")
		}
		stopResult = make(chan error, 1)
		go func() { stopResult <- request.Inspectors.Signal(stopContext, main.PID) }()
	}

	for {
		// A close/signal request is not proof of exit. Poll both surfaces under a
		// hard deadline, allowing a graceful asynchronous close time to finish.
		remaining, err := request.Inspectors.Processes(stopContext)
		if err != nil {
			if stopContext.Err() != nil {
				return ErrDedicatedPurgeTimeout
			}
			return err
		}
		exactRemaining, err := exactDedicatedProcesses(remaining, request.ProfileDir)
		if err != nil {
			return err
		}
		remainingCDP, err := request.Inspectors.CDP(stopContext)
		if err != nil {
			if stopContext.Err() != nil {
				return ErrDedicatedPurgeTimeout
			}
			return err
		}
		if len(exactRemaining) == 0 && !remainingCDP.Running {
			if stopResult != nil {
				select {
				case err := <-stopResult:
					stopResult = nil
					if err != nil {
						return err
					}
				case <-stopContext.Done():
					return ErrDedicatedPurgeTimeout
				}
			}
			return nil
		}
		if stopContext.Err() != nil {
			return ErrDedicatedPurgeTimeout
		}

		timer := time.NewTimer(delay)
		select {
		case err := <-stopResult:
			if !timer.Stop() {
				<-timer.C
			}
			stopResult = nil
			if err != nil {
				return err
			}
		case <-timer.C:
		case <-stopContext.Done():
			if !timer.Stop() {
				<-timer.C
			}
			return ErrDedicatedPurgeTimeout
		}
		delay *= 2
		if delay > maxPollInterval {
			delay = maxPollInterval
		}
	}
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
	if err := checkDedicatedHistoryFiles(profileDir); err != nil {
		return 0, 0, err
	}
	query := make(url.Values)
	query.Set("mode", "rw")
	query.Set("_foreign_keys", "on")
	query.Set("_secure_delete", "on")
	query.Set("_busy_timeout", "5000")
	query.Set("_journal_mode", "wal")
	historyURL := (&url.URL{Scheme: "file", Path: historyPath, RawQuery: query.Encode()}).String()
	db, err := openDedicatedHistorySQLite("sqlite3", historyURL)
	if err != nil {
		return 0, 0, err
	}
	db.SetMaxOpenConns(1)
	defer func() { _ = db.Close() }()
	if err := db.PingContext(ctx); err != nil {
		return 0, 0, err
	}
	// Ping may create WAL/SHM. Validate those new entries before any statement
	// that can read or write through them.
	if err := checkDedicatedHistoryFiles(profileDir); err != nil {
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
	if err := checkDedicatedHistoryFiles(profileDir); err != nil {
		return 0, 0, err
	}
	var busy, logFrames, checkpointed int
	if err := db.QueryRowContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`).Scan(&busy, &logFrames, &checkpointed); err != nil || busy != 0 {
		return 0, 0, errors.New("history WAL checkpoint failed")
	}
	if err := checkDedicatedHistoryFiles(profileDir); err != nil {
		return 0, 0, err
	}
	return int(visits), int(urls), nil
}

func checkDedicatedHistoryFiles(profileDir string) error {
	for index, name := range []string{"History", "History-wal", "History-shm"} {
		var stat unix.Stat_t
		err := unix.Lstat(filepath.Join(profileDir, "Default", name), &stat)
		if os.IsNotExist(err) && index > 0 {
			continue
		}
		if err != nil {
			return err
		}
		if stat.Mode&unix.S_IFMT != unix.S_IFREG || stat.Mode&0o7777 != 0o600 || stat.Uid != uint32(os.Getuid()) {
			return errors.New("unsafe dedicated History database or sidecar")
		}
	}
	return nil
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
