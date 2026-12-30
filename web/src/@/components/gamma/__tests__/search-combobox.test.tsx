import { fireEvent, render, screen } from "@testing-library/react";
import { SearchCombobox } from "../SearchCombobox";

const OPTIONS = [
  { value: "vanguard", label: "Vanguard" },
  { value: "blackrock", label: "BlackRock" },
];

// jsdom has no layout, so nothing to scroll.
Element.prototype.scrollIntoView = jest.fn();

// jsdom, like Safari before 17, has no popover, and its matches() throws on ":popover-open".
it("works in a browser without popover: the list hides, opens and takes a pick", () => {
  expect(document.createElement("div").showPopover).toBeUndefined();
  const onValueChange = jest.fn();
  const { container } = render(
    <SearchCombobox label="Holder" options={OPTIONS} onValueChange={onValueChange} />,
  );
  const panel = container.querySelector<HTMLElement>(".search-combobox-panel")!;
  expect(panel.hidden).toBe(true);

  fireEvent.change(screen.getByRole("combobox"), { target: { value: "black" } });
  expect(panel.hidden).toBe(false);

  fireEvent.click(screen.getByRole("option", { name: /BlackRock/ }));
  expect(onValueChange).toHaveBeenCalledWith("blackrock", OPTIONS[1]);
  expect(panel.hidden).toBe(true);
});
