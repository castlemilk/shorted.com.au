import { fireEvent, render, screen } from "@testing-library/react";
import { useKept } from "../page/use-kept";

function Period() {
  const [period, setPeriod] = useKept("period", "3m");
  return <button onClick={() => setPeriod("1y")}>{period}</button>;
}

const goTo = (address: string) => window.history.pushState(null, "", address);
/** What the browser does for Back: the address first, then the event. */
const comeBackTo = (address: string) => {
  goTo(address);
  fireEvent.popState(window);
};

beforeEach(() => goTo("/top"));

test("Back gives the page's choices as they were left", () => {
  const list = render(<Period />);
  fireEvent.click(screen.getByRole("button"));
  list.unmount();
  goTo("/shorts/BHP");
  comeBackTo("/top");
  render(<Period />);
  expect(screen.getByRole("button")).toHaveTextContent("1y");
});

test("a link to the page starts afresh", () => {
  const list = render(<Period />);
  fireEvent.click(screen.getByRole("button"));
  list.unmount();
  goTo("/shorts/BHP");
  comeBackTo("/top");
  fireEvent.click(document.body);
  render(<Period />);
  expect(screen.getByRole("button")).toHaveTextContent("3m");
});

test("one page's choices are not another's", () => {
  const list = render(<Period />);
  fireEvent.click(screen.getByRole("button"));
  list.unmount();
  comeBackTo("/shorts");
  render(<Period />);
  expect(screen.getByRole("button")).toHaveTextContent("3m");
});
