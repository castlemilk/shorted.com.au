import type { ReactNode } from "react";
import { cx, fixed, signed } from "../format";
import { Icon } from "../primitives";
import { StockLogo } from "../stock-logo";
import { topSentence, type FindCompany, type FindItem } from "./find";
import { Marked } from "./marked";

/** Under this many points is no move worth a figure. */
const STEADY = 0.05;

function Lines({ name, under }: { name: ReactNode; under?: ReactNode }) {
  return (
    <span className="sh-find-name">
      <b>{name}</b>
      {under && <span>{under}</span>}
    </span>
  );
}

const moveOf = ({ change, pct }: FindCompany) =>
  `${change! > 0 ? "Up" : "Down"} ${Math.abs(change!).toFixed(2)} points, to ${fixed(pct, 2)}%`;

/** What a row says: who or what it is, one line under it, and one figure. */
export function FindRow({ item, term, opening }: { item: FindItem; term: string; opening: boolean }) {
  if (item.kind === "company") {
    const { company, show } = item;
    const { code, name, industry, pct, change } = company;
    const moved = show === "change" && typeof change === "number";
    return (
      <>
        <StockLogo code={code} size={40} />
        <Lines
          name={<Marked text={name} term={term} />}
          under={
            opening ? (
              "Opening"
            ) : show === "move" ? (
              moveOf(company)
            ) : (
              <>
                <Marked text={code} term={term} />
                {industry && ` · ${industry}`}
              </>
            )
          }
        />
        {moved ? (
          <span className={cx("sh-find-fig sh-num", Math.abs(change) >= STEADY && (change > 0 ? "is-up" : "is-down"))}>
            {Math.abs(change) < STEADY ? "Steady" : signed(change, 2)}
          </span>
        ) : (
          pct !== undefined && show !== "move" && <span className="sh-find-fig sh-num">{fixed(pct, 2)}%</span>
        )}
      </>
    );
  }
  const [icon, name, under] =
    item.kind === "theme"
      ? (["layers", <Marked key="name" text={item.theme.name} term={term} />, topSentence(item.top) || "Industry"] as const)
      : item.kind === "page"
        ? ([item.page.icon, item.page.label, item.page.desc] as const)
        : (["search", `All results for “${item.term}”`, undefined] as const);
  return (
    <>
      <span className="sh-find-icon">
        <Icon name={icon} size={20} />
      </span>
      <Lines name={name} under={opening ? "Opening" : under} />
    </>
  );
}
