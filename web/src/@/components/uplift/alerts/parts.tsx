import type { ReactNode } from "react";
import { cx } from "../format";

/** The server's own reason, where it says more than that it did not work. */
export const reasonOf = (error: string | undefined) =>
  error && !/try again/i.test(error) ? error : undefined;

/** On or off, in ink. Colour is kept for the button that does the thing. */
export function Switch({
  on,
  label,
  busy,
  onChange,
}: {
  on: boolean;
  label: string;
  busy?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-busy={busy ? true : undefined}
      className="sh-al-switch"
      onClick={() => !busy && onChange()}
    >
      <i aria-hidden />
    </button>
  );
}

/** Something the page has to say: what happened, what it means, and the one way on. */
export function Say({
  title,
  children,
  action,
  alert,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** Read out at once: something went wrong. */
  alert?: boolean;
}) {
  return (
    <div className="sh-al-say" role={alert ? "alert" : undefined}>
      <div>
        <b>{title}</b>
        {children && <p>{children}</p>}
      </div>
      {action && <div className="sh-al-acts">{action}</div>}
    </div>
  );
}

/** The button that does the thing. It keeps its size and its place while it works. */
export function GoButton({
  busy,
  disabled,
  wide,
  children,
  onClick,
}: {
  busy?: boolean;
  disabled?: boolean;
  wide?: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cx("sh-al-go", wide && "is-wide")}
      // Not `disabled` while it works: that would throw the keyboard's place away.
      aria-disabled={busy ? true : undefined}
      disabled={disabled}
      onClick={() => !busy && onClick()}
    >
      {busy && <i className="sh-al-spin" aria-hidden />}
      {children}
    </button>
  );
}

/** Done, or not. */
export function Mark({ done }: { done: boolean }) {
  return (
    <span className={cx("sh-al-mark", !done && "is-not")} aria-hidden>
      <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round">
        <path d={done ? "M3.5 8.5L6.5 11.5L12.5 4.5" : "M8 3.5V9M8 12.4V12.5"} />
      </svg>
    </span>
  );
}

/** Each alert has its place before it is here, so nothing jumps. */
export function Waiting({ id, title, className }: { id?: string; title: string; className: string }) {
  return (
    <section id={id} className={`sh-al-tile ${className}`} aria-busy>
      <h2>{title}</h2>
      <ul className="sh-al-rows" role="status" aria-label={`Loading: ${title.toLowerCase()}`}>
        {[0, 1, 2].map((row) => (
          <li key={row} aria-hidden>
            <span className="sh-al-wait" />
            <span>
              <span className="sh-al-wait" />
              <span className="sh-al-wait" />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
