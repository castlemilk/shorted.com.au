import { memo } from "react";
import { linePath } from "~/@/lib/uplift/home-lines";
import { sparkOf, toneOf, type Company } from "~/@/lib/uplift/explore";
import { cx } from "../format";

/** A company's history, small. Its place is kept while it is on its way. */
export const Spark = memo(function Spark({ company, whole }: { company: Company; whole: boolean }) {
  const line = company.series && sparkOf(company.series);
  return (
    <span className={cx("sh-ex-spark", company.change !== null && company.change > 0 && "is-up")} aria-hidden>
      {line ? (
        <>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <path d={linePath(line.xs, line.ys)} />
          </svg>
          <i style={{ left: "100%", top: `${line.ys.at(-1)}%` }} data-tone={toneOf(company)} />
        </>
      ) : (
        !whole && <span className="sh-wait" />
      )}
    </span>
  );
});
