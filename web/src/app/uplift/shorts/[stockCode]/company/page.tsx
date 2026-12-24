/** The current tab's content and metadata, under the uplift's stock layout. */
export { default, generateMetadata } from "~/app/shorts/[stockCode]/company/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}
