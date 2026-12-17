/** @jest-environment node */
const mockAuth = jest.fn();
const mockGetSub = jest.fn();
const mockUpsertSub = jest.fn();
const mockScheduleFunnel = jest.fn();

jest.mock("@/auth", () => ({
  auth: (...args: unknown[]) => mockAuth(...args),
}));

jest.mock("~/server/portfolio-digest-store", () => ({
  getPortfolioDigestSubscription: (...args: unknown[]) => mockGetSub(...args),
  upsertPortfolioDigestSubscription: (...args: unknown[]) =>
    mockUpsertSub(...args),
}));

jest.mock("~/server/funnel-events", () => ({
  scheduleServerFunnelEvent: (...args: unknown[]) =>
    mockScheduleFunnel(...args),
}));

import { GET, PUT } from "../route";

describe("/api/portfolio/digest/subscription", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("requires an authenticated session for GET and PUT", async () => {
    mockAuth.mockResolvedValue(null);
    const getRes = await GET();
    expect(getRes.status).toBe(401);
    expect(getRes.headers.get("cache-control")).toBe("private, no-store");

    const putRes = await PUT(
      new Request("https://shorted.com.au/api/portfolio/digest/subscription", {
        method: "PUT",
        body: JSON.stringify({
          enabled: true,
          holdings: [{ symbol: "BHP", shares: 100 }],
        }),
      }),
    );
    expect(putRes.status).toBe(401);
  });

  it("rejects enabling weekly digest without holdings", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", email: "user@example.com", name: "User" },
    });
    const res = await PUT(
      new Request("https://shorted.com.au/api/portfolio/digest/subscription", {
        method: "PUT",
        body: JSON.stringify({ enabled: true, holdings: [] }),
      }),
    );
    expect(res.status).toBe(400);
    expect(mockUpsertSub).not.toHaveBeenCalled();
  });

  it("persists holdings strictly for session.user and records digest_subscribe", async () => {
    mockAuth.mockResolvedValue({
      user: { id: "u1", email: "user@example.com", name: "Ben" },
    });
    mockUpsertSub.mockResolvedValue({
      ok: true,
      status: 200,
      subscribed: true,
      subscription: {
        userId: "u1",
        email: "user@example.com",
        holdings: [{ symbol: "BHP", shares: 100 }],
        enabled: true,
        cadence: "weekly",
        createdAt: "2026-12-17T00:00:00Z",
        updatedAt: "2026-12-17T00:00:00Z",
      },
    });

    const res = await PUT(
      new Request("https://shorted.com.au/api/portfolio/digest/subscription", {
        method: "PUT",
        body: JSON.stringify({
          enabled: true,
          holdings: [{ symbol: "bhp", shares: 100, averagePrice: 41.5 }],
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mockUpsertSub).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        email: "user@example.com",
        enabled: true,
      }),
    );
    expect(mockScheduleFunnel).toHaveBeenCalledWith(
      expect.objectContaining({
        event_name: "digest_subscribe",
        feature: "portfolio_weekly_digest",
      }),
    );
  });
});
