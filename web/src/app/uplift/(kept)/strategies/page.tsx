import { metadata as current } from "~/app/strategies/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/strategies`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/strategies/page";

export const metadata = withShareImage(current, { alt: "ASX Stock Picker" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
