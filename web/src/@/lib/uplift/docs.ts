/** The docs' own text, cut into what the uplift draws differently. */

export type DocPart =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string; language: string };

/**
 * A description from the API's spec: paragraphs apart from fenced samples. Proto comments wrap
 * with a newline and a space, so line breaks inside a paragraph are only wrapping.
 */
export function docParts(description: string | undefined): DocPart[] {
  const parts: DocPart[] = [];
  const text = (chunk: string) => {
    for (const paragraph of chunk.split(/\n\s*\n/)) {
      const flat = paragraph.replace(/\s+/g, " ").trim();
      if (flat) parts.push({ kind: "text", text: flat });
    }
  };
  let from = 0;
  const source = description ?? "";
  for (const fence of source.matchAll(/```(\w*)\n([\s\S]*?)```/g)) {
    text(source.slice(from, fence.index));
    parts.push({ kind: "code", text: fence[2]!.trimEnd(), language: fence[1]! });
    from = (fence.index ?? 0) + fence[0].length;
  }
  text(source.slice(from));
  return parts;
}

export interface InlinePart {
  kind: "text" | "code" | "link";
  text: string;
}

/** `code` and addresses inside a paragraph. The full stop after an address is not part of it. */
export function inlineParts(text: string): InlinePart[] {
  return text
    .split(/(`[^`]+`|https?:\/\/[^\s)]*[^\s).,;:])/)
    .filter((piece) => piece !== "")
    .map((piece) =>
      piece.startsWith("`") && piece.endsWith("`") && piece.length > 2
        ? { kind: "code", text: piece.slice(1, -1) }
        : /^https?:\/\//.test(piece)
          ? { kind: "link", text: piece }
          : { kind: "text", text: piece },
    );
}

/** The pages every docs page can go to. */
export const DOC_PAGES = [
  { label: "API reference", href: "/docs/api", body: "Every endpoint, with examples in six languages." },
  { label: "MCP server", href: "/docs/mcp", body: "Connect Shorted to Claude and other assistants." },
  { label: "Embeds", href: "/docs/embeds", body: "A live chart, table or heatmap on your own page." },
  { label: "Data licence", href: "/docs/data-licence", body: "How to get the data in bulk, and what covers it." },
  { label: "LLM context", href: "/docs/llm-context", body: "What a language model needs to know about the site." },
  { label: "Discord", href: "/docs/discord", body: "Short interest charts in your server." },
] as const;

/** The client guides, in the order of the current side menu. */
export const DOC_CLIENTS = [
  { slug: "curl", name: "cURL", description: "Command-line HTTP requests" },
  { slug: "javascript", name: "JavaScript", description: "Browser and Node.js with fetch" },
  { slug: "python", name: "Python", description: "HTTP requests with the requests library" },
  { slug: "typescript", name: "TypeScript", description: "Type-safe fetch with interfaces" },
  { slug: "go", name: "Go", description: "HTTP examples using net/http" },
  { slug: "java", name: "Java", description: "HttpURLConnection for JVM apps" },
] as const;

/** `IndustryIntelligenceService` as `Industry intelligence`; the endpoints outside a service as `Other`. */
export function groupName(title: string): string {
  if (title === "default") return "Other";
  const words = title.replace(/Service$/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
  return words.charAt(0) + words.slice(1).toLowerCase();
}
