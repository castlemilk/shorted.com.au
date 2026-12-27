"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { PremiumGate } from "~/@/components/premium/premium-gate";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { industryLabelFromSlug } from "~/app/alerts/alert-builder-model";
import { useQueryPrefill } from "~/app/alerts/use-alert-builder";
import { IconTile, Section } from "../primitives";
import { AlertBuilder } from "./alert-builder";

// Both need the account's session, so neither is drawn on the server.
const MonitorList = dynamic(() => import("./monitor-list").then((m) => m.MonitorList), {
  ssr: false,
  loading: () => <Loading label="Loading your alerts" />,
});
const EventList = dynamic(() => import("./event-list").then((m) => m.EventList), {
  ssr: false,
  loading: () => <Loading label="Loading what has fired" />,
});

function Loading({ label }: { label: string }) {
  return (
    <p className="sh-muted" role="status">
      {label}
    </p>
  );
}

/** Everything on the alerts page under its heading. The address can fill in the builder. */
export function AlertsPanels({ industryNames }: { industryNames: string[] }) {
  const prefill = useQueryPrefill();
  const [deleted, setDeleted] = useState<string>();
  const industry = industryLabelFromSlug(prefill?.industry);
  const builder = (
    <AlertBuilder
      key={prefill?.key ?? "default"}
      start={{
        initialIndustry: prefill?.industry,
        initialStock: prefill?.stock,
        initialThreshold: prefill?.threshold,
        initialCondition: prefill?.condition,
        initialCadence: prefill?.cadence,
      }}
      industryNames={industryNames}
      deleted={deleted}
    />
  );
  return (
    <>
      <div className="sh-mon-gate">
        {/* Behind the gate, and until the plan is known, the builder is only to look at. */}
        <PremiumGate feature="Alerts" plural fallback={<div inert>{builder}</div>}>
          {builder}
        </PremiumGate>
      </div>

      <Section id="your-alerts" title="Your alerts">
        <MonitorList onDeleted={setDeleted} />
      </Section>
      <Section id="fired" title="Fired" sub="What has set off an alert, newest report first.">
        <EventList />
      </Section>

      <Section id="what-alerts-watch" title="What an alert can watch">
        <ul className="sh-mon-kinds">
          <li className="sh-card">
            <IconTile name="holders" />
            <h3>Substantial holder filings</h3>
            <p>An alert when a Form 603, 604 or 605 notice lands on an ASX stock.</p>
          </li>
          <li className="sh-card">
            <IconTile name="trend-up" />
            <h3>Short spikes in a stock or in {industry}</h3>
            <p>Levels crossed in the daily ASIC report, rises of 1.5 points, and top ten entries.</p>
          </li>
          <li className="sh-card">
            <IconTile name="user" />
            <h3>Director trades and cash runway</h3>
            <p>Appendix 3Y insider buys, capital raisings, and Appendix 4C and 5B flags.</p>
          </li>
        </ul>
      </Section>

      <div className="sh-kept">
        <DigestSubscribeStrip context="alerts" stockCode={prefill?.stock} />
      </div>
    </>
  );
}
