import {
  deliveryCopy,
  formatReportDate,
  movementCopy,
  rankCopy,
  type AlertEventCompanyView,
  type AlertEventView,
} from "~/app/alerts/alert-model";
import { alertName } from "~/@/lib/uplift/alert-copy";
import { fixed } from "../format";
import { TextLink } from "../primitives";
import { StockLogo } from "../stock-logo";

/** Each is one alert on one report, with the companies it found. */
export function EventRows({ events }: { events: readonly AlertEventView[] }) {
  return (
    <ol className="sh-card sh-mon-events">
      {events.map((event) => (
        <EventRow key={event.id} event={event} />
      ))}
    </ol>
  );
}

function EventRow({ event }: { event: AlertEventView }) {
  const hidden = event.companiesTotal - event.companies.length;
  return (
    <li>
      <div className="sh-mon-date">
        <time dateTime={event.reportDate}>{formatReportDate(event.reportDate)}</time>
        <span className="sh-muted">against {formatReportDate(event.comparedToDate)}</span>
      </div>
      <div className="sh-mon-found">
        <p>
          <b>{alertName(event)}</b>
          <span className="sh-muted">
            {event.target}, {event.cadence.toLowerCase()}
          </span>
        </p>
        <ul>
          {event.companies.map((company) => (
            <Company key={company.productCode} company={company} />
          ))}
        </ul>
        {hidden > 0 && (
          <p className="sh-muted">
            and {hidden} more {hidden === 1 ? "company" : "companies"}
          </p>
        )}
      </div>
      <span className="sh-badge sh-badge--outline">{deliveryCopy(event.deliveryState)}</span>
    </li>
  );
}

function Company({ company }: { company: AlertEventCompanyView }) {
  const rank = rankCopy(company);
  return (
    <li>
      <StockLogo code={company.productCode} size={24} />
      <TextLink className="sh-mono" href={`/shorts/${company.productCode}`}>
        {company.productCode}
      </TextLink>
      {company.companyName && <span className="sh-muted">{company.companyName}</span>}
      {company.filingSummary ? (
        <span>{company.filingSummary}</span>
      ) : (
        <span className="sh-num">{movementCopy(company)}</span>
      )}
      {company.filingSummary && company.latestPercent > 0 && (
        <span className="sh-muted sh-num">{fixed(company.latestPercent, 2)}% short</span>
      )}
      {rank && <span className="sh-muted">{rank}</span>}
    </li>
  );
}
