import { metadata as current } from "~/app/housing/capitals/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/housing/capitals`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/housing/capitals/page";

export const metadata = withShareImage(current, { alt: "Australian capital city median house prices — Shorted.com.au" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
