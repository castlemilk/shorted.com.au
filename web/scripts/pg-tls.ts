/**
 * TLS settings for scripts that connect to the shorts database with
 * node-postgres.
 *
 * The production database only accepts TLS (since 2026-12-04), and its
 * certificate chain ends in the database provider's own CA, which is not in
 * Node's system store: `ssl: true` fails with SELF_SIGNED_CERT_IN_CHAIN.
 * Give that CA certificate (PEM) in DATABASE_CA_CERT and the connection is
 * verified against it, hostname included. Verification is never turned off.
 *
 * node-postgres applies parameters from the connection string over the
 * explicit config, so an sslmode in the URL would replace the CA with an
 * empty TLS config. When a CA is given, the TLS parameters are taken out of
 * the URL so the CA is the one used.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const URL_TLS_PARAMS = ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat'];

export interface PgTlsConfig {
  connectionString: string;
  ssl: boolean | { ca: string; rejectUnauthorized: true };
}

export function isLocalDatabase(connectionString: string): boolean {
  const host = new URL(connectionString).hostname.replace(/^\[|\]$/g, '');
  return LOCAL_HOSTS.has(host);
}

/** Accepts a PEM pasted with real line breaks or with literal "\n" escapes. */
export function normalisePem(value: string | undefined): string | undefined {
  const pem = value?.replace(/\\n/g, '\n').trim();
  if (!pem) return undefined;
  if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
    throw new Error('DATABASE_CA_CERT is set but is not a PEM certificate (no BEGIN CERTIFICATE line).');
  }
  return `${pem}\n`;
}

export function pgTlsConfig(connectionString: string, caCert?: string): PgTlsConfig {
  if (isLocalDatabase(connectionString)) {
    return { connectionString, ssl: false };
  }
  const ca = normalisePem(caCert);
  if (!ca) {
    return { connectionString, ssl: true };
  }
  const url = new URL(connectionString);
  for (const param of URL_TLS_PARAMS) url.searchParams.delete(param);
  return { connectionString: url.toString(), ssl: { ca, rejectUnauthorized: true } };
}

/** A one-line hint for a certificate the system store does not trust. */
export function tlsFailureHint(error: unknown, caGiven: boolean): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  if (code !== 'SELF_SIGNED_CERT_IN_CHAIN' && code !== 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY') {
    return undefined;
  }
  return caGiven
    ? 'The database certificate does not chain to DATABASE_CA_CERT. Check that the secret holds the CA from the database provider.'
    : "The database certificate is signed by a CA Node does not trust. Set DATABASE_CA_CERT to the provider's CA certificate (PEM).";
}
