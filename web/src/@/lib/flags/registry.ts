/**
 * Every Flaggr flag this repository reads, in one place. Nothing reads a flag that is not
 * here: `isFlagOn` takes only these keys, and scripts/tests/flags.test.mjs checks the rest.
 *
 * This file describes the flags. Whether one is on, and for whom, is set in Flaggr alone.
 * How to add, target and retire one: docs/feature-flags.md. `node scripts/flags.mjs` lists them.
 *
 * No imports, and only types that can be erased: Node reads this file as it is.
 */

/** Where a flag is read. */
export type FlagSurface =
  /** The Next.js site, through `isFlagOn`. */
  | "web"
  /** The Cloudflare Workers in services/edge-worker. */
  | "edge"
  /** The Go chat service. */
  | "chat"
  /** The newsroom job in scripts/take-writer. */
  | "newsroom";

interface FlagBase {
  surfaces: readonly FlagSurface[];
  /** One sentence: what changes for a visitor when it is on. */
  purpose: string;
  /** The day it came into the code. */
  added: `${number}-${number}-${number}`;
  /**
   * What it answers when Flaggr cannot be reached: the safe side. In words where the place
   * that reads it decides.
   */
  fallback: boolean | string;
  /** A component in the browser may ask for it (`useFlag`), so anyone can see its key. */
  inBrowser?: true;
}

/** Puts a change in front of people bit by bit, then goes. */
interface ReleaseFlag extends FlagBase {
  kind: "release";
  /** When to ask whether it can go. A date gone by is listed, and fails nothing. */
  reviewBy: `${number}-${number}-${number}`;
  /** What to delete once the change is on for everyone. */
  retire: string;
}

/** A switch we mean to keep: a way out of a dependency, or a setting changed without a release. */
interface OperationalFlag extends FlagBase {
  kind: "operational";
}

export type FlagDefinition = ReleaseFlag | OperationalFlag;

export const FLAGS = {
  "web-ui-uplift": {
    kind: "release",
    surfaces: ["web"],
    purpose: "Serves the redesigned pages in app/uplift at the same addresses.",
    added: "2026-12-24",
    fallback: false,
    reviewBy: "2027-03-31",
    retire: 'docs/web-ui-uplift.md, "Removing the old look".',
  },
  "shorted-web-deephost-primary": {
    kind: "release",
    surfaces: ["edge"],
    purpose: "Fetches the site's pages, files and pictures from DeepHost instead of Vercel.",
    added: "2026-12-23",
    fallback: false,
    reviewBy: "2027-03-31",
    retire:
      "The DeepHost choice in web-origin-router.js, public-documents.js and image-cache.js, and web_deephost_flaggr_key in Terraform.",
  },
  "shorts-api-vke-primary": {
    kind: "operational",
    surfaces: ["edge"],
    purpose: "Sends API reads to the Kubernetes copy first, with Cloud Run behind it.",
    added: "2026-12-17",
    fallback: "SHORTS_VKE_PRIMARY_ENABLED on the Worker",
  },
  "politician-interests": {
    kind: "operational",
    surfaces: ["edge", "web"],
    purpose: "Shows what politicians declare in the registers of interests, on the site and in the API.",
    added: "2026-12-25",
    fallback: false,
    inBrowser: true,
  },
  "stock-verdict": {
    kind: "operational",
    surfaces: ["edge"],
    purpose: "Answers the stock verdict, the bear or bull card under a stock's short interest.",
    added: "2026-12-25",
    fallback: false,
  },
  "mcp-cards": {
    kind: "release",
    surfaces: ["edge"],
    purpose: "Draws shorted's answers in Claude, and other apps that show MCP cards, as cards in the new design.",
    added: "2026-12-26",
    fallback: false,
    reviewBy: "2027-03-31",
    retire:
      "cards_switch.go and ui/overview_before.html in services/shorts/internal/mcp, MCPCards in switches.go, and its line in SWITCH_FLAGS.",
  },
  "chat-model": {
    kind: "operational",
    surfaces: ["chat"],
    purpose: "Picks the model a member's chat runs on, from the routes the service was built with.",
    added: "2026-10-25",
    fallback: "The service's default model",
  },
  "newsroom-daily-enabled": {
    kind: "operational",
    surfaces: ["newsroom"],
    purpose: "Runs the daily newsroom job.",
    added: "2026-12-17",
    fallback: false,
  },
  "newsroom-daily-auto-publish": {
    kind: "operational",
    surfaces: ["newsroom"],
    purpose: "Publishes the daily stories without a person reading them first.",
    added: "2026-12-17",
    fallback: "The job's --auto-publish option",
  },
  "newsroom-daily-with-images": {
    kind: "operational",
    surfaces: ["newsroom"],
    purpose: "Makes a picture for each daily story.",
    added: "2026-12-17",
    fallback: "The job's --with-images option",
  },
} as const satisfies Record<string, FlagDefinition>;

export type FlagKey = keyof typeof FLAGS;

/** The flags a component in the browser may ask for. */
export type BrowserFlagKey = {
  [Key in FlagKey]: (typeof FLAGS)[Key] extends { inBrowser: true } ? Key : never;
}[FlagKey];

/** The flags the site itself reads. */
export type WebFlagKey = {
  [Key in FlagKey]: "web" extends (typeof FLAGS)[Key]["surfaces"][number] ? Key : never;
}[FlagKey];
