import { metadata as current } from "~/app/methodology/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/methodology`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/methodology/page";

export const metadata = withShareImage(current, { alt: "Shorted.com.au Methodology" });
