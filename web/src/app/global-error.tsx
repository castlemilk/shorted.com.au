"use client";

import { usePageError } from "~/@/hooks/use-page-error";

const button = {
  font: "inherit",
  padding: "10px 16px",
  borderRadius: 8,
  border: "1px solid currentColor",
  background: "transparent",
  color: "inherit",
  textDecoration: "none",
  cursor: "pointer",
} as const;

/**
 * The page when a fault reaches the root layout: its header, footer or chat, which no other error
 * page covers. It replaces the whole document, stylesheets too, so it brings its own look. Without
 * it Next shows one bare line and no way on.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const tryAgain = usePageError(
    error,
    { boundary: "global-error", label: "Root layout error:" },
    reset,
  );
  return (
    <html lang="en-AU" style={{ colorScheme: "light dark" }}>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          fontFamily: "system-ui, sans-serif",
          lineHeight: 1.5,
        }}
      >
        <title>Something went wrong | Shorted</title>
        <main role="alert" style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Something went wrong</h1>
          <p style={{ margin: "0 0 24px" }}>
            This page stopped working. Try again, or start from the home page.
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            <button type="button" onClick={tryAgain} style={button}>
              Try again
            </button>
            {/* A full load: the app's own navigation may be what failed. */}
            <a href="/" style={button}>
              Go home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
