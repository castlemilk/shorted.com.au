"use client";

import type { ComponentProps } from "react";
import { useAlertEvents, type useAlertMonitors } from "~/app/alerts/use-alert-lists";
import { AlertEmails } from "./alert-emails";
import { AlertList } from "./alert-list";
import { Say, Waiting } from "./parts";
import type { Watched } from "./use-alert-setup";
import { useStocks } from "./use-stocks";

/** The account's own alerts and the emails they have sent. */
export function Mine({
  list,
  names: known,
  onChange,
}: {
  list: ReturnType<typeof useAlertMonitors>;
  names: readonly Watched[];
  onChange: ComponentProps<typeof AlertList>["onChange"];
}) {
  const sent = useAlertEvents().query;
  const mine = list.query.data;
  const events = sent.data;
  const targets =
    mine?.ok ? mine.monitors.filter(({ scope }) => scope === "stock").map(({ target }) => target) : [];
  const stocks = useStocks(targets);
  const names = new Map([...known, ...stocks].map(({ target, name }) => [target, name]));

  return (
    <>
      {list.query.isPending ? (
        <Waiting id="your-alerts" title="Your alerts" className="sh-al-mine" />
      ) : mine?.ok ? (
        <AlertList monitors={mine.monitors} names={names} verified={list.verified} onChange={onChange} />
      ) : (
        <section id="your-alerts" className="sh-al-tile sh-al-mine">
          <h2>Your alerts</h2>
          <Say
            alert
            title="We couldn’t show your alerts."
            action={
              <button type="button" className="sh-al-plain" onClick={() => void list.query.refetch()}>
                Try again
              </button>
            }
          >
            They’re still on, and emails still go out.
          </Say>
        </section>
      )}
      {sent.isPending ? (
        <Waiting title="Emails sent" className="sh-al-sent" />
      ) : events?.ok ? (
        <AlertEmails events={events.events} names={names} checked={mine?.ok ? mine.checkedThroughReportDate : null} />
      ) : (
        <section className="sh-al-tile sh-al-sent">
          <h2>Emails sent</h2>
          <Say
            alert
            title="We couldn’t show these."
            action={
              <button type="button" className="sh-al-plain" onClick={() => void sent.refetch()}>
                Try again
              </button>
            }
          >
            The emails themselves still go out.
          </Say>
        </section>
      )}
    </>
  );
}
