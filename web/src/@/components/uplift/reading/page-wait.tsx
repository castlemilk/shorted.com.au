import "~/styles/uplift/reading.css";

/** The frame of a page that is read, while a cold visit loads. */
export function ReadingWait({ label }: { label: string }) {
  return (
    <div
      id="content"
      className="sh-page sh-page--flat sh-rd-wait"
      role="status"
      aria-busy="true"
      aria-label="Loading"
    >
      <i className="is-title" />
      <i />
      <i className="is-card" />
      <span className="sh-visually-hidden">{label}</span>
    </div>
  );
}
