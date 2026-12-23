import { metadata as current } from "~/app/shorts/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/shorts`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/shorts/page";

export const metadata = withShareImage(current, { alt: "ASX Short Positions — Shorted.com.au" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
