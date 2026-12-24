import { metadata as current } from "~/app/statistics/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/statistics`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/statistics/page";

export const metadata = withShareImage(current, { alt: "ASX Short Selling Statistics — Shorted.com.au" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
