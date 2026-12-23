import type { ReactNode } from "react";
import type {
  HousingCrawlCounts,
  HousingCrawlResult,
  HousingCrawlStatus,
  HousingIngest,
  HousingReceiptCount,
  HousingRig,
} from "~/app/actions/getHousingCrawl";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CircleCheck, House, TriangleAlert } from "lucide-react";

function displayUnknown(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === "" ? "—" : String(value);
}

function formatCount(value: number | null | undefined): string {
  return value === null || value === undefined ? displayUnknown(value) : value.toLocaleString("en-AU");
}

function formatAge(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return displayUnknown(seconds);
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}

function Unknown({ label }: { label: string }) {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label} unknown</span>
    </span>
  );
}

function TextValue({ label, value }: { label: string; value: string | number | null | undefined }) {
  const display = displayUnknown(value);
  return display === "—" ? <Unknown label={label} /> : <>{display}</>;
}

function Timestamp({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return <Unknown label={label} />;
  return <time dateTime={value}>{value}</time>;
}

function Metric({
  label,
  value,
  format = formatCount,
}: {
  label: string;
  value: number | null | undefined;
  format?: (value: number | null | undefined) => string;
}) {
  const display = format(value);
  return (
    <div className="rounded-md border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">
        {display === "—" ? <Unknown label={label} /> : display}
      </dd>
    </div>
  );
}

function Section({
  id,
  title,
  unavailable = false,
  children,
}: {
  id: string;
  title: string;
  unavailable?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`housing-crawl-${id}`} className="space-y-3">
      <div className="flex items-center gap-2">
        <h4 id={`housing-crawl-${id}`} className="text-sm font-semibold">
          {title}
          {unavailable && (
            <Badge variant="outline" className="ml-2 text-amber-600 dark:text-amber-400 uplift:text-warn">
              Unavailable
            </Badge>
          )}
        </h4>
      </div>
      {children}
    </section>
  );
}

function health(data: HousingCrawlStatus): { label: string; className: string } {
  if (!data.coverage) {
    return { label: "Unknown", className: "text-muted-foreground" };
  }
  if (data.coverage.stale > 0) {
    return {
      label: "Degraded — stale catalog coverage",
      className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 uplift:bg-warn/10 uplift:text-warn",
    };
  }
  if (data.coverage.never_observed > 0 || data.coverage.observed !== data.coverage.catalog_total) {
    return {
      label: "Degraded — incomplete catalog coverage",
      className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 uplift:bg-warn/10 uplift:text-warn",
    };
  }
  if (!data.complete) {
    return {
      label: "Degraded — source data unavailable",
      className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 uplift:bg-warn/10 uplift:text-warn",
    };
  }
  return {
    label: "Healthy",
    className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400 uplift:bg-gain/10 uplift:text-gain",
  };
}

function SourceWarnings({ data }: { data: HousingCrawlStatus }) {
  const warnings = data.sources.filter((source) => source.status !== "available");
  if (warnings.length === 0 && data.notes.length === 0) return null;

  return (
    <div
      role="alert"
      className="rounded-md border border-amber-200 bg-amber-50/60 p-3 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200 uplift:border-warn/30 uplift:bg-warn/10 uplift:text-warn"
    >
      <div className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="space-y-1 text-sm">
          {warnings.length > 0 && <p className="font-medium">Housing crawl sources need attention</p>}
          {warnings.map((source) => (
            <p key={source.name}>
              <span className="font-medium">
                {source.name.replace(/_/g, " ")}: {source.status}
              </span>
              {source.detail ? ` — ${source.detail}` : ""}
            </p>
          ))}
          {data.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      </div>
    </div>
  );
}

function DryRun({ value }: { value: boolean | null | undefined }) {
  if (value === null || value === undefined) return <Unknown label="Dry run" />;
  if (value) {
    return (
      <Badge variant="destructive" className="font-semibold">
        DRY RUN
      </Badge>
    );
  }
  return <span>Not dry run</span>;
}

function countsText(counts: HousingCrawlCounts): string {
  return (["claimed", "succeeded", "failed", "deferred", "blocked", "listings"] as const)
    .map((name) => `${name} ${formatCount(counts[name])}`)
    .join(" · ");
}

function RigStatusSection({ rigs }: { rigs: HousingRig[] | null }) {
  return (
    <Section id="rigs" title="Rig status" unavailable={rigs === null}>
      {rigs === null ? (
        <p className="text-sm text-muted-foreground">Rig status unavailable — no successful fleet read.</p>
      ) : rigs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No housing crawl rigs reported.</p>
      ) : (
        <Table aria-label="Rig status">
          <TableHeader>
            <TableRow>
              <TableHead>Rig</TableHead>
              <TableHead>State</TableHead>
              <TableHead>Current operation</TableHead>
              <TableHead>Last progress</TableHead>
              <TableHead>Drain</TableHead>
              <TableHead>Dry run</TableHead>
              <TableHead>Live counts</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rigs.map((rig) => (
              <TableRow key={rig.rig_id}>
                <TableCell>
                  <div className="font-medium">{rig.rig_id}</div>
                  <div className="text-xs text-muted-foreground">
                    <TextValue label="Liveness" value={rig.liveness} />
                    {rig.version ? ` · ${rig.version}` : ""}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Heartbeat <Timestamp label="Last heartbeat" value={rig.last_heartbeat_at} />
                  </div>
                </TableCell>
                <TableCell><TextValue label="Rig state" value={rig.state} /></TableCell>
                <TableCell>
                  {rig.in_flight ? (
                    <div className="text-sm">
                      <div><TextValue label="Current job" value={rig.in_flight.job} /></div>
                      <div className="text-xs text-muted-foreground">
                        <TextValue label="Current phase" value={rig.in_flight.phase} /> · Round {rig.in_flight.round}
                      </div>
                    </div>
                  ) : (
                    <Unknown label="Current operation" />
                  )}
                </TableCell>
                <TableCell className="text-sm">
                  <Timestamp label="Last progress" value={rig.in_flight?.last_progress_at} />
                </TableCell>
                <TableCell>
                  <div>
                    {rig.drain_enabled === null || rig.drain_enabled === undefined ? (
                      <Unknown label="Drain enablement" />
                    ) : (
                      <span>Drain {rig.drain_enabled ? "enabled" : "disabled"}</span>
                    )}
                  </div>
                  {rig.drain_hold && <div className="text-xs text-amber-600 uplift:text-warn">Hold: {rig.drain_hold}</div>}
                  <div className="text-xs text-muted-foreground">
                    {rig.last_drain ? (
                      <>
                        Last drain {displayUnknown(rig.last_drain.outcome)} · <Timestamp label="Last drain finished" value={rig.last_drain.finished_at} />
                      </>
                    ) : (
                      <Unknown label="Last drain" />
                    )}
                  </div>
                </TableCell>
                <TableCell><DryRun value={rig.last_drain?.dry_run} /></TableCell>
                <TableCell className="max-w-[240px] text-xs tabular-nums">
                  {rig.in_flight ? countsText(rig.in_flight.counts) : <Unknown label="Live counts" />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function CoverageSection({ coverage }: { coverage: HousingCrawlStatus["coverage"] }) {
  return (
    <Section id="coverage" title="Catalog coverage" unavailable={coverage === null}>
      {coverage === null ? (
        <p className="text-sm text-muted-foreground">Catalog coverage unavailable — no successful catalog read.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Evidence TTL: {formatCount(coverage.ttl_hours)} hours</span>
            <span>Observed <Timestamp label="Coverage observed" value={coverage.observed_at} /></span>
            <span>Age at or beyond the TTL is stale.</span>
          </div>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Metric label="Catalog targets" value={coverage.catalog_total} />
            <Metric label="Observed" value={coverage.observed} />
            <Metric label="Fresh" value={coverage.fresh} />
            <Metric label="Stale" value={coverage.stale} />
            <Metric label="Never observed" value={coverage.never_observed} />
          </dl>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Metric label="Freshest age" value={coverage.freshest_age_seconds} format={formatAge} />
            <Metric label="Median age" value={coverage.median_age_seconds} format={formatAge} />
            <Metric label="Oldest age" value={coverage.oldest_age_seconds} format={formatAge} />
          </dl>
          <Table aria-label="Catalog coverage by state">
            <TableHeader>
              <TableRow>
                <TableHead>State</TableHead>
                <TableHead className="text-right">Catalog targets</TableHead>
                <TableHead className="text-right">Observed</TableHead>
                <TableHead className="text-right">Fresh</TableHead>
                <TableHead className="text-right">Stale</TableHead>
                <TableHead className="text-right">Never observed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {coverage.by_state.map((state) => (
                <TableRow key={state.state}>
                  <TableCell className="font-medium">{state.state}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(state.catalog_total)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(state.observed)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(state.fresh)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(state.stale)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(state.never_observed)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </Section>
  );
}

function QueueSection({ queue }: { queue: HousingCrawlStatus["queue"] }) {
  return (
    <Section id="queue" title="Queue activity" unavailable={queue === null}>
      <p className="text-xs text-muted-foreground">
        Measure: {queue?.measure ?? "queue_rows"} · Current catalog: no. Queue rows are work records, not catalog coverage.
      </p>
      {queue === null ? (
        <p className="text-sm text-muted-foreground">Queue unavailable — no successful queue read.</p>
      ) : (
        <Table aria-label="Housing queue rows">
          <TableHeader>
            <TableRow>
              <TableHead>Status</TableHead>
              <TableHead>Source</TableHead>
              <TableHead className="text-right">Queue rows</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {queue.by_status_source.map((cell) => (
              <TableRow key={`${cell.status}-${cell.source}`}>
                <TableCell>{cell.status}</TableCell>
                <TableCell>{cell.source}</TableCell>
                <TableCell className="text-right tabular-nums">{formatCount(cell.count)}</TableCell>
              </TableRow>
            ))}
            {queue.by_status_source.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="text-center text-muted-foreground">
                  No housing queue rows.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function PortalSection({ rigs }: { rigs: HousingRig[] | null }) {
  const portals = rigs?.flatMap((rig) => rig.portals.map((portal) => ({ rig, portal }))) ?? null;
  return (
    <Section id="portals" title="Portal breakers" unavailable={rigs === null}>
      {portals === null ? (
        <p className="text-sm text-muted-foreground">Portal breakers unavailable with rig status.</p>
      ) : portals.length === 0 ? (
        <p className="text-sm text-muted-foreground">No portal breakers reported; an empty report does not prove portals are clear.</p>
      ) : (
        <Table aria-label="Portal breakers">
          <TableHeader>
            <TableRow>
              <TableHead>Rig</TableHead>
              <TableHead>Portal</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Breaker</TableHead>
              <TableHead className="text-right">Consecutive blocked</TableHead>
              <TableHead className="text-right">Backoff</TableHead>
              <TableHead>Open until</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {portals.map(({ rig, portal }) => (
              <TableRow key={`${rig.rig_id}-${portal.source}`}>
                <TableCell>{rig.rig_id}</TableCell>
                <TableCell className="font-medium">{portal.source}</TableCell>
                <TableCell>{displayUnknown(portal.status)}</TableCell>
                <TableCell>
                  {portal.blocked === null || portal.blocked === undefined ? (
                    <Unknown label={`${rig.rig_id} ${portal.source} blocked`} />
                  ) : portal.blocked ? (
                    <Badge variant="destructive">Blocked</Badge>
                  ) : (
                    <span>Not blocked</span>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatCount(portal.consecutive_blocked)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatCount(portal.backoff_seconds)}s</TableCell>
                <TableCell><Timestamp label="Portal open until" value={portal.open_until} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function receiptLabel(status: string): string {
  switch (status) {
    case "complete":
    case "SWEEP_STATUS_COMPLETE":
      return "Accepted";
    case "blocked":
    case "SWEEP_STATUS_BLOCKED":
      return "Blocked";
    case "partial":
    case "SWEEP_STATUS_PARTIAL":
      return "Partial";
    default:
      return displayUnknown(status);
  }
}

function ReceiptRows({ window, receipts }: { window: "1h" | "24h"; receipts: HousingReceiptCount[] | null }) {
  if (receipts === null) {
    return (
      <TableRow>
        <TableCell>{window}</TableCell>
        <TableCell colSpan={3}><Unknown label={`Receipts last ${window}`} /></TableCell>
      </TableRow>
    );
  }
  return receipts.map((receipt, index) => (
    <TableRow key={`${window}-${receipt.source}-${receipt.applied_status}-${index}`}>
      <TableCell>{window}</TableCell>
      <TableCell>{receipt.source}</TableCell>
      <TableCell>{receiptLabel(receipt.applied_status)}</TableCell>
      <TableCell className="text-right tabular-nums">{formatCount(receipt.count)}</TableCell>
    </TableRow>
  ));
}

function IngestSection({ ingest }: { ingest: HousingIngest | null }) {
  return (
    <Section id="ingest" title="Ingest and finalization" unavailable={ingest === null}>
      {ingest === null ? (
        <p className="text-sm text-muted-foreground">Ingest and finalization evidence unavailable — no successful Shorted DB read.</p>
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Metric label="Open dispatches" value={ingest.dispatch_open} />
            <Metric label="Dispatches expiring within 24h" value={ingest.dispatch_expiring_within_24h} />
            <Metric label="Expired dispatches" value={ingest.dispatch_expired} />
          </dl>
          <p className="text-xs text-muted-foreground">
            Persisted receipt evidence is shown separately for the last 1h and 24h. Expired dispatches are not receipt rejections.
          </p>
          <Table aria-label="Persisted ingest receipts">
            <TableHeader>
              <TableRow>
                <TableHead>Evidence window</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Receipt</TableHead>
                <TableHead className="text-right">Count</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <ReceiptRows window="1h" receipts={ingest.receipts_last_1h} />
              <ReceiptRows window="24h" receipts={ingest.receipts_last_24h} />
              {ingest.receipts_last_1h?.length === 0 && ingest.receipts_last_24h?.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No persisted receipts in the 1h or 24h evidence windows.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          <div>
            <h5 className="mb-2 text-sm font-medium">Quarantine — last 24h</h5>
            {ingest.quarantine_last_24h === null ? (
              <Unknown label="Quarantine last 24h" />
            ) : ingest.quarantine_last_24h.length === 0 ? (
              <p className="text-sm text-muted-foreground">No persisted quarantine reasons in the last 24h.</p>
            ) : (
              <Table aria-label="Quarantine last 24 hours">
                <TableHeader>
                  <TableRow><TableHead>Reason</TableHead><TableHead className="text-right">Count</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {ingest.quarantine_last_24h.map((reason) => (
                    <TableRow key={reason.reason}>
                      <TableCell>{reason.reason}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCount(reason.count)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
          <dl className="grid grid-cols-1 gap-3 text-sm md:grid-cols-3">
            <div><dt className="text-xs text-muted-foreground">Latest accepted receipt</dt><dd><Timestamp label="Latest accepted receipt" value={ingest.latest_accepted_receipt_at} /></dd></div>
            <div><dt className="text-xs text-muted-foreground">Finalizer watermark</dt><dd><Timestamp label="Finalizer watermark" value={ingest.finalize_watermark} /></dd></div>
            <div><dt className="text-xs text-muted-foreground">Finalizer updated</dt><dd><Timestamp label="Finalizer updated" value={ingest.finalize_updated_at} /></dd></div>
          </dl>
        </>
      )}
    </Section>
  );
}

function SchedulesSection({ schedules }: { schedules: HousingCrawlStatus["schedules"] }) {
  return (
    <Section id="schedules" title="Server schedules" unavailable={schedules === null}>
      {schedules === null ? (
        <p className="text-sm text-muted-foreground">Server schedules unavailable — no successful scheduler read.</p>
      ) : schedules.length === 0 ? (
        <p className="text-sm text-muted-foreground">No house-price-collector server schedules reported.</p>
      ) : (
        <Table aria-label="Housing server schedules">
          <TableHeader>
            <TableRow><TableHead>Name</TableHead><TableHead>State</TableHead><TableHead>Cadence</TableHead><TableHead>Last attempt</TableHead><TableHead>Last status</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {schedules.map((schedule) => (
              <TableRow key={schedule.name}>
                <TableCell className="font-medium">{schedule.name}</TableCell>
                <TableCell>{schedule.state}</TableCell>
                <TableCell><TextValue label="Schedule cadence" value={schedule.schedule_human} /></TableCell>
                <TableCell><Timestamp label="Schedule last attempt" value={schedule.last_attempt_at} /></TableCell>
                <TableCell><TextValue label="Schedule last status" value={schedule.last_status} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

export function HousingCrawlPanel({ result }: { result: HousingCrawlResult }) {
  if (result.data === null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><House className="h-5 w-5" />Housing crawl</CardTitle>
          <CardDescription>Catalog, rig, queue and persisted ingest evidence</CardDescription>
        </CardHeader>
        <CardContent>
          <div role="alert" className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50/60 p-4 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200 uplift:border-warn/30 uplift:bg-warn/10 uplift:text-warn">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <div><p className="font-medium">Housing crawl unavailable</p><p className="text-sm">{result.error ?? "Housing crawl status is unavailable."}</p></div>
          </div>
        </CardContent>
      </Card>
    );
  }

  const { data } = result;
  const status = health(data);
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2"><House className="h-5 w-5" />Housing crawl</CardTitle>
            <CardDescription>
              Listing-derived catalog coverage, actual rig state, queue rows and persisted ingest evidence. Generated <Timestamp label="Status generated" value={data.generated_at} />.
            </CardDescription>
          </div>
          <Badge variant="secondary" className={`w-fit gap-1 ${status.className}`}>
            {status.label === "Healthy" && <CircleCheck className="h-3 w-3" />}
            {status.label}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <SourceWarnings data={data} />
        <RigStatusSection rigs={data.rigs} />
        <CoverageSection coverage={data.coverage} />
        <QueueSection queue={data.queue} />
        <PortalSection rigs={data.rigs} />
        <IngestSection ingest={data.ingest} />
        <SchedulesSection schedules={data.schedules} />
      </CardContent>
    </Card>
  );
}
