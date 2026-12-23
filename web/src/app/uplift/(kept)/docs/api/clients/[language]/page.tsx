/** The current `/docs/api/clients/[language]`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default, generateMetadata } from "~/app/docs/api/clients/[language]/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ language: string }> {
  return [];
}
