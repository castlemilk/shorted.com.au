/** The current `/housing/property/[addressKey]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, generateMetadata } from "~/app/housing/property/[addressKey]/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ addressKey: string }> {
  return [];
}
