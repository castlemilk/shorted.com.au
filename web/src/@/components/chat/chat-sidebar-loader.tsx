"use client";

import dynamic from "next/dynamic";

// Client-only: it reads the chat through Connect-RPC. The root layout renders it
// on every route, so its chunk starts as this module runs in the browser (never
// on the server), as the root layout's first-load list did on every route.
if (typeof window !== "undefined") {
  void import("./chat-sidebar").catch(() => undefined);
}

export const ChatSidebar = dynamic(
  () =>
    import("./chat-sidebar").then(
      (mod) => ({ default: mod.ChatSidebar }),
      // It sits outside every page's own error page: a download that failed would take the whole
      // page down, header and all. The page goes on without it.
      () => ({ default: () => null }),
    ),
  { ssr: false },
);
