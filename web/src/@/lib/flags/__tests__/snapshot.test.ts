/** @jest-environment node */
import type { FlaggrFlag } from "../evaluate";
import { isFlagOn } from "../read";
import { resetFlaggrSnapshot } from "../snapshot";

const KEY = "web-ui-uplift";
const on = (extra: Partial<FlaggrFlag> = {}): FlaggrFlag => ({
  key: KEY,
  enabled: true,
  defaultValue: false,
  ...extra,
});

describe("isFlagOn", () => {
  const fetchMock = jest.fn();
  const originalFetch = global.fetch;
  const env = { ...process.env };
  const answer = (flags: unknown, etag?: string) =>
    ({
      ok: true,
      status: 200,
      headers: new Headers(etag ? { etag } : undefined),
      json: () => Promise.resolve({ flags }),
    }) as Response;
  const everyone = on({ targeting: [{ value: true }] });
  let now = 0;

  beforeEach(() => {
    resetFlaggrSnapshot();
    fetchMock.mockReset();
    global.fetch = fetchMock;
    now = 1_000_000_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    process.env.FLAGGR_API_KEY = "test-key";
    process.env.FLAGGR_SERVICE_ID = "test-service";
  });
  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
    process.env = { ...env };
  });

  it("is off, and asks nobody, without a key or a service id", async () => {
    delete process.env.FLAGGR_API_KEY;
    expect(await isFlagOn(KEY, {})).toBe(false);
    process.env.FLAGGR_API_KEY = "test-key";
    process.env.FLAGGR_SERVICE_ID = "";
    expect(await isFlagOn(KEY, {})).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says once in production that the settings are missing, and names no value", async () => {
    const mode = process.env.NODE_ENV;
    Object.assign(process.env, { NODE_ENV: "production" });
    delete process.env.FLAGGR_SERVICE_ID;
    await isFlagOn(KEY, {});
    await isFlagOn(KEY, {});
    Object.assign(process.env, { NODE_ENV: mode });
    expect(jest.mocked(console.warn).mock.calls).toEqual([
      [expect.stringContaining("FLAGGR_API_KEY or FLAGGR_SERVICE_ID is not set")],
    ]);
  });

  it("says once that Flaggr does not know the flag", async () => {
    fetchMock.mockResolvedValue(answer([]));
    expect(await isFlagOn(KEY, {})).toBe(false);
    expect(await isFlagOn(KEY, {})).toBe(false);
    expect(jest.mocked(console.warn).mock.calls).toEqual([
      [expect.stringContaining("no flag web-ui-uplift")],
    ]);
  });

  it("reads one snapshot and holds it", async () => {
    fetchMock.mockResolvedValue(answer([everyone]));
    expect(await isFlagOn(KEY, {})).toBe(true);
    expect(await isFlagOn(KEY, { userId: "u1" })).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://flaggr.dev/api/sdk/v1/flags?serviceId=test-service&environment=production",
    );
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
  });

  it("asks once for requests that arrive together", async () => {
    fetchMock.mockResolvedValue(answer([everyone]));
    await Promise.all([1, 2, 3].map(() => isFlagOn(KEY, {})));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is off when Flaggr cannot be reached, and does not make every visitor wait to learn so", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await isFlagOn(KEY, {})).toBe(false);
    expect(await isFlagOn(KEY, {})).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now += 16_000;
    fetchMock.mockResolvedValue(answer([everyone]));
    expect(await isFlagOn(KEY, {})).toBe(true);
  });

  it.each([
    ["an error status", { ok: false, status: 500, headers: new Headers() }],
    ["a body with no flags", { ...answer(undefined), json: () => Promise.resolve({}) }],
  ])("is off on %s", async (_, response) => {
    fetchMock.mockResolvedValue(response);
    expect(await isFlagOn(KEY, {})).toBe(false);
  });

  it("refreshes behind the request once the snapshot is old", async () => {
    fetchMock.mockResolvedValue(answer([everyone], '"1"'));
    await isFlagOn(KEY, {});
    now += 16_000;
    fetchMock.mockResolvedValue(answer([on()]));
    const deferred: Promise<unknown>[] = [];
    // This visitor still gets the held answer, with no wait.
    expect(await isFlagOn(KEY, {}, (work) => deferred.push(work))).toBe(true);
    await Promise.all(deferred);
    expect(await isFlagOn(KEY, {})).toBe(false);
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["If-None-Match"]).toBe('"1"');
  });

  it("turns off when Flaggr has been away longer than a snapshot is trusted", async () => {
    fetchMock.mockResolvedValue(answer([everyone]));
    expect(await isFlagOn(KEY, {})).toBe(true);
    fetchMock.mockRejectedValue(new Error("offline"));
    now += 16_000;
    expect(await isFlagOn(KEY, {})).toBe(true);
    now += 15_000;
    expect(await isFlagOn(KEY, {})).toBe(false);
  });

  it("frees the connection of an answer it does not read", async () => {
    const cancel = jest.fn().mockResolvedValue(undefined);
    fetchMock.mockResolvedValue({ ok: false, status: 503, headers: new Headers(), body: { cancel } });
    await isFlagOn(KEY, {});
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("is not held up for good by a read that never settles", async () => {
    fetchMock.mockResolvedValue(answer([everyone]));
    await isFlagOn(KEY, {});
    fetchMock.mockReturnValue(new Promise(() => undefined));
    now += 16_000;
    expect(await isFlagOn(KEY, {})).toBe(true);
    now += 1_000;
    await isFlagOn(KEY, {});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    now += 5_000;
    await isFlagOn(KEY, {});
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  describe("a slow Flaggr", () => {
    beforeEach(() => jest.useFakeTimers({ doNotFake: ["Date"] }));
    afterEach(() => jest.useRealTimers());
    const answerIn = (ms: number) =>
      fetchMock.mockReturnValue(new Promise((done) => setTimeout(() => done(answer([everyone])), ms)));

    it("holds a visitor for half a second, and its answer serves the next one", async () => {
      answerIn(900);
      const first = isFlagOn(KEY, {});
      await jest.advanceTimersByTimeAsync(500);
      expect(await first).toBe(false);
      await jest.advanceTimersByTimeAsync(400);
      expect(await isFlagOn(KEY, {})).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("gets longer from a flag whose off side is a loss", async () => {
      answerIn(900);
      const patient = isFlagOn(KEY, {}, undefined, 2_000);
      await jest.advanceTimersByTimeAsync(900);
      expect(await patient).toBe(true);
    });
  });

  it("never writes the key to a log", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await isFlagOn(KEY, {});
    expect(JSON.stringify(jest.mocked(console.warn).mock.calls)).not.toContain("test-key");
  });

  it("keeps the snapshot fresh in background on standalone production Node servers (DeepHost)", async () => {
    jest.useFakeTimers({ doNotFake: ["Date"] });
    const prevEnv = { NODE_ENV: process.env.NODE_ENV, VERCEL: process.env.VERCEL, NEXT_RUNTIME: process.env.NEXT_RUNTIME };
    Object.assign(process.env, { NODE_ENV: "production" });
    delete process.env.VERCEL;
    delete process.env.NEXT_RUNTIME;
    try {
      fetchMock.mockResolvedValueOnce(answer([everyone], '"etag-1"'));
      expect(await isFlagOn(KEY, {})).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Advance past FRESH_MS: background interval refreshes via If-None-Match 304 without a visitor waiting.
      now += 15_000;
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 304,
        headers: new Headers(),
        body: { cancel: jest.fn().mockResolvedValue(undefined) },
      } as unknown as Response);
      await jest.advanceTimersByTimeAsync(15_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
      expect((init.headers as Record<string, string>)["If-None-Match"]).toBe('"etag-1"');

      // Visitor arriving later still gets instant true with zero blocking fetch.
      now += 5_000;
      expect(await isFlagOn(KEY, {})).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      resetFlaggrSnapshot();
      Object.assign(process.env, prevEnv);
      jest.useRealTimers();
    }
  });
});
