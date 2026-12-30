/// <reference types="jest" />
import { fireEvent, render, screen } from "@testing-library/react";

const report = jest.fn();
jest.mock("~/@/lib/analytics-events", () => ({
  reportFlaggrError: (...args: unknown[]) => report(...args),
}));
const reload = jest.fn();
jest.mock("~/@/lib/stale-build", () => {
  const real = jest.requireActual<typeof import("~/@/lib/stale-build")>("~/@/lib/stale-build");
  return { ...real, reloadForNewBuild: () => real.reloadForNewBuild(reload) };
});

import { usePageError } from "../use-page-error";
import { isStaleBuildError } from "~/@/lib/stale-build";

const missing = () =>
  Object.assign(new Error("Loading chunk 123 failed.\n(error: https://x/_next/123.js)"), {
    name: "ChunkLoadError",
  });

const retry = jest.fn();
function Page({ error }: { error: Error }) {
  const tryAgain = usePageError(error, { boundary: "app-error", label: "Caught:" }, retry);
  return <button onClick={tryAgain}>Try again</button>;
}

describe("an error page", () => {
  let online: jest.SpyInstance;
  beforeEach(() => {
    window.sessionStorage.clear();
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    online = jest.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
  });
  afterEach(() => jest.restoreAllMocks());

  it("loads the page anew, once, when a release has replaced the one it came from", () => {
    render(<Page error={missing()} />).unmount();
    expect(report).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    // Still missing after the reload: the visitor reads the error page.
    render(<Page error={missing()} />);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does so again for a later release", () => {
    render(<Page error={missing()} />).unmount();
    const now = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(now + 6 * 60 * 1000);
    render(<Page error={missing()} />);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("stays on the page while offline", () => {
    online.mockReturnValue(false);
    render(<Page error={missing()} />);
    expect(reload).not.toHaveBeenCalled();
  });

  it("stays where it could not remember that it had reloaded", () => {
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<Page error={missing()} />);
    expect(reload).not.toHaveBeenCalled();
  });

  it("tries again in place for any other fault", () => {
    render(<Page error={new Error("boom")} />);
    fireEvent.click(screen.getByRole("button"));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(expect.any(Error), {
      boundary: "app-error",
      digest: undefined,
    });
  });

  it.each([
    [missing(), true],
    [new Error("Loading CSS chunk 9 failed."), true],
    [new TypeError("Failed to fetch dynamically imported module: https://x/a.js"), true],
    [new Error("Failed to fetch"), false],
    ["ChunkLoadError", false],
  ])("knows a missing file from another fault: %s", (error, stale) => {
    expect(isStaleBuildError(error)).toBe(stale);
  });
});
