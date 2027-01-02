import { splitMatch } from "./data";

/** `text` with the part that was typed marked in it. */
export function Marked({ text, term }: { text: string; term: string }) {
  const [before, match, after] = splitMatch(text, term);
  if (!match) return <>{text}</>;
  return (
    <>
      {before}
      <mark>{match}</mark>
      {after}
    </>
  );
}
