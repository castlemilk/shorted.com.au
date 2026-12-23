import { metadata as current } from "~/app/faq/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/faq`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/faq/page";

export const metadata = withShareImage(current, { alt: "ASX Short Selling FAQ" });
