# Database identities for scheduled workloads

The Kubernetes chart's `scopedDatabaseJobs` list selects a separate database login per scheduled workload. A pod receives the `DATABASE_URL` key of its own `<cronjob>-database` Secret and mounts only that Secret's public `ca.crt` file. Ordinary API and telemetry keys still come from the existing Secret Manager sync. The shared connection remains available to jobs outside the cutover list. Never put a DSN in Helm values or Application parameters.

| CronJob | PostgreSQL login | Principal operations |
|---|---|---|
| shorted-alerts | shorted_job_alerts | Read monitors, lock them during evaluation, write delivery events and evaluator state |
| shorted-economy | shorted_job_economy | Import economic observations, source descriptions and correlations |
| shorted-index-sync | shorted_job_index_sync | Read the index registry and reconcile index price windows |
| house-price-collector-freshness | shorted_job_housing_freshness | Read suburb coverage, last sightings and price-event counts |
| shorted-key-metrics | shorted_job_key_metrics | Read stock codes and update the two key-metrics columns |
| shorted-news | shorted_job_news | Ingest articles, cluster coverage and store article embeddings |
| shorted-news-backfill-images | shorted_job_news_images | Read candidates and update image fields |
| shorted-news-cluster | shorted_job_news_cluster | Read candidate articles and update their cluster fields |
| shorted-news-digest | shorted_job_news_digest | Read published material and insert draft news digests |
| shorted-news-resolve-googlenews | shorted_job_news_resolver | Update article links and image fields |
| shorted-ownership | shorted_job_ownership | Import ownership filings and holdings snapshots |
| shorted-strategies-backtest | shorted_job_strategies_backtest | Claim the backtest lease, read market inputs and publish backtest results |
| shorted-strategies-daily | shorted_job_strategies_daily | Claim the daily lease and maintain snapshots, signals and paper trades |

The Cloud Run economy and index jobs use the same logical identities as their Kubernetes counterparts. The separate `shorted-economy-freshness` job uses `shorted_job_economy_freshness`, which can only read the columns used by its freshness queries. Each migrated Cloud Run job references `<job>-db-url` and the shared public CA in `shorted-database-root-ca`. Its runtime identity needs Secret Accessor on these names. Check effective access to the owner secrets after every release.

## Provisioning and rotation

1. On a fresh database, run each of `scripts/database/workloads/scheduled.sql`, `collectors.sql`, `services-and-replay.sql` and `housing-freshness.sql` once with `psql -X -1 -v ON_ERROR_STOP=1 -f` as the migration owner. The scripts deliberately fail on an existing role. Review the actual privileges and any changes to the schema before applying incremental grants.
2. Generate an independent random password per login. Store the DSN in the intended Kubernetes Secret and, for the Cloud Run consumers listed here, in the corresponding Secret Manager secret. Specify the pooler username as `<login>.<project-ref>`, `sslmode=verify-full` and `sslrootcert=/var/run/shorted-postgres/ca.crt`. Deliver values on standard input or via the secret-store API. Use the trusted public CA distributed with the production deployment. Keep credentials out of command arguments, logs, Git and last-applied annotations.
3. Set the login password via a SCRAM verifier or psql's interactive password command and enable LOGIN. Confirm the actual pooler login, the certificate and hostname, and effective privileges. Execute the matching check SQL as a migration operator using temporary role membership in a transaction and roll it back. An EXPLAIN on a write confirms planning and access. Test actual writes against a disposable database.
4. Validate the normal entry point using read-only modes where available. Ownership requires the image with the RLS-compatible batched inserts. A snapshot replacement and its holdings stay in one transaction, including when a later insert batch fails. A migration or owner password must never become the runtime fallback for a denied query.
5. Promote the reviewed chart and image together through the regular release. Verify each live pod template's exact credential reference and CA mount, then the next scheduled execution and its data result. Keep suspended schedules suspended. A successful ad hoc canary verifies its own configuration.

### Incremental grant: ownership reviewed votes (migration 000161)

Migration 000161 added a trigger on `substantial_holder_notices` that reads `ownership_reviewed_holder_votes` with the caller's rights. Production provisioned `shorted_job_ownership` before that table existed, so every notice upsert from the ownership job fails with `permission denied for table ownership_reviewed_holder_votes` and the job exits 10 (DEGRADED, notices source failed). `collectors.sql` now includes the table for fresh databases. On an existing database, apply the same grant and policy once as the migration owner:

```sql
BEGIN;
GRANT SELECT ON public.ownership_reviewed_holder_votes TO shorted_job_ownership;
CREATE POLICY shorted_job_ownership_select ON public.ownership_reviewed_holder_votes
  FOR SELECT TO shorted_job_ownership USING (true);
COMMIT;
```

Both statements are needed: 000138 enables RLS on every public table, so a grant without a policy reads zero rows and the reviewed figures silently stop applying. Then run `check-collectors.sql` as described in step 3 and confirm the next scheduled ownership run ends without `[notices]` in its failed sources. To undo, `DROP POLICY shorted_job_ownership_select ON public.ownership_reviewed_holder_votes; REVOKE SELECT ON public.ownership_reviewed_holder_votes FROM shorted_job_ownership;`.

A Kubernetes-only password can be reissued if its namespace Secret is lost. For a rotation spanning both runtimes, use a maintenance window or a separately provisioned replacement login until all executions using the prior credential have finished. Restore the previous chart or job specification and its exact permissions if a rollback is needed.

## Additional consumers

Inventory Cloud Run services and jobs in every deployed region, including paused or on-demand jobs, before removing the shared credential. Check service-account IAM and secret references in both environment and volume mounts. Treat the application API, chat, housing, market-data and enrichment services as separate workloads. Include ad hoc collector modes in the owning job's review. In particular, the influence collector has data-replacement and materialized-view refresh paths that need independent review. Keep database migrations with their deployment identity.

The observed production news schema lacks the optional job_runs table and cleanup_old_news_articles() function used by best-effort paths. The grants do not activate retention or grant general deletion of news articles. Verify schema ownership and retention policy separately before restoring either path.


Alerts Replay uses an independent login for the administrator-triggered replay. It can read evaluator state, initialize the singleton and record events. It cannot advance the scheduled watermark. Its retention policy permits deleting history only for runs started more than 180 days ago. The Cloud Run Ownership fallback uses the same logical Ownership identity as the scheduled job and requires the new batched-insert binary.

The Market Data API uses `market-data-db-url` and the shared CA. Its login can read the eight price columns used by the four RPCs. Keep the prior revision's Secret Manager access during the rollout. After traffic has moved, verify readiness, a BHP quote and a historical series, then retire the old grant together with its Terraform resource. Account for any remaining traffic tags and rollback requirements first.
