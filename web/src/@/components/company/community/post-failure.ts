/** What to tell the writer of a post that was not taken. The words they wrote stay in the form. */
export function postFailure(status?: number): string {
  if (status === 400) return "Nothing was posted. Fill in every field first.";
  if (status === 401) return "That did not post, because you are signed out. Sign in and try again.";
  return "That did not post. Please try again.";
}
