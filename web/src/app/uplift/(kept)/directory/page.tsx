import { metadata as current } from "~/app/directory/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/directory`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/directory/page";

export const metadata = withShareImage(current, { alt: "ASX Company Directory" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 3600;
