import type { NextRequest } from "next/server";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Resolve the internal self-fetch origin for server-side cache warmers.
 *
 * - On Vercel (`VERCEL_URL` set): validates `*.vercel.app` (no port, creds,
 *   path, query, or hash) and returns `https://<VERCEL_URL>`.
 * - On standalone container servers (DeepHost / Docker: `!VERCEL`,
 *   `!VERCEL_URL`, `HOSTNAME === "0.0.0.0"`, numeric `PORT`): returns
 *   `http://127.0.0.1:<PORT>` so self-fetches stay on local loopback, avoiding
 *   `https://0.0.0.0:<PORT>` TLS-over-HTTP failures behind a TLS-terminating
 *   router and never forwarding warm credentials to an untrusted `Host` header.
 * - In local dev/tests (`localhost`, `127.0.0.1`, `[::1]`): returns
 *   `request.nextUrl.origin`.
 * - Otherwise returns `null` (fail closed).
 */
export function resolveWarmOrigin(
  request: Pick<NextRequest, "nextUrl">,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const deploymentHost = env.VERCEL_URL?.trim();
  if (deploymentHost) {
    try {
      const url = new URL(`https://${deploymentHost}`);
      if (
        !url.hostname.endsWith(".vercel.app") ||
        url.port ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
      ) {
        return null;
      }
      return url.origin;
    } catch {
      return null;
    }
  }

  const port = env.PORT?.trim();
  if (!env.VERCEL && env.HOSTNAME?.trim() === "0.0.0.0" && port && /^\d+$/.test(port)) {
    const portNum = Number(port);
    if (portNum >= 1 && portNum <= 65535) {
      return `http://127.0.0.1:${portNum}`;
    }
  }

  if (LOOPBACK_HOSTS.has(request.nextUrl.hostname)) {
    return request.nextUrl.origin;
  }

  return null;
}
