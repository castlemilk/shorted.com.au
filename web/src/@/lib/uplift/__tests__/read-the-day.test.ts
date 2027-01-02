import { THEMES } from "~/@/lib/themes/registry";
import { readTheDay, type DayRow } from "../read-the-day";

/** Most shorted first. */
const rows = (codes: string): DayRow[] => codes.split(" ").map((code) => ({ code }));
const others = "ZIP FLT 4DX LLC TWE IEL PNV CTT ELD GEM ADH SIQ RIC AAC";

test("names an industry with four of the twenty, the bigger first, two at most", () => {
  const day = readTheDay(rows(`PDN PLS BOE LTR DYL VUL LOT ELV BMN LYC ARU HAS ${others}`))!;
  expect(day.headline).toBe("Short sellers are crowded into uranium and lithium.");
  expect(day.named).toEqual(["PDN", "BOE", "DYL", "LOT", "BMN", "PLS", "LTR", "VUL", "ELV"]);
});

test("a company counts once, so battery metals never repeats lithium", () => {
  const day = readTheDay(rows(`PLS LTR VUL ELV ${others}`), [], [THEMES["battery-metals"]!, THEMES.lithium!])!;
  expect(day.named).toEqual(["PLS", "LTR", "VUL", "ELV"]);
  expect(day.headline).toBe("Short sellers are crowded into lithium.");
});

test("an industry stays until fewer than three are left, so the headline does not flicker", () => {
  const three = rows(`PDN BOE DYL ${others}`);
  const four = ["PDN", "BOE", "DYL", "LOT"];
  expect(readTheDay(three)!.headline).toBe("Short sellers are spread across the market.");
  expect(readTheDay(three, [["ZIP"], four])!.headline).toBe("Short sellers are crowded into uranium.");
  expect(readTheDay(rows(`PDN BOE ${others}`), [four])!.headline).toBe("Short sellers are spread across the market.");
});

test("only the top twenty count", () => {
  const day = readTheDay(rows(`${others} IRE SUL AX1 PDN BOE DYL LOT BMN`))!;
  expect(day).toEqual({ headline: "Short sellers are spread across the market.", named: [] });
});

test("without a ranking there is no day", () => {
  expect(readTheDay([])).toBeNull();
});

test("every theme has a word for a sentence", () => {
  for (const { word } of Object.values(THEMES)) expect(word).toMatch(/^[a-z][a-z ]+$/);
});
