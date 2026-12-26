import { metadata as current } from "~/app/press/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/press`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/press/page";

export const metadata = withShareImage(current, { alt: "Press & Media Kit — Shorted.com.au" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
