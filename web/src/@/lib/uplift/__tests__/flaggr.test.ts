/** @jest-environment node */
import {
  evaluateBooleanFlag,
  readBooleanFlag,
  resetFlaggrSnapshot,
  type FlaggrFlag,
} from "../flaggr";

const KEY = "web-ui-uplift";
const on = (extra: Partial<FlaggrFlag> = {}): FlaggrFlag => ({
  key: KEY,
  enabled: true,
  defaultValue: false,
  ...extra,
});

describe("evaluateBooleanFlag", () => {
  it("is off for an unknown flag and for one left at its default", () => {
    expect(evaluateBooleanFlag(undefined, {})).toBe(false);
    expect(evaluateBooleanFlag(on(), { userId: "ben" })).toBe(false);
  });

  it("answers the default when the flag is disabled, whatever the rules say", () => {
    const flag = on({ enabled: false, targeting: [{ value: true }] });
    expect(evaluateBooleanFlag(flag, { userId: "ben" })).toBe(false);
  });

  it("turns on for one person by user id or by email, and for nobody else", () => {
    const flag = on({ overrides: [{ identifiers: ["u1", "a@example.com"], value: true }] });
    expect(evaluateBooleanFlag(flag, { userId: "u1" })).toBe(true);
    expect(evaluateBooleanFlag(flag, { userId: "u2", email: "a@example.com" })).toBe(true);
    expect(evaluateBooleanFlag(flag, { userId: "u2", email: "b@example.com" })).toBe(false);
    expect(evaluateBooleanFlag(flag, {})).toBe(false);
  });

  it("lets the override with the higher priority win", () => {
    const flag = on({
      overrides: [
        { identifiers: ["u1"], value: true, priority: 1 },
        { identifiers: ["u1"], value: false, priority: 5 },
      ],
    });
    expect(evaluateBooleanFlag(flag, { userId: "u1" })).toBe(false);
  });

  it("turns on for everyone, signed in or not, with an unconditional rule", () => {
    const flag = on({ targeting: [{ conditions: [], value: true }] });
    expect(evaluateBooleanFlag(flag, {})).toBe(true);
    expect(evaluateBooleanFlag(flag, { userId: "u1" })).toBe(true);
  });

  it("reads a condition's `property`, as Flaggr stores it", () => {
    const flag = on({
      targeting: [
        {
          conditions: [{ property: "email", operator: "ends_with", value: "@example.com" }],
          value: true,
        },
      ],
    });
    expect(evaluateBooleanFlag(flag, { email: "a@example.com" })).toBe(true);
    expect(evaluateBooleanFlag(flag, { email: "a@other.com" })).toBe(false);
    expect(evaluateBooleanFlag(flag, {})).toBe(false);
  });

  // They have no key of their own, so a share would put all of them in, or none.
  it("never includes a signed-out visitor in a share of users", () => {
    const share = (rolloutPercentage: number) =>
      on({ targeting: [{ value: true, rolloutPercentage }] });
    expect(evaluateBooleanFlag(share(99), {})).toBe(false);
    expect(evaluateBooleanFlag(share(100), {})).toBe(true);
    const members = Array.from({ length: 1000 }, (_, i) =>
      evaluateBooleanFlag(share(30), { userId: `user-${i}` }),
    ).filter(Boolean).length;
    expect(members).toBeGreaterThan(230);
    expect(members).toBeLessThan(370);
  });

  it("skips a rule it cannot evaluate rather than guessing", () => {
    const flag = on({
      targeting: [
        { conditions: [{ property: "email", operator: "regex", value: ".*" }], value: true },
        { schedule: { start: "2026-01-01" }, value: true },
      ],
    });
    expect(evaluateBooleanFlag(flag, { email: "a@example.com" })).toBe(false);
  });
});

describe("readBooleanFlag", () => {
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
    expect(await readBooleanFlag(KEY, {})).toBe(false);
    process.env.FLAGGR_API_KEY = "test-key";
    process.env.FLAGGR_SERVICE_ID = "";
    expect(await readBooleanFlag(KEY, {})).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads one snapshot and holds it", async () => {
    fetchMock.mockResolvedValue(answer([everyone]));
    expect(await readBooleanFlag(KEY, {})).toBe(true);
    expect(await readBooleanFlag(KEY, { userId: "u1" })).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://flaggr.dev/api/sdk/v1/flags?serviceId=test-service&environment=production",
    );
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
  });

  it("asks once for requests that arrive together", async () => {
    fetchMock.mockResolvedValue(answer([everyone]));
    await Promise.all([1, 2, 3].map(() => readBooleanFlag(KEY, {})));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is off when Flaggr cannot be reached, and does not make every visitor wait to learn so", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await readBooleanFlag(KEY, {})).toBe(false);
    expect(await readBooleanFlag(KEY, {})).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now += 16_000;
    fetchMock.mockResolvedValue(answer([everyone]));
    expect(await readBooleanFlag(KEY, {})).toBe(true);
  });

  it.each([
    ["an error status", { ok: false, status: 500, headers: new Headers() }],
    ["a body with no flags", { ...answer(undefined), json: () => Promise.resolve({}) }],
  ])("is off on %s", async (_, response) => {
    fetchMock.mockResolvedValue(response);
    expect(await readBooleanFlag(KEY, {})).toBe(false);
  });

  it("refreshes behind the request once the snapshot is old", async () => {
    fetchMock.mockResolvedValue(answer([everyone], '"1"'));
    await readBooleanFlag(KEY, {});
    now += 31_000;
    fetchMock.mockResolvedValue(answer([on()]));
    const deferred: Promise<unknown>[] = [];
    // This visitor still gets the held answer, with no wait.
    expect(await readBooleanFlag(KEY, {}, (work) => deferred.push(work))).toBe(true);
    await Promise.all(deferred);
    expect(await readBooleanFlag(KEY, {})).toBe(false);
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["If-None-Match"]).toBe('"1"');
  });

  it("turns off when Flaggr has been away longer than a snapshot is trusted", async () => {
    fetchMock.mockResolvedValue(answer([everyone]));
    expect(await readBooleanFlag(KEY, {})).toBe(true);
    fetchMock.mockRejectedValue(new Error("offline"));
    now += 4 * 60_000;
    expect(await readBooleanFlag(KEY, {})).toBe(true);
    now += 2 * 60_000;
    expect(await readBooleanFlag(KEY, {})).toBe(false);
  });

  it("frees the connection of an answer it does not read", async () => {
    const cancel = jest.fn().mockResolvedValue(undefined);
    fetchMock.mockResolvedValue({ ok: false, status: 503, headers: new Headers(), body: { cancel } });
    await readBooleanFlag(KEY, {});
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("is not held up for good by a read that never settles", async () => {
    fetchMock.mockResolvedValue(answer([everyone]));
    await readBooleanFlag(KEY, {});
    fetchMock.mockReturnValue(new Promise(() => undefined));
    now += 31_000;
    expect(await readBooleanFlag(KEY, {})).toBe(true);
    now += 1_000;
    await readBooleanFlag(KEY, {});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    now += 5_000;
    await readBooleanFlag(KEY, {});
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never writes the key to a log", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await readBooleanFlag(KEY, {});
    expect(JSON.stringify(jest.mocked(console.warn).mock.calls)).not.toContain("test-key");
  });
});
