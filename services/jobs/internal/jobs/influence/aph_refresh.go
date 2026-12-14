package influence

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Refresh only direct public API links already published in the House manifest.
// Directory discovery owns last_listed_at and document succession.
type publishedStatement struct {
	ID        string
	URL       string
	SHA       string
	FetchedAt time.Time
}

const dueStatementsSQL = `
    SELECT id::text, source_url, content_sha256, fetched_at
    FROM register_documents
    WHERE chamber = 'house' AND superseded_by IS NULL AND last_listed_at IS NOT NULL
      AND parliament = (SELECT max(parliament) FROM register_documents WHERE chamber = 'house' AND last_listed_at IS NOT NULL AND superseded_by IS NULL)
      AND fetch_status = 'fetched' AND content_sha256 IS NOT NULL
      AND source_url ~ '^https://interests-register-api-public[.]aph[.]gov[.]au/api/members/[A-Za-z0-9]+/statement/[0-9]{2}$'
      AND fetched_at <= now() - interval '7 days'
      AND ($1::text = '' OR source_url = $1)
    ORDER BY fetched_at, id LIMIT $2`

// A changed document goes through the existing durable fetch and extraction
// queues. Keep the prior artifact and directory receipt until their owners
// replace them. Concurrent discovery or refresh wins over an older read.
const recordStatementCheckSQL = `
    UPDATE register_documents
    SET fetched_at = CASE WHEN content_sha256 = $4 THEN now() ELSE fetched_at END,
        fetch_status = CASE WHEN content_sha256 = $4 THEN 'fetched' ELSE 'pending' END,
        fetch_attempts = CASE WHEN content_sha256 = $4 THEN fetch_attempts ELSE 0 END,
        updated_at = now()
    WHERE id = $1 AND fetched_at = $2 AND content_sha256 = $3
      AND superseded_by IS NULL AND fetch_status = 'fetched'`

func publicStatementDigest(ctx context.Context, client *http.Client, sourceURL string) (string, error) {
	req, err := newAPHRequest(ctx, sourceURL)
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "application/pdf")
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("public statement HTTP %d", resp.StatusCode)
	}
	const maxBytes = 64 << 20
	data := bufio.NewReader(io.LimitReader(resp.Body, maxBytes+1))
	magic, err := data.Peek(len(pdfMagic))
	if err != nil || string(magic) != pdfMagic {
		return "", fmt.Errorf("public statement did not contain a PDF")
	}
	h := sha256.New()
	n, err := io.Copy(h, data)
	if err != nil {
		return "", err
	}
	if n > maxBytes {
		return "", fmt.Errorf("public statement exceeds %d bytes", maxBytes)
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func runRegisterRefresh(ctx context.Context, pool *pgxpool.Pool, limit int, sourceURL string) error {
	if limit == 0 {
		limit = 1
	}
	if limit < 1 || limit > 32 {
		return fmt.Errorf("register-refresh limit must be between 1 and 32")
	}
	rows, err := pool.Query(ctx, dueStatementsSQL, sourceURL, limit)
	if err != nil {
		return err
	}
	docs, err := pgx.CollectRows(rows, pgx.RowToStructByPos[publishedStatement])
	if err != nil {
		return err
	}
	if registerDryRun() {
		log.Printf("[register-refresh] dry run: %d previously listed public statements due", len(docs))
		return nil
	}
	runID, err := insertIndustryCollectionRun(ctx, pool, registerSource)
	if err != nil {
		return err
	}
	client := newAPHClient()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	defer client.CloseIdleConnections()
	seen, changed, unchanged, superseded := 0, 0, 0, 0
	metadata := map[string]any{"mode": "register-refresh"}
	for i, doc := range docs {
		if i > 0 {
			select {
			case <-ctx.Done():
				err = ctx.Err()
			case <-time.After(registerFetchDelay()):
			}
			if err != nil {
				break
			}
		}
		seen++
		var digest string
		digest, err = publicStatementDigest(ctx, client, doc.URL)
		if err != nil {
			break
		}
		result, writeErr := pool.Exec(ctx, recordStatementCheckSQL, doc.ID, doc.FetchedAt, doc.SHA, digest)
		if writeErr != nil {
			err = writeErr
			break
		}
		switch {
		case result.RowsAffected() == 0:
			superseded++
		case digest == doc.SHA:
			unchanged++
		default:
			changed++
		}
	}
	metadata["changed_queued"] = changed
	metadata["unchanged"] = unchanged
	metadata["concurrent_updates"] = superseded
	if err != nil {
		finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		if finishErr := finishIndustryCollectionRun(finishCtx, pool, runID, "failed", seen, changed, 1, compactError(err), metadata); finishErr != nil {
			log.Printf("[register-refresh] failed to finish collection receipt: %v", finishErr)
		}
		return err
	}
	log.Printf("[register-refresh] checked=%d unchanged=%d changed_queued=%d concurrent_updates=%d", seen, unchanged, changed, superseded)
	return finishIndustryCollectionRun(ctx, pool, runID, "succeeded", seen, changed, 0, "", metadata)
}
