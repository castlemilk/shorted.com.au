/**
 * Whether ASX's daily (T+1) gross short sales reach us. They need a data licence that we do not
 * have yet, and /short-flow is a waitlist until then. While this is false nothing offers an alert
 * on them, because it could never fire. The alerts, columns and pages behind it are built.
 */
export const GROSS_SHORT_FEED_LIVE = false as boolean;
