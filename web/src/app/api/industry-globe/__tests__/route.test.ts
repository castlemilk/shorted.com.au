/** @jest-environment node */
import { NextRequest } from "next/server";

const mockGlobe = jest.fn();
jest.mock("~/app/actions/industry/getIndustryGlobe", () => ({ getIndustryGlobe: () => mockGlobe() as unknown }));
jest.mock("~/@/lib/rate-limit", () => ({
  BROWSER_READ_RATE_LIMIT: {},
  rateLimit: () => Promise.resolve({ success: true }),
}));

import { GET } from "../route";

const ask = () => GET(new NextRequest("https://shorted.com.au/api/industry-globe"));

it("answers with the globe, for the edge to hold an hour", async () => {
  mockGlobe.mockResolvedValue({ companies: [] });
  const answer = await ask();
  expect(answer.status).toBe(200);
  expect(answer.headers.get("Cache-Control")).toContain("s-maxage=3600");
});

it("says so when the read fails, and nothing holds that", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  mockGlobe.mockRejectedValue(new Error("down"));
  const answer = await ask();
  expect(answer.status).toBe(502);
  expect(answer.headers.get("Cache-Control")).toBe("no-store");
});
