import type { Metadata } from "next";
import Link from "next/link";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { OwnershipMap } from "~/@/components/ownership/desk/ownership-map";
import { trimMapForClient } from "~/@/components/ownership/desk/trim-desk-payload";
import { MapLede } from "~/@/components/ownership/desk/map-lede";
import { Inspector } from "~/@/components/ownership/workspace/inspector";
import { WorkspacePage } from "~/@/components/workspace/workspace-page";
import { pageTitle } from "@/lib/typography";
import { bailOnEmptyRender } from "~/app/actions/config";
import {
  loadInspector,
  loadOwnershipMap,
  loadStockPanel,
  type OwnershipMapPage,
} from "~/app/actions/ownershipDesk";
import { FUND_METHOD, NOTICE_METHOD_AFTER, NOTICE_METHOD_BEFORE } from "./map-copy";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";

const URL = "https://shorted.com.au/ownership/map";
const TITLE = "Market map: disclosed ownership by sector";
const DESCRIPTION =
  "A treemap of the ASX by sector: what the substantial holding notices disclose, the holdings of the tracked index funds, hedge funds and institutions, and the short position, one stock at a time.";

/** The map reads the desk's default window, so the page is the same for every visitor and cached hourly. */
export const revalidate = 21600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: URL },
  openGraph: { type: "website", url: URL, title: TITLE, description: DESCRIPTION, siteName: "Shorted", locale: "en_AU" },
};

export default async function OwnershipMapPage() {
  const map = await loadOwnershipMap({});
  // A failed read is an outage, never an empty market: the cache is not kept with it.
  if (!map.ok) await bailOnEmptyRender();

  return (
    <DashboardLayout fullWidth>
      <WorkspacePage
        inspector={<Inspector resolve={loadInspector} emptyText="Select a company to inspect its holding." />}
      >
        <div className="mx-auto w-full max-w-[100rem] space-y-6">
          {/* The build's render and an outage are the same shell: the sweep re-primes it (spec 14.7). */}
          {!map.ok ? <span hidden data-isr-shell="empty" /> : null}
          <header className="space-y-1.5">
            <h1 className={pageTitle}>Map the market</h1>
            <MapLede />
          </header>
          <OwnershipMap
            initial={trimMapForClient(map)}
            loadMap={loadOwnershipMap}
            loadPanel={loadStockPanel}
            basePath="/ownership/map"
            variant="full"
          />
          {/* The method is folded to one line at the foot of the page (backlog B1); its text stays in the HTML. */}
          <MethodDisclosure
            extra={[
              <p key="fund">{FUND_METHOD}</p>,
              <p key="notice">
                {NOTICE_METHOD_BEFORE}
                <Link href="/ownership/activity" prefetch={false} className="text-primary underline-offset-4 hover:underline">
                  sector heatmap on Activity
                </Link>
                {NOTICE_METHOD_AFTER}
              </p>,
            ]}
          />
        </div>
      </WorkspacePage>
    </DashboardLayout>
  );
}
