import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { articlesData } from "~/app/learn/[slug]/articles-data";
import { DisclaimerBody } from "~/app/disclaimer/body";
import { MethodologyBody } from "~/app/methodology/body";
import { PrivacyBody } from "~/app/privacy/body";
import { TermsBody } from "~/app/terms/body";
import { headingId, markdownContents, withContents } from "~/@/components/uplift/reading/headings";
import { stripLeadingHeading } from "~/@/lib/blog/body";

const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const links = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => href);

const TEXTS = [
  ["terms", TermsBody()],
  ["privacy", PrivacyBody()],
  ["disclaimer", DisclaimerBody()],
  ["methodology", MethodologyBody()],
  ...Object.entries(articlesData).map(([slug, { content }]) => [`learn/${slug}`, content] as const),
] as const;

describe("withContents", () => {
  it.each(TEXTS)("leaves every word and link of %s as it was", (_, text) => {
    const { body, contents } = withContents(text);
    const before = renderToStaticMarkup(<>{text}</>);
    const after = renderToStaticMarkup(<>{body}</>);
    expect(words(after)).toBe(words(before));
    expect(links(after)).toEqual(links(before));
    expect(contents.length).toBe((before.match(/<h2/g) ?? []).length);
    for (const { id } of contents) expect(after.split(` id="${id}"`)).toHaveLength(2);
  });

  it("keeps an id that a heading has", () => {
    const { contents } = withContents(DisclaimerBody());
    expect(contents.map(({ id }) => id)).toContain("report-corrections");
  });

  it("numbers a heading that repeats, and frames a table once", () => {
    const { body, contents } = withContents(
      <>
        <h2>Costs</h2>
        <table />
        <h2>Costs</h2>
        <div className="overflow-x-auto">
          <table />
        </div>
      </>,
    );
    expect(contents.map(({ id }) => id)).toEqual(["costs", "costs-2"]);
    expect(renderToStaticMarkup(<>{body}</>).match(/role="region"/g)).toHaveLength(1);
  });
});

describe("markdownContents", () => {
  it("reads the headings as the page will show them", () => {
    expect(
      markdownContents("## What *it* costs\ntext\n```\n## not this\n```\n## See [the list](/top)\n### nor this"),
    ).toEqual([
      { id: "what-it-costs", text: "What it costs" },
      { id: "see-the-list", text: "See the list" },
    ]);
  });

  it("gives every post headings with an address", () => {
    const folder = path.join(process.cwd(), "_blogs");
    for (const file of fs.readdirSync(folder).filter((name) => name.endsWith(".mdx"))) {
      const text = fs.readFileSync(path.join(folder, file), "utf8").replace(/^---[\s\S]*?---/, "");
      const contents = markdownContents(stripLeadingHeading(text));
      expect(contents.every(({ id, text: name }) => id === headingId(name) && name)).toBe(true);
    }
  });
});
