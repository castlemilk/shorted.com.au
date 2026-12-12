import type { StockTabId } from "~/@/lib/stocks/stock-tabs";
import Community from "./community";
import Company from "./company";
import Financials from "./financials";
import News from "./news";
import Overview from "./overview";
import ShortInterest from "./short-interest";
import Strategy from "./strategy";

export const tabSkeletons = {
  overview: Overview,
  "short-interest": ShortInterest,
  strategy: Strategy,
  financials: Financials,
  company: Company,
  news: News,
  community: Community,
} satisfies Record<StockTabId, React.ComponentType>;
