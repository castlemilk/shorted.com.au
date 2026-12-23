import { metadata as current } from "~/app/learn/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/learn`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/learn/page";

export const metadata = withShareImage(current, { alt: "Learn Short Selling on the ASX" });
