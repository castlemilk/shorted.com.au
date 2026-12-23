import { metadata as current } from "~/app/industry-intelligence/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/industry-intelligence`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/industry-intelligence/page";

export const metadata = withShareImage(current, { alt: "ASX Industry Intelligence — which sectors are being shorted" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
export const maxDuration = 60;
