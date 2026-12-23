/**
 * Looking at the uplift without the flag: `?ui=uplift` on any page that has an uplift
 * version turns it on for that browser. `?ui=classic` does the opposite, to compare the two
 * once the flag is on, and `?ui=reset` hands the choice back to the flag. The choice is a
 * cookie, so it follows the visitor from page to page and, because the edge caches only
 * cookie-free pages, it can never be stored for anyone else.
 *
 * Previewed pages carry `noindex`; a crawler that follows such a link is told to ignore it.
 */
export const UPLIFT_FLAG_KEY = "web-ui-uplift";
export const UPLIFT_PREVIEW_PARAM = "ui";
export const UPLIFT_PREVIEW_COOKIE = "shorted_ui";
export const UPLIFT_PREVIEW_VALUE = "uplift";
export const UPLIFT_CLASSIC_VALUE = "classic";
export const UPLIFT_RESET_VALUE = "reset";
/** A preview lasts a week, then the flag decides again. */
export const UPLIFT_PREVIEW_MAX_AGE = 7 * 24 * 60 * 60;

/** Told to next.config's rewrites, which say why (config/uplift-rewrites.mjs). */
export const UPLIFT_REWRITE_HEADER = "x-shorted-uplift-rewrite";
