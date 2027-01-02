/** The one story on the home page: whichever was published last. Nothing here names one. */
export interface Story {
  title: string;
  href: string;
  /** YYYY-MM-DD, or a timestamp. */
  date: string;
  /** What it is, in a word: "Analysis". */
  kind: string;
  /** Explains how something works, so it leads only when there is nothing newer to say. */
  guide?: boolean;
  standfirst?: string;
  cover?: { src: string; width?: number; height?: number };
}

const RECENT_DAYS = 60;
/** A title past this is split at its colon, if it has one. */
const LONG_TITLE = 60;
const LEAST_MAIN = 12;

/** The newest of the last 60 days, a guide only when nothing else is there. Null when none is. */
export function pickStory(all: readonly Story[], now: Date): Story | null {
  const age = ({ date }: Story) => (now.getTime() - Date.parse(date)) / 86_400_000;
  const recent = all
    .filter((story) => age(story) >= 0 && age(story) <= RECENT_DAYS)
    .sort((a, b) => age(a) - age(b));
  return recent.find(({ guide }) => !guide) ?? recent[0] ?? null;
}

/** Long titles here are written "Main part: the rest". The rest goes on the line under it. */
export function splitTitle(title: string): { main: string; rest?: string } {
  const at = title.indexOf(": ");
  return title.length > LONG_TITLE && at > LEAST_MAIN
    ? { main: title.slice(0, at), rest: title.slice(at + 2) }
    : { main: title };
}

/** How much room a cover has earned. One whose size is not known is taken for a normal one. */
export function coverRoom(cover: Story["cover"]): "full" | "small" | "none" {
  if (!cover) return "none";
  const { width, height } = cover;
  return width && height && (width < 800 || width / height < 1.3) ? "small" : "full";
}
