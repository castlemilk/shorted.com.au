import { expect, test } from "@playwright/test";

test("BHP stock API returns a nonempty short-interest series", async ({ request }) => {
  const response = await request.post(
    "https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/GetStockData",
    { data: { productCode: "BHP" }, maxRedirects: 0 },
  );
  expect(response.status()).toBe(200);
  const series = await response.json();
  expect(series.productCode).toBe("BHP");
  expect(Array.isArray(series.points)).toBe(true);
  expect(series.points.length).toBeGreaterThan(0);
});
