/** The current `/ownership/connections/explore/[[...node]]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, generateMetadata } from "~/app/ownership/connections/explore/[[...node]]/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ node: string[] }> {
  return [];
}
