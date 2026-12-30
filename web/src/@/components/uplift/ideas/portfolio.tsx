"use client";

import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import type { PortfolioHolding } from "~/@/lib/portfolio-service";
import { usePortfolio, usePortfolioHoldings } from "~/app/portfolio/components/use-portfolio";
import { PageHead } from "../page/page-head";
import { Button, IconTile } from "../primitives";
import { HoldingsTable, PortfolioFigures } from "./portfolio-parts";

const PortfolioBrief = dynamic(() => import("./portfolio-brief").then((m) => m.PortfolioBrief), {
  ssr: false,
  loading: () => <div className="sh-skel sh-skel--strip" aria-hidden />,
});
const AddStock = dynamic(() => import("./add-stock").then((m) => m.AddStock), { ssr: false });

const Head = ({ actions }: { actions?: ReactNode }) => (
  <PageHead
    kicker="Workspace"
    title="Portfolio"
    lead="What you hold, and how heavily each one is shorted."
    actions={actions}
  />
);

/** The signed-in visitor's portfolio. The middleware lets nobody else in. */
export function Portfolio() {
  const { holdings, waiting, failed } = usePortfolioHoldings();
  // Never "empty" for someone whose holdings could not be read.
  if (!waiting && failed) {
    return (
      <>
        <Head />
        <section className="sh-empty" role="alert">
          <IconTile name="portfolio" size="lg" tone="coral" />
          <h2>Your portfolio did not load</h2>
          <p>Nothing in it has changed. Try again in a moment.</p>
          <Button variant="primary" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </section>
      </>
    );
  }
  if (!waiting) return <Holdings initial={holdings} />;
  return (
    <>
      <Head />
      <div className="sh-section" role="status" aria-busy="true">
        <span className="sh-visually-hidden">Loading your portfolio</span>
        <span className="sh-skel sh-skel--strip" />
        <span className="sh-skel sh-skel--card" />
      </div>
    </>
  );
}

function Holdings({ initial }: { initial: PortfolioHolding[] }) {
  const {
    holdings,
    quotes,
    shortSnapshots,
    loadingShorts,
    failedShorts,
    portfolioData,
    loading,
    saving,
    addDialogOpen,
    setAddDialogOpen,
    newHolding,
    setNewHolding,
    holdingExposures,
    handleAddStock,
    handleRemoveStock,
  } = usePortfolio(initial);
  const add = () => setAddDialogOpen(true);
  // A refresh keeps the figures on screen; only the first read has none to show.
  const first = loading && portfolioData === null;

  return (
    <>
      <Head
        actions={
          <Button variant="primary" icon="plus" onClick={add}>
            Add stock
          </Button>
        }
      />
      {holdings.length === 0 ? (
        <section className="sh-empty">
          <IconTile name="portfolio" size="lg" tone="coral" />
          <h2>Your portfolio is empty</h2>
          <p>Add the stocks you hold to see what they are worth and how heavily each is shorted.</p>
          <Button variant="primary" icon="plus" onClick={add}>
            Add your first stock
          </Button>
        </section>
      ) : (
        <>
          <PortfolioFigures
            holdings={holdings}
            data={portfolioData}
            priced={holdings.filter(({ symbol }) => quotes.has(symbol)).length}
            loading={first}
          />
          <HoldingsTable
            holdings={holdings}
            quotes={quotes}
            shorts={shortSnapshots}
            loading={first}
            loadingShorts={loadingShorts}
            onRemove={(symbol) => void handleRemoveStock(symbol)}
          />
          <PortfolioBrief
            exposures={holdingExposures}
            loadingShorts={loadingShorts}
            failedShorts={failedShorts}
          />
        </>
      )}
      {addDialogOpen && (
        <AddStock
          onClose={() => setAddDialogOpen(false)}
          newHolding={newHolding}
          setNewHolding={setNewHolding}
          saving={saving}
          onAdd={handleAddStock}
        />
      )}
    </>
  );
}
