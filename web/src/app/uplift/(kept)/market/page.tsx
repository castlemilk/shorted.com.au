import { metadata as current } from "~/app/market/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/market`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/market/page";

export const metadata = withShareImage(current, { alt: "ASX Market Snapshot" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
