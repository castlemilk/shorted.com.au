/**
 * Where the uplift's pictures and clips are served from. Not `/uplift/`: the middleware
 * hides that prefix. Files here are cached for a year, so a changed picture goes in a new
 * version folder, never over the old one.
 */
export const UPLIFT_ASSETS = "/assets/uplift/v1";
