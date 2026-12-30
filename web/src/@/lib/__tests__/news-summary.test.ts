import { displaySummary } from "../news-summary";

it("shows no code signs, and nothing that only repeats the headline", () => {
  expect(
    displaySummary({
      headline: "BHP lifts output",
      summary: "Copper&nbsp;and iron ore rose &amp; the miner&#39;s costs fell.",
    }),
  ).toBe("Copper and iron ore rose & the miner's costs fell.");
  expect(
    displaySummary({ headline: "BHP lifts output", summary: "BHP lifts output&nbsp;&nbsp;Reuters" }),
  ).toBe("");
});

it("decodes once: a written-out &amp;quot; stays as the writer meant it", () => {
  expect(displaySummary({ headline: "h", summary: "Type &amp;quot; for a quote mark" })).toBe(
    "Type &quot; for a quote mark",
  );
});
