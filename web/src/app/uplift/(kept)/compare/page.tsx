import { metadata as current } from "~/app/compare/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/compare`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/compare/page";

export const metadata = withShareImage(current, { alt: "Compare ASX Stocks" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
