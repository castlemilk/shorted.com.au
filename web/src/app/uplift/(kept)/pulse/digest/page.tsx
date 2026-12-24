import { metadata as current } from "~/app/pulse/digest/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/pulse/digest`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/pulse/digest/page";

export const metadata = withShareImage(current, { alt: "Weekly ASX Short-Squeeze & Flow Digest" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 1800;
