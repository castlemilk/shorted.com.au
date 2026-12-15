import type { NextRequest } from "next/server";
import { POST } from "../route";
import { rateLimit } from "~/@/lib/rate-limit";
import { scheduleServerFunnelEvent } from "~/server/funnel-events";

jest.mock("~/@/lib/rate-limit", () => ({
  rateLimit: jest.fn(),
}));

jest.mock("~/server/funnel-events", () => ({
  scheduleServerFunnelEvent: jest.fn(),
}));

const rateLimitMock = rateLimit as jest.Mock;
const scheduleMock = scheduleServerFunnelEvent as jest.Mock;

function makeRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  const map = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    headers: {
      get: (name: string) => map.get(name.toLowerCase()) ?? null,
    },
    json: async () => body,
  } as unknown as NextRequest;
}

describe("/api/analytics/funnel", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    rateLimitMock.mockResolvedValue({ success: true });
  });

  it("schedules valid client funnel events after response with country from CF-IPCountry", async () => {
    const req = makeRequest(
      {
        event_name: "pricing_ppp_copy",
        source: "global40",
        surface: "/pricing",
      },
      { "cf-ipcountry": "in" },
    );

    const res = await POST(req);
    expect(res.status).toBe(202);
    expect(scheduleMock).toHaveBeenCalledWith({
      event_name: "pricing_ppp_copy",
      origin: "client",
      surface: "/pricing",
      source: "global40",
      feature: undefined,
      gate: undefined,
      action: undefined,
      tier: undefined,
      interval: undefined,
      country: "IN",
      value_aud: 0,
    });
  });

  it("rejects server-only or unknown event names", async () => {
    const req = makeRequest({
      event_name: "subscription_activated",
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(scheduleMock).not.toHaveBeenCalled();
  });
});
