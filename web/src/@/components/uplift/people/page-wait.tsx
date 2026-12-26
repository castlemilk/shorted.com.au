/** A page's frame while a cold visit loads: its title, one line and the panel under them. */
export function PageWait() {
  return (
    <div id="content" className="sh-page sh-page--flat" role="status" aria-busy="true" aria-label="Loading">
      <span className="sh-skel sh-skel--title" />
      <span className="sh-skel sh-skel--line" />
      <span className="sh-skel sh-skel--card" />
      <span className="sh-visually-hidden">Loading</span>
    </div>
  );
}
