import { freePlace } from "../dashboard-placement";

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

// Every new widget went to the top left and pushed the others down, with a gap beside it.
describe("the place of a new widget", () => {
  it("is the top left of an empty dashboard", () => {
    expect(freePlace([], { w: 6, h: 8 })).toEqual({ x: 0, y: 0 });
  });

  it("is beside the others where there is room", () => {
    expect(freePlace([box(0, 0, 5, 14)], { w: 6, h: 8 })).toEqual({ x: 5, y: 0 });
  });

  it("is a gap that it fits in, before the end", () => {
    const placed = [box(0, 0, 12, 4), box(0, 4, 6, 8), box(0, 12, 12, 4)];
    expect(freePlace(placed, { w: 6, h: 8 })).toEqual({ x: 6, y: 4 });
    expect(freePlace(placed, { w: 6, h: 9 })).toEqual({ x: 0, y: 16 });
  });

  it("is under the others when their rows are full", () => {
    expect(freePlace([box(0, 0, 5, 14), box(5, 0, 7, 14)], { w: 6, h: 8 })).toEqual({ x: 0, y: 14 });
  });
});
