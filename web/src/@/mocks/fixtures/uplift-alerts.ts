import type { AlertEventView, AlertMonitorView } from "~/app/alerts/alert-model";
import { seriesDates, type RawSeries } from "~/@/lib/uplift/home-shorts";
import { upliftHomeRows } from "./uplift-home";

/**
 * A made-up account on the alerts page. The short positions in it are ASIC's, from the home page's
 * fixture: what each alert found is what those reports say.
 */
const monitor = (
  over: Partial<AlertMonitorView> & Pick<AlertMonitorView, "id" | "target" | "condition">,
): AlertMonitorView => ({
  scope: "stock",
  threshold: null,
  cadence: "Daily",
  status: "active",
  createdAt: "2026-11-02T00:00:00.000Z",
  lastEventReportDate: null,
  lastDeliveryState: null,
  lastEventAt: null,
  ...over,
});

export const upliftAlertMonitors: AlertMonitorView[] = [
  monitor({
    id: "m1",
    target: "WTC",
    condition: "short-interest-above",
    threshold: 15,
    lastEventReportDate: "2026-12-07",
    lastDeliveryState: "sent",
  }),
  monitor({ id: "m2", target: "WTC", condition: "director-trade" }),
  monitor({
    id: "m3",
    target: "NXT",
    condition: "short-interest-rises",
    threshold: 1.5,
    cadence: "Weekly",
    lastEventReportDate: "2026-11-06",
    lastDeliveryState: "sent",
  }),
  monitor({ id: "m4", target: "Energy", scope: "industry", condition: "new-top-ten-entry", status: "paused" }),
];

const event = (
  id: string,
  rule: AlertMonitorView,
  [reportDate, comparedToDate]: [string, string],
  [productCode, companyName]: [string, string],
  [previousPercent, latestPercent]: [number, number],
): AlertEventView => ({
  id,
  monitorId: rule.id,
  scope: rule.scope,
  target: rule.target,
  condition: rule.condition,
  threshold: rule.threshold,
  cadence: rule.cadence,
  reportDate,
  comparedToDate,
  companies: [
    {
      productCode,
      companyName,
      latestPercent,
      previousPercent,
      changePoints: Math.round((latestPercent - previousPercent) * 100) / 100,
      rank: 0,
      previousRank: 0,
    },
  ],
  companiesTotal: 1,
  deliveryState: "sent",
  sentAt: null,
  createdAt: null,
});

export const upliftAlertEvents: AlertEventView[] = [
  event("e1", upliftAlertMonitors[0]!, ["2026-12-07", "2026-12-03"], ["WTC", "WiseTech Global"], [10.75, 16.38]),
  event("e2", upliftAlertMonitors[2]!, ["2026-11-06", "2026-10-30"], ["NXT", "NEXTDC"], [11.14, 15.9]),
];

/** One of the first ten's own history, as the stock service answers it. */
export function upliftAlertHistory(code: string): RawSeries | undefined {
  const row = upliftHomeRows.find((one) => one.code === code);
  if (!row) return undefined;
  const dates = seriesDates(row.series);
  return {
    productCode: code,
    name: row.name,
    latestShortPosition: row.pct,
    points: row.series.values.map((shortPosition, at) => ({
      timestamp: `${dates[at]!}T00:00:00Z`,
      shortPosition,
    })),
  };
}
