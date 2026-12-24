import type { WebFlagKey } from "~/@/lib/flags/registry";

/** The Flaggr boolean that decides, alone, whether a visitor gets the uplift. */
export const UPLIFT_FLAG_KEY = "web-ui-uplift" satisfies WebFlagKey;

/** Told to next.config's rewrites, which say why (config/uplift-rewrites.mjs). */
export const UPLIFT_REWRITE_HEADER = "x-shorted-uplift-rewrite";
