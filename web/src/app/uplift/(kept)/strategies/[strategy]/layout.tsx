import { generateStaticParams as current } from "~/app/strategies/[strategy]/layout";

/** A strategy's header and tab bar. */
export { default } from "~/app/strategies/[strategy]/layout";

// Next reads these from this file's own text. Closed, as the current one: an unknown strategy
// is a 404 before anything is sent.
export const dynamicParams = false;
export function generateStaticParams() {
  return current();
}
