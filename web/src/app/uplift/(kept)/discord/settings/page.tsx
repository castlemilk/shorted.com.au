/** The current `/discord/settings`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, metadata } from "~/app/discord/settings/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const dynamic = "force-dynamic";
