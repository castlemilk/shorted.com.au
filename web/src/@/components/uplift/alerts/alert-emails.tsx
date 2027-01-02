import { formatCompanyName } from "~/@/lib/company-name";
import { longDate } from "~/@/lib/uplift/alert-levels";
import { sentLines } from "~/@/lib/uplift/alert-copy";
import { deliveryCopy, type AlertEventView } from "~/app/alerts/alert-model";
import { TextLink } from "../primitives";
import { StockLogo } from "../stock-logo";
import { Say } from "./parts";

/** A row for each company that set an alert off, newest report first. */
export function AlertEmails({
  events,
  names,
  checked,
}: {
  events: readonly AlertEventView[];
  /** Company names by code, where they are known. */
  names: ReadonlyMap<string, string>;
  /** The last ASIC report that was checked, YYYY-MM-DD. */
  checked: string | null;
}) {
  return (
    <section className="sh-al-tile sh-al-sent" aria-labelledby="alerts-sent">
      <h2 id="alerts-sent">Emails sent</h2>
      {events.length === 0 ? (
        <Say title="None yet.">
          {checked
            ? `We checked ASIC’s report for ${longDate(checked)}. Nothing you chose had happened.`
            : "The first check runs after ASIC’s next report."}
        </Say>
      ) : (
        <ol className="sh-al-rows">
          {events.map((event) => {
            const more = event.companiesTotal - event.companies.length;
            return event.companies.map((company, index) => {
              const { what, figure } = sentLines(
                event,
                company,
                names.get(company.productCode) ??
                  formatCompanyName(company.companyName, company.productCode),
              );
              return (
                <li key={`${event.id} ${company.productCode}`}>
                  <StockLogo code={company.productCode} size={44} />
                  <span>
                    <TextLink href={`/shorts/${company.productCode}`}>{what}</TextLink>
                    <small>
                      {figure}
                      {event.deliveryState !== "sent" && `. ${deliveryCopy(event.deliveryState)}`}
                      {more > 0 && index === event.companies.length - 1 && `. And ${more} more in that email`}
                    </small>
                  </span>
                </li>
              );
            });
          })}
        </ol>
      )}
    </section>
  );
}
