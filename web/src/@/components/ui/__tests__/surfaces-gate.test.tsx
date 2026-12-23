/// <reference types="jest" />

/**
 * The surface primitives behind the UI uplift gate. Today's look is CSS-only
 * under `<html data-ui="uplift">`, so the server HTML must stay main's: these
 * pin the semantics and markup that the look must not change, the additive
 * APIs staying inert when unused, and the one component that switches in
 * JavaScript (the toaster, which renders only after a client event).
 */
import React from "react";
import { act, render, screen } from "@testing-library/react";

import { Alert } from "../alert";
import { Disclosure } from "../disclosure";
import { Table, TableBody, TableCell, TableRow } from "../table";
import { Toaster, toast } from "../toaster";

afterEach(() => {
  document.documentElement.removeAttribute("data-ui");
});

describe("Alert roles", () => {
  it("keeps main's alert role for today's tones and uses status only for the new quiet ones", () => {
    const { rerender } = render(<Alert>x</Alert>);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    rerender(<Alert variant="destructive">x</Alert>);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    rerender(<Alert variant="warn">x</Alert>);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    rerender(<Alert variant="info">x</Alert>);
    expect(screen.getByRole("status")).toBeInTheDocument();
    rerender(<Alert variant="coral">x</Alert>);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});

describe("Table additive props", () => {
  it("renders no density attribute unless compact is asked for", () => {
    const { container, rerender } = render(
      <Table>
        <TableBody>
          <TableRow>
            <TableCell>1</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(container.querySelector("table")).not.toHaveAttribute("data-density");
    rerender(
      <Table density="compact">
        <TableBody>
          <TableRow>
            <TableCell numeric>1</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(container.querySelector("table")).toHaveAttribute("data-density", "compact");
    expect(container.querySelector("td")).toHaveClass("text-right");
  });
});

describe("Disclosure meta", () => {
  it("adds the meta only when given, and keeps the body as passed", () => {
    const { container, rerender } = render(
      <Disclosure title="Where the data comes from">Plain text</Disclosure>,
    );
    const summary = container.querySelector("summary")!;
    // Title wrapper and chevron only: no meta element.
    expect(summary.children).toHaveLength(2);
    // A string child is not wrapped: the body is main's.
    expect(container.querySelector("details > div")!.querySelector("p")).toBeNull();

    rerender(
      <Disclosure title="The full ranking" meta="100 stocks">
        Body
      </Disclosure>,
    );
    expect(screen.getByText("100 stocks")).toBeInTheDocument();
    expect(container.querySelector("summary")!.children).toHaveLength(3);
  });
});

describe("Toaster", () => {
  it("draws main's toast in today's look and the announced banner in the uplift", () => {
    const { unmount } = render(<Toaster />);
    act(() => toast({ title: "Saved", duration: 50_000 }));
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Notifications" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    unmount();

    document.documentElement.setAttribute("data-ui", "uplift");
    render(<Toaster />);
    act(() => toast({ title: "Copied", duration: 50_000 }));
    const region = screen.getByRole("region", { name: "Notifications" });
    expect(region).toBeInTheDocument();
    expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Dismiss notification" }).length).toBeGreaterThan(0);
  });
});
