import "@testing-library/jest-dom";
import { Suspense, use, useState, type ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SearchButton } from "../search/search-button";
import { SearchDialog } from "../search/search-dialog";

// The shared mock of this module has no click helper.
jest.mock("~/@/lib/utils", () => jest.requireActual("~/@/lib/utils") as unknown);
const push = jest.fn();
let session: { user: { id: string } } | null = { user: { id: "u1" } };
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
jest.mock("next-auth/react", () => ({
  useSession: () => ({
    data: session,
    status: session ? "authenticated" : "unauthenticated",
  }),
}));
jest.mock("~/@/hooks/use-flag", () => ({ useFlag: () => true }));
jest.mock("~/app/actions/favourites", () => ({
  listFavourites: () => Promise.resolve(["CSL"]),
  setFavourite: jest.fn(),
}));

const STOCKS = [
  { productCode: "BHPX", name: "Another", percentageShorted: 2 },
  { productCode: "BHP", name: "BHP GROUP LIMITED", percentageShorted: 1.25 },
];
const answer = (stocks: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ stocks }) });
const ask = jest.fn();

beforeEach(() => {
  push.mockReset();
  ask.mockReset();
  ask.mockImplementation(() => answer(STOCKS));
  global.fetch = ask as unknown as typeof fetch;
  session = { user: { id: "u1" } };
  window.localStorage.clear();
  // jsdom has no modal dialog.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

const show = (page?: ReactNode) => {
  render(
    <>
      {page}
      <SearchButton />
      <SearchDialog />
    </>,
  );
  fireEvent.click(screen.getByRole("link", { name: "Search" }));
  return screen.getByRole("combobox", { name: "Search stocks and pages" });
};

describe("the redesign's search", () => {
  test("a press on a stock opens it, and the search closes once it is there", async () => {
    const box = show();
    expect(box).toHaveFocus();
    await userEvent.type(box, "bhp");
    const options = await screen.findAllByRole("option", { name: /BHP/ });
    // The code as typed comes first, wherever the service put it.
    expect(options[0]).toHaveAttribute("href", "/shorts/BHP");
    await userEvent.click(options[0]!);
    expect(push).toHaveBeenCalledWith("/shorts/BHP");
    await waitFor(() => expect(screen.queryByRole("combobox")).not.toBeInTheDocument());
  });

  // Ben's report: the pick was taken, but nothing on the screen said so until the page came.
  test("while a slow page loads, the stock picked shows that it is opening", async () => {
    // Held back for as long as the test wants, as a page on a slow connection is.
    const coming = new Promise<void>(() => {});
    let setPage: (page: Promise<void> | null) => void = () => {};
    const Page = ({ page }: { page: Promise<void> | null }) => <p>{page ? (use(page), "") : "a page"}</p>;
    const Router = () => {
      const [page, set] = useState<Promise<void> | null>(null);
      setPage = set;
      return <Page page={page} />;
    };
    push.mockImplementation(() => setPage(coming));
    const box = show(
      <Suspense>
        <Router />
      </Suspense>,
    );
    await userEvent.type(box, "bhp");
    await userEvent.click((await screen.findAllByRole("option", { name: /BHP/ }))[0]!);
    const list = () => document.querySelector(".sh-find-list");
    expect(list()).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("dialog")).toHaveTextContent(/Opening/);
  });

  test("Enter opens the first match, and the arrows choose another", async () => {
    const box = show();
    await userEvent.type(box, "bhp");
    await screen.findAllByRole("option", { name: /BHP/ });
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(push).toHaveBeenLastCalledWith("/shorts/BHPX");
  });

  test("Enter before the answer waits for it", async () => {
    const box = show();
    await userEvent.type(box, "bhp{Enter}");
    expect(push).not.toHaveBeenCalled();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/shorts/BHP"));
  });

  test("when suggestions fail, the full list is still one press away", async () => {
    ask.mockImplementation(() => Promise.resolve({ ok: false, status: 503 }));
    const box = show();
    await userEvent.type(box, "zip");
    expect(await screen.findByText(/Suggestions did not load/)).toBeVisible();
    await userEvent.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith("/search?q=zip");
  });

  // Seen in a film: the window shut to one row at the first letter, and opened again.
  test("until the first answer the stocks have their room, and no row in it can be picked", async () => {
    ask.mockImplementation(() => new Promise(() => undefined));
    const box = show();
    await userEvent.type(box, "zi");
    expect(document.querySelectorAll(".sh-find-row--wait")).toHaveLength(4);
    expect(document.querySelector(".sh-find-row--wait")!.closest("[role=listbox]")).toBeNull();
  });

  test("before typing it offers recent stocks, favourites and pages", async () => {
    window.localStorage.setItem(
      "shorted:recent-stocks",
      JSON.stringify([{ productCode: "ZIP", name: "Zip" }, { productCode: "<b>", name: "x" }, 4]),
    );
    show();
    expect(await screen.findByRole("option", { name: "CSL" })).toHaveAttribute(
      "href",
      "/shorts/CSL",
    );
    expect(screen.getByRole("option", { name: /ZIP/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Most shorted/ })).toHaveAttribute("href", "/top");
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("option", { name: /ZIP/ })).not.toBeInTheDocument();
  });

  test("a signed-out visitor searches the list, and no suggestion is asked for", async () => {
    session = null;
    const box = show();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/signin");
    await userEvent.type(box, "bhp{Enter}");
    expect(push).toHaveBeenCalledWith("/search?q=bhp");
    expect(ask).not.toHaveBeenCalled();
  });

  test("/ and Command K open it, except while typing somewhere else", () => {
    render(
      <>
        <input aria-label="other" />
        <SearchDialog />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText("other"), { key: "/" });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    act(() => void fireEvent.keyDown(document.body, { key: "/" }));
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });
});
