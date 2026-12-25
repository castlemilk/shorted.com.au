import type { StockFinancialHighlight } from "~/app/actions/reports/getReportData";

/** What a weekly report shows of a company's last results, for both looks of the page. */

export type ReportFinancials = Record<string, StockFinancialHighlight[]>;

/** The newest report's title, date and up to four headline figures, or null with none to show. */
export function financialFigures(reports: StockFinancialHighlight[] | undefined) {
  const report = reports?.[0];
  if (!report) return null;
  const keyMetrics = report.metrics.filter((m) =>
    ["revenue", "net_profit", "npat", "eps", "ebitda", "dividend"].includes(m.metricType) &&
    // Extractions can store empty placeholder metrics ({source_text: ""}) —
    // skip anything with no renderable value.
    (Boolean(m.attributes.value_millions) || Boolean(m.attributes.value_cents) || Boolean(m.attributes.value) || m.sourceText.trim() !== "")
  ).slice(0, 4);
  if (keyMetrics.length === 0) return null;
  return {
    title: report.reportTitle,
    date: report.reportDate,
    figures: keyMetrics.map((m) => {
      const attrs = m.attributes;
      return {
        label: m.metricType.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        value: attrs.value_millions
          ? `$${Number(attrs.value_millions).toLocaleString()}M`
          : attrs.value_cents
            ? `${Number(attrs.value_cents).toFixed(1)}c`
            : attrs.value
              ? attrs.value
              : m.sourceText.slice(0, 60),
        period: attrs.period ?? "",
      };
    }),
  };
}
