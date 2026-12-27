/** @jest-environment node */
import { auth } from "@/auth";
import { adminDb } from "@/lib/firebase-admin-db";
import { listFavourites, setFavourite } from "../favourites";
import { addToWatchlist, removeFromWatchlist } from "../portfolio";

jest.mock("@/auth", () => ({ auth: jest.fn() }));
jest.mock("@/lib/firebase-admin-db", () => ({ adminDb: { collection: jest.fn() } }));
jest.mock("@/lib/firestore-cost", () => ({
  withFirestoreCost: (_: unknown, run: () => unknown) => run(),
}));
jest.mock("../portfolio", () => ({ addToWatchlist: jest.fn(), removeFromWatchlist: jest.fn() }));

const get = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  (auth as jest.Mock).mockResolvedValue({ user: { id: "u1" } });
  (adminDb.collection as jest.Mock).mockReturnValue({ doc: () => ({ get }) });
  get.mockResolvedValue({
    data: () => ({ items: [{ symbol: "BHP", addedAt: { toDate: () => new Date() } }, {}] }),
  });
});

test("only codes leave the server, and a visitor has none", async () => {
  expect(await listFavourites()).toEqual(["BHP"]);
  (auth as jest.Mock).mockResolvedValue(null);
  expect(await listFavourites()).toEqual([]);
});

test("a stock is added and removed once, and answers the list as it now is", async () => {
  expect(await setFavourite("GMD", true)).toEqual(["BHP", "GMD"]);
  expect(addToWatchlist).toHaveBeenCalledWith("GMD");
  expect(await setFavourite("BHP", true)).toEqual(["BHP"]);
  expect(addToWatchlist).toHaveBeenCalledTimes(1);
  expect(await setFavourite("BHP", false)).toEqual([]);
  expect(removeFromWatchlist).toHaveBeenCalledWith("BHP");
});

test("what is not a stock code is never written, and a failed write says so", async () => {
  expect(await setFavourite("../x", true)).toBeNull();
  expect(get).not.toHaveBeenCalled();
  (addToWatchlist as jest.Mock).mockRejectedValue(new Error("down"));
  expect(await setFavourite("GMD", true)).toBeNull();
});
