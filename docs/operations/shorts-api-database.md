# Shorts API database access and recovery

Production uses the Supabase transaction pooler. The API login is `shorted_api_runtime`. The pooler username includes the project reference as a suffix. The production Terraform module selects the login, the `shorts-api-db-password` secret and the public Supabase root certificate. Migrations and scheduled jobs use separate connections.

## Validate a restored backup

Use the backup's matching Supabase Postgres version. Restore in an isolated local instance on encrypted storage, with outbound networking disabled. The SQL dump contains private data. Compare every public table's row count with its COPY record count in the archive. Check index validity and the newest stock observation. Inspect errors from the restore, including extension and event-trigger ownership differences, before declaring success.

On backups that predate the API role, provision it from a session-pooler or direct migration-owner connection. The script expects the Shorted schema and creates the role once. Missing relations, absent row-level security, or a role-name collision abort the transaction.

```sh
psql -X -1 -v ON_ERROR_STOP=1 -f scripts/database/shorts-api-runtime.sql
psql -X -v ON_ERROR_STOP=1 -f scripts/database/check-shorts-api-runtime.sql
```

The second command exercises the role on the restored database and rolls back its test writes. Start the API against that database and check GetStock for BHP, GetStockData for CBA and GetTopShorts. Each should return stock data. Run metering, account-bound and admin checks before promoting a change to the grants. Review grants alongside new tables and changes to API queries.

## Release verification

Before the first cutover, confirm the role has LOGIN and the service identity can access the dedicated credential. Test a real pooler login with the production certificate, `PGSSLMODE=verify-full` and `PGSSLROOTCERT` set. Keep passwords in Secret Manager and use the existing secret binding for the container.

Record the old revision and image digest. Check the candidate directly at its Cloud Run origin, including an uncached stock read and a nonempty time series. Inspect application logs for permission errors, validate a metered request and the existing paid-feature checks. Confirm the serving revision, traffic allocation, database username and TLS setting. Remove the API identity's grant on the owner-password secret after the cutover. If a rollback requires the former revision, restore its secret access before routing traffic back. Preserve credentials used by migrations and other workloads.

Supabase's SSL enforcement setting applies to external database clients. Recheck the database collector after changing it. Before restricting network access, verify stable egress for every production client and an operator recovery route.
