/**
 * Whether the last page in this browser was opened by a member. The session cookie is out of a
 * script's reach, so `app/layout.tsx` guesses "signed out" for everyone, and a member saw "Sign
 * in" for a moment on every page. This only decides what the header holds back while it asks.
 */
const KEY = "sh-member";

export function rememberMember(member: boolean) {
  try {
    if (member) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is off: the header shows its guess, as before.
  }
}

/** Runs in the page before the header is drawn. */
export const MEMBER_HINT_SCRIPT = `try{localStorage.getItem("${KEY}")&&document.documentElement.classList.remove("anon")}catch(e){}`;
