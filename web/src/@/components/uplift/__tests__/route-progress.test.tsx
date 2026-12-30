import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { RouteProgress, useGo } from "../route-progress";

const mockPush = jest.fn();
let mockPath = "/";
jest.mock("next/navigation", () => ({
  usePathname: () => mockPath,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: mockPush }),
}));

function Go() {
  const go = useGo();
  return <button onClick={() => go("/housing/vic")}>Victoria</button>;
}
const Page = () => (
  <>
    <RouteProgress />
    <div onClickCapture={(event) => event.preventDefault()}>
      <a href="/shorts/BHP">
        BHP <button>Favourite</button>
      </a>
      <a href="/#questions">Questions</a>
      <a href="/shorts/BHP" target="_blank">
        New tab
      </a>
      <a href="https://asic.gov.au/">ASIC</a>
      <a href="/pulse/rss.xml">RSS</a>
      <a href="/search" aria-haspopup="dialog">
        Search
      </a>
      <Go />
    </div>
  </>
);
const line = () => screen.queryByRole("progressbar");
beforeEach(() => {
  mockPath = "/";
});

// The press on a slow page's link looked like a press that did nothing.
test("a press on a link shows the line until its page is there", () => {
  const { rerender } = render(<Page />);
  expect(line()).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("BHP"));
  expect(line()).toBeInTheDocument();
  mockPath = "/shorts/BHP";
  rerender(<Page />);
  expect(line()).not.toBeInTheDocument();
});

test("so does a choice that opens a page", () => {
  render(<Page />);
  fireEvent.click(screen.getByText("Victoria"));
  expect(mockPush).toHaveBeenCalledWith("/housing/vic");
  expect(line()).toBeInTheDocument();
});

test.each(["Favourite", "Questions", "New tab", "ASIC", "RSS", "Search"])("%s opens no page here, so no line", (name) => {
  render(<Page />);
  fireEvent.click(screen.getByText(name));
  expect(line()).not.toBeInTheDocument();
});

test("nor does a press that opens a new tab, and going back takes the line away", () => {
  render(<Page />);
  fireEvent.click(screen.getByText("BHP"), { metaKey: true });
  expect(line()).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("BHP"));
  fireEvent(window, new Event("pageshow"));
  expect(line()).not.toBeInTheDocument();
});
