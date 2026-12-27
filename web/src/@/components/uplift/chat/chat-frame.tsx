import type { ReactNode } from "react";
import { Kicker } from "../primitives";
import { Slot } from "~/@/components/uplift/slot";

/** The page around the chat: its name, then the current site's chat in the uplift's look. */
export function ChatFrame({ children }: { children: ReactNode }) {
  return (
    <main id="content" className="sh-page sh-page--flat sh-chatpage">
      <header className="sh-chatpage-head">
        <Kicker>Workspace</Kicker>
        <h1>Ask shorted</h1>
      </header>
      <div className="sh-kept sh-chat">
        <Slot>{children}</Slot>
      </div>
    </main>
  );
}
