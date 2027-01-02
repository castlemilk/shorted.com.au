import { existsSync } from "fs";
import path from "path";
import { alertPicture } from "../alert-pictures";

test("each picture is there, and an industry without one says so", () => {
  for (const industry of ["Materials", "Energy", "Software & Services", "Capital Goods", "Banks", "Food, Beverage & Tobacco", "Insurance"]) {
    expect(existsSync(path.resolve("public", alertPicture(industry)!.slice(1)))).toBe(true);
  }
  expect(alertPicture("Utilities")).toBeNull();
  expect(alertPicture(undefined)).toBeNull();
});
