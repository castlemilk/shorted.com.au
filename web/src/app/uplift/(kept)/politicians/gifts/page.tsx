import { metadata as current } from "~/app/politicians/gifts/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/politicians/gifts`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/politicians/gifts/page";

export const metadata = withShareImage(current, { alt: "Parliamentary Gifts and Sponsored Travel Registry — Register of Interests" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
