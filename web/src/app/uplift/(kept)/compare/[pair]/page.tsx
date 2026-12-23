import { generateMetadata as current } from "~/app/compare/[pair]/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/compare/[pair]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/compare/[pair]/page";

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Compare ASX stocks by short interest — Shorted.com.au" });
}

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ pair: string }> {
  return [];
}
