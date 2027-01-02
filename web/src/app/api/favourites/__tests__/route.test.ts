/** @jest-environment node */
import { NextRequest } from "next/server";
import { setFavourite } from "~/app/actions/favourites";
import { isFlagOn } from "~/@/lib/flags/read";
import { auth } from "~/server/auth";
import { PUT } from "../route";

jest.mock("~/server/auth", () => ({ auth: jest.fn() }));
jest.mock("~/app/actions/favourites", () => ({ setFavourite: jest.fn() }));
jest.mock("~/@/lib/flags/read", () => ({ isFlagOn: jest.fn() }));

const put = (body: string) => PUT(new NextRequest("http://localhost/api/favourites", { method: "PUT", body }));
beforeEach(() => {
  jest.clearAllMocks();
  (auth as jest.Mock).mockResolvedValue({ user: { id: "u1" } });
  (isFlagOn as jest.Mock).mockResolvedValue(true);
});

test("it is not there for a member without the redesign", async () => {
  (isFlagOn as jest.Mock).mockResolvedValue(false);
  expect((await put('{"code":"GMD","on":true}')).status).toBe(404);
  expect(isFlagOn).toHaveBeenCalledWith("web-ui-uplift", expect.objectContaining({ userId: "u1" }));
  expect(setFavourite).not.toHaveBeenCalled();
});

test("a visitor saves nothing", async () => {
  (auth as jest.Mock).mockResolvedValue(null);
  expect((await put('{"code":"GMD","on":true}')).status).toBe(401);
  expect(setFavourite).not.toHaveBeenCalled();
});

test("a member's stock is saved, and the answer is the list as it now is", async () => {
  (setFavourite as jest.Mock).mockResolvedValue(["BHP", "GMD"]);
  const response = await put('{"code":"GMD","on":true}');
  expect(setFavourite).toHaveBeenCalledWith("GMD", true);
  expect(await response.json()).toEqual({ codes: ["BHP", "GMD"] });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});

test("what is no request is refused, and what was not saved says so", async () => {
  for (const body of ["", "null", '{"code":1,"on":true}', '{"code":"GMD"}']) expect((await put(body)).status).toBe(400);
  expect(setFavourite).not.toHaveBeenCalled();
  (setFavourite as jest.Mock).mockResolvedValue(null);
  expect((await put('{"code":"GMD","on":false}')).status).toBe(503);
});
