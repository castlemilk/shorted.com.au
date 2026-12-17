/** @jest-environment node */
import { NextRequest } from "next/server";

const mockRequireAdmin = jest.fn();
const mockListActive = jest.fn();
const mockMarkSent = jest.fn();
const mockGetStockData = jest.fn();
const mockSendResendEmail = jest.fn();

jest.mock("~/server/admin", () => ({
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
}));

jest.mock("~/server/portfolio-digest-store", () => ({
  listActivePortfolioDigestSubscriptions: (...args: unknown[]) =>
    mockListActive(...args),
  markPortfolioDigestSent: (...args: unknown[]) => mockMarkSent(...args),
}));

jest.mock("~/app/actions/getStockData", () => ({
  getStockData: (...args: unknown[]) => mockGetStockData(...args),
}));

jest.mock("~/@/lib/resend-email", () => ({
  sendResendEmail: (...args: unknown[]) => mockSendResendEmail(...args),
}));

jest.mock("~/server/portfolio-register-activity", () => ({
  fetchRecentPortfolioRegisterActivity: jest.fn().mockResolvedValue([]),
  fetchRecentRegisterActivityFeed: jest.fn().mockResolvedValue([]),
  filterRegisterActivityForSymbols: jest.fn().mockReturnValue([]),
}));

import { GET, POST } from "../route";

const SAMPLE_SUB = {
  userId: "u1",
  email: "reader@example.com",
  recipientName: "Ben",
  holdings: [{ symbol: "BHP", shares: 100, averagePrice: 42 }],
  enabled: true,
  cadence: "weekly" as const,
  unsubscribeToken: "tok_0123456789abcdef0123456789abcdef",
  lastSentAt: null,
  createdAt: "2026-12-16T00:00:00Z",
  updatedAt: "2026-12-16T00:00:00Z",
};

describe("/api/admin/portfolio-digest", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({ user: { email: "admin@shorted.com.au" } });
    mockListActive.mockResolvedValue({ ok: true, subscriptions: [SAMPLE_SUB] });
    mockGetStockData.mockResolvedValue({
      points: [
        { timestamp: { seconds: BigInt(1760000000) }, shortPosition: 4.5 },
        { timestamp: { seconds: BigInt(1762600000) }, shortPosition: 5.2 },
      ],
    });
    mockSendResendEmail.mockResolvedValue(true);
    mockMarkSent.mockResolvedValue({ ok: true, updated: 1 });
  });

  it("renders a live hydrated preview on GET without sending any emails", async () => {
    const req = new NextRequest(
      "https://shorted.com.au/api/admin/portfolio-digest",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(mockSendResendEmail).not.toHaveBeenCalled();

    const body = (await res.json()) as {
      count: number;
      preview: { html: string; subject: string } | null;
    };
    expect(body.count).toBe(1);
    expect(body.preview?.html).toContain(
      "/api/portfolio/digest/unsubscribe?t=tok_0123456789abcdef0123456789abcdef",
    );
  });

  it("blocks release when explicit approval is missing", async () => {
    const res = await POST(
      new Request("https://shorted.com.au/api/admin/portfolio-digest", {
        method: "POST",
        body: JSON.stringify({ action: "release", approved: false }),
      }),
    );
    expect(res.status).toBe(400);
    expect(mockSendResendEmail).not.toHaveBeenCalled();
  });

  it("dispatches gracefully with per-subscriber unsubscribe links on explicit approval", async () => {
    const res = await POST(
      new Request("https://shorted.com.au/api/admin/portfolio-digest", {
        method: "POST",
        body: JSON.stringify({ action: "release", approved: true }),
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      attempted: number;
      sent: number;
      failed: number;
    };
    expect(body).toMatchObject({ ok: true, attempted: 1, sent: 1, failed: 0 });
    expect(mockSendResendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "reader@example.com",
      }),
    );
    expect(mockMarkSent).toHaveBeenCalledWith(["u1"]);
  });
});
