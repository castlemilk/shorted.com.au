import { reportFlaggrError } from "../analytics-events";

jest.mock("../analytics-host", () => ({
  canCollectAnalytics: jest.fn(() => true),
}));

import { canCollectAnalytics } from "../analytics-host";
const mockCanCollect = canCollectAnalytics as jest.MockedFunction<typeof canCollectAnalytics>;

describe("reportFlaggrError", () => {
  beforeEach(() => {
    mockCanCollect.mockReturnValue(true);
    Object.defineProperty(window.navigator, "doNotTrack", {
      value: "0",
      configurable: true,
    });
    delete (window as unknown as { __FLAGGR_ERROR_QUEUE__?: unknown[] }).__FLAGGR_ERROR_QUEUE__;
  });

  afterEach(() => {
    delete (window as unknown as { __FLAGGR_ERROR_QUEUE__?: unknown[] }).__FLAGGR_ERROR_QUEUE__;
  });

  it("dispatches flaggr:error and does not queue when collector consumes it", () => {
    const received: unknown[] = [];
    const listener = (e: Event) => {
      e.preventDefault();
      received.push((e as CustomEvent).detail);
    };
    window.addEventListener("flaggr:error", listener);
    try {
      reportFlaggrError(new TypeError("Boom"), {
        boundary: "app-error",
        digest: "dig_42",
      });
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({
        error: { name: "TypeError", message: "Boom" },
        boundary: "app-error",
        digest: "dig_42",
        handled: true,
      });
      expect((window as unknown as { __FLAGGR_ERROR_QUEUE__?: unknown[] }).__FLAGGR_ERROR_QUEUE__).toBeUndefined();
    } finally {
      window.removeEventListener("flaggr:error", listener);
    }
  });

  it("buffers up to 5 early errors when the async collector has not loaded yet", () => {
    for (let i = 0; i < 7; i++) {
      reportFlaggrError(new Error(`Early ${i}`), { boundary: "widget:top-shorts" });
    }
    const queue = (window as unknown as { __FLAGGR_ERROR_QUEUE__?: Array<{ error: { message: string } }> })
      .__FLAGGR_ERROR_QUEUE__;
    expect(queue).toHaveLength(5);
    expect(queue?.[0]?.error.message).toBe("Early 0");
    expect(queue?.[4]?.error.message).toBe("Early 4");
  });

  it("is a silent no-op off production hosts or when DNT is enabled", () => {
    mockCanCollect.mockReturnValue(false);
    reportFlaggrError(new Error("Local dev error"), { boundary: "app-error" });
    expect((window as unknown as { __FLAGGR_ERROR_QUEUE__?: unknown[] }).__FLAGGR_ERROR_QUEUE__).toBeUndefined();

    mockCanCollect.mockReturnValue(true);
    Object.defineProperty(window.navigator, "doNotTrack", {
      value: "1",
      configurable: true,
    });
    reportFlaggrError(new Error("DNT error"), { boundary: "app-error" });
    expect((window as unknown as { __FLAGGR_ERROR_QUEUE__?: unknown[] }).__FLAGGR_ERROR_QUEUE__).toBeUndefined();
  });
});
