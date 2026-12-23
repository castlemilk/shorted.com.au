import { metadata as current } from "~/app/about/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/about`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/about/page";

export const metadata = withShareImage(current, { alt: "About Shorted.com.au" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
