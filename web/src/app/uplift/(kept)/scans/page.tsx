import { metadata as current } from "~/app/scans/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/scans`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/scans/page";

export const metadata = withShareImage(current, { alt: "ASX Short Interest Scans" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
