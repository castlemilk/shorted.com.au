/** The current tab's content and metadata, under the uplift's stock layout. */
export { default, generateMetadata } from "~/app/shorts/[stockCode]/short-interest/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}
