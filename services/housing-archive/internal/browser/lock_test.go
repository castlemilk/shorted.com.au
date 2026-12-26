package browser

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"testing"
	"time"
)

type syntheticArchiveProcesses struct {
	mu        sync.Mutex
	processes map[int]ProcessIdentity
	errs      map[int]error
}

func newSyntheticArchiveProcesses() *syntheticArchiveProcesses {
	return &syntheticArchiveProcesses{processes: make(map[int]ProcessIdentity), errs: make(map[int]error)}
}

func (processes *syntheticArchiveProcesses) InspectProcess(ctx context.Context, pid int) (ProcessIdentity, bool, error) {
	if err := ctx.Err(); err != nil {
		return ProcessIdentity{}, false, err
	}
	processes.mu.Lock()
	defer processes.mu.Unlock()
	if err := processes.errs[pid]; err != nil {
		return ProcessIdentity{}, false, err
	}
	identity, found := processes.processes[pid]
	return identity, found, nil
}

func (processes *syntheticArchiveProcesses) put(identity ProcessIdentity) {
	processes.mu.Lock()
	defer processes.mu.Unlock()
	processes.processes[identity.PID] = identity
	delete(processes.errs, identity.PID)
}

func (processes *syntheticArchiveProcesses) remove(pid int) {
	processes.mu.Lock()
	defer processes.mu.Unlock()
	delete(processes.processes, pid)
}

func (processes *syntheticArchiveProcesses) fail(pid int, err error) {
	processes.mu.Lock()
	defer processes.mu.Unlock()
	processes.errs[pid] = err
}

func syntheticArchiveIdentity(pid int) ProcessIdentity {
	return ProcessIdentity{PID: pid, ProcessStart: 1_700_000_000_000_000_000 + int64(pid), BootID: "synthetic-boot"}
}

func newSyntheticArchiveLock(dir string, pid, parent int, processes *syntheticArchiveProcesses) *ArchiveLock {
	processes.put(syntheticArchiveIdentity(pid))
	return &ArchiveLock{Dir: dir, PID: pid, ParentPID: parent, Inspector: processes}
}

func acquireSyntheticArchiveLock(t *testing.T, lock *ArchiveLock) {
	t.Helper()
	if err := lock.Acquire(context.Background()); err != nil {
		t.Fatalf("Acquire() error = %v", err)
	}
}

func TestArchiveLockAcquireReleaseUsesMkdirProtocolAndIdentity(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "crawl.lockdir")
	processes := newSyntheticArchiveProcesses()
	lock := newSyntheticArchiveLock(dir, 410, 1, processes)
	acquireSyntheticArchiveLock(t, lock)
	if !lock.Owned() {
		t.Fatal("successful acquisition did not mark the lock owned")
	}
	pid, err := os.ReadFile(filepath.Join(dir, "pid"))
	if err != nil || string(pid) != "410\n" {
		t.Fatalf("pid protocol file = %q, %v; want bash-compatible pid and newline", pid, err)
	}
	identity, err := os.ReadFile(filepath.Join(dir, "identity.json"))
	if err != nil || len(identity) == 0 {
		t.Fatalf("process-start identity was not persisted: %q, %v", identity, err)
	}

	second := newSyntheticArchiveLock(dir, 411, 1, processes)
	if err := second.Acquire(context.Background()); !errors.Is(err, ErrArchiveLockBusy) {
		t.Fatalf("second Acquire() error = %v, want ErrArchiveLockBusy", err)
	}
	if second.Owned() {
		t.Fatal("busy acquirer claims ownership")
	}
	if err := second.Release(); err != nil {
		t.Fatalf("unowned Release() error = %v", err)
	}
	if _, err := os.Stat(dir); err != nil {
		t.Fatalf("unowned release removed the live holder: %v", err)
	}
	if err := lock.Release(); err != nil {
		t.Fatalf("Release() error = %v", err)
	}
	if lock.Owned() {
		t.Fatal("released lock remains marked owned")
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("owned release left lock directory: %v", err)
	}
	if err := lock.Release(); err != nil {
		t.Fatalf("idempotent Release() error = %v", err)
	}
}

func TestArchiveLockRefusesParentAndChildPassthrough(t *testing.T) {
	for _, test := range []struct {
		name       string
		holderPID  int
		acquirerID int
		parentPID  int
	}{
		{name: "live parent", holderPID: 420, acquirerID: 421, parentPID: 420},
		{name: "live child", holderPID: 423, acquirerID: 422, parentPID: 1},
		{name: "same process second acquirer", holderPID: 424, acquirerID: 424, parentPID: 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "crawl.lockdir")
			processes := newSyntheticArchiveProcesses()
			holder := newSyntheticArchiveLock(dir, test.holderPID, test.acquirerID, processes)
			acquireSyntheticArchiveLock(t, holder)
			acquirer := newSyntheticArchiveLock(dir, test.acquirerID, test.parentPID, processes)
			if err := acquirer.Acquire(context.Background()); !errors.Is(err, ErrArchiveLockBusy) {
				t.Fatalf("Acquire() error = %v, want busy with no passthrough", err)
			}
			if acquirer.Owned() {
				t.Fatal("refused parent/child acquisition claims ownership")
			}
			if err := acquirer.Release(); err != nil {
				t.Fatal(err)
			}
			if _, err := os.Stat(dir); err != nil {
				t.Fatalf("refused passthrough released holder: %v", err)
			}
		})
	}
}

func TestArchiveLockStaleRecoveryRequiresProcessStartIdentity(t *testing.T) {
	for _, test := range []struct {
		name  string
		stale func(*syntheticArchiveProcesses, ProcessIdentity)
	}{
		{name: "dead process", stale: func(processes *syntheticArchiveProcesses, old ProcessIdentity) { processes.remove(old.PID) }},
		{name: "PID reused with new start", stale: func(processes *syntheticArchiveProcesses, old ProcessIdentity) {
			reused := old
			reused.ProcessStart++
			processes.put(reused)
		}},
		{name: "boot identity changed", stale: func(processes *syntheticArchiveProcesses, old ProcessIdentity) {
			reused := old
			reused.BootID = "later-synthetic-boot"
			processes.put(reused)
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "crawl.lockdir")
			processes := newSyntheticArchiveProcesses()
			old := newSyntheticArchiveLock(dir, 430, 1, processes)
			acquireSyntheticArchiveLock(t, old)
			test.stale(processes, syntheticArchiveIdentity(430))

			current := newSyntheticArchiveLock(dir, 431, 1, processes)
			acquireSyntheticArchiveLock(t, current)
			pid, err := os.ReadFile(filepath.Join(dir, "pid"))
			if err != nil || string(pid) != "431\n" {
				t.Fatalf("recovered pid = %q, %v", pid, err)
			}
			if err := old.Release(); err != nil {
				t.Fatal(err)
			}
			if _, err := os.Stat(dir); err != nil {
				t.Fatalf("stale owner released the recovered lock: %v", err)
			}
			if err := current.Release(); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestArchiveLockLiveLegacyHolderIsBusy(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "crawl.lockdir")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "pid"), []byte("439\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	processes := newSyntheticArchiveProcesses()
	processes.put(syntheticArchiveIdentity(439))
	lock := newSyntheticArchiveLock(dir, 441, 1, processes)
	if err := lock.Acquire(context.Background()); !errors.Is(err, ErrArchiveLockBusy) {
		t.Fatalf("Acquire() error = %v, want live legacy holder busy", err)
	}
	if _, err := os.Stat(dir); err != nil {
		t.Fatalf("live legacy holder was removed: %v", err)
	}
}

func TestArchiveLockUnknownHolderFailsClosed(t *testing.T) {
	t.Run("legacy PID-only lock is never reclaimed from PID liveness alone", func(t *testing.T) {
		dir := filepath.Join(t.TempDir(), "crawl.lockdir")
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "pid"), []byte("440\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		processes := newSyntheticArchiveProcesses()
		lock := newSyntheticArchiveLock(dir, 441, 1, processes)
		if err := lock.Acquire(context.Background()); !errors.Is(err, ErrArchiveLockUnknown) {
			t.Fatalf("Acquire() error = %v, want ErrArchiveLockUnknown", err)
		}
		if _, err := os.Stat(dir); err != nil {
			t.Fatalf("PID-only lock was removed: %v", err)
		}
	})

	t.Run("PID and identity record disagreement is ambiguous", func(t *testing.T) {
		dir := filepath.Join(t.TempDir(), "crawl.lockdir")
		processes := newSyntheticArchiveProcesses()
		holder := newSyntheticArchiveLock(dir, 444, 1, processes)
		acquireSyntheticArchiveLock(t, holder)
		identityPath := filepath.Join(dir, "identity.json")
		encoded, err := os.ReadFile(identityPath)
		if err != nil {
			t.Fatal(err)
		}
		var identity ProcessIdentity
		if err := json.Unmarshal(encoded, &identity); err != nil {
			t.Fatal(err)
		}
		identity.PID++
		encoded, err = json.Marshal(identity)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(identityPath, encoded, 0o644); err != nil {
			t.Fatal(err)
		}
		lock := newSyntheticArchiveLock(dir, 445, 1, processes)
		if err := lock.Acquire(context.Background()); !errors.Is(err, ErrArchiveLockUnknown) {
			t.Fatalf("Acquire() error = %v, want ambiguous identity refusal", err)
		}
		if _, err := os.Stat(dir); err != nil {
			t.Fatalf("ambiguous identity lock was removed: %v", err)
		}
	})

	t.Run("process inspection error is not stale evidence", func(t *testing.T) {
		dir := filepath.Join(t.TempDir(), "crawl.lockdir")
		processes := newSyntheticArchiveProcesses()
		holder := newSyntheticArchiveLock(dir, 442, 1, processes)
		acquireSyntheticArchiveLock(t, holder)
		processes.fail(442, errors.New("synthetic sysctl secret"))
		lock := newSyntheticArchiveLock(dir, 443, 1, processes)
		err := lock.Acquire(context.Background())
		if !errors.Is(err, ErrArchiveLockUnknown) || errors.Is(err, ErrArchiveLockBusy) {
			t.Fatalf("Acquire() error = %v, want closed unknown failure", err)
		}
		if _, statErr := os.Stat(dir); statErr != nil {
			t.Fatalf("unknown holder was reclaimed: %v", statErr)
		}
	})
}

func TestArchiveLockConcurrentStaleRecoveryHasSingleWinner(t *testing.T) {
	for _, test := range []struct {
		name  string
		stale func(*syntheticArchiveProcesses, ProcessIdentity)
	}{
		{name: "dead old owner", stale: func(processes *syntheticArchiveProcesses, old ProcessIdentity) {
			processes.remove(old.PID)
		}},
		{name: "old PID reused with different process start", stale: func(processes *syntheticArchiveProcesses, old ProcessIdentity) {
			reused := old
			reused.ProcessStart++
			processes.put(reused)
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			root := t.TempDir()
			dir := filepath.Join(root, "crawl.lockdir")
			unrelatedPath := filepath.Join(root, "unrelated.keep")
			if err := os.WriteFile(unrelatedPath, []byte("do not delete"), 0o644); err != nil {
				t.Fatal(err)
			}
			processes := newSyntheticArchiveProcesses()
			oldOwner := newSyntheticArchiveLock(dir, 470, 1, processes)
			acquireSyntheticArchiveLock(t, oldOwner)
			test.stale(processes, syntheticArchiveIdentity(470))

			recoveryRead := make(chan struct{})
			resumeRecovery := make(chan struct{})
			var resumeOnce sync.Once
			resume := func() { resumeOnce.Do(func() { close(resumeRecovery) }) }
			defer resume()
			suspended := newSyntheticArchiveLock(dir, 471, 1, processes)
			suspended.afterReclaimRead = func() {
				close(recoveryRead)
				<-resumeRecovery
			}
			type acquisition struct {
				pid int
				err error
			}
			results := make(chan acquisition, 3)
			go func() {
				results <- acquisition{pid: suspended.PID, err: suspended.Acquire(context.Background())}
			}()
			select {
			case <-recoveryRead:
			case <-time.After(5 * time.Second):
				t.Fatal("suspended reclaimer did not reach the post-read recovery point")
			}

			// While one reclaimer is suspended after validating the stale record,
			// two other acquirers race. Without an atomic recovery guard, the
			// suspended reclaimer resumes after a new owner exists and deletes it.
			for _, pid := range []int{472, 473} {
				lock := newSyntheticArchiveLock(dir, pid, 1, processes)
				go func() {
					results <- acquisition{pid: lock.PID, err: lock.Acquire(context.Background())}
				}()
			}
			acquired := make([]acquisition, 0, 3)
			for len(acquired) < 2 {
				select {
				case result := <-results:
					acquired = append(acquired, result)
				case <-time.After(5 * time.Second):
					t.Fatal("concurrent acquirers did not finish")
				}
			}
			resume()
			select {
			case result := <-results:
				acquired = append(acquired, result)
			case <-time.After(5 * time.Second):
				t.Fatal("suspended reclaimer did not finish")
			}

			winners := make([]int, 0, 1)
			for _, result := range acquired {
				if result.err == nil {
					winners = append(winners, result.pid)
					continue
				}
				if !errors.Is(result.err, ErrArchiveLockBusy) {
					t.Errorf("losing acquirer %d error = %v, want busy/retryable contention", result.pid, result.err)
				}
			}
			if len(winners) != 1 {
				t.Fatalf("successful stale-recovery owners = %v, want exactly one; results=%+v", winners, acquired)
			}
			record, err := readArchiveLockRecord(dir)
			if err != nil {
				t.Fatalf("new owner record did not survive: %v", err)
			}
			if record.ProcessIdentity != syntheticArchiveIdentity(winners[0]) {
				t.Fatalf("surviving identity = %+v, want winner %d", record.ProcessIdentity, winners[0])
			}
			if err := oldOwner.Release(); err != nil {
				t.Fatal(err)
			}
			if _, err := readArchiveLockRecord(dir); err != nil {
				t.Fatalf("dead old owner deleted the replacement record: %v", err)
			}
			unrelated, err := os.ReadFile(unrelatedPath)
			if err != nil || string(unrelated) != "do not delete" {
				t.Fatalf("unrelated file changed: %q, %v", unrelated, err)
			}
		})
	}
}

func TestArchiveLockSuspendedLiveOwnerIsNeverRecovered(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "crawl.lockdir")
	processes := newSyntheticArchiveProcesses()
	oldOwner := newSyntheticArchiveLock(dir, 480, 1, processes)
	acquireSyntheticArchiveLock(t, oldOwner)
	contender := newSyntheticArchiveLock(dir, 481, 1, processes)
	recoveryReached := false
	contender.afterReclaimRead = func() { recoveryReached = true }
	if err := contender.Acquire(context.Background()); !errors.Is(err, ErrArchiveLockBusy) {
		t.Fatalf("Acquire() error = %v, want live suspended owner busy", err)
	}
	if recoveryReached {
		t.Fatal("live process-start identity entered stale recovery")
	}
	record, err := readArchiveLockRecord(dir)
	if err != nil || record.ProcessIdentity != syntheticArchiveIdentity(480) {
		t.Fatalf("live owner record = %+v, %v", record, err)
	}
}

func TestArchiveLockRaceHasOneOwner(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "crawl.lockdir")
	processes := newSyntheticArchiveProcesses()
	locks := make([]*ArchiveLock, 8)
	for index := range locks {
		locks[index] = newSyntheticArchiveLock(dir, 450+index, 1, processes)
	}
	var wait sync.WaitGroup
	var mu sync.Mutex
	winners := 0
	for _, lock := range locks {
		wait.Add(1)
		go func(lock *ArchiveLock) {
			defer wait.Done()
			if err := lock.Acquire(context.Background()); err == nil {
				mu.Lock()
				winners++
				mu.Unlock()
			}
		}(lock)
	}
	wait.Wait()
	if winners != 1 {
		t.Fatalf("concurrent owners = %d, want exactly one", winners)
	}
	for _, lock := range locks {
		if err := lock.Release(); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("race cleanup left lock directory: %v", err)
	}
}

func TestArchiveLockDefaultDirMatchesCrawlEnvironment(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("HOUSING_CRAWL_LOCKDIR", "")
	if got, want := DefaultArchiveLockDir(), filepath.Join(home, ".shorted-housing-crawl.lockdir"); got != want {
		t.Fatalf("DefaultArchiveLockDir() = %q, want %q", got, want)
	}
	override := filepath.Join(home, "override.lockdir")
	t.Setenv("HOUSING_CRAWL_LOCKDIR", override)
	if got := DefaultArchiveLockDir(); got != override {
		t.Fatalf("DefaultArchiveLockDir() = %q, want override %q", got, override)
	}
}

func TestArchiveLockRejectsInvalidCurrentIdentity(t *testing.T) {
	processes := newSyntheticArchiveProcesses()
	dir := filepath.Join(t.TempDir(), "crawl.lockdir")
	lock := &ArchiveLock{Dir: dir, PID: 460, ParentPID: 1, Inspector: processes}
	if err := lock.Acquire(context.Background()); !errors.Is(err, ErrArchiveLockUnknown) {
		t.Fatalf("Acquire() without current process identity = %v", err)
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("failed current identity check created lock: %v", err)
	}
}

func TestArchiveLockPidFileRemainsBashCompatible(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "crawl.lockdir")
	processes := newSyntheticArchiveProcesses()
	lock := newSyntheticArchiveLock(dir, 461, 1, processes)
	acquireSyntheticArchiveLock(t, lock)
	defer func() { _ = lock.Release() }()
	contents, err := os.ReadFile(filepath.Join(dir, "pid"))
	if err != nil {
		t.Fatal(err)
	}
	pid, err := strconv.Atoi(string(contents[:len(contents)-1]))
	if err != nil || pid != 461 {
		t.Fatalf("pid file %q parsed as %d, %v", contents, pid, err)
	}
}
