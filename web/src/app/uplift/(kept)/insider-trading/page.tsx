import { metadata as current } from "~/app/insider-trading/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/insider-trading`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/insider-trading/page";

export const metadata = withShareImage(current, { alt: "ASX Director Trades" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
