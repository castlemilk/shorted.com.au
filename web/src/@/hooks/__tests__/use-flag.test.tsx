import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { useSession } from "next-auth/react";
import type { ReactNode } from "react";
import { useFlag } from "../use-flag";

jest.mock("next-auth/react", () => ({ useSession: jest.fn() }));

const session = (status: string, id?: string) =>
  (useSession as jest.Mock).mockReturnValue({ status, data: id ? { user: { id } } : null });
// The types only let through what the registry has.
const useAnyFlag = useFlag as (key: string, options?: { until?: boolean; ask?: boolean }) => boolean;

describe("useFlag", () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();
  let client: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    client = new QueryClient();
    global.fetch = fetchMock;
    fetchMock.mockReset().mockResolvedValue({ ok: true, json: () => Promise.resolve({ on: ["one"] }) });
    session("authenticated", "u1");
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("is off until the answer comes, then what the server said, in one request", async () => {
    const { result } = renderHook(() => [useAnyFlag("one"), useAnyFlag("two")], { wrapper });
    expect(result.current).toEqual([false, false]);
    await waitFor(() => expect(result.current).toEqual([true, false]));
    expect(fetchMock.mock.calls).toEqual([["/api/flags"]]);
  });

  it("does not carry one member's answer to the next", async () => {
    const { result, rerender } = renderHook(() => useAnyFlag("one"), { wrapper });
    await waitFor(() => expect(result.current).toBe(true));
    fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve({ on: [] }) });
    session("unauthenticated");
    rerender();
    expect(result.current).toBe(false);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(result.current).toBe(false);
  });

  it("waits for the session, and stays off when the request fails", async () => {
    session("loading");
    const { result, rerender } = renderHook(() => useAnyFlag("one"), { wrapper });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue({ ok: false, status: 503 });
    session("unauthenticated");
    rerender();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(false);
  });

  it("asks nothing until told to, and draws what it is told to until the answer comes", async () => {
    const { result, rerender } = renderHook(
      ({ ask }) => [useAnyFlag("one", { until: true, ask }), useAnyFlag("two", { until: true, ask })],
      { wrapper, initialProps: { ask: false } },
    );
    expect(result.current).toEqual([true, true]);
    expect(fetchMock).not.toHaveBeenCalled();
    rerender({ ask: true });
    await waitFor(() => expect(result.current).toEqual([true, false]));
  });

  it("keeps drawing that when the request fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 });
    const { result } = renderHook(() => useAnyFlag("one", { until: true }), { wrapper });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(true);
  });
});
