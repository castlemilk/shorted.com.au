import Link from "next/link";

export const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");

/** A to Z, each letter its own page of the directory. */
export function Letters({ active }: { active?: string }) {
  return (
    <nav aria-label="Companies by first letter">
      <ul className="sh-rd-letters">
        {LETTERS.map((letter) => (
          <li key={letter}>
            <Link
              href={`/directory/${letter}`}
              prefetch={false}
              aria-current={letter === active ? "page" : undefined}
            >
              {letter.toUpperCase()}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
