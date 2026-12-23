import { generateMetadata as current } from "~/app/insider-trading/[stockCode]/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/insider-trading/[stockCode]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/insider-trading/[stockCode]/page";

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "ASX Director Trades — Shorted.com.au" });
}

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}
