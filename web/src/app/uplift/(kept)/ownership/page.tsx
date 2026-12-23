import { metadata as current } from "~/app/ownership/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/ownership`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/ownership/page";

export const metadata = withShareImage(current, { alt: "Who owns the ASX, on Shorted" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
