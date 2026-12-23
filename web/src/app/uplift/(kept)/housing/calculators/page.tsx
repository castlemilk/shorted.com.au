import { metadata as current } from "~/app/housing/calculators/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/housing/calculators`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/housing/calculators/page";

export const metadata = withShareImage(current, { alt: "Home loan and deposit calculators — Shorted.com.au" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
