import { metadata as current } from "~/app/data/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/data`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/data/page";

export const metadata = withShareImage(current, { alt: "ASX Short Selling Data" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
