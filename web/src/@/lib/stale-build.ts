/**
 * A tab can outlive the release that drew it. A part of the page it has yet to load, or an action
 * it calls, may then be gone from the server. Trying again asks for the same missing file, so the
 * only way on is to load the page anew.
 */
export function isStaleBuildError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "ChunkLoadError" ||
    error.name === "UnrecognizedActionError" ||
    /Loading (?:CSS )?chunk \S+ failed|dynamically imported module/i.test(error.message)
  );
}

const KEY = "shorted:stale-build-reload";
const AGAIN_AFTER_MS = 5 * 60 * 1000;

/**
 * Loads the page anew, once: a file that is still missing after that is a fault a reload does not
 * mend. Not while offline, where a reload would lose even the error page. Answers whether it does so.
 */
export function reloadForNewBuild(reload = () => window.location.reload()): boolean {
  if (!window.navigator.onLine) return false;
  try {
    const last = Number(window.sessionStorage.getItem(KEY));
    if (last && Date.now() - last < AGAIN_AFTER_MS) return false;
    window.sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // With no way to remember it, a reload could go round for ever.
    return false;
  }
  reload();
  return true;
}
