import { fireEvent, render, screen } from "@testing-library/react";

import { RangePicker } from "../range-picker";

const ITEMS = [
  { value: "1m", label: "1M" },
  { value: "3m", label: "3M" },
  { value: "6m", label: "6M" },
  { value: "1y", label: "1Y" },
] as const;

const radio = (name: string) => screen.getByRole("radio", { name });

describe("RangePicker", () => {
  it("keeps one tab stop on the checked option and moves the choice with the keys", () => {
    const onChange = jest.fn();
    render(<RangePicker items={ITEMS} defaultValue="3m" onChange={onChange} />);

    expect(screen.getByRole("radiogroup", { name: "Time range" })).toBeInTheDocument();
    expect(radio("3M")).toHaveAttribute("aria-checked", "true");
    expect(radio("3M")).toHaveAttribute("tabindex", "0");
    expect(radio("1M")).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(radio("3M"), { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("6m");
    expect(radio("6M")).toHaveAttribute("aria-checked", "true");
    expect(radio("6M")).toHaveFocus();
    expect(radio("6M")).toHaveAttribute("tabindex", "0");
    expect(radio("3M")).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(radio("6M"), { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("1y");

    // Wraps from the last to the first.
    fireEvent.keyDown(radio("1Y"), { key: "ArrowDown" });
    expect(onChange).toHaveBeenLastCalledWith("1m");
    expect(radio("1M")).toHaveFocus();

    fireEvent.keyDown(radio("1M"), { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("1y");

    fireEvent.keyDown(radio("1Y"), { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("1m");

    fireEvent.click(radio("6M"));
    expect(onChange).toHaveBeenLastCalledWith("6m");
    // Clicking the option already chosen is not a change.
    fireEvent.click(radio("6M"));
    expect(onChange).toHaveBeenCalledTimes(6);
  });

  it("follows `value` when controlled and only reports the request", () => {
    const onChange = jest.fn();
    const { rerender } = render(<RangePicker items={ITEMS} value="1m" onChange={onChange} label="Period" />);

    fireEvent.click(radio("1Y"));
    expect(onChange).toHaveBeenCalledWith("1y");
    expect(radio("1M")).toHaveAttribute("aria-checked", "true");

    rerender(<RangePicker items={ITEMS} value="1y" onChange={onChange} label="Period" />);
    expect(radio("1Y")).toHaveAttribute("aria-checked", "true");
    expect(radio("1Y")).toHaveAttribute("tabindex", "0");
  });

  it("makes the first option the tab stop when nothing is chosen", () => {
    render(<RangePicker items={ITEMS} />);
    expect(radio("1M")).toHaveAttribute("tabindex", "0");
    expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  });
});
