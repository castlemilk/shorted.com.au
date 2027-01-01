import { existsSync } from "node:fs";
import { join } from "node:path";
import { THEMES } from "~/@/lib/themes/registry";
import { companyPicture, hasClip, HOME_ART, themePicture } from "../home-pictures";
import { readTheDay, type DayRow } from "../read-the-day";

/** Most shorted first. `week` is each one's change since five reports back. */
const rows = (codes: string, week: Record<string, number> = {}): DayRow[] =>
  codes.split(" ").map((code, i) => {
    const pct = 20 - i / 2;
    const was = pct - (week[code] ?? 0);
    // As the API sends it: a day left out here and there.
    return { code, name: code, pct, series: { start: "2026-12-01", days: [0, 3, 8, 10, 13, 15, 17], values: [was - 3, was - 3, was - 3, was, was + 9, was + 9, pct] } };
  });
const others = "ZIP FLT 4DX LLC TWE IEL PNV CTT ELD GEM ADH SIQ RIC AAC";
const words = (day: ReturnType<typeof readTheDay>) =>
  day!.slots.map((slot) => (slot.kind === "industry" ? slot.industry.word : `${slot.move.row.code} ${slot.move.points}`));

test("names an industry with four of the twenty, the bigger first, two at most", () => {
  const day = readTheDay(rows(`PDN PLS BOE LTR DYL VUL LOT ELV BMN LYC ARU HAS ${others}`))!;
  expect(day.headline).toBe("Short sellers are crowded into uranium and lithium.");
  expect(day.slots).toMatchObject([
    { kind: "industry", industry: { slug: "uranium", picture: "desert", codes: ["PDN", "BOE", "DYL", "LOT", "BMN"] } },
    { kind: "industry", industry: { slug: "lithium", picture: "pit", codes: ["PLS", "LTR", "VUL", "ELV"] } },
  ]);
});

test("a company counts once, so battery metals never repeats lithium", () => {
  const day = readTheDay(rows(`PLS LTR VUL ELV ${others}`), [], [THEMES["battery-metals"]!, THEMES.lithium!])!;
  expect(day.slots.filter(({ kind }) => kind === "industry")).toHaveLength(1);
});

test("an industry stays until fewer than three are left, so the headline does not flicker", () => {
  const three = rows(`PDN BOE DYL ${others}`);
  const four = ["PDN", "BOE", "DYL", "LOT"];
  expect(readTheDay(three)!.headline).toBe("Short sellers are spread across the market.");
  expect(readTheDay(three, [["ZIP"], four])!.headline).toBe("Short sellers are crowded into uranium.");
  expect(readTheDay(rows(`PDN BOE ${others}`), [four])!.headline).toBe("Short sellers are spread across the market.");
});

test("only the top twenty count", () => {
  expect(words(readTheDay(rows(`${others} IRE SUL AX1 PDN BOE DYL LOT BMN`)))).not.toContain("uranium");
});

test("a tile without an industry has the week's biggest rise, then its biggest fall", () => {
  const moves = { ZIP: 0.4, FLT: 1.34, LLC: -0.9 };
  expect(words(readTheDay(rows(others, moves)))).toEqual(["FLT 1.34", "LLC -0.9"]);
  expect(words(readTheDay(rows(`PDN BOE DYL LOT ${others}`, moves)))).toEqual(["uranium", "FLT 1.34"]);
  // Nothing rose: the other takes the row.
  expect(words(readTheDay(rows(others, { LLC: -0.9 })))).toEqual(["LLC -0.9"]);
  expect(words(readTheDay(rows(others)))).toEqual([]);
  // A history that stops before the week has no weekly change.
  const gap = rows(others, moves).map((row) => ({ ...row, series: { start: "2026-11-01", days: [0, 40], values: [1, 2] } }));
  expect(words(readTheDay(gap))).toEqual([]);
});

test("without its history a ranking still names its industries, and without a ranking there is no day", () => {
  const bare = rows(`PDN BOE DYL LOT ${others}`).map((row) => ({ ...row, series: { start: "", days: [], values: [] } }));
  expect(words(readTheDay(bare))).toEqual(["uranium"]);
  expect(readTheDay([])).toBeNull();
});

test("every theme has a word for a sentence, and every picture its files", () => {
  const at = (file: string) => join(process.cwd(), "public", HOME_ART, file);
  for (const { slug, word } of Object.values(THEMES)) {
    expect(word).toMatch(/^[a-z][a-z ]+$/);
    const picture = themePicture(slug);
    if (!picture) {
      expect(["banks", "biotech"]).toContain(slug);
      continue;
    }
    const files = [`${picture}.webp`, `${picture}-900.webp`, ...(hasClip(picture) ? [`${picture}.mp4`, `${picture}-800.mp4`] : [])];
    for (const file of files) expect([file, existsSync(at(file))]).toEqual([file, true]);
  }
});

test("a company's line opens onto its theme's picture, its industry's, or none", () => {
  expect(companyPicture("LYC", "Materials")).toBe("ponds");
  expect(companyPicture("ZZZ", "Materials")).toBe("ponds");
  expect(companyPicture("ZZZ", "Energy")).toBe("cave");
  expect(companyPicture("ZZZ", "Banks")).toBeNull();
  expect(companyPicture("ZZZ", undefined)).toBeNull();
});
