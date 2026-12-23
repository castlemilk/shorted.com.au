/** The current `/docs/data-licence`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, metadata } from "~/app/docs/data-licence/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
