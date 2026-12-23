import { generateMetadata as current } from "~/app/ownership/stocks/[code]/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/ownership/stocks/[code]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/ownership/stocks/[code]/page";

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Substantial holders from ASX notices, on Shorted" });
}

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ code: string }> {
  return [];
}
