import {
  SERVER_SHORTS_API_URL,
  serverFetchOutsideNextCache,
} from "~/app/actions/config";

/** The MCP server's own list of its tools, for /docs/mcp.md and the uplift's /docs/mcp. */

export interface CatalogTool {
  name: string;
  title?: string;
  description: string;
  domain?: string;
  rpc?: string;
}

interface CatalogPrompt {
  name: string;
  description?: string;
  arguments?: Array<{ name: string; required?: boolean }>;
}

interface CatalogResource {
  uri: string;
  description?: string;
}

export interface Catalog {
  toolCount?: number;
  tools?: CatalogTool[];
  prompts?: CatalogPrompt[];
  resources?: CatalogResource[];
}

export const DOMAIN_TITLES: Record<string, string> = {
  market: "Market",
  stock: "Stock",
  discovery: "Discovery",
  ownership: "Ownership",
  strategies: "Strategies",
  alerts: "Alerts",
  news: "News",
  reports: "Reports",
  housing: "Housing",
  economy: "Economy",
  politics: "Politicians",
  politicians: "Politicians",
};

const catalogFetchTimeoutMs = 3_000;

export async function fetchCatalog(): Promise<Catalog | null> {
  // AbortController rather than AbortSignal.timeout: the latter is absent in
  // some test environments, where it throws inside this try and every card
  // silently degrades — a fail-soft path hiding a self-inflicted failure.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), catalogFetchTimeoutMs);
  try {
    const res = await serverFetchOutsideNextCache(
      `${SERVER_SHORTS_API_URL.trim().replace(/\/+$/, "")}/mcp/catalog.json`,
      {
        headers: { Accept: "application/json" },
        // A hang is the one failure mode the fail-soft path did not cover.
        // Without this the render blocks until the platform's own function
        // timeout — and a promote resets ISR pages to placeholders, so the
        // first request after every deploy takes exactly this cold path.
        // Three seconds is generous for an in-region call that normally
        // answers in single-digit milliseconds; timing out falls through to
        // the degraded card, which is a far better answer than a stalled one.
        signal: controller.signal,
      },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as Catalog;
    return Array.isArray(body?.tools) ? body : null;
  } catch (error) {
    console.error("[docs/mcp.md] catalog fetch failed:", error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
