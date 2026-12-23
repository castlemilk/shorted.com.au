import { metadata as current } from "~/app/seasonality/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/seasonality`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/seasonality/page";

export const metadata = withShareImage(current, { alt: "ASX Seasonality" });
