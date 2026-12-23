import { generateMetadata as current } from "~/app/housing/rankings/[slug]/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/housing/rankings/[slug]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/housing/rankings/[slug]/page";

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Australian Suburb House Price Ranking — Shorted.com.au" });
}

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
export const maxDuration = 60;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}
