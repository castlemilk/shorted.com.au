const OPEN = "sh:open-search";

/** Opens the search. False when nothing on this page answers, so the caller's link still works. */
export function openSearch(): boolean {
  return !window.dispatchEvent(new Event(OPEN, { cancelable: true }));
}

/** Runs in the same tick as the tap, which is what lets a phone bring up its keyboard. */
export function onOpenSearch(open: () => void): () => void {
  const listen = (event: Event) => {
    event.preventDefault();
    open();
  };
  window.addEventListener(OPEN, listen);
  return () => window.removeEventListener(OPEN, listen);
}
