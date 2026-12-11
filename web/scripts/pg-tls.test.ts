/**
 * @jest-environment node
 */
import { isLocalDatabase, normalisePem, pgTlsConfig, tlsFailureHint } from './pg-tls';

const PEM = '-----BEGIN CERTIFICATE-----\nMIIBfake\n-----END CERTIFICATE-----';
const REMOTE = 'postgresql://u:p@db.example.com:6543/postgres';

describe('pgTlsConfig', () => {
  it('uses no TLS for the local database', () => {
    expect(pgTlsConfig('postgresql://admin:password@localhost:5438/shorts', PEM).ssl).toBe(false);
    expect(isLocalDatabase('postgresql://a@[::1]:5432/x')).toBe(true);
  });

  it('verifies against the system store when no CA is given', () => {
    expect(pgTlsConfig(REMOTE)).toEqual({ connectionString: REMOTE, ssl: true });
    expect(pgTlsConfig(REMOTE, '   ').ssl).toBe(true);
  });

  it('verifies against the given CA and keeps the check on', () => {
    const cfg = pgTlsConfig(REMOTE, PEM);
    expect(cfg.ssl).toEqual({ ca: `${PEM}\n`, rejectUnauthorized: true });
  });

  it('takes TLS parameters out of the URL so they cannot replace the CA', () => {
    const cfg = pgTlsConfig(`${REMOTE}?sslmode=require&application_name=algolia&sslrootcert=/x.crt`, PEM);
    const url = new URL(cfg.connectionString);
    expect(url.searchParams.has('sslmode')).toBe(false);
    expect(url.searchParams.has('sslrootcert')).toBe(false);
    expect(url.searchParams.get('application_name')).toBe('algolia');
    expect(url.password).toBe('p');
  });

  it('leaves the URL alone when no CA is given', () => {
    const url = `${REMOTE}?sslmode=require`;
    expect(pgTlsConfig(url).connectionString).toBe(url);
  });
});

describe('normalisePem', () => {
  it('turns escaped line breaks into real ones', () => {
    expect(normalisePem(PEM.replace(/\n/g, '\\n'))).toBe(`${PEM}\n`);
  });

  it('refuses a value that is not a certificate', () => {
    expect(() => normalisePem('not a cert')).toThrow(/not a PEM certificate/);
  });
});

describe('tlsFailureHint', () => {
  it('names the secret when the chain is untrusted', () => {
    expect(tlsFailureHint({ code: 'SELF_SIGNED_CERT_IN_CHAIN' }, false)).toMatch(/DATABASE_CA_CERT/);
    expect(tlsFailureHint({ code: 'ECONNREFUSED' }, false)).toBeUndefined();
    expect(tlsFailureHint(null, false)).toBeUndefined();
  });
});
