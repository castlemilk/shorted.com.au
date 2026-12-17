/**
 * @jest-environment node
 */
import type { NextRequest } from "next/server";

const mockSendResendEmail = jest.fn();

jest.mock("~/@/lib/operator-notify", () => ({
  sendResendEmail: (...args: unknown[]) => mockSendResendEmail(...args),
}));

import { resetWaitlistRateLimitForTests } from "../rate-limit";
import { POST } from "../route";

function makeReq(body: unknown, ip = "203.0.113.10"): NextRequest {
  return {
    headers: new Headers({ "cf-connecting-ip": ip }),
    json: async () => body,
  } as unknown as NextRequest;
}

describe("POST /api/waitlist", () => {
  beforeEach(() => {
    mockSendResendEmail.mockReset();
    mockSendResendEmail.mockResolvedValue(true);
    resetWaitlistRateLimitForTests();
  });

  it("accepts a valid t1-short-flow waitlist signup and notifies operator", async () => {
    const res = await POST(
      makeReq({
        email: "Trader@Example.com",
        feature: "t1-short-flow",
        note: "Daily screening and Pro alerts",
      }),
    );

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, feature: "t1-short-flow" });
    expect(mockSendResendEmail).toHaveBeenCalledTimes(1);
    const call = mockSendResendEmail.mock.calls[0]?.[0] as {
      to: string;
      subject: string;
      text: string;
      idempotencyKey: string;
    };
    expect(call.to).toBe("support@shorted.com.au");
    expect(call.subject).toBe("[Waitlist] t1-short-flow — trader@example.com");
    expect(call.text).toContain("Daily screening and Pro alerts");
    expect(call.idempotencyKey).toMatch(/^waitlist:t1-short-flow:trader@example\.com:\d{4}-\d{2}-\d{2}$/);
  });

  it("rejects invalid email addresses and unknown feature keys", async () => {
    const badEmail = await POST(makeReq({ email: "not-an-email", feature: "t1-short-flow" }));
    expect(badEmail.status).toBe(400);
    expect(mockSendResendEmail).not.toHaveBeenCalled();

    const badFeature = await POST(makeReq({ email: "a@example.com", feature: "unknown-feature" }));
    expect(badFeature.status).toBe(400);
    expect(mockSendResendEmail).not.toHaveBeenCalled();
  });

  it("silently drops honeypot bot submissions without sending email", async () => {
    const res = await POST(
      makeReq({
        email: "bot@example.com",
        feature: "t1-short-flow",
        company: "Spam Corp",
      }),
    );
    expect(res.status).toBe(200);
    expect(mockSendResendEmail).not.toHaveBeenCalled();
  });

  it("rate limits excessive submissions from the same IP", async () => {
    for (let i = 0; i < 5; i += 1) {
      const ok = await POST(
        makeReq({ email: `u${i}@example.com`, feature: "t1-short-flow" }, "198.51.100.7"),
      );
      expect(ok.status).toBe(200);
    }
    const throttled = await POST(
      makeReq({ email: "u6@example.com", feature: "t1-short-flow" }, "198.51.100.7"),
    );
    expect(throttled.status).toBe(429);
    expect(mockSendResendEmail).toHaveBeenCalledTimes(5);
  });
});
