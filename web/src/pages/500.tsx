import type { PageConfig } from "next";
import Head from "next/head";

/**
 * What a visitor sees when a page cannot be made at all: its first visit falls in an outage, so
 * that no earlier copy of it is kept. app/error.tsx cannot help there, since it needs the page's
 * own scripts. This is one plain file with its style inside, and it loads nothing else.
 */
export const config: PageConfig = { unstable_runtimeJS: false };

const STYLE = `
:root { color-scheme: light dark; --paper: #f9f8f6; --ink: #4a3b34; --quiet: #75665e; --line: #d9d1ca; --press: #9e550f; --on-press: #fff; }
@media (prefers-color-scheme: dark) { :root { --paper: #0d0d0d; --ink: #e8ddb5; --quiet: #a89f86; --line: #38332a; --press: #ffa94d; --on-press: #201303; } }
body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.5 system-ui, sans-serif; }
main { box-sizing: border-box; display: grid; align-content: center; justify-items: start; gap: 12px; min-height: 100vh; max-width: 34rem; margin: 0 auto; padding: 32px 24px; }
h1 { margin: 0; font-size: 1.75rem; line-height: 1.2; text-wrap: balance; }
p { margin: 0; color: var(--quiet); text-wrap: pretty; }
.mark { font-weight: 700; color: var(--ink); }
nav { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 12px; }
a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 18px; border: 1px solid var(--line); border-radius: 8px; color: inherit; font-weight: 600; text-decoration: none; }
a.first { border-color: var(--press); background: var(--press); color: var(--on-press); }
a:focus-visible { outline: 2px solid var(--press); outline-offset: 3px; }
`;

export default function ServerErrorPage() {
  return (
    <>
      <Head>
        <title>This page did not load | Shorted</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <style dangerouslySetInnerHTML={{ __html: STYLE }} />
      </Head>
      <main>
        <p className="mark">Shorted</p>
        <h1>This page did not load</h1>
        <p>
          Something on our side did not answer. It is usually back within a few minutes, and nothing
          you saved is lost.
        </p>
        <nav aria-label="What to do next">
          {/* eslint-disable-next-line jsx-a11y/anchor-is-valid -- an empty address is this page's own */}
          <a className="first" href="">
            Try again
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- it runs without scripts */}
          <a href="/">Go to the home page</a>
        </nav>
      </main>
    </>
  );
}
