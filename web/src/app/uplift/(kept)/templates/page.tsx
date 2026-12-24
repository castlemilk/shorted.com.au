import { metadata as current } from "~/app/templates/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/templates`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/templates/page";

export const metadata = withShareImage(current, { alt: "ASX Short Interest Dashboard Templates" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
