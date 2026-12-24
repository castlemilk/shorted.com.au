/** The current `/strategies/[strategy]/backtest`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, generateMetadata } from "~/app/strategies/[strategy]/backtest/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
export const maxDuration = 60;
