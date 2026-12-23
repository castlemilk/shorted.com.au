import { metadata as current } from "~/app/housing/rankings/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/housing/rankings`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/housing/rankings/page";

export const metadata = withShareImage(current, { alt: "Australian Suburb House Price Rankings" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
