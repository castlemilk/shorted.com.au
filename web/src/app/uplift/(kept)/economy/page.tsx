import { metadata as current } from "~/app/economy/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/economy`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/economy/page";

export const metadata = withShareImage(current, { alt: "Australian Economy Dashboard" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
