import type { Metadata } from "next";

/**
 * The metadata of a current page whose share picture comes from the `opengraph-image.tsx`
 * beside it. Next adds that picture to the page in the same folder only, so the uplift
 * version of the page, in another folder, would be shared with no picture.
 *
 * The address is the page's own canonical one. Metadata with a picture already, or with no
 * canonical address (a page that was not found), is returned as it is.
 */
export function withShareImage(
  metadata: Metadata,
  { alt, twitter }: { alt: string; /** The page has a `twitter-image.tsx` as well. */ twitter?: boolean },
): Metadata {
  const canonical = metadata.alternates?.canonical;
  const address =
    typeof canonical === "string" || canonical instanceof URL ? canonical : canonical?.url;
  if (!address || metadata.openGraph?.images) return metadata;
  const page = address.toString().replace(/[?#].*$/, "").replace(/\/$/, "");
  const image = (file: string) => ({ url: `${page}/${file}`, width: 1200, height: 630, alt });
  return {
    ...metadata,
    openGraph: { ...metadata.openGraph, images: [image("opengraph-image")] },
    twitter: { ...metadata.twitter, images: [image(twitter ? "twitter-image" : "opengraph-image")] },
  };
}
