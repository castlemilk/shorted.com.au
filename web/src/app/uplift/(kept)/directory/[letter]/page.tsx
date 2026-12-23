/** The current `/directory/[letter]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, generateMetadata } from "~/app/directory/[letter]/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ letter: string }> {
  return [];
}
