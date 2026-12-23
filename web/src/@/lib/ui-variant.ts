// The UI uplift gate, for TypeScript callers (components, hooks, the
// middleware). The constants and route rules live ONCE, in
// src/config/ui-variant.mjs (the root layout uses it for its head script and
// plain node code can import it); this module re-exports them and adds what
// only TypeScript callers need. Jest transforms .mjs files (the package.json
// transform entry), so a component that reaches the .mjs through here still
// renders under test.
//
// One import, of a file with no imports of its own: the edge middleware
// imports this module.

import { UI_ATTRIBUTE, UI_UPLIFT } from "~/config/ui-variant.mjs";

export {
  UI_FLAG_KEY,
  UI_ATTRIBUTE,
  UI_UPLIFT,
  UI_COOKIE,
  UI_PREVIEW_COOKIE,
  UI_PREVIEW_PARAM,
  UPLIFT_PREFIX,
  UPLIFT_EXACT,
  UPLIFT_MIRRORED_PREFIXES,
  upliftPathFor,
  isUpliftTwinPath,
} from "~/config/ui-variant.mjs";

/** Which look the page is drawn in: today's site, or the uplift. */
export type UiVariant = "classic" | "uplift";

/**
 * The look of the current page, read from `<html data-ui>` (set before the
 * first paint by the head script). Always "classic" on the server, which
 * cannot know: shared ISR HTML must look right either way, so anything the
 * server renders switches with CSS, never with this value.
 */
export function readUiVariant(): UiVariant {
  if (typeof document === "undefined") return "classic";
  return document.documentElement.getAttribute(UI_ATTRIBUTE) === UI_UPLIFT ? "uplift" : "classic";
}
