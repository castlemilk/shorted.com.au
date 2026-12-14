import { readFileSync } from "node:fs";
import { join } from "node:path";

const ADMIN = { email: "ben@shorted.com.au", userId: "uid-admin" };
const mockRequireAdmin = jest.fn();
const mockRetryWithBackoff = jest.fn();
const fetchMock = jest.fn();

jest.mock("~/server/admin", () => ({
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
}));

jest.mock("../config", () => ({
  SHORTS_API_URL: "https://shorts.test",
}));

jest.mock("@/lib/retry", () => ({
  retryWithBackoff: (operation: () => unknown, options: unknown) => mockRetryWithBackoff(operation, options),
}));

let getHousingCrawl: (typeof import("../getHousingCrawl"))["getHousingCrawl"];

beforeAll(async () => {
  global.fetch = fetchMock as unknown as typeof fetch;
  ({ getHousingCrawl } = await import("../getHousingCrawl"));
});

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NODE_ENV = "test";
  process.env.INTERNAL_SERVICE_SECRET = "test-internal-secret";
  mockRequireAdmin.mockResolvedValue(ADMIN);
  mockRetryWithBackoff.mockImplementation(async (operation: () => unknown) => operation());
});

function answer(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe("getHousingCrawl", () => {
  it("does not export runtime values Next rejects from a use-server module", () => {
    const source = readFileSync(join(__dirname, "..", "getHousingCrawl.ts"), "utf8");
    const forbidden = [...source.matchAll(
      /^export\s+(?:const|let|var)\s+(\w+)\s*=\s*(\S+)/gm,
    )].filter((match) => match[2] !== "cache(async").map((match) => match[1]);

    // Types are erased and cache(async ...) is an async server action. Numeric,
    // string or other runtime constants are not valid exports from this module.
    expect(forbidden).toEqual([]);
  });

  it("gates in-action before fetching the exact read with internal auth and no cache", async () => {
    fetchMock.mockResolvedValueOnce(answer({
      generated_at: "2026-12-05T01:00:00Z",
      complete: true,
      sources: [],
      notes: [],
      rigs: [],
      queue: null,
      coverage: null,
      ingest: null,
      schedules: [],
    }));

    await getHousingCrawl();

    expect(mockRequireAdmin).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockRequireAdmin.mock.invocationCallOrder[0]).toBeLessThan(
      fetchMock.mock.invocationCallOrder[0],
    );
    expect(mockRetryWithBackoff).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://shorts.test/api/admin/housing-crawl");
    expect(init.method).toBe("GET");
    expect(init.cache).toBe("no-store");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer test-internal-secret",
      "x-internal-secret": "test-internal-secret",
      "Content-Type": "application/json",
      "User-Agent": "Mozilla/5.0 (compatible; ShortedAdmin)",
    });
    const [, retryOptions] = mockRetryWithBackoff.mock.calls[0] as [unknown, {
      maxRetries: number;
      initialDelayMs: number;
      maxDelayMs: number;
      signal: AbortSignal;
    }];
    expect(retryOptions).toMatchObject({ maxRetries: 3, initialDelayMs: 500, maxDelayMs: 5000 });
    expect(retryOptions.signal).toBe(init.signal);
  });

  it("preserves nulls, false optional booleans, and omitted optional booleans", async () => {
    const payload = {
      generated_at: "2026-12-05T01:00:00Z",
      complete: false,
      sources: [{ name: "brandbrain_queue", status: "degraded", detail: "Queue unavailable." }],
      notes: ["Coverage is incomplete."],
      rigs: [
        {
          rig_id: "rig-false",
          env: {},
          drain_enabled: false,
          last_drain: { outcome: "complete", exit_code: 0, dry_run: false, counts: {} },
          in_flight: null,
          portals: [],
          portals_state: "unknown",
          ingest: {},
        },
        {
          rig_id: "rig-unknown",
          env: {},
          last_drain: { outcome: "complete", exit_code: 0, counts: {} },
          portals: [],
          portals_state: "unknown",
          ingest: {},
        },
      ],
      queue: null,
      coverage: {
        observed_at: "2026-12-05T01:00:00Z",
        ttl_hours: 24,
        catalog_total: 0,
        observed: 0,
        never_observed: 0,
        fresh: 0,
        stale: 0,
        freshest_age_seconds: null,
        median_age_seconds: null,
        oldest_age_seconds: null,
        by_state: [],
      },
      ingest: {
        dispatch_open: null,
        dispatch_expiring_within_24h: null,
        dispatch_expired: null,
        receipts_last_1h: [],
        receipts_last_24h: [],
        quarantine_last_24h: [],
        latest_accepted_receipt_at: null,
        finalize_watermark: null,
        finalize_updated_at: null,
      },
      schedules: null,
    };
    fetchMock.mockResolvedValueOnce(answer(payload));

    const result = await getHousingCrawl();

    expect(result).toEqual({ data: payload, error: null });
    expect(result.data?.rigs?.[0].last_drain?.dry_run).toBe(false);
    expect(result.data?.rigs?.[0].drain_enabled).toBe(false);
    expect(result.data?.rigs?.[1].last_drain?.dry_run).toBeUndefined();
    expect(result.data?.coverage?.freshest_age_seconds).toBeNull();
    expect(result.data?.ingest?.dispatch_open).toBeNull();
    expect(result.data?.queue).toBeNull();
  });

  it("aborts a hung request at one overall deadline shared with retry backoff", async () => {
    jest.useFakeTimers();
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    let observedSignal: AbortSignal | undefined;
    try {
      fetchMock.mockImplementation((_url: string, init: RequestInit) => {
        const signal = init.signal;
        if (!signal) return Promise.reject(new Error("missing abort signal"));
        observedSignal = signal;
        return new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      });

      const pending = getHousingCrawl();
      await jest.advanceTimersByTimeAsync(19_999);
      expect(observedSignal?.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      const result = await pending;

      expect(result).toEqual({ data: null, error: "Housing crawl status is unavailable." });
      expect(observedSignal?.aborted).toBe(true);
      const [, retryOptions] = mockRetryWithBackoff.mock.calls[0] as [unknown, { signal?: AbortSignal }];
      expect(retryOptions.signal).toBe(observedSignal);
    } finally {
      consoleError.mockRestore();
      jest.useRealTimers();
    }
  });

  it("preserves bounded transient retries under the same overall signal", async () => {
    fetchMock
      .mockResolvedValueOnce(answer({}, 503))
      .mockResolvedValueOnce(answer({
        generated_at: "2026-12-05T01:00:00Z",
        complete: true,
        sources: [],
        notes: [],
        rigs: [],
        queue: null,
        coverage: null,
        ingest: null,
        schedules: [],
      }));
    mockRetryWithBackoff.mockImplementationOnce(async (
      operation: () => Promise<unknown>,
      options: { signal?: AbortSignal },
    ) => {
      expect(options.signal).toBeInstanceOf(AbortSignal);
      await expect(operation()).rejects.toThrow("503");
      return operation();
    });

    const result = await getHousingCrawl();

    expect(result.data?.generated_at).toBe("2026-12-05T01:00:00Z");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, firstInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(secondInit.signal).toBe(firstInit.signal);
  });

  it.each([
    ["a non-2xx response", () => fetchMock.mockResolvedValueOnce(answer({}, 503))],
    ["a transport failure", () => fetchMock.mockRejectedValueOnce(new Error("socket hang up"))],
  ])("returns an explicit unavailable result for %s", async (_name, arrange) => {
    arrange();
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});

    const result = await getHousingCrawl();

    expect(result.data).toBeNull();
    expect(result.error).toMatch(/unavailable/i);
    expect(result).not.toHaveProperty("data.complete", true);
    consoleError.mockRestore();
  });

  it("fails explicitly without retrying when production lacks INTERNAL_SERVICE_SECRET", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.INTERNAL_SERVICE_SECRET;
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});

    const result = await getHousingCrawl();

    expect(result.data).toBeNull();
    expect(result.error).toContain("INTERNAL_SERVICE_SECRET is not configured");
    expect(mockRequireAdmin).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockRetryWithBackoff).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("uses the development-only fallback after the admin check", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.INTERNAL_SERVICE_SECRET;
    fetchMock.mockResolvedValueOnce(answer({
      generated_at: "2026-12-05T01:00:00Z",
      complete: true,
      sources: [],
      notes: [],
      rigs: [],
      queue: null,
      coverage: null,
      ingest: null,
      schedules: [],
    }));

    await getHousingCrawl();

    expect(mockRequireAdmin.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[0]);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toMatchObject({
      Authorization: "Bearer dev-internal-secret",
      "x-internal-secret": "dev-internal-secret",
    });
  });

  it("does not fetch or convert an admin denial into an unavailable response", async () => {
    mockRequireAdmin.mockRejectedValueOnce(new Error("NEXT_REDIRECT /?adminDenied=1"));

    await expect(getHousingCrawl()).rejects.toThrow("NEXT_REDIRECT");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockRetryWithBackoff).not.toHaveBeenCalled();
  });
});
