/**
 * Two home pages share one address. Which one a search engine or a shared link gets must not
 * change what either says about itself, so the uplift page repeats app/page.tsx's metadata
 * and refresh window word for word. It cannot import them: that would put everything the
 * current page draws into its own bundle.
 */
import { readFileSync } from "fs";
import path from "path";
import * as ts from "typescript";

const APP_DIR = path.resolve(__dirname, "../..");

/** The source of an `export const`, without comments or layout. */
function exported(file: string, name: string): string {
  const source = ts.createSourceFile(
    file,
    readFileSync(path.join(APP_DIR, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name: id, initializer } of statement.declarationList.declarations) {
      if (id.getText(source) === name && initializer) {
        return ts
          .createPrinter({ removeComments: true })
          .printNode(ts.EmitHint.Expression, initializer, source);
      }
    }
  }
  throw new Error(`${file} exports no ${name}`);
}

const HOME = ["page.tsx", "uplift/page.tsx"] as const;

describe("the uplift home page", () => {
  it.each(["metadata", "revalidate"])("exports the current page's %s", (name) => {
    const [current, uplift] = HOME.map((file) => exported(file, name));
    expect(uplift).toBe(current);
  });

  it("keeps every link in the current page's own copy", () => {
    const hrefs = (...files: string[]) =>
      files.flatMap((file) =>
        [...readFileSync(path.join(APP_DIR, file), "utf8").matchAll(/href(?:=|: )"(\/[^"]*)"/g)].map(
          ([, href]) => href!,
        ),
      );
    const current = hrefs("page.tsx");
    const uplift = hrefs("uplift/page.tsx", "uplift/_home/product-tiles.tsx");
    expect(current.length).toBeGreaterThan(5);
    expect(current.filter((href) => !uplift.includes(href))).toEqual([]);
  });
});
