import type { Metadata } from "next";

/** A current page's own title, description and address, read from its metadata, for its LLMMeta. */
export function metaText({ title, description, alternates }: Metadata) {
  const canonical = alternates?.canonical;
  return {
    title: typeof title === "string" ? title : "",
    description: description ?? "",
    url: typeof canonical === "string" ? canonical : "",
  };
}
