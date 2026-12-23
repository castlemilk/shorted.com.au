import { readFileSync } from "fs";
import { resolve } from "path";

import {
  FLAGGR_COLD_START_WAIT_MS,
  FLAGGR_ERROR_COOLDOWN_MS,
  FLAGGR_SNAPSHOT_MAX_STALE_MS,
  evaluateFlaggrBooleanLocally,
  getFlaggrSnapshot,
  readFlaggrConfig,
  resetFlaggrSnapshotCache,
  rolloutBucket,
  type FlaggrConfig,
  type FlaggrEvalContext,
  type FlaggrFlag,
} from "../flaggr";

// ---------------------------------------------------------------------------
// Parity with the edge worker. The worker's evaluator is evaluated from its own
// source (jest does not load the worker's ES module), so the two run the same
// case table. If the worker's functions move, this fails: port the change.
// ---------------------------------------------------------------------------

const WORKER = resolve(__dirname, "../../../../../../services/edge-worker/worker.js");

function loadWorkerEvaluator() {
  const source = readFileSync(WORKER, "utf8");
  const start = source.indexOf("function rolloutBucket(");
  const end = source.indexOf("async function fetchFlaggrEdgeSnapshot(");
  if (start < 0 || end < 0 || end < start) {
    throw new Error("worker.js no longer has rolloutBucket .. fetchFlaggrEdgeSnapshot in that order");
  }
  const block = source.slice(start, end).replace(/^export /gm, "");
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return new Function(`${block}\nreturn { evaluateFlaggrBooleanLocally, rolloutBucket };`)() as {
    evaluateFlaggrBooleanLocally: typeof evaluateFlaggrBooleanLocally;
    rolloutBucket: typeof rolloutBucket;
  };
}

const worker = loadWorkerEvaluator();

const base: FlaggrFlag = {
  key: "web-ui-uplift",
  type: "boolean",
  enabled: true,
  defaultValue: false,
  targeting: [],
  overrides: [],
};

type Case = [string, FlaggrFlag | null, FlaggrEvalContext, boolean, boolean?];

// [name, flag, context, expected, fallback]
const CASES: Case[] = [
  ["missing flag -> fallback", null, {}, false],
  ["missing flag -> fallback true", null, {}, true, true],
  ["default false", base, { targetingKey: "u1" }, false],
  ["default true", { ...base, defaultValue: true }, {}, true],
  ["non-boolean default -> fallback", { ...base, defaultValue: "yes" }, {}, true, true],
  ["disabled serves its default", { ...base, enabled: false, defaultValue: true }, {}, true],
  [
    "disabled ignores overrides",
    { ...base, enabled: false, overrides: [{ identifiers: ["u1"], value: true }] },
    { targetingKey: "u1" },
    false,
  ],
  // The worker's owner-canary snapshot case.
  [
    "override by canary id",
    { ...base, overrides: [{ name: "Owner canary", identifiers: ["ben-canary", "ben@shorted.com.au"], value: true, priority: 10 }] },
    { targetingKey: "ben-canary", canaryTarget: "ben-canary" },
    true,
  ],
  [
    "override by email",
    { ...base, overrides: [{ identifiers: ["ben@shorted.com.au"], value: true }] },
    { targetingKey: "user-1", userId: "user-1", email: "ben@shorted.com.au" },
    true,
  ],
  [
    "override does not match someone else",
    { ...base, overrides: [{ identifiers: ["ben-canary"], value: true }] },
    { targetingKey: "someone-else" },
    false,
  ],
  [
    "highest priority override wins",
    {
      ...base,
      overrides: [
        { identifiers: ["u1"], value: true, priority: 1 },
        { identifiers: ["u1"], value: false, priority: 5 },
      ],
    },
    { targetingKey: "u1" },
    false,
  ],
  [
    "override with a non-boolean value falls through",
    { ...base, defaultValue: true, overrides: [{ identifiers: ["u1"], value: "on" }] },
    { targetingKey: "u1" },
    true,
  ],
  [
    "anonymous context never matches an override",
    { ...base, overrides: [{ identifiers: [""], value: true }] },
    {},
    false,
  ],
  [
    "rule without conditions applies",
    { ...base, targeting: [{ conditions: [], value: true }] },
    {},
    true,
  ],
  [
    "and rule needs every condition",
    {
      ...base,
      targeting: [
        {
          conditions: [
            { property: "email", operator: "ends_with", value: "@shorted.com.au" },
            { property: "userId", operator: "equals", value: "u1" },
          ],
          value: true,
        },
      ],
    },
    { email: "a@shorted.com.au", userId: "u2" },
    false,
  ],
  [
    "or rule needs one condition",
    {
      ...base,
      targeting: [
        {
          conditionOperator: "or",
          conditions: [
            { property: "email", operator: "ends_with", value: "@shorted.com.au" },
            { property: "userId", operator: "equals", value: "u1" },
          ],
          value: true,
        },
      ],
    },
    { email: "a@shorted.com.au", userId: "u2" },
    true,
  ],
  ...(
    [
      ["equals", "u1", "u1", true],
      ["not_equals", "u1", "u1", false],
      ["in", ["u1", "u2"], "u2", true],
      ["not_in", ["u1", "u2"], "u3", true],
      ["in", "u1", "u1", false],
      ["contains", "shorted", "ben@shorted.com.au", true],
      ["starts_with", "ben", "ben@shorted.com.au", true],
      ["ends_with", ".au", "ben@shorted.com.au", true],
      ["regex", ".*", "x", false],
    ] as Array<[string, unknown, string, boolean]>
  ).map(
    ([operator, value, actual, expected]): Case => [
      `operator ${operator} ${JSON.stringify(value)} vs ${actual}`,
      { ...base, targeting: [{ conditions: [{ property: "p", operator, value }], value: true }] },
      { p: actual },
      expected,
    ],
  ),
  [
    "missing property never matches",
    { ...base, targeting: [{ conditions: [{ property: "email", operator: "not_equals", value: "x" }], value: true }] },
    {},
    false,
  ],
  [
    "rollout 0 skips the rule",
    { ...base, targeting: [{ conditions: [], rolloutPercentage: 0, value: true }] },
    { targetingKey: "u1" },
    false,
  ],
  [
    "rollout 100 applies the rule",
    { ...base, targeting: [{ conditions: [], rolloutPercentage: 100, value: true }] },
    { targetingKey: "u1" },
    true,
  ],
  [
    "first matching rule wins",
    {
      ...base,
      targeting: [
        { conditions: [{ property: "p", operator: "equals", value: "a" }], value: false },
        { conditions: [], value: true },
      ],
    },
    { p: "a" },
    false,
  ],
  [
    "rule with a non-boolean value falls through to the default",
    { ...base, defaultValue: true, targeting: [{ conditions: [], value: "x" }] },
    {},
    true,
  ],
];

describe("evaluateFlaggrBooleanLocally", () => {
  // Every row passes five arguments: a four-argument row would hand jest's
  // `done` callback to a five-parameter test.
  const rows = CASES.map(([name, flag, ctx, expected, fallback]) => [name, flag, ctx, expected, fallback ?? false] as const);
  it.each(rows)("%s", (_name, flag, ctx, expected, fallback) => {
    expect(evaluateFlaggrBooleanLocally(flag, ctx, fallback)).toBe(expected);
    expect(worker.evaluateFlaggrBooleanLocally(flag, ctx, fallback)).toBe(expected);
  });

  it("splits a percentage rollout by targeting key exactly as the worker does", () => {
    const flag: FlaggrFlag = { ...base, targeting: [{ conditions: [], rolloutPercentage: 30, value: true }] };
    let on = 0;
    for (let i = 0; i < 1000; i += 1) {
      const ctx = { targetingKey: `user-${i}` };
      const ours = evaluateFlaggrBooleanLocally(flag, ctx);
      expect(ours).toBe(worker.evaluateFlaggrBooleanLocally(flag, ctx));
      if (ours) on += 1;
    }
    // FNV-1a buckets are close to uniform.
    expect(on).toBeGreaterThan(240);
    expect(on).toBeLessThan(360);
  });

  it("buckets match the worker's FNV-1a", () => {
    for (const seed of ["", "web-ui-uplift:", "web-ui-uplift:user-1", "ben@shorted.com.au", "日本"]) {
      expect(rolloutBucket(seed)).toBe(worker.rolloutBucket(seed));
    }
    expect(rolloutBucket(undefined)).toBe(rolloutBucket(""));
  });
});

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

describe("readFlaggrConfig", () => {
  it("needs both the key and the service id", () => {
    expect(readFlaggrConfig({})).toBeNull();
    expect(readFlaggrConfig({ FLAGGR_API_KEY: "k" })).toBeNull();
    expect(readFlaggrConfig({ FLAGGR_SERVICE_ID: "s" })).toBeNull();
    expect(readFlaggrConfig({ FLAGGR_API_KEY: "  ", FLAGGR_SERVICE_ID: "s" })).toBeNull();
  });

  it("defaults the environment and the URL, and trims", () => {
    expect(readFlaggrConfig({ FLAGGR_API_KEY: " k ", FLAGGR_SERVICE_ID: " s " })).toEqual({
      apiKey: "k",
      serviceId: "s",
      environment: "production",
      apiUrl: "https://flaggr.dev",
    });
    expect(
      readFlaggrConfig({
        FLAGGR_API_KEY: "k",
        FLAGGR_SERVICE_ID: "s",
        FLAGGR_ENVIRONMENT: "preview",
        FLAGGR_API_URL: "https://flaggr.test///",
      }),
    ).toMatchObject({ environment: "preview", apiUrl: "https://flaggr.test" });
  });
});

// ---------------------------------------------------------------------------
// The snapshot client
// ---------------------------------------------------------------------------

const CONFIG: FlaggrConfig = {
  apiKey: "fgr_secret",
  serviceId: "svc web",
  environment: "production",
  apiUrl: "https://flaggr.test",
};

function snapshotResponse(flags: unknown[] = [base], etag = '"rev-1"') {
  return new Response(JSON.stringify({ flags }), { status: 200, headers: { ETag: etag } });
}

const realFetch = global.fetch;
let fetchMock: jest.Mock;
let clock: number;

beforeEach(() => {
  resetFlaggrSnapshotCache();
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  clock = 1_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
});

afterEach(() => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
});

describe("getFlaggrSnapshot", () => {
  it("returns null without fetching when unconfigured", async () => {
    expect(await getFlaggrSnapshot({ config: null })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches the service snapshot with the bearer key and indexes flags by key", async () => {
    fetchMock.mockResolvedValue(snapshotResponse([base, { key: "other", enabled: true }, { nokey: 1 }]));
    const snap = await getFlaggrSnapshot({ config: CONFIG });
    expect(snap?.flags["web-ui-uplift"]).toEqual(base);
    expect(Object.keys(snap!.flags).sort()).toEqual(["other", "web-ui-uplift"]);
    expect(snap?.etag).toBe('"rev-1"');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://flaggr.test/api/sdk/v1/flags?serviceId=svc%20web&environment=production");
    expect(init.method).toBe("GET");
    expect(init.headers.Authorization).toBe("Bearer fgr_secret");
    expect(init.headers["If-None-Match"]).toBeUndefined();
  });

  it("serves a fresh snapshot from memory within the TTL", async () => {
    fetchMock.mockResolvedValue(snapshotResponse());
    const first = await getFlaggrSnapshot({ config: CONFIG });
    clock += 29_000;
    const second = await getFlaggrSnapshot({ config: CONFIG, now: clock });
    expect(second).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("serves a stale snapshot at once and refreshes it in the background with its ETag", async () => {
    fetchMock.mockResolvedValueOnce(snapshotResponse());
    const first = await getFlaggrSnapshot({ config: CONFIG });

    let release!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (release = r)));
    clock += 31_000;
    const waitUntil = jest.fn();
    const stale = await getFlaggrSnapshot({ config: CONFIG, waitUntil });
    expect(stale).toBe(first);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[1][1].headers["If-None-Match"]).toBe('"rev-1"');

    release(new Response(null, { status: 304 }));
    await waitUntil.mock.calls[0][0];
    const refreshed = await getFlaggrSnapshot({ config: CONFIG });
    expect(refreshed?.fetchedAt).toBe(clock);
    expect(refreshed?.flags).toEqual(first?.flags);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("never serves a snapshot older than the maximum staleness", async () => {
    fetchMock.mockResolvedValueOnce(snapshotResponse());
    await getFlaggrSnapshot({ config: CONFIG });
    clock += FLAGGR_SNAPSHOT_MAX_STALE_MS + 1;
    fetchMock.mockResolvedValueOnce(new Response("down", { status: 503 }));
    expect(await getFlaggrSnapshot({ config: CONFIG })).toBeNull();
  });

  it("shares one fetch between concurrent requests (single flight)", async () => {
    let release!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (release = r)));
    const a = getFlaggrSnapshot({ config: CONFIG, coldStartWaitMs: 1_000 });
    const b = getFlaggrSnapshot({ config: CONFIG, coldStartWaitMs: 1_000 });
    release(snapshotResponse());
    const [snapA, snapB] = await Promise.all([a, b]);
    expect(snapA).toBe(snapB);
    expect(snapA).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives up after the cold-start wait and lets the fetch finish for later requests", async () => {
    jest.useFakeTimers({ doNotFake: ["Date"] });
    try {
      let release!: (r: Response) => void;
      fetchMock.mockReturnValue(new Promise<Response>((r) => (release = r)));
      const waitUntil = jest.fn();
      const pending = getFlaggrSnapshot({ config: CONFIG, waitUntil });
      await Promise.resolve();
      jest.advanceTimersByTime(FLAGGR_COLD_START_WAIT_MS);
      expect(await pending).toBeNull();
      expect(waitUntil).toHaveBeenCalledTimes(1);

      release(snapshotResponse());
      await waitUntil.mock.calls[0][0];
      expect(await getFlaggrSnapshot({ config: CONFIG })).not.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("passes a timeout signal to the fetch", async () => {
    fetchMock.mockResolvedValue(snapshotResponse());
    await getFlaggrSnapshot({ config: CONFIG });
    const init = fetchMock.mock.calls[0][1];
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      expect(init.signal).toBeDefined();
    }
  });

  it("returns null on a timeout or network error and cools down before trying again", async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
    expect(await getFlaggrSnapshot({ config: CONFIG })).toBeNull();

    clock += FLAGGR_ERROR_COOLDOWN_MS - 1;
    expect(await getFlaggrSnapshot({ config: CONFIG })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    clock += 2;
    fetchMock.mockResolvedValueOnce(snapshotResponse());
    expect(await getFlaggrSnapshot({ config: CONFIG })).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps serving the last snapshot through an outage, within the maximum staleness", async () => {
    fetchMock.mockResolvedValueOnce(snapshotResponse());
    const first = await getFlaggrSnapshot({ config: CONFIG });
    clock += 60_000;
    fetchMock.mockResolvedValueOnce(new Response("down", { status: 503 }));
    const waitUntil = jest.fn();
    expect(await getFlaggrSnapshot({ config: CONFIG, waitUntil })).toBe(first);
    await waitUntil.mock.calls[0][0];
    // In the cooldown: no fetch, still the old snapshot.
    clock += 1_000;
    expect(await getFlaggrSnapshot({ config: CONFIG, waitUntil })).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([404, 405])("stops asking for five minutes after a %i", async (status) => {
    fetchMock.mockResolvedValue(new Response("", { status }));
    expect(await getFlaggrSnapshot({ config: CONFIG })).toBeNull();
    clock += FLAGGR_SNAPSHOT_MAX_STALE_MS - 1;
    expect(await getFlaggrSnapshot({ config: CONFIG })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    clock += 2;
    await getFlaggrSnapshot({ config: CONFIG });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats a body without a flags array as unsupported", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ value: true }), { status: 200 }));
    expect(await getFlaggrSnapshot({ config: CONFIG })).toBeNull();
    expect(await getFlaggrSnapshot({ config: CONFIG })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never throws, even when fetch itself throws synchronously or waitUntil does", async () => {
    fetchMock.mockImplementation(() => {
      throw new Error("boom");
    });
    await expect(getFlaggrSnapshot({ config: CONFIG })).resolves.toBeNull();

    resetFlaggrSnapshotCache();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(snapshotResponse());
    await getFlaggrSnapshot({ config: CONFIG });
    clock += 31_000;
    fetchMock.mockResolvedValueOnce(snapshotResponse());
    const throwingWaitUntil = () => {
      throw new Error("no context");
    };
    await expect(getFlaggrSnapshot({ config: CONFIG, waitUntil: throwingWaitUntil })).resolves.not.toBeNull();
  });

  it("keeps separate snapshots per service and environment", async () => {
    fetchMock.mockImplementation(async () => snapshotResponse());
    await getFlaggrSnapshot({ config: CONFIG });
    await getFlaggrSnapshot({ config: { ...CONFIG, environment: "preview" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain("environment=preview");
  });
});
