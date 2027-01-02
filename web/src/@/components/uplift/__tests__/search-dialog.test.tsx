import "@testing-library/jest-dom";
import { Suspense, use, useState, type ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SearchButton } from "../search/search-button";
import { SearchDialog } from "../search/search-dialog";

// The shared mock of this module has no click helper.
jest.mock("~/@/lib/utils", () => jest.requireActual("~/@/lib/utils") as unknown);
const push = jest.fn();
let mockPath = "/about";
let session: { user: { id: string } } | null = { user: { id: "u1" } };
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => mockPath }));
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

// The panel beside the list, and what it reads.
jest.mock("next/dynamic", () => () => jest.requireActual<typeof import("../search/look")>("../search/look").Look);
const mockRows = jest.fn();
jest.mock("../home/load-rows", () => ({ loadRows: () => mockRows() as unknown }));
const mockNamed = jest.fn();
jest.mock("../search/named", () => ({ namedStocks: (codes: string[]) => mockNamed(codes) as unknown }));
const mockMonths = jest.fn();
jest.mock("~/@/lib/client-api", () => ({ fetchStockDataClient: (code: string) => mockMonths(code) as unknown }));

const row = (rank: number, code: string, name: string, pct: number, change: number | null = 0) => ({ rank, code, name, pct, change });
const RANKED = [
  row(1, "LOT", "Lotus Resources", 16.95, 0.1),
  row(2, "LYC", "Lynas Rare Earths", 16.9, 1.2),
  row(3, "PDN", "Paladin Energy", 14.24, -3.1),
  row(4, "LTR", "Liontown", 14.53, 4.4),
];
let wide = false;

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
  wide = false;
  window.matchMedia = ((query: string) => ({
    matches: wide && query.includes("min-width"),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  mockRows.mockReset().mockResolvedValue(RANKED);
  mockNamed.mockReset().mockImplementation((codes: string[]) =>
    Promise.resolve(codes.map((code) => ({ productCode: code, name: `${code} LIMITED`, percentageShorted: 1.1 }))),
  );
  mockMonths.mockReset().mockResolvedValue(undefined);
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
  return screen.getByRole("combobox", { name: "Search companies, industries and pages" });
};

/** A row by where it leads: what is typed is marked inside its name. */
const optionTo = (href: string) => document.querySelector(`[role=option][href="${href}"]`);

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

  test("when the service is down it says so, the rest still works, and it can be asked again", async () => {
    ask.mockImplementation(() => Promise.resolve({ ok: false, status: 503 }));
    const box = show();
    await userEvent.type(box, "lyn");
    expect(await screen.findByText("Company search isn’t answering.", { selector: "b" })).toBeVisible();
    // Already here, so it is offered all the same.
    expect(optionTo("/shorts/LYC")).toHaveTextContent("Lynas Rare Earths");
    ask.mockImplementation(() => answer([{ productCode: "LYN", name: "LYN CO", percentageShorted: 1 }]));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(optionTo("/shorts/LYN")).toBeInTheDocument());
    expect(screen.queryByText("Company search isn’t answering.", { selector: "b" })).toBeNull();
  });

  test("Enter with nothing found leads to the full search", async () => {
    ask.mockImplementation(() => answer([]));
    const box = show();
    await userEvent.type(box, "zzqq");
    expect(await screen.findByText("Nothing matches “zzqq”.", { selector: "b" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Ask shorted" })).toHaveAttribute("href", "/chat");
    await userEvent.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith("/search?q=zzqq");
  });

  // Seen in a film: the window shut to one row at the first letter, and opened again.
  test("until the first answer the companies have their room, and no row in it can be picked", async () => {
    ask.mockImplementation(() => new Promise(() => undefined));
    const box = show();
    await userEvent.type(box, "zi");
    expect(document.querySelectorAll(".sh-find-row--wait")).toHaveLength(3);
    expect(document.querySelector(".sh-find-row--wait")!.closest("[role=listbox]")).toBeNull();
  });

  test("the most shorted answer before the service does", async () => {
    ask.mockImplementation(() => new Promise(() => undefined));
    const box = show();
    await screen.findByRole("option", { name: "Uranium" });
    await userEvent.type(box, "pal");
    expect(optionTo("/shorts/PDN")).toHaveTextContent(/Paladin Energy.*14.24%/);
    expect(document.querySelector(".sh-find-row--wait")).toBeNull();
  });

  test("an industry is found by its name, with its most shorted", async () => {
    ask.mockImplementation(() => answer([]));
    const box = show();
    await screen.findByRole("option", { name: "Uranium" });
    await userEvent.type(box, "uran");
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("href", "/themes/uranium");
    expect(options[0]).toHaveTextContent("Two of the 20 most shorted");
    expect(screen.getByRole("group", { name: "Most shorted in uranium" })).toHaveTextContent(/Lotus.*Paladin/);
  });

  test("before typing a member has their own stocks, with what each did", async () => {
    window.localStorage.setItem(
      "shorted:recent-stocks",
      JSON.stringify([{ productCode: "ZIP", name: "Zip" }, { productCode: "<b>", name: "x" }, 4]),
    );
    show();
    const mine = await screen.findByRole("group", { name: "Your stocks, over three months" });
    await waitFor(() => expect(mine).toHaveTextContent(/CSL.*1.10%/));
    expect(mockNamed).toHaveBeenCalledWith(["CSL"]);
    expect(screen.getByRole("option", { name: "Most shorted" })).toHaveAttribute("href", "/top");
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("option", { name: /ZIP/ })).not.toBeInTheDocument();
  });

  test("of a stock among the most shorted it says what it did", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
    mockRows.mockResolvedValue([...RANKED, row(5, "CSL", "CSL", 9, -3.1)]);
    show();
    const mine = await screen.findByRole("group", { name: "Your stocks, over three months" });
    await waitFor(() => expect(mine).toHaveTextContent(/CSL.*−3.10/));
    jest.restoreAllMocks();
  });

  test("a visitor is suggested companies too, and what moved most", async () => {
    session = null;
    const box = show();
    const moved = await screen.findByRole("group", { name: "Moved most in three months" });
    expect(moved).toHaveTextContent(/Liontown.*Up 4.40 points, to 14.53%.*Paladin Energy.*Down 3.10 points, to 14.24%/);
    await userEvent.type(box, "bhp{Enter}");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/shorts/BHP"));
  });

  test("on a wide screen the chosen row shows what it leads to", async () => {
    wide = true;
    session = null;
    const at = (day: number) => ({ timestamp: { seconds: BigInt(Date.UTC(2026, 10, day) / 1000) } });
    mockMonths.mockResolvedValue({
      productCode: "LTR",
      latestShortPosition: 14.53,
      points: [{ ...at(2), shortPosition: 10 }, { ...at(20), shortPosition: 14.53 }],
    });
    const box = show();
    expect(await screen.findByText(/4th most shorted on the ASX/)).toBeVisible();
    // The ranking's figure, and not one worked out again from the line.
    expect(await screen.findByText("Three months, up 4.40 points")).toBeVisible();
    expect(screen.getByRole("link", { name: "Set an alert for LTR" })).toHaveAttribute("href", "/alerts?stock=LTR");
    await userEvent.type(box, "uranium");
    expect(screen.getByRole("heading", { name: "Uranium" })).toBeVisible();
    await userEvent.click(screen.getByRole("link", { name: "Open Uranium" }));
    expect(push).toHaveBeenCalledWith("/themes/uranium");
  });

  test("a way on that is not in the list closes it once its page is there", () => {
    const { rerender } = render(<SearchDialog />);
    act(() => void fireEvent.keyDown(document.body, { key: "/" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mockPath = "/alerts";
    rerender(<SearchDialog />);
    mockPath = "/about";
    expect(screen.queryByRole("dialog")).toBeNull();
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
