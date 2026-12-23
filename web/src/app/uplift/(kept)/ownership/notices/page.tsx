import { metadata as current } from "~/app/ownership/notices/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/ownership/notices`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/ownership/notices/page";

export const metadata = withShareImage(current, { alt: "ASX substantial holding notices, on Shorted" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
