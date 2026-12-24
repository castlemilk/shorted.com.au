import { createProcessor } from "@mdx-js/mdx";
import {
  parseRankItems,
  parseStatItems,
} from "~/@/components/mdx/article-figure-data";

type PositionedNode = {
  type: string;
  name?: string | null;
  children?: PositionedNode[];
  attributes?: {
    type: string;
    name?: string;
    value?: unknown;
  }[];
  position?: {
    start: { offset?: number };
    end: { offset?: number };
  };
};

const processor = createProcessor();

function stringAttribute(node: PositionedNode, name: string): string | undefined {
  const attribute = node.attributes?.find(
    (item) => item.type === "mdxJsxAttribute" && item.name === name,
  );
  return typeof attribute?.value === "string" ? attribute.value : undefined;
}

function inlineText(value: string | number): string {
  return String(value)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_[\]]/g, "\\$&");
}

/**
 * Convert author MDX to readable Markdown without executing it. AST source
 * positions preserve native tables, lists, code and prose while replacing
 * figure data and removing JSX wrappers. A syntax error retains the source
 * rather than making the public /llm route fail or silently dropping text.
 */
export function mdxToCleanMarkdown(content: string): string {
  let root: PositionedNode;
  try {
    root = processor.parse(content) as unknown as PositionedNode;
  } catch {
    return content.trim();
  }

  function renderRange(start: number, end: number, children: PositionedNode[]): string {
    let cursor = start;
    let output = "";
    for (const child of children) {
      const childStart = child.position?.start.offset;
      const childEnd = child.position?.end.offset;
      if (
        childStart === undefined || childEnd === undefined ||
        childStart < cursor || childEnd > end
      ) continue;
      output += content.slice(cursor, childStart) + renderNode(child);
      cursor = childEnd;
    }
    return output + content.slice(cursor, end);
  }

  function renderChildren(node: PositionedNode): string {
    const children = node.children ?? [];
    const first = children[0]?.position?.start.offset;
    const last = children[children.length - 1]?.position?.end.offset;
    return first === undefined || last === undefined
      ? ""
      : renderRange(first, last, children).trim();
  }

  function renderNode(node: PositionedNode): string {
    if (
      node.type === "mdxjsEsm" || node.type === "mdxFlowExpression" ||
      node.type === "mdxTextExpression"
    ) return "";

    if (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") {
      if (node.name === "script" || node.name === "style" || node.name === "RegisterEmail") {
        return "";
      }
      if (node.name === "img") {
        const alt = stringAttribute(node, "alt");
        return alt ? `[${inlineText(alt)}]` : "";
      }

      const title = stringAttribute(node, "title");
      const heading = title ? `**${inlineText(title)}**\n\n` : "";
      const items = stringAttribute(node, "items");
      if (items !== undefined && (node.name === "GraphStat" || node.name === "GraphRank")) {
        try {
          const rows = node.name === "GraphStat"
            ? parseStatItems(items).map((item) =>
              `- ${inlineText(item.value)} ${inlineText(item.label)}${item.hint ? ` — ${inlineText(item.hint)}` : ""}`,
            )
            : parseRankItems(items).map((item) =>
              `- ${inlineText(item.display ?? item.value)} ${inlineText(item.label)}`,
            );
          return heading + rows.join("\n");
        } catch {
          // An invalid figure must not take the plain-text article offline.
          return heading + renderChildren(node);
        }
      }

      if (items !== undefined && node.name === "GraphSlope") {
        try {
          const fromLabel = stringAttribute(node, "fromLabel") ?? "Before";
          const toLabel = stringAttribute(node, "toLabel") ?? "After";
          const parsed = JSON.parse(items) as Array<{ label: string; from: string | number; to: string | number }>;
          if (Array.isArray(parsed) && parsed.length) {
            const lines = parsed.map((item) =>
              `- ${inlineText(item.label)}: ${inlineText(item.from)} (${inlineText(fromLabel)}) → ${inlineText(item.to)} (${inlineText(toLabel)})`,
            );
            return heading + lines.join("\n");
          }
        } catch {
          return heading + renderChildren(node);
        }
      }

      if (items !== undefined && node.name === "GraphWaterfall") {
        try {
          const parsed = JSON.parse(items) as Array<{ label: string; value: string | number; display?: string }>;
          if (Array.isArray(parsed) && parsed.length) {
            const lines = parsed.map((item) =>
              `- ${inlineText(item.label)}: ${inlineText(item.display ?? item.value)}`,
            );
            return heading + lines.join("\n");
          }
        } catch {
          return heading + renderChildren(node);
        }
      }

      if (node.name === "GraphCompare") {
        const colsAttr = stringAttribute(node, "columns");
        const rowsAttr = stringAttribute(node, "rows");
        if (colsAttr && rowsAttr) {
          try {
            const cols = JSON.parse(colsAttr) as string[];
            const rows = JSON.parse(rowsAttr) as Array<{ label: string; values: Array<string | boolean> }>;
            if (Array.isArray(cols) && Array.isArray(rows) && cols.length && rows.length) {
              const header = `| Feature | ${cols.map(inlineText).join(" | ")} |`;
              const sep = `| --- | ${cols.map(() => "---").join(" | ")} |`;
              const bodyRows = rows.map((row) =>
                `| ${inlineText(row.label)} | ${row.values.map((v) => inlineText(v === true ? "Yes" : v === false ? "No" : v)).join(" | ")} |`,
              );
              return heading + [header, sep, ...bodyRows].join("\n");
            }
          } catch {
            return heading + renderChildren(node);
          }
        }
      }

      if (node.name === "GraphFlow") {
        const rowsAttr = stringAttribute(node, "rows");
        if (rowsAttr) {
          try {
            const rows = JSON.parse(rowsAttr) as Array<{ nodes: Array<{ label: string }> }>;
            if (Array.isArray(rows) && rows.length) {
              const lines = rows.map((row) =>
                `- ${row.nodes.map((n) => inlineText(n.label)).join(" → ")}`,
              );
              return heading + lines.join("\n");
            }
          } catch {
            return heading + renderChildren(node);
          }
        }
      }

      if (node.name === "GraphTimeline") {
        const eventsAttr = stringAttribute(node, "events");
        if (eventsAttr) {
          try {
            const events = JSON.parse(eventsAttr) as Array<{ date: string; label: string }>;
            if (Array.isArray(events) && events.length) {
              const lines = events.map((ev) => `- **${inlineText(ev.date)}:** ${inlineText(ev.label)}`);
              return heading + lines.join("\n");
            }
          } catch {
            return heading + renderChildren(node);
          }
        }
      }

      if (node.name === "GraphKpi" || node.name === "GraphSpark" || node.name === "GraphMeter") {
        const parts: string[] = [];
        const label = stringAttribute(node, "label");
        const value = stringAttribute(node, "value");
        const hint = stringAttribute(node, "hint");
        const caption = stringAttribute(node, "caption");
        const data = stringAttribute(node, "data");
        if (value && label) parts.push(`- ${inlineText(value)} ${inlineText(label)}${hint ? ` — ${inlineText(hint)}` : ""}`);
        else if (value) parts.push(`- ${inlineText(value)}${caption ? ` — ${inlineText(caption)}` : ""}`);
        if (data) parts.push(`- Series: ${inlineText(data)}`);
        if (caption && !(value && !label)) parts.push(inlineText(caption));
        if (parts.length) return heading + parts.join("\n");
      }

      const body = renderChildren(node);
      if (!body) return "";
      return node.type === "mdxJsxFlowElement" ? heading + body : body;
    }

    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    return start === undefined || end === undefined
      ? ""
      : renderRange(start, end, node.children ?? []);
  }

  return renderRange(0, content.length, root.children ?? [])
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
