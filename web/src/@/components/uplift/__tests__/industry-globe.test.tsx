import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { upliftIndustryGlobe } from "~/@/mocks/fixtures/uplift-industry-globe";
import { IndustryGlobe } from "../markets/industry-globe";
import { IndustryGlobePanel } from "../markets/industry-globe-panel";

let near: (() => void) | undefined;
beforeEach(() => {
  near = undefined;
  // jsdom draws nothing: the list, the names and the card are what is checked here.
  jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  window.matchMedia = jest.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
  global.IntersectionObserver = class {
    constructor(private readonly seen: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() {
      near = () => this.seen([{ isIntersecting: true }]);
    }
    unobserve() {}
    disconnect() {
      near = undefined;
    }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => jest.restoreAllMocks());

const answer = (ok: boolean, body: unknown) =>
  Promise.resolve({ ok, status: ok ? 200 : 502, json: () => Promise.resolve(body) }) as unknown as Promise<Response>;

describe("the panel", () => {
  it("asks for nothing until it comes near the screen, then draws", async () => {
    global.fetch = jest.fn(() => answer(true, upliftIndustryGlobe));
    render(<IndustryGlobePanel />);
    expect(global.fetch).not.toHaveBeenCalled();
    act(() => near!());
    expect(await screen.findByRole("heading", { name: "Every shorted company, by industry" })).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith("/api/industry-globe");
  });

  it.each([
    ["the read fails", false, { error: "unavailable" }],
    ["there are no companies", true, { ...upliftIndustryGlobe, companies: [] }],
  ])("points to the lists when %s", async (_, ok, body) => {
    global.fetch = jest.fn(() => answer(ok, body));
    render(<IndustryGlobePanel />);
    act(() => near!());
    await waitFor(() => expect(screen.getByText(/Every industry is in the lists below/)).toBeInTheDocument());
  });
});

describe("the globe", () => {
  const rows = () =>
    within(screen.getAllByRole("list").at(-1)!)
      .getAllByRole("button")
      .filter((button) => button.textContent !== "Show more");

  it("lists the most shorted first, a few at a time", () => {
    render(<IndustryGlobe data={upliftIndustryGlobe} />);
    expect(rows()).toHaveLength(10);
    expect(rows()[0]).toHaveTextContent("Lynas Rare EarthsLYC, $17.3B17.38%+1.76");
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(rows()).toHaveLength(30);
    fireEvent.change(screen.getByRole("combobox", { name: "Order" }), { target: { value: "cap" } });
    expect(rows()[0]).toHaveTextContent("BHP Group");
  });

  it("takes the page's new colours when it turns dark", async () => {
    const page = document.documentElement;
    const dark = () => page.classList.contains("dark");
    jest.spyOn(window, "getComputedStyle").mockImplementation(
      () => ({ getPropertyValue: () => (dark() ? "#000001" : "#fffff1"), fontFamily: "" }) as unknown as CSSStyleDeclaration,
    );
    const { container } = render(<IndustryGlobe data={upliftIndustryGlobe} />);
    const swatch = container.querySelector<HTMLElement>(".sh-globe-list i")!;
    expect(swatch.style.background).toBe("rgb(255, 255, 241)");
    page.classList.add("dark");
    await waitFor(() => expect(swatch.style.background).toBe("rgb(0, 0, 1)"));
    page.classList.remove("dark");
  });

  it("offers the industries as a menu too, which is what a phone shows", () => {
    render(<IndustryGlobe data={upliftIndustryGlobe} />);
    const menu = screen.getByRole("combobox", { name: "Industry" });
    expect(within(menu).getAllByRole("option")[0]).toHaveTextContent("All industries (171)");
    fireEvent.change(menu, { target: { value: "energy" } });
    expect(rows()).toHaveLength(11);
    expect(screen.getByRole("button", { name: "Energy 11" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows one industry when it is pressed, and everything again with Escape", () => {
    render(<IndustryGlobe data={upliftIndustryGlobe} />);
    fireEvent.click(screen.getByRole("button", { name: "Energy 11" }));
    expect(rows()).toHaveLength(11);
    fireEvent.keyDown(screen.getByRole("application"), { key: "Escape" });
    expect(rows()).toHaveLength(10);
  });

  it("opens a company's figures from the list, with the way to its page", () => {
    render(<IndustryGlobe data={upliftIndustryGlobe} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zip" } });
    expect(rows()).toHaveLength(1);
    fireEvent.click(rows()[0]!);
    expect(screen.getByRole("heading", { name: "Zip Co" })).toBeInTheDocument();
    expect(screen.getByText("Not comparable")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open ZIP" })).toHaveAttribute("href", "/shorts/ZIP");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "no such company" } });
    expect(screen.getByText("No company here matches that.")).toBeInTheDocument();
  });
});
