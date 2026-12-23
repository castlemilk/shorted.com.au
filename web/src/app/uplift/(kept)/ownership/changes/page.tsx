/** The current `/ownership/changes`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, metadata } from "~/app/ownership/changes/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
