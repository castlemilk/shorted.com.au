import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { LineChart } from "../page/line-chart";
import { TimeChart } from "../places/time-chart";

/** jsdom has no pointer events of its own, so the two fields that the charts read are set here. */
function pointer(kind: "pointerDown" | "pointerLeave" | "pointerCancel", pointerType: string) {
  const chart = screen.getByRole("slider");
  // React hears a leave as an `out` to somewhere else.
  const event = createEvent[kind === "pointerLeave" ? "pointerOut" : kind](chart);
  Object.defineProperties(event, { clientX: { value: 0 }, pointerType: { value: pointerType } });
  fireEvent(chart, event);
}
const read = () => screen.getByRole("slider").getAttribute("aria-valuetext");

const charts = {
  LineChart: (
    <LineChart
      label="Rate"
      labels={["First", "Second", "Third"]}
      series={[{ name: "Rate", values: [1, 2, 3] }]}
      format={(value) => String(value)}
    />
  ),
  TimeChart: (
    <TimeChart
      label="Rate"
      lines={[
        {
          name: "Rate",
          points: [1, 2, 3].map((value) => ({ t: Date.UTC(2020 + value, 0, 1), value })),
        },
      ]}
      format={(value) => String(value)}
    />
  ),
};

describe.each(Object.entries(charts))("%s", (_, chart) => {
  it("keeps the figure that a finger touched after it lifts", () => {
    render(chart);
    expect(read()).toMatch(/Rate 3$/);
    pointer("pointerDown", "touch");
    pointer("pointerLeave", "touch");
    expect(read()).toMatch(/Rate 1$/);
    // The page scrolled, so the touch was not meant for the chart.
    pointer("pointerCancel", "touch");
    expect(read()).toMatch(/Rate 3$/);
  });

  it("goes back to the latest figure when a mouse leaves", () => {
    render(chart);
    pointer("pointerDown", "mouse");
    expect(read()).toMatch(/Rate 1$/);
    pointer("pointerLeave", "mouse");
    expect(read()).toMatch(/Rate 3$/);
  });
});
