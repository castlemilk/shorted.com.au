import { metadata as current } from "~/app/politicians/short-interest/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/politicians/short-interest`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/politicians/short-interest/page";

export const metadata = withShareImage(current, { alt: "Declared interests in shorted ASX companies" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
