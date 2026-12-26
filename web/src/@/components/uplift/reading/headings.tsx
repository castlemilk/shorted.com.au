import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

/** A part of a text, for its contents list. */
export interface Heading {
  id: string;
  text: string;
}

/** `What it costs, exactly?` as `what-it-costs-exactly`. */
export function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The words of a node, without its markup. */
export function plainText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map((child: ReactNode) => plainText(child)).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return plainText(node.props.children);
  return "";
}

/** The heading's id, numbered where the page has it already. */
function uniqueId(text: string, taken: readonly Heading[]): string {
  const id = headingId(text);
  let unique = id;
  for (let n = 2; taken.some((heading) => heading.id === unique); n++) unique = `${id}-${n}`;
  return unique;
}

type Host = ReactElement<{ id?: string; className?: string; children?: ReactNode }>;

/**
 * The site's own text, written as JSX: each `<h2>` gets an address and goes in the contents,
 * and each table without a frame gets one, so a wide one scrolls and not the page. The words
 * and everything else are left as they are.
 */
export function withContents(text: ReactNode): { body: ReactNode; contents: Heading[] } {
  const contents: Heading[] = [];
  const walk = (node: ReactNode, framed: boolean): ReactNode =>
    Children.map(node, (child) => {
      if (!isValidElement(child)) return child;
      const element = child as Host;
      if (element.type !== Fragment && typeof element.type !== "string") return child;
      if (element.type === "h2") {
        const words = plainText(element.props.children).replace(/\s+/g, " ").trim();
        const id = element.props.id ?? uniqueId(words, contents);
        contents.push({ id, text: words });
        return cloneElement(element, { id });
      }
      if (element.type === "table" && !framed) {
        return (
          // A frame that scrolls needs focus, so the keyboard can move it.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          <div className="sh-table-wrap" role="region" aria-label="Table" tabIndex={0}>
            {element}
          </div>
        );
      }
      const scrolls = element.props.className?.includes("overflow-x-auto") ?? false;
      const children = element.props.children;
      return children == null ? element : cloneElement(element, {}, walk(children, scrolls));
    });
  return { body: walk(text, false), contents };
}

/** The `##` headings of a Markdown or MDX text, with the ids `headingId` gives them. */
export function markdownContents(source: string): Heading[] {
  const contents: Heading[] = [];
  let fence = false;
  for (const line of source.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : /^#{1,2}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!heading?.[1]) continue;
    const text = heading[1]
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/[*_`\\]/g, "")
      .trim();
    const id = headingId(text);
    // A repeated heading keeps its first place: two of one id cannot both be linked to.
    if (id && !contents.some((other) => other.id === id)) contents.push({ id, text });
  }
  return contents;
}
