import { act, fireEvent, render, screen } from "@testing-library/react";
import { useCopied } from "../use-copied";

const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const give = (value: unknown) =>
  Object.defineProperty(navigator, "clipboard", { value, configurable: true });

function Buttons() {
  const { copy, copied, failed } = useCopied<"link" | "code">();
  const word = (key: string) => (copied === key ? "copied" : failed === key ? "failed" : "copy");
  return (
    <>
      <button onClick={() => void copy("https://example.test", "link")}>link {word("link")}</button>
      <button onClick={() => void copy("PLS", "code")}>code {word("code")}</button>
    </>
  );
}

const press = async (name: RegExp) => {
  await act(async () => {
    screen.getByRole("button", { name }).focus();
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(document, "execCommand");
});

it("says that it copied, on the button that was pressed, and then rests", async () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  give({ writeText });
  render(<Buttons />);
  await press(/link/);
  expect(writeText).toHaveBeenCalledWith("https://example.test");
  expect(screen.getByRole("button", { name: "link copied" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "code copy" })).toBeTruthy();
  act(() => void jest.advanceTimersByTime(2000));
  expect(screen.getByRole("button", { name: "link copy" })).toBeTruthy();
});

it("keeps the word of a second press for its whole time", async () => {
  give({ writeText: jest.fn().mockResolvedValue(undefined) });
  render(<Buttons />);
  await press(/link/);
  act(() => void jest.advanceTimersByTime(1500));
  await press(/code/);
  act(() => void jest.advanceTimersByTime(1500));
  expect(screen.getByRole("button", { name: "code copied" })).toBeTruthy();
});

it("copies a selection where the page has no clipboard, and gives the focus back", async () => {
  give(undefined);
  let taken = "";
  const execCommand = jest.fn(() => {
    taken = (document.activeElement as HTMLTextAreaElement).value;
    return true;
  });
  Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
  render(<Buttons />);
  await press(/code/);
  expect(taken).toBe("PLS");
  expect(screen.getByRole("button", { name: "code copied" })).toBe(document.activeElement);
  expect(document.querySelector("textarea")).toBeNull();
});

it("says so when nothing could be copied", async () => {
  give({ writeText: jest.fn().mockRejectedValue(new Error("refused")) });
  render(<Buttons />);
  await press(/link/);
  expect(screen.getByRole("button", { name: "link failed" })).toBeTruthy();
});
