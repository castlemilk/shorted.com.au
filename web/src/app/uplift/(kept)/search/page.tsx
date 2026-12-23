/** The current `/search`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, generateMetadata } from "~/app/search/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 3600;
