import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CommunityCommentForm } from "../community-comment-form";
import { CommunityPulseForm } from "../community-pulse-form";
import { CommunityThreadForm } from "../community-thread-form";

const created = jest.fn();
const forms = [
  ["a comment", <CommunityCommentForm key="c" stockCode="BHP" threadId="t1" onCreated={created} />, null, "Comment body", "Post comment"],
  ["a pulse", <CommunityPulseForm key="p" stockCode="BHP" onCreated={created} />, "Drop a pulse", "Pulse update", /^(Post|Publish|Drop)/],
  ["a thread", <CommunityThreadForm key="t" stockCode="BHP" onCreated={created} />, "Start a thread", /body|thesis|post/i, /^(Post|Publish|Create|Start)/],
] as const;

describe.each(forms)("%s that did not post", (_, form, opener, field, send) => {
  async function post(answer: () => Promise<unknown>) {
    global.fetch = jest.fn(answer) as never;
    render(form);
    if (opener) await userEvent.click(screen.getByRole("button", { name: opener }));
    const box = screen.getAllByLabelText(field).at(-1)!;
    await userEvent.type(box, "Shorts are covering");
    await userEvent.click(screen.getByRole("button", { name: send }));
    return box;
  }

  it("says so, and keeps what was written", async () => {
    const box = await post(() => Promise.resolve({ ok: false, status: 500 }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That did not post. Please try again.");
    expect(box).toHaveValue("Shorts are covering");
    expect(screen.getByRole("button", { name: send })).toBeEnabled();
    expect(created).not.toHaveBeenCalled();
  });

  it("says so when the connection drops", async () => {
    await post(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await screen.findByRole("alert")).toHaveTextContent("That did not post");
  });

  it("says when the writer is signed out", async () => {
    await post(() => Promise.resolve({ ok: false, status: 401 }));
    expect(await screen.findByRole("alert")).toHaveTextContent("you are signed out");
  });
});
