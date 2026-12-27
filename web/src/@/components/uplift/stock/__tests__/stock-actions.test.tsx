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
const mockSet = jest.fn();
jest.mock("~/app/actions/favourites", () => ({
  listFavourites: () => Promise.resolve(["CSL"]),
  setFavourite: (...args: unknown[]) => mockSet(...args) as unknown,
}));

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
  expect(mockSet).not.toHaveBeenCalled();
});

test("a member's star fills at once, and empties again when it did not save", async () => {
  session = { user: { id: "u1" } };
  mockSet.mockResolvedValueOnce(["CSL", "GMD"]).mockResolvedValueOnce(null);
  show();
  await userEvent.click(star());
  expect(star()).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("status")).toHaveTextContent("Added to favourites");
  expect(mockSet).toHaveBeenCalledWith("GMD", true);

  await userEvent.click(star());
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("did not save"));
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
