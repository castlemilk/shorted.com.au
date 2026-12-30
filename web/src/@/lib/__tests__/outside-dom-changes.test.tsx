/// <reference types="jest" />
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { tolerateOutsideDomChanges } from "../outside-dom-changes";

const { removeChild, insertBefore } = Node.prototype;

/** What a browser's page translation does: each piece of text goes into a <font> of its own. */
function translate(root: Node) {
  const texts: Text[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  for (const text of texts) {
    const font = document.createElement("font");
    font.textContent = `¿${text.data}?`;
    insertBefore.call(text.parentNode!, font, text);
    removeChild.call(text.parentNode!, text);
  }
}

function Button() {
  const [busy, setBusy] = useState(false);
  return (
    <button onClick={() => setBusy(!busy)}>
      {busy ? <i data-testid="spinner" /> : <b data-testid="logo" />}
      Continue with Google
    </button>
  );
}

function Notice() {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button onClick={() => setOpen(false)}>Close</button>
      <p>{open && "One"}{open && "Two"}</p>
    </div>
  );
}

describe("a page whose text something else has replaced", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    // React says what it caught on the window as well.
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    Object.assign(Node.prototype, { removeChild, insertBefore });
    jest.restoreAllMocks();
  });

  it("is the fault: a translated button breaks when its icon changes", () => {
    const { container } = render(<Button />);
    translate(container);
    expect(() => fireEvent.click(screen.getByRole("button"))).toThrow(/child/);
  });

  it("changes the icon of a translated button", () => {
    tolerateOutsideDomChanges();
    const { container } = render(<Button />);
    translate(container);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByTestId("spinner")).toBeTruthy();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByTestId("logo")).toBeTruthy();
    expect(screen.queryByTestId("spinner")).toBeNull();
  });

  it("takes away translated text without throwing", () => {
    tolerateOutsideDomChanges();
    const { container } = render(<Notice />);
    translate(container);
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("button")).toBeTruthy();
  });

  it("does what the browser does when nothing else has touched the page", () => {
    tolerateOutsideDomChanges();
    const list = document.createElement("ul");
    const [one, two, three] = [1, 2, 3].map(() => document.createElement("li"));
    list.insertBefore(two!, null);
    list.insertBefore(one!, two!);
    list.appendChild(three!);
    expect([...list.children]).toEqual([one, two, three]);
    expect(list.removeChild(two!)).toBe(two);
    expect([...list.children]).toEqual([one, three]);
  });

  it("removes a node that was wrapped where it stood, and leaves what wraps it", () => {
    tolerateOutsideDomChanges();
    const list = document.createElement("p");
    const wrapper = list.appendChild(document.createElement("mark"));
    const text = wrapper.appendChild(document.createTextNode("BHP"));
    list.removeChild(text);
    expect(list.innerHTML).toBe("<mark></mark>");
    // One that is somewhere else on the page is not this parent's to take.
    const elsewhere = document.createElement("p").appendChild(document.createTextNode("WTC"));
    list.removeChild(elsewhere);
    expect(elsewhere.parentNode).not.toBeNull();
  });
});
