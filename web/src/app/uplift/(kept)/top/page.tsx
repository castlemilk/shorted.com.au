import { generateMetadata as current } from "~/app/top/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/top`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/top/page";

export async function generateMetadata() {
  return withShareImage(await current(), { alt: "Most Shorted ASX Stocks — Shorted.com.au" });
}

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
