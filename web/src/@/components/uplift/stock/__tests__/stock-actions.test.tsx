import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StockActions } from "../stock-actions";

const push = jest.fn();
let session: { user: { id: string } } | null = null;
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
jest.mock("next-auth/react", () => ({
  useSession: () => ({
    data: session,
    status: session ? "authenticated" : "unauthenticated",
  }),
}));
jest.mock("~/app/actions/favourites", () => ({ listFavourites: () => Promise.resolve(["CSL"]) }));
const save = jest.fn<Promise<unknown>, [string, RequestInit]>();
global.fetch = save as never;
const saved = (codes: string[]) => ({ ok: true, json: () => Promise.resolve({ codes }) });
const sent = () => save.mock.calls.map(([, { body }]) => JSON.parse(body as string) as unknown);

const show = () =>
  render(<StockActions code="GMD" name="Genesis Minerals" alertHref="/alerts?stock=GMD" />);
const star = () => screen.getByRole("button", { name: "Favourite GMD" });

test("the three actions are icons with names, and a visitor's star leads to sign-in", async () => {
  show();
  expect(screen.getByRole("link", { name: "Set an alert for GMD" })).toHaveAttribute(
    "href",
    "/alerts?stock=GMD",
  );
  expect(screen.getByRole("button", { name: "Share GMD" })).toBeInTheDocument();
  await userEvent.click(star());
  expect(push).toHaveBeenCalledWith("/signin?callbackUrl=%2Fshorts%2FGMD");
  expect(save).not.toHaveBeenCalled();
});

test("a member's star fills at once, and empties again when it did not save", async () => {
  session = { user: { id: "u1" } };
  save.mockResolvedValueOnce(saved(["CSL", "GMD"])).mockResolvedValueOnce({ ok: false });
  show();
  await userEvent.click(star());
  expect(star()).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("status")).toHaveTextContent("Added to favourites");
  expect(sent()).toEqual([{ code: "GMD", on: true }]);
  // Leaving the page at once must not lose it.
  expect(save).toHaveBeenCalledWith("/api/favourites", expect.objectContaining({ method: "PUT", keepalive: true }));

  await userEvent.click(star());
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("did not save"));
  expect(star()).toHaveAttribute("aria-pressed", "true");
});

test("two quick presses are saved one after the other", async () => {
  session = { user: { id: "u1" } };
  save.mockReset();
  let finish: (value: unknown) => void = () => undefined;
  save.mockReturnValueOnce(new Promise((resolve) => (finish = resolve))).mockResolvedValueOnce(saved(["CSL", "GMD"]));
  show();
  await waitFor(() => expect(star()).toHaveAttribute("aria-pressed", "true"));
  await userEvent.click(star());
  await userEvent.click(star());
  expect(sent()).toEqual([{ code: "GMD", on: false }]);
  finish(saved(["CSL"]));
  await waitFor(() => expect(sent()).toEqual([{ code: "GMD", on: false }, { code: "GMD", on: true }]));
  expect(star()).toHaveAttribute("aria-pressed", "true");
});

test("closing the share window gives the keyboard back to the share button", async () => {
  window.matchMedia = jest.fn().mockReturnValue({ matches: false }) as never;
  show();
  const share = screen.getByRole("button", { name: "Share GMD" });
  await userEvent.click(share);
  await screen.findByRole("dialog", {}, { timeout: 5000 });
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(share).toHaveFocus());
});
