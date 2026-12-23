import { metadata as current } from "~/app/calculators/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/calculators`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/calculators/page";

export const metadata = withShareImage(current, { alt: "ASX Short Squeeze, Reverse-DCF & Portfolio Stress Calculators" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
