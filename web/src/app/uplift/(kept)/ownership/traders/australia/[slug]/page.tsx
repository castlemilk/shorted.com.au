import { generateMetadata as current } from "~/app/ownership/traders/australia/[slug]/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/ownership/traders/australia/[slug]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/ownership/traders/australia/[slug]/page";

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Named Australian investor and source record on Shorted" });
}

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}
