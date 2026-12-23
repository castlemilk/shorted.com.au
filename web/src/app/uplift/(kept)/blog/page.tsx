import { metadata as current } from "~/app/blog/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/blog`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/blog/page";

export const metadata = withShareImage(current, { alt: "The Shorted Blog — ASX short selling analysis" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
