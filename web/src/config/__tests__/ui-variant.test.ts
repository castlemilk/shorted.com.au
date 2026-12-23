import { readFileSync } from "fs";
import { join } from "path";
import { runInNewContext } from "vm";

import * as ts from "~/@/lib/ui-variant";

// ui-variant.mjs is plain JavaScript with no imports. Here it is evaluated
// from its own source (as discord-activity-url.test.ts does): the export
// keywords come off and the bindings are returned. src/@/lib/ui-variant.ts
// re-exports it for TypeScript callers through Jest's .mjs transform, so this
// test proves the re-export (and the transform) hand callers the same values
// as the file the edge middleware and the head script run.
const source = readFileSync(join(__dirname, "..", "ui-variant.mjs"), "utf8");
const names = [...source.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]!);
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const mjs = new Function(`${source.replace(/^export /gm, "")}\nreturn { ${names.join(", ")} };`)() as Record<
  string,
  unknown
>;

const PATHS = [
  "/",
  "",
  "/about",
  "/home",
  "/design-system",
  "/design-system/",
  "/design-system/controls",
  "/design-system-old",
  "/uplift",
  "/uplift/",
  "/uplift/home",
  "/uplifted",
  "/shorts/BHP",
  "/constructor",
  "/__proto__",
];

describe("ui-variant.mjs and @/lib/ui-variant agree", () => {
  it("exports the same constants", () => {
    for (const name of [
      "UI_FLAG_KEY",
      "UI_ATTRIBUTE",
      "UI_UPLIFT",
      "UI_COOKIE",
      "UI_PREVIEW_COOKIE",
      "UI_PREVIEW_PARAM",
      "UPLIFT_PREFIX",
    ] as const) {
      expect(mjs[name]).toBe(ts[name]);
    }
  });

  it.each(PATHS)("maps %p the same way", (path) => {
    expect((mjs.upliftPathFor as typeof ts.upliftPathFor)(path)).toBe(ts.upliftPathFor(path));
    expect((mjs.isUpliftTwinPath as typeof ts.isUpliftTwinPath)(path)).toBe(ts.isUpliftTwinPath(path));
  });

  it("names the twins the middleware serves", () => {
    expect(ts.upliftPathFor("/")).toBe("/uplift/home");
    expect(ts.upliftPathFor("/design-system/controls")).toBe("/uplift/design-system/controls");
    expect(ts.upliftPathFor("/about")).toBeNull();
    expect(ts.upliftPathFor("/constructor")).toBeNull();
    expect(ts.isUpliftTwinPath("/uplift/home")).toBe(true);
    expect(ts.isUpliftTwinPath("/uplifted")).toBe(false);
  });
});

describe("uiVariantHeadScript", () => {
  function run(cookie: string) {
    const attributes: Record<string, string> = {};
    const document = {
      cookie,
      documentElement: { setAttribute: (name: string, value: string) => (attributes[name] = value) },
    };
    runInNewContext((mjs.uiVariantHeadScript as () => string)(), { document });
    return attributes;
  }

  it("sets data-ui=uplift from the cookie", () => {
    expect(run("shorted-ui=uplift")).toEqual({ "data-ui": "uplift" });
    expect(run("a=1; shorted-ui=uplift; b=2")).toEqual({ "data-ui": "uplift" });
  });

  it("leaves the page classic otherwise", () => {
    expect(run("")).toEqual({});
    expect(run("shorted-ui=classic")).toEqual({});
    expect(run("shorted-ui-preview=uplift")).toEqual({});
    expect(run("not-shorted-ui=uplift")).toEqual({});
    expect(run("shorted-ui=upliftx")).toEqual({});
  });

  it("never throws", () => {
    expect(() => runInNewContext((mjs.uiVariantHeadScript as () => string)(), { document: null })).not.toThrow();
  });
});
