import { readFileSync } from "node:fs";
import { Client as PgClient, type ClientConfig } from "pg";

/**
 * Build a node-postgres ClientConfig with TLS enabled for remote databases
 * (e.g. Supabase Supavisor, which enforces ESSLREQUIRED on postgres) while
 * leaving localhost / explicit sslmode=disable unencrypted.
 */
export function pgClientConfig(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env,
): ClientConfig {
  const base: ClientConfig = {
    connectionString,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5_000,
  };

  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    return base;
  }

  const host = parsed.hostname.toLowerCase();
  const sslMode = (parsed.searchParams.get("sslmode") ?? env.PGSSLMODE ?? "").toLowerCase();
  const isLocal =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]";

  if (sslMode === "disable" || (isLocal && !sslMode)) {
    return base;
  }

  const caPath = env.PGSSLROOTCERT?.trim();
  if (caPath) {
    return {
      ...base,
      ssl: { ca: readFileSync(caPath, "utf8"), rejectUnauthorized: true },
    };
  }

  const verifyCert = sslMode === "verify-ca" || sslMode === "verify-full";
  if (parsed.searchParams.has("sslmode") && !verifyCert) {
    parsed.searchParams.delete("sslmode");
  }

  return {
    ...base,
    connectionString: parsed.toString(),
    ssl: { rejectUnauthorized: verifyCert },
  };
}

export function createPgClient(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env,
): PgClient {
  return new PgClient(pgClientConfig(connectionString, env));
}
