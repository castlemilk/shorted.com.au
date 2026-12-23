import { metadata as current } from "~/app/politicians/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/politicians`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/politicians/page";

export const metadata = withShareImage(current, { alt: "Australian Politicians' Share Register" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
