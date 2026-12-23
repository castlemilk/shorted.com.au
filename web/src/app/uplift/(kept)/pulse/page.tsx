import { metadata as current } from "~/app/pulse/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/pulse`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/pulse/page";

export const metadata = withShareImage(current, { alt: "ASX Market Pulse — Unusual Short Flow & Crowded Trades" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 1800;
