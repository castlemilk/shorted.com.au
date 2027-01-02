import { renderHook } from "@testing-library/react";
import { lettersWide } from "~/@/mocks/inter-widths";
import { useRuler } from "../flow/flow-stage";

afterEach(() => jest.restoreAllMocks());

it("measures the digits of a name as wide as the boxes set them", () => {
  jest
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue({ measureText: (text: string) => ({ width: lettersWide(text) }) } as unknown as RenderingContext);
  const { result } = renderHook(() => useRuler(document.body));
  // A canvas gives the 1 a width of its own, and the name then ran over its box.
  expect(lettersWide("12 other industries")).toBeLessThan(lettersWide("00 other industries"));
  expect(result.current("12 other industries")).toBe(result.current("00 other industries"));
});
