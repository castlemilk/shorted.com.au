import { generateMetadata as current } from "~/app/screener/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/screener`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/screener/page";

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "ASX Short Selling Screener" });
}
