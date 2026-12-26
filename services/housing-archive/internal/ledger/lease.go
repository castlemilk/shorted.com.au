package ledger

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
)

var (
	// ErrFenced rejects every mutation attempted by an older or mismatched owner.
	ErrFenced = errors.New("fenced")
	// ErrLeaseHeld prevents a second writer from displacing a live, unexpired owner.
	ErrLeaseHeld = errors.New("lease_held")
	// ErrLeaseExpired prevents an expired lease from being renewed by heartbeat.
	ErrLeaseExpired = errors.New("lease_expired")
)

// Owner is the complete writer identity persisted with a run. FencingToken is
// monotonically increasing within an exploration; PID is never trusted alone.
type Owner struct {
	ID           string
	FencingToken int64
	PID          int
	ProcessStart int64
	BootID       string
}

// Lease acquires and maintains exploration writer ownership. Now, Random and
// Inspector are injectable so recovery behavior is deterministic in tests.
type Lease struct {
	DB                *DB
	Now               func() time.Time
	HeartbeatInterval time.Duration
	Expiry            time.Duration
	Random            io.Reader
	Inspector         browser.ProcessInspector
	PID               int
}

type leaseConfig struct {
	db                *DB
	now               func() time.Time
	heartbeatInterval time.Duration
	expiry            time.Duration
	random            io.Reader
	inspector         browser.ProcessInspector
	pid               int
}

func (lease *Lease) config() (leaseConfig, error) {
	if lease == nil || lease.DB == nil || lease.DB.DB == nil {
		return leaseConfig{}, errors.New("invalid lease ledger")
	}
	config := leaseConfig{
		db:                lease.DB,
		now:               lease.Now,
		heartbeatInterval: lease.HeartbeatInterval,
		expiry:            lease.Expiry,
		random:            lease.Random,
		inspector:         lease.Inspector,
		pid:               lease.PID,
	}
	if config.now == nil {
		config.now = time.Now
	}
	if config.heartbeatInterval == 0 {
		config.heartbeatInterval = 5 * time.Second
	}
	if config.expiry == 0 {
		config.expiry = 30 * time.Second
	}
	if config.random == nil {
		config.random = rand.Reader
	}
	if config.inspector == nil {
		config.inspector = browser.SystemProcessInspector{}
	}
	if config.pid == 0 {
		config.pid = os.Getpid()
	}
	if config.pid <= 0 || config.heartbeatInterval <= 0 || config.expiry <= 0 || config.heartbeatInterval >= config.expiry {
		return leaseConfig{}, errors.New("invalid lease configuration")
	}
	return config, nil
}

type runningOwner struct {
	runID         string
	explorationID string
	owner         Owner
	expiresAtMS   int64
	recover       bool
}

// Acquire fences every interrupted running attempt and inserts the new run in
// one BEGIN IMMEDIATE transaction. A live current owner or an unknown process
// lookup aborts the entire transaction, including reservation cleanup.
func (lease *Lease) Acquire(ctx context.Context, explorationID, targetID, runID string) (Owner, error) {
	config, err := lease.config()
	if err != nil {
		return Owner{}, err
	}
	if explorationID == "" || targetID == "" || runID == "" {
		return Owner{}, errors.New("invalid lease acquisition")
	}
	current, found, err := inspectLeaseProcess(ctx, config.inspector, config.pid)
	if err != nil {
		return Owner{}, err
	}
	if !found || current.PID != config.pid || current.ProcessStart <= 0 || current.BootID == "" {
		return Owner{}, fmt.Errorf("%w: current process identity unavailable", browser.ErrProcessUnknown)
	}
	ownerID, err := randomOwnerID(config.random)
	if err != nil {
		return Owner{}, err
	}
	now := config.now()
	nowMS := now.UnixMilli()

	var acquired Owner
	err = config.db.WriteTx(ctx, func(tx *sql.Tx) error {
		var fencingRevision int64
		if err := tx.QueryRowContext(ctx, `SELECT fencing_revision FROM explorations WHERE exploration_id = ?`, explorationID).Scan(&fencingRevision); err != nil {
			return fmt.Errorf("read lease fencing revision: %w", err)
		}
		rows, err := tx.QueryContext(ctx, `SELECT run_id, exploration_id, owner_id, fencing_token,
			pid, process_start_unix_ns, boot_id, expires_at_unix_ms
			FROM runs WHERE exploration_id = ? AND state = 'running' ORDER BY fencing_token`, explorationID)
		if err != nil {
			return fmt.Errorf("read running lease owners: %w", err)
		}
		var running []runningOwner
		for rows.Next() {
			record := runningOwner{}
			if err := rows.Scan(&record.runID, &record.explorationID, &record.owner.ID, &record.owner.FencingToken,
				&record.owner.PID, &record.owner.ProcessStart, &record.owner.BootID, &record.expiresAtMS); err != nil {
				_ = rows.Close()
				return fmt.Errorf("scan running lease owner: %w", err)
			}
			running = append(running, record)
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return fmt.Errorf("read running lease owners: %w", err)
		}
		if err := rows.Close(); err != nil {
			return fmt.Errorf("close running lease owners: %w", err)
		}

		for index := range running {
			record := &running[index]
			switch {
			case record.owner.FencingToken < fencingRevision:
				record.recover = true
			case record.owner.FencingToken > fencingRevision:
				return ErrFenced
			case record.owner.BootID != current.BootID:
				record.recover = true
			default:
				identity := current
				processFound := true
				if record.owner.PID != current.PID {
					identity, processFound, err = inspectLeaseProcess(ctx, config.inspector, record.owner.PID)
					if err != nil {
						return err
					}
				}
				if !processFound || identity.PID != record.owner.PID || identity.ProcessStart != record.owner.ProcessStart || identity.BootID != record.owner.BootID {
					record.recover = true
					continue
				}
				if nowMS >= record.expiresAtMS {
					record.recover = true
					continue
				}
				return ErrLeaseHeld
			}
		}

		for _, record := range running {
			if !record.recover {
				continue
			}
			result, err := tx.ExecContext(ctx, `UPDATE runs SET state = 'interrupted', finished_at_unix_ms = ?
				WHERE run_id = ? AND exploration_id = ? AND owner_id = ? AND fencing_token = ? AND state = 'running'
				AND EXISTS (SELECT 1 FROM explorations WHERE exploration_id = ? AND fencing_revision = ?)`,
				nowMS, record.runID, record.explorationID, record.owner.ID, record.owner.FencingToken, record.explorationID, fencingRevision)
			if err != nil {
				return fmt.Errorf("interrupt fenced run: %w", err)
			}
			if changed, err := result.RowsAffected(); err != nil || changed != 1 {
				return ErrFenced
			}
			if _, err := tx.ExecContext(ctx, `DELETE FROM byte_reservations
				WHERE exploration_id = ? AND run_id = ? AND owner_id = ? AND fencing_token = ?`,
				record.explorationID, record.runID, record.owner.ID, record.owner.FencingToken); err != nil {
				return fmt.Errorf("release interrupted owner reservations: %w", err)
			}
		}

		acquired = Owner{
			ID:           ownerID,
			FencingToken: fencingRevision + 1,
			PID:          current.PID,
			ProcessStart: current.ProcessStart,
			BootID:       current.BootID,
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO runs (
			run_id, exploration_id, target_id, owner_id, fencing_token, pid,
			process_start_unix_ns, boot_id, heartbeat_at_unix_ms, expires_at_unix_ms,
			state, completion_revision, created_at_unix_ms
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', 0, ?)`,
			runID, explorationID, targetID, acquired.ID, acquired.FencingToken, acquired.PID,
			acquired.ProcessStart, acquired.BootID, nowMS, now.Add(config.expiry).UnixMilli(), nowMS); err != nil {
			return fmt.Errorf("insert fenced run: %w", err)
		}
		return nil
	})
	if err != nil {
		return Owner{}, err
	}
	return acquired, nil
}

// Heartbeat extends a live run without allowing an expired or fenced writer to
// renew itself. Callers use HeartbeatInterval to schedule this around long work.
func (lease *Lease) Heartbeat(ctx context.Context, runID string, owner Owner) error {
	config, err := lease.config()
	if err != nil {
		return err
	}
	now := config.now()
	nowMS := now.UnixMilli()
	return config.db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, runID, owner); err != nil {
			return err
		}
		var previousHeartbeat, expiry int64
		if err := tx.QueryRowContext(ctx, `SELECT heartbeat_at_unix_ms, expires_at_unix_ms FROM runs WHERE run_id = ?`, runID).Scan(&previousHeartbeat, &expiry); err != nil {
			return fmt.Errorf("read lease heartbeat: %w", err)
		}
		if nowMS >= expiry {
			return ErrLeaseExpired
		}
		if nowMS < previousHeartbeat {
			return errors.New("lease clock moved backwards")
		}
		result, err := tx.ExecContext(ctx, `UPDATE runs SET heartbeat_at_unix_ms = ?, expires_at_unix_ms = ?
			WHERE run_id = ? AND exploration_id = (SELECT exploration_id FROM runs WHERE run_id = ?)
			AND owner_id = ? AND fencing_token = ? AND state = 'running'`,
			nowMS, now.Add(config.expiry).UnixMilli(), runID, runID, owner.ID, owner.FencingToken)
		if err != nil {
			return fmt.Errorf("heartbeat fenced run: %w", err)
		}
		if changed, err := result.RowsAffected(); err != nil || changed != 1 {
			return ErrFenced
		}
		return nil
	})
}

// CheckOwner must be called before every caller-supplied mutation in the same
// transaction. It compares run, exploration revision, complete owner identity
// and fencing token, and permits only a currently running attempt.
func CheckOwner(ctx context.Context, tx *sql.Tx, runID string, owner Owner) error {
	if tx == nil {
		return ErrFenced
	}
	var explorationID, state string
	var stored Owner
	var fencingRevision int64
	err := tx.QueryRowContext(ctx, `SELECT r.exploration_id, r.owner_id, r.fencing_token,
		r.pid, r.process_start_unix_ns, r.boot_id, r.state, e.fencing_revision
		FROM runs r JOIN explorations e ON e.exploration_id = r.exploration_id
		WHERE r.run_id = ?`, runID).Scan(&explorationID, &stored.ID, &stored.FencingToken,
		&stored.PID, &stored.ProcessStart, &stored.BootID, &state, &fencingRevision)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrFenced
	}
	if err != nil {
		return fmt.Errorf("check fenced owner: %w", err)
	}
	if explorationID == "" || state != "running" || stored != owner || fencingRevision != owner.FencingToken {
		return ErrFenced
	}
	return nil
}

// ReleaseReservation deletes only the caller's exact reservation after the
// same fenced-owner check used for other commits. Missing rows are idempotent.
func (lease *Lease) ReleaseReservation(ctx context.Context, explorationID, runID, reservationID string, owner Owner) error {
	config, err := lease.config()
	if err != nil {
		return err
	}
	return config.db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, runID, owner); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM byte_reservations
			WHERE reservation_id = ? AND exploration_id = ? AND run_id = ? AND owner_id = ? AND fencing_token = ?`,
			reservationID, explorationID, runID, owner.ID, owner.FencingToken); err != nil {
			return fmt.Errorf("release fenced reservation: %w", err)
		}
		return nil
	})
}

func inspectLeaseProcess(ctx context.Context, inspector browser.ProcessInspector, pid int) (browser.ProcessIdentity, bool, error) {
	identity, found, err := inspector.InspectProcess(ctx, pid)
	if err == nil {
		return identity, found, nil
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) || errors.Is(err, browser.ErrProcessUnknown) {
		return browser.ProcessIdentity{}, false, err
	}
	return browser.ProcessIdentity{}, false, fmt.Errorf("%w: %v", browser.ErrProcessUnknown, err)
}

func randomOwnerID(reader io.Reader) (string, error) {
	var bytes [16]byte
	if _, err := io.ReadFull(reader, bytes[:]); err != nil {
		return "", fmt.Errorf("generate owner identity: %w", err)
	}
	return hex.EncodeToString(bytes[:]), nil
}
