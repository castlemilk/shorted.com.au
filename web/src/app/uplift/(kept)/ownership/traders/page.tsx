import { metadata as current } from "~/app/ownership/traders/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/ownership/traders`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/ownership/traders/page";

export const metadata = withShareImage(current, { alt: "Trader profiles and Australian investor tracker" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
