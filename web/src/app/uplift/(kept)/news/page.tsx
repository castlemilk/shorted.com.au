import { metadata as current } from "~/app/news/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/news`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/news/page";

export const metadata = withShareImage(current, { alt: "ASX News & Short Selling Sentiment | Shorted.com.au" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
