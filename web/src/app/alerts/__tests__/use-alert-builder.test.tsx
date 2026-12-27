import { act, renderHook } from "@testing-library/react";
import { useAlertBuilder } from "../use-alert-builder";

jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock("~/app/actions/alerts", () => ({
  createAlertMonitor: jest.fn().mockResolvedValue({ ok: false, error: "Unknown ASX code" }),
}));

test("what was wrong with one alert is not said of the next", async () => {
  const { result } = renderHook(() => useAlertBuilder({ initialStock: "ZZZ" }));
  await act(() => result.current.handleSave());
  expect(result.current.saveError).toBe("Unknown ASX code");
  act(() => result.current.setScope("industry"));
  expect(result.current.saveError).toBeNull();
});
