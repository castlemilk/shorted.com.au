import { metadata as current } from "~/app/pulse/divergence/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/pulse/divergence`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/pulse/divergence/page";

export const metadata = withShareImage(current, { alt: "ASX Short vs Insider & Substantial-Holder Divergence" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 3600;
