import { lastClose } from "../last-close";

// One stock's own answer never carries finalClose, so the squeeze simulator's dollar figures and
// "Last close" were always blank.
test("works the close out from the market cap when the answer does not carry it", () => {
  expect(lastClose({ finalClose: 0, marketCap: 4_466_000_000 * 3.415, totalProductInIssue: 4_466_000_000 })).toBe(3.415);
  expect(lastClose({ marketCap: 82, totalProductInIssue: 100 })).toBe(0.82);
});

test("prefers the close itself, and gives none it cannot know", () => {
  expect(lastClose({ finalClose: 7.25, marketCap: 100, totalProductInIssue: 10 })).toBe(7.25);
  expect(lastClose({ marketCap: 100, totalProductInIssue: 0 })).toBeNull();
  expect(lastClose({ totalProductInIssue: 100 })).toBeNull();
});
