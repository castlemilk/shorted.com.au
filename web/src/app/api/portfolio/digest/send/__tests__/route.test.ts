/**
 * @jest-environment node
 */
jest.mock("@/auth", () => ({
  auth: jest.fn(),
}));
jest.mock("~/@/lib/resend-email", () => ({
  sendResendEmail: jest.fn(),
}));
jest.mock("~/server/portfolio-register-activity", () => ({
  fetchRecentPortfolioRegisterActivity: jest.fn().mockResolvedValue([]),
}));

import { auth } from "@/auth";
import { resetPortfolioDigestRateLimit } from "~/@/lib/portfolio/portfolio-digest-rate-limit";
import { sendResendEmail } from "~/@/lib/resend-email";
import { POST } from "../route";

const samplePayload = {
  exposures: [
    {
      symbol: "PLS",
      shares: 1000,
      marketValue: 3800,
      shortPct: 16.5,
      change30dPp: 1.2,
      asOfDate: "2026-12-12",
    },
  ],
};

function makeRequest(body: unknown): Request {
  return new Request("https://shorted.com.au/api/portfolio/digest/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/portfolio/digest/send", () => {
  beforeEach(() => {
    resetPortfolioDigestRateLimit();
    jest.clearAllMocks();
  });

  it("rejects anonymous requests with 401 and private no-store header", async () => {
    (auth as jest.Mock).mockResolvedValueOnce(null);
    const res = await POST(makeRequest(samplePayload));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(sendResendEmail).not.toHaveBeenCalled();
  });

  it("sends strictly to the signed-in user's own email and enforces rate limit", async () => {
    (auth as jest.Mock).mockResolvedValue({
      user: { id: "user-1", email: "investor@example.com.au", name: "Sam" },
    });
    (sendResendEmail as jest.Mock).mockResolvedValue(true);

    const res1 = await POST(makeRequest(samplePayload));
    expect(res1.status).toBe(200);
    const json1 = (await res1.json()) as { ok: boolean; sentTo: string };
    expect(json1.ok).toBe(true);
    expect(json1.sentTo).toBe("investor@example.com.au");
    expect(sendResendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "investor@example.com.au",
        subject: expect.stringContaining("PLS"),
      }),
    );

    // 2nd and 3rd succeed; 4th hits 429
    expect((await POST(makeRequest(samplePayload))).status).toBe(200);
    expect((await POST(makeRequest(samplePayload))).status).toBe(200);
    expect((await POST(makeRequest(samplePayload))).status).toBe(429);
  });

  it("validates payload and rejects empty holdings with 400", async () => {
    (auth as jest.Mock).mockResolvedValueOnce({
      user: { id: "user-2", email: "u2@example.com.au" },
    });
    const res = await POST(makeRequest({ exposures: [] }));
    expect(res.status).toBe(400);
    expect(sendResendEmail).not.toHaveBeenCalled();
  });
});
