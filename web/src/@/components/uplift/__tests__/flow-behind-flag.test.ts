/** @jest-environment node */
import { execFileSync } from "node:child_process";
import path from "node:path";

/**
 * The flow charts belong to the uplift. Its pages are served only with `web-ui-uplift` on
 * (middleware-uplift.test.ts), and their data routes answer nobody else (each route's own test).
 * This holds the third part: no page, style or action of the current site reaches for any of it.
 */
it("is used by nothing on the current site", () => {
  const users = execFileSync(
    "grep",
    [
      "-rlE",
      "--include=*.ts",
      "--include=*.tsx",
      "--include=*.css",
      "--exclude-dir=__tests__",
      "--exclude-dir=mocks",
      "uplift/([a-z]+/)?(flow|ownership-flow|register-flow|statement-flow|short-levels|levels-flow|levels-panel)|api/(ownership-flow|short-levels)|actions/(ownership/getOwnershipFlow|shorts/getShortLevels)",
      ".",
    ],
    { cwd: path.resolve(__dirname, "../../../.."), encoding: "utf8" },
  );
  // What is left reads the data, and only for a route that asks the flag first.
  const readers = /^\.\/app\/(api\/(ownership-flow|short-levels)\/route\.ts|actions\/(ownership\/getOwnershipFlow|shorts\/getShortLevels)\.ts)$/;
  expect(users.split("\n").filter((file) => file && !/\/uplift\//.test(file) && !readers.test(file))).toEqual([]);
});
