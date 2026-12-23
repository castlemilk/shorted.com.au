import { metadata as current } from "~/app/themes/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/themes`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/themes/page";

export const metadata = withShareImage(current, { alt: "ASX Stock Themes" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
