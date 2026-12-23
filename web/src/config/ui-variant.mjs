// The UI uplift gate. One Flaggr flag (UI_FLAG_KEY) switches the whole uplift
// on or off for a visitor; off is exactly the site as it was before the uplift.
//
// No imports, on purpose (the same arrangement as discord-activity.mjs): the
// root layout and plain node code import this file. TypeScript callers (the
// middleware, components, hooks) import src/@/lib/ui-variant.ts, which
// re-exports these constants and route rules (the one copy; jest transforms
// .mjs through the package.json transform entry) and adds readUiVariant.
//
// Operator notes (creating the flag, previews, the kill switch, the Cloudflare
// cookie rule): docs/feature/ui-uplift/README.md.
//
// How a visitor gets the uplift:
// 1. The middleware decides on a document request that reaches the origin: an
//    explicit ?ui= choice (kept in UI_PREVIEW_COOKIE), else the Flaggr flag.
//    It sets UI_COOKIE=uplift when the answer is uplift and the request does
//    not already carry it, and deletes it only when a classic request carries
//    it, so a classic visitor stays cookie-free and Cloudflare's cached
//    documents keep serving them.
// 2. uiVariantHeadScript, the first script in <head>, copies UI_COOKIE onto
//    <html data-ui="uplift"> before the first paint. Every uplift style is
//    scoped under that attribute, so the shared ISR HTML renders either way.
// 3. Pages that differ in structure, not just style, have an uplift twin under
//    UPLIFT_PREFIX; the middleware rewrites to it (upliftPathFor) and answers
//    404 to anyone asking for the twin directly.

export const UI_FLAG_KEY = "web-ui-uplift";
export const UI_ATTRIBUTE = "data-ui";
export const UI_UPLIFT = "uplift";
/** "uplift" or absent. Set by the middleware, read by the head script. */
export const UI_COOKIE = "shorted-ui";
/** "uplift" or "classic": a visitor's explicit choice, from ?ui=. */
export const UI_PREVIEW_COOKIE = "shorted-ui-preview";
/** ?ui=uplift, ?ui=classic, or ?ui=reset to clear the choice. */
export const UI_PREVIEW_PARAM = "ui";
export const UPLIFT_PREFIX = "/uplift";

/**
 * Public paths whose uplift version is a different page.
 * @type {Readonly<Record<string, string>>}
 */
export const UPLIFT_EXACT = { "/": "/uplift/home" };
/** Public path prefixes mirrored one for one under UPLIFT_PREFIX. */
export const UPLIFT_MIRRORED_PREFIXES = ["/design-system"];

/**
 * The uplift twin that serves `pathname` when the uplift is on, or null when
 * the shared page serves both looks.
 * @param {string} pathname
 * @returns {string | null}
 */
export function upliftPathFor(pathname) {
  if (Object.prototype.hasOwnProperty.call(UPLIFT_EXACT, pathname)) return UPLIFT_EXACT[pathname] ?? null;
  for (const prefix of UPLIFT_MIRRORED_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(prefix + "/")) return UPLIFT_PREFIX + pathname;
  }
  return null;
}

/**
 * True for a request that names an uplift twin directly.
 * @param {string} pathname
 * @returns {boolean}
 */
export function isUpliftTwinPath(pathname) {
  return pathname === UPLIFT_PREFIX || pathname.startsWith(UPLIFT_PREFIX + "/");
}

/**
 * The inline script the root layout renders first in <head>. It must stay a
 * static string with no dependencies: it runs before React, on every page,
 * including documents Cloudflare serves from its cache.
 * @returns {string}
 */
export function uiVariantHeadScript() {
  return (
    "(function(){try{if(/(?:^|;\\s*)" +
    UI_COOKIE +
    "=" +
    UI_UPLIFT +
    "(?:;|$)/.test(document.cookie)){document.documentElement.setAttribute(" +
    JSON.stringify(UI_ATTRIBUTE) +
    "," +
    JSON.stringify(UI_UPLIFT) +
    ")}}catch(e){}})();"
  );
}
