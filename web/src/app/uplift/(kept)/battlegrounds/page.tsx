import { metadata as current } from "~/app/battlegrounds/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/battlegrounds`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/battlegrounds/page";

export const metadata = withShareImage(current, { alt: "ASX Short Battlegrounds" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
