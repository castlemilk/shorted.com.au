import { metadata as current } from "~/app/price-drops/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/price-drops`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/price-drops/page";

export const metadata = withShareImage(current, { alt: "Historical Australian house price drops" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
export const maxDuration = 60;
