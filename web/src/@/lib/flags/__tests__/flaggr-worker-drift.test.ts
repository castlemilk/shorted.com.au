import { readFileSync } from "fs";
import { resolve } from "path";

import {
  FLAGGR_FETCH_TIMEOUT_MS,
  flaggrRefreshLockMs,
  getFlaggrSnapshot,
  resetFlaggrSnapshotCache,
  type FlaggrConfig,
} from "../flaggr";

// The snapshot fetch as the edge worker does it since 1a737d802 (#1220, #1221):
// unread bodies are cancelled, and a refresh holds its slot for a bounded time.
// flaggr.test.ts holds the evaluator to the worker; this holds the fetch.

const WORKER = resolve(__dirname, "../../../../../../services/edge-worker/worker.js");

function workerSnapshotFetch(): string {
  const source = readFileSync(WORKER, "utf8");
  const start = source.indexOf("async function fetchFlaggrEdgeSnapshot(");
  const end = source.indexOf("\n}\n", start);
  if (start < 0 || end < 0) throw new Error("worker.js no longer has fetchFlaggrEdgeSnapshot");
  return source.slice(start, end);
}

const CONFIG: FlaggrConfig = {
  apiKey: "fgr_secret",
  serviceId: "svc",
  environment: "production",
  apiUrl: "https://flaggr.test",
};

const realFetch = global.fetch;
let fetchMock: jest.Mock;
let clock: number;

beforeEach(() => {
  resetFlaggrSnapshotCache();
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  clock = 2_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
});

afterEach(() => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
});

/** A response whose body records whether it was cancelled. */
function trackedResponse(status: number, init: { etag?: string } = {}) {
  const cancel = jest.fn(() => Promise.resolve());
  const response = {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(init.etag ? { etag: init.etag } : {}),
    body: { cancel },
    json: () => Promise.resolve({ flags: [{ key: "web-ui-uplift", enabled: true }] }),
  } as unknown as Response;
  return { response, cancel };
}

describe("the worker's snapshot fetch, as ported", () => {
  it("still cancels unread bodies and bounds its refresh lock the same way", () => {
    const fetchBlock = workerSnapshotFetch();
    // 404/405, 304 and any other non-2xx: three cancels. If this count moves,
    // re-read the worker and port the change to flaggr.ts.
    expect(fetchBlock.match(/resp\.body\.cancel\(\)/g)).toHaveLength(3);
    expect(fetchBlock).toContain("const refreshLockMs = Math.max(timeoutMs + 1_000, 5_000);");
    expect(flaggrRefreshLockMs(FLAGGR_FETCH_TIMEOUT_MS)).toBe(5_000);
    expect(flaggrRefreshLockMs(9_000)).toBe(10_000);
  });

  it.each([404, 405, 503])("cancels the body of a %s it does not read", async (status) => {
    const { response, cancel } = trackedResponse(status);
    fetchMock.mockResolvedValueOnce(response);
    expect(await getFlaggrSnapshot({ config: CONFIG })).toBeNull();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("cancels the body of a 304 and keeps the snapshot it revalidated", async () => {
    const first = trackedResponse(200, { etag: '"rev-1"' });
    fetchMock.mockResolvedValueOnce(first.response);
    const snapshot = await getFlaggrSnapshot({ config: CONFIG });
    expect(snapshot).not.toBeNull();
    expect(first.cancel).not.toHaveBeenCalled();

    const notModified = trackedResponse(304);
    fetchMock.mockResolvedValueOnce(notModified.response);
    clock += 31_000;
    const waitUntil = jest.fn();
    await getFlaggrSnapshot({ config: CONFIG, waitUntil });
    await waitUntil.mock.calls[0][0];
    expect(notModified.cancel).toHaveBeenCalledTimes(1);
    expect((await getFlaggrSnapshot({ config: CONFIG }))?.flags).toEqual(snapshot?.flags);
  });

  it("lets a new fetch start once a fetch that never settles has outlived its slot", async () => {
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => undefined));
    expect(await getFlaggrSnapshot({ config: CONFIG, coldStartWaitMs: 1 })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Inside the slot: the hung fetch is shared, no second call.
    clock += flaggrRefreshLockMs(FLAGGR_FETCH_TIMEOUT_MS) - 1;
    expect(await getFlaggrSnapshot({ config: CONFIG, coldStartWaitMs: 1 })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Past it: a fresh fetch, whose answer is used.
    clock += 1;
    fetchMock.mockResolvedValueOnce(trackedResponse(200).response);
    expect(await getFlaggrSnapshot({ config: CONFIG, coldStartWaitMs: 1_000 })).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("frees the slot when fetch throws synchronously, so the cooldown alone decides the retry", async () => {
    fetchMock.mockImplementationOnce(() => {
      throw new TypeError("boom");
    });
    // A 9 s timeout holds the slot for 10 s, longer than the 5 s cooldown.
    expect(await getFlaggrSnapshot({ config: CONFIG, timeoutMs: 9_000 })).toBeNull();
    clock += 5_001; // past the error cooldown, inside what would have been the slot
    fetchMock.mockResolvedValueOnce(trackedResponse(200).response);
    expect(await getFlaggrSnapshot({ config: CONFIG })).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
