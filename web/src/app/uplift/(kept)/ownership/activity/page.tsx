/** The current `/ownership/activity`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, metadata } from "~/app/ownership/activity/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
