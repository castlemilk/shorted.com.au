import type { ReactNode } from "react";

import { Art } from "~/@/components/ui/art";
import { Delta } from "~/@/components/ui/delta";
import { Logo } from "~/@/components/ui/logo";
import { LogoStack } from "~/@/components/ui/logo-stack";
import { NotAvailable, Pending } from "~/@/components/ui/pending";
import { SectorIcon } from "~/@/components/ui/sector-icon";
import { Sparkline } from "~/@/components/ui/sparkline";
import { SparklineLive } from "~/@/components/ui/sparkline-live";
import { StockLogo } from "~/@/components/ui/stock-logo";
import { TickerChip } from "~/@/components/ui/ticker-chip";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { figure } from "~/@/lib/uplift/typography";
import { Section, Specimen } from "../showcase";

/*
 * Specimen series: three of the most shorted stocks between 11 Sep and
 * 11 Dec 2026, as the home page's sample read returned them (nulls are days
 * with no ASIC report for that code).
 */
const DATES = [
  "2026-09-11", "2026-09-14", "2026-09-16", "2026-09-17", "2026-09-21", "2026-09-22", "2026-09-24", "2026-09-25",
  "2026-09-29", "2026-09-30", "2026-10-01", "2026-10-05", "2026-10-06", "2026-10-08", "2026-10-09", "2026-10-13",
  "2026-10-14", "2026-10-16", "2026-10-19", "2026-10-20", "2026-10-22", "2026-10-23", "2026-10-27", "2026-10-28",
  "2026-10-30", "2026-11-02", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-10", "2026-11-11", "2026-11-13",
  "2026-11-16", "2026-11-18", "2026-11-19", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-27", "2026-11-30",
  "2026-12-02", "2026-12-03", "2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11",
] as const;
const LOT = [
  16.88, 16.96, 17.3, 17.67, 14.8, 14.07, 13.01, 13.1, 13.21, 13.53, 14.02, 13.97, 14.95, 14.89, 15.12, 16.21, 15.54,
  15.48, 15.78, 15.77, 15.96, 15.93, 15.74, 15.76, 16.69, 16.67, 16.92, 17.09, 17.14, 16.59, 16.33, 16.94, 16.27, 16.55,
  16.79, 16.78, 17.16, 17.08, 16.99, 16.91, null, null, 16.8, null, 16.26, 16.95,
];
const LYC = [
  10.16, 10.14, 10.21, 10.28, 10.24, 10.28, 10.55, 10.56, 10.55, 10.68, 11.2, 11.53, 11.29, 11.85, 11.85, 11.73, 11.84,
  11.88, 12.02, 12.22, 12.64, 12.75, 12.94, 13.26, 13.84, 13.75, 14.06, 14.06, 14.29, 14.46, 14.51, 14.72, 14.92, 15,
  15.13, 14.73, 15.43, 15.62, 15.52, 16.03, 15.98, 15.98, 16.65, 16.04, 15.47, 16.9,
];
const DRO = [
  15.98, 16.21, 15.75, 15.31, 14.29, 14.59, 14.8, 14.74, 14.91, 15.06, 14.9, 14.52, 14.89, 15.43, 15.78, 16.41, 16.56,
  16.11, 15.93, 16.29, 16.19, 16.29, 16.05, 16.04, 16.27, 15.99, 16.23, 15.68, 16.12, 15.58, 15.51, 15.92, 16.12, 15.99,
  15.82, 15.5, 14.66, 15.47, 15.39, 15.2, null, null, 15.51, 14.06, 14.04, 15.24,
];
/** A series that ends where it began, at display rounding: the trend tone reads it flat. */
const FLAT = [4.2, 4.6, 4.1, 3.8, 4.4, 4.9, 4.5, 4.203];

const LOGO = (code: string) =>
  `https://storage.googleapis.com/shorted-company-logos-prod/logos-normalized/${code}.png`;

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid justify-items-start gap-2">
      {children}
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

/** The data part of /design-system. Each component the kit gains is drawn here. */
export function DataSection() {
  return (
    <>
      <Section
        id="figures"
        title="Figures"
        intro="A change is coloured by the direction rule: short interest rising reads red, falling reads green; a price is the reverse. A change that rounds to zero is flat and muted. A figure the source did not supply is n/a with its reason, never 0 or a dash."
      >
        <Specimen name="Delta" note={`colourBy="short" (default), unit " pp"`}>
          <Delta value={1.234} />
          <Delta value={-0.4} />
          <Delta value={0.004} />
          <Delta value={4.65} window="1M" />
          <Delta value={-0.74} decimals={1} window="since 11 Nov" />
        </Specimen>
        <Specimen name={`Delta colourBy="price"`} note={`unit "%"`}>
          <Delta value={2.31} unit="%" colourBy="price" />
          <Delta value={-1.08} unit="%" colourBy="price" />
          <Delta value={-0.001} unit="%" colourBy="price" />
        </Specimen>
        <Specimen name={`Delta colourBy="none"`}>
          <Delta value={12} unit="" decimals={0} colourBy="none" />
          <Delta value={-3} unit=" holders" decimals={0} colourBy="none" />
        </Specimen>
        <Specimen name="Delta, no figure" note="value null renders NotAvailable with the reason">
          <Delta value={null} reason="No report a month ago" />
          <Delta value={undefined} />
        </Specimen>
        <Specimen name="NotAvailable" note="hover for the reason">
          <span className="text-sm">
            Days to cover <NotAvailable reason="No volume reported for this code" />
          </span>
          <span className="text-sm">
            P/E <NotAvailable />
          </span>
        </Specimen>
        <Specimen name="Pending" note="decorative unless labelled; the size of what has not loaded">
          <span className={`${figure} text-sm`}>
            Short interest <Pending />
          </span>
          <Pending width="14ch" />
          <Pending width={96} height={28} label="Loading the trend" />
          <Pending width="100%" height={64} className="max-w-sm rounded-md" />
        </Specimen>
      </Section>

      <Section
        id="logos"
        title="Logos and tickers"
        intro="A company logo sits on a light tile so a dark mark stays visible on the dark theme. With no logo, or one that fails to load, the code's initials show: two letters below 28px, three from 28px up."
      >
        <Specimen name="StockLogo" note="sizes 16, 20 (default), 28, 40">
          <StockLogo code="BHP" src={LOGO("BHP")} size={16} />
          <StockLogo code="BHP" src={LOGO("BHP")} />
          <StockLogo code="CBA" src={LOGO("CBA")} size={28} />
          <StockLogo code="WTC" src={LOGO("WTC")} size={40} label="WiseTech Global" />
        </Specimen>
        <Specimen name="StockLogo, initials" note="no src, and a src that fails">
          <StockLogo code="LOT" />
          <StockLogo code="LOT" size={28} />
          <StockLogo code="XYZ" src="/assets/does-not-exist.png" size={28} />
          <StockLogo code="DRO" size={40} />
        </Specimen>
        <Specimen name="LogoStack" note="max 5, then +N">
          <LogoStack
            items={["BHP", "CBA", "CSL", "WBC", "ANZ", "RIO", "WOW", "TLS"].map((code) => ({ code, src: LOGO(code) }))}
          />
          <LogoStack items={[{ code: "LOT" }, { code: "LYC", src: LOGO("LYC") }, { code: "DRO" }]} size={20} />
        </Specimen>
        <Specimen name="TickerChip">
          <TickerChip code="BHP" logoSrc={LOGO("BHP")} />
          <TickerChip code="WTC" name="WiseTech Global" logoSrc={LOGO("WTC")} change={-1.82} />
          <TickerChip code="LYC" name="Lynas Rare Earths" logoSrc={LOGO("LYC")} change={2.4} />
          <TickerChip code="LOT" name="Lotus Resources" change={null} />
          <TickerChip code="CBA" logoSrc={false} change={0.001} />
        </Specimen>
        <Specimen name={`TickerChip href, size="lg"`} note="a link (focus it with Tab)">
          <TickerChip code="LYC" name="Lynas Rare Earths" logoSrc={LOGO("LYC")} href={stockTabHref("LYC", "overview")} size="lg" />
          <TickerChip
            code="DRO"
            name="DroneShield"
            href={stockTabHref("DRO", "overview")}
            change={6.74}
            changeUnit=" pp"
            colourBy="short"
          />
        </Specimen>
      </Section>

      <Section
        id="sparklines"
        title="Sparklines"
        intro="A gap in the data is a gap in the line, never an invented point. A trend tone colours by the short rule, from the first to the last value as rounded for display."
      >
        <Specimen name="Sparkline tones" note="coral (default), info, gain, loss, muted">
          {(["coral", "info", "gain", "loss", "muted"] as const).map((tone) => (
            <Labelled key={tone} label={tone}>
              <Sparkline data={LYC} tone={tone} label={`Lynas Rare Earths short interest, ${tone}`} />
            </Labelled>
          ))}
        </Specimen>
        <Specimen name={`tone="trend"`} note="rising reads loss, falling gain, unchanged muted">
          <Labelled label="LYC rising">
            <Sparkline data={LYC} tone="trend" label="Lynas Rare Earths short interest" />
          </Labelled>
          <Labelled label="DRO falling">
            <Sparkline data={DRO} tone="trend" label="DroneShield short interest" />
          </Labelled>
          <Labelled label="ends where it began">
            <Sparkline data={FLAT} tone="trend" label="Flat specimen" />
          </Labelled>
          <Labelled label={`"trend-price", LYC`}>
            <Sparkline data={LYC} tone="trend-price" label="Rising price specimen" />
          </Labelled>
        </Specimen>
        <Specimen name="Gaps, no area" note="LOT has three days without a report">
          <Labelled label="area">
            <Sparkline data={LOT} tone="trend" width={160} height={36} label="Lotus Resources short interest" />
          </Labelled>
          <Labelled label="area={false}">
            <Sparkline data={LOT} tone="trend" area={false} width={160} height={36} label="Lotus Resources short interest" />
          </Labelled>
        </Specimen>
        <Specimen name="Not enough data" note="no values, or only one">
          <Labelled label="[]">
            <Sparkline data={[]} label="New listing short interest" />
          </Labelled>
          <Labelled label="[null, 3.2, null]">
            <Sparkline data={[null, 3.2, null]} label="One report" />
          </Labelled>
        </Specimen>
        <Specimen name="markers, markerLabels" note="rings on the low and the high; the end dot is the latest">
          <Sparkline data={LOT} tone="trend" markers width={200} height={48} label="Lotus Resources short interest" />
          <Sparkline
            data={DRO}
            tone="trend"
            markers
            markerLabels
            width={200}
            height={56}
            label="DroneShield short interest"
          />
        </Specimen>
        <Specimen name="SparklineLive" note="move the pointer over it: guide, dot and readout">
          <SparklineLive
            data={LOT}
            dates={DATES}
            tone="trend"
            markers
            width={240}
            height={56}
            label="Lotus Resources short interest, 3 months"
          />
          <SparklineLive data={LYC} dates={DATES} tone="trend" width={240} height={56} label="Lynas Rare Earths short interest" />
        </Specimen>
      </Section>

      <Section
        id="pictures"
        title="Sectors, art and the mark"
        intro="A sector picture under 32px is a bare marker beside its name; from 32px it sits on a tile, and an unknown sector is a neutral grid tile."
      >
        <Specimen name="SectorIcon" note="sm 32, md 40 (default), lg 56, xl 96">
          {(["sm", "md", "lg", "xl"] as const).map((size) => (
            <Labelled key={size} label={size}>
              <SectorIcon sector="Banks" size={size} />
            </Labelled>
          ))}
        </Specimen>
        <Specimen name="SectorIcon sectors" note="md">
          {["Materials", "Energy", "Software & Services", "Health Care Equipment & Services", "Utilities", "Not Applic"].map(
            (sector) => (
              <Labelled key={sector} label={sector}>
                <SectorIcon sector={sector} label={sector} />
              </Labelled>
            ),
          )}
        </Specimen>
        <Specimen name="SectorIcon inline" note="a px size under 32, beside a name">
          <span className="inline-flex items-center gap-1.5 text-sm">
            <SectorIcon sector="Banks" size={16} /> Banks
          </span>
          <span className="inline-flex items-center gap-1.5 text-sm">
            <SectorIcon sector="Energy" size={20} /> Energy
          </span>
          <span className="inline-flex items-center gap-1.5 text-sm">
            <SectorIcon sector={null} size={16} /> Unclassified
          </span>
        </Specimen>
        <Specimen name="Art" note="a still in a ratio box; a caption sits on a bottom scrim">
          <Art
            src="/assets/blog/activist-short-sellers-asx/cover-editorial-v2.webp"
            className="w-72"
            sizes="288px"
          />
          <Art
            src="/assets/blog/activist-short-sellers-asx/cover-editorial-v2.webp"
            ratio="4/3"
            className="w-80"
            sizes="320px"
          >
            <span className="font-mono text-kicker uppercase">Explainer</span>
            <span className="font-display text-h3">Who are the activist short sellers?</span>
          </Art>
        </Specimen>
        <Specimen name="Logo" note="the bear mark; with the wordmark, and alone at 40">
          <Logo size={24} />
          <Logo size={40} wordmark={false} />
        </Specimen>
      </Section>
    </>
  );
}
