/** The current `/strategies/[strategy]/rules`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, generateMetadata } from "~/app/strategies/[strategy]/rules/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
export const maxDuration = 60;
