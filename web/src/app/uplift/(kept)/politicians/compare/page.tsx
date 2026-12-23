import { metadata as current } from "~/app/politicians/compare/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/politicians/compare`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/politicians/compare/page";

export const metadata = withShareImage(current, { alt: "Compare declared interests — Parliament's Portfolio" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
