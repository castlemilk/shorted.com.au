import { metadata as current } from "~/app/politicians/donations/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/politicians/donations`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/politicians/donations/page";

export const metadata = withShareImage(current, { alt: "Party funding and donations — AEC Transparency Register" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
