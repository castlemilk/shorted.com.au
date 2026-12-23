import { metadata as current } from "~/app/politicians/changes/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/politicians/changes`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/politicians/changes/page";

export const metadata = withShareImage(current, { alt: "Register of Interests — recent additions and removals" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
