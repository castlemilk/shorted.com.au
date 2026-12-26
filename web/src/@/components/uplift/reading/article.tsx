import type { ReactNode } from "react";
import { cx } from "../format";
import { Disclosure } from "../primitives";
import type { Heading } from "./headings";

/** Below this many parts a text needs no contents list. */
const FEWEST = 3;

/**
 * The one reading layout: articles, lessons, reports' methodology, legal text. The text keeps
 * to a readable measure; a table or a chart in it may take the whole column. The contents stand
 * beside it, and on a phone fold above it.
 */
export function Article({
  head,
  contents = [],
  aside,
  children,
}: {
  /** The page's heading, meta line and cover. */
  head: ReactNode;
  contents?: readonly Heading[];
  /** Under the contents, beside the text. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const listed = contents.length >= FEWEST;
  const links = contents.map(({ id, text }) => (
    <li key={id}>
      <a href={`#${id}`}>{text}</a>
    </li>
  ));
  return (
    <div className={cx("sh-rd", !listed && !aside && "sh-rd--solo")}>
      <div className="sh-rd-main">
        {head}
        {listed && (
          <nav className="sh-rd-fold" aria-label="On this page">
            <Disclosure title="On this page" meta={`${contents.length} parts`}>
              <ol>{links}</ol>
            </Disclosure>
          </nav>
        )}
        {children}
      </div>
      {(listed || aside) && (
        <aside className="sh-rd-aside">
          {listed && (
            <nav className="sh-rd-toc" aria-label="On this page">
              <p>On this page</p>
              <ol>{links}</ol>
            </nav>
          )}
          {aside}
        </aside>
      )}
    </div>
  );
}

/** A text as the site has it: its own markup and links, in the uplift's type. */
export function ArticleText({ children }: { children: ReactNode }) {
  return <div className="sh-kept sh-rd-text">{children}</div>;
}

/** Links beside a text. */
export function SideLinks({
  title,
  children,
}: {
  title: string;
  /** `<li>`s. */
  children: ReactNode;
}) {
  return (
    <section className="sh-rd-side">
      <h2>{title}</h2>
      <ul>{children}</ul>
    </section>
  );
}

/** Questions and their answers, all open. */
export function Questions({ items }: { items: readonly { question: string; answer: string }[] }) {
  return (
    <dl className="sh-rd-faqs">
      {items.map(({ question, answer }) => (
        <div key={question}>
          <dt>{question}</dt>
          <dd>{answer}</dd>
        </div>
      ))}
    </dl>
  );
}
