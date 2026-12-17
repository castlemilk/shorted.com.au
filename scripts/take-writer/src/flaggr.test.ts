import { describe, expect, it, vi } from "vitest";
import {
  evaluateFlaggrBoolean,
  NEWSROOM_DAILY_AUTO_PUBLISH_FLAG,
  NEWSROOM_DAILY_ENABLED_FLAG,
  NEWSROOM_DAILY_WITH_IMAGES_FLAG,
  resolveNewsroomDailyFlags,
} from "./flaggr.js";

describe("Flaggr newsroom-daily flag resolution", () => {
  it("falls back to CLI options when Flaggr env vars are absent (local CLI)", async () => {
    const fetchMock = vi.fn();
    const res = await resolveNewsroomDailyFlags(
      { autoPublish: false, withImages: true },
      {},
      fetchMock as unknown as typeof fetch,
    );
    expect(res).toEqual({
      enabled: true,
      autoPublish: false,
      withImages: true,
      sources: {
        enabled: "fallback",
        autoPublish: "fallback",
        withImages: "fallback",
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("evaluates all three flags against Flaggr when configured", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { flagKey?: string };
      const map: Record<string, boolean> = {
        [NEWSROOM_DAILY_ENABLED_FLAG]: true,
        [NEWSROOM_DAILY_AUTO_PUBLISH_FLAG]: true,
        [NEWSROOM_DAILY_WITH_IMAGES_FLAG]: false,
      };
      return new Response(JSON.stringify({ value: map[body.flagKey ?? ""] ?? false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const res = await resolveNewsroomDailyFlags(
      { autoPublish: false, withImages: true },
      {
        FLAGGR_API_KEY: "fgr_test_token",
        FLAGGR_SERVICE_ID: "service-1792895635757",
        FLAGGR_ENVIRONMENT: "production",
        FLAGGR_API_URL: "https://flaggr.dev/",
      },
      fetchMock as unknown as typeof fetch,
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(res).toEqual({
      enabled: true,
      autoPublish: true,
      withImages: false,
      sources: {
        enabled: "flaggr",
        autoPublish: "flaggr",
        withImages: "flaggr",
      },
    });
  });

  it("fails closed on newsroom-daily-enabled and falls back to draft-only when Flaggr errors", async () => {
    const fetchMock = vi.fn(async () => new Response("upstream error", { status: 503 }));
    const res = await resolveNewsroomDailyFlags(
      { autoPublish: false, withImages: true },
      {
        FLAGGR_API_KEY: "fgr_test_token",
        FLAGGR_SERVICE_ID: "service-1792895635757",
      },
      fetchMock as unknown as typeof fetch,
    );

    expect(res.enabled).toBe(false);
    expect(res.autoPublish).toBe(false);
    expect(res.withImages).toBe(true);
    expect(res.sources.enabled).toBe("fallback");
  });

  it("honors explicit false kill-switch from Flaggr", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ value: false, reason: "DISABLED" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const out = await evaluateFlaggrBoolean(
      NEWSROOM_DAILY_ENABLED_FLAG,
      true,
      {
        FLAGGR_API_KEY: "fgr_test_token",
        FLAGGR_SERVICE_ID: "service-1792895635757",
      },
      fetchMock as unknown as typeof fetch,
    );
    expect(out).toEqual({ value: false, source: "flaggr", reason: "DISABLED" });
  });
});
