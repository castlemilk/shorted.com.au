import { metadata as current } from "~/app/strategies/short-backtest/page";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** The current `/strategies/short-backtest`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export { default } from "~/app/strategies/short-backtest/page";

export const metadata = withShareImage(current, { alt: "ASX Short-Interest Strategy Backtester" });

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 21600;
