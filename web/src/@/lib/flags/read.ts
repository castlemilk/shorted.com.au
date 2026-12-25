import { evaluateFlag, type FlagVisitor } from "./evaluate";
import { FLAGS, type WebFlagKey } from "./registry";
import { flagSnapshot, sayOnce } from "./snapshot";

/**
 * Whether a flag is on for this visitor. Only a key in ./registry.ts is accepted.
 *
 * Reading who is signed in makes a page render on every request. In a page that is cached for
 * everyone (ISR), do not call this: choose in the middleware, as the uplift does
 * (docs/feature-flags.md).
 *
 * `defer` keeps a background refresh alive after the response: pass `event.waitUntil` in the
 * middleware, or Next's `after` elsewhere.
 */
export async function isFlagOn(
  key: WebFlagKey,
  visitor: FlagVisitor,
  defer?: (work: Promise<unknown>) => void,
): Promise<boolean> {
  const { fallback } = FLAGS[key];
  const flags = await flagSnapshot(defer);
  if (!flags) return fallback;
  if (!flags.has(key)) sayOnce(`Flaggr has no flag ${key} in this service and environment`);
  return evaluateFlag(flags.get(key), visitor, fallback).value;
}
