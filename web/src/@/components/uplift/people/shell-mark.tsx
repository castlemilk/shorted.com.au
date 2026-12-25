/** What the re-prime after a deploy looks for: a page made while a read did not answer. */
export function ShellMark({ when }: { when: boolean }) {
  return when ? <span hidden data-isr-shell="empty" /> : null;
}
