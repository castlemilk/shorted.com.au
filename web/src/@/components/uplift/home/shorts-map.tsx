"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { EmbedDialog } from "~/@/components/ui/embed-dialog";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { createSlug } from "~/@/lib/industry-slug";
import {
  HOME_PERIODS,
  HOME_RANKED,
  toHomeStock,
  type HomePeriod,
  type HomeStock,
} from "~/@/lib/uplift/home-shorts";
import { useKept } from "../page/use-kept";
import { cx, fixed, signed } from "../format";
import { ChartCard, SectorIcon } from "../primitives";
import { RangePicker } from "../range-picker";
import { squarify, type Tile } from "../squarify";
import { StockLogo } from "../stock-logo";

// The company card on hover (chart, sector, links) is the current map's own. It and what it
// draws with load on the first hover, never with the page.
const TreemapTooltip = dynamic(
  () => import("~/@/components/widgets/treemap-tooltip").then((m) => m.TreemapTooltip),
  { ssr: false },
);

const VIEWS = [
  { value: "change", label: "Change" },
  { value: "level", label: "Level" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const CHANGE_STEPS = [0.25, 1, 3] as const;
const LEVEL_STEPS = [2, 4, 7, 10] as const;
const LEGEND = ["g3", "g2", "g1", "flat", "l1", "l2", "l3"];
const GROUP_HEAD = 20;

const SHORT_NAMES: Record<string, string> = {
  "Automobiles & Components": "Autos",
  "Capital Goods": "Industrials",
  "Commercial & Professional Services": "Services",
  "Consumer Discretionary Distribution & Retail": "Retail",
  "Consumer Durables & Apparel": "Durables",
  "Consumer Services": "Leisure",
  "Consumer Staples Distribution & Retail": "Staples",
  "Equity Real Estate Investment Trusts (REITs)": "REITs",
  "Financial Services": "Financials",
  "Food, Beverage & Tobacco": "Food",
  "Health Care Equipment & Services": "Health",
  "Household & Personal Products": "Household",
  "Media & Entertainment": "Media",
  "Pharmaceuticals, Biotechnology & Life Sciences": "Biotech",
  "Real Estate Management & Development": "Property",
  "Software & Services": "Software",
  "Telecommunication Services": "Telecoms",
};

function tone(stock: HomeStock, view: View): string {
  if (view === "level") {
    const step = LEVEL_STEPS.findIndex((edge) => stock.pct < edge);
    return String(step < 0 ? LEVEL_STEPS.length : step);
  }
  if (stock.change === null) return "na";
  const size = Math.abs(stock.change);
  if (size < CHANGE_STEPS[0]) return "flat";
  return `${stock.change > 0 ? "l" : "g"}${size < CHANGE_STEPS[1] ? 1 : size < CHANGE_STEPS[2] ? 2 : 3}`;
}

/**
 * Where the shorts sit: the ranked stocks by industry. A tile's size is its short interest;
 * its colour is the change over a period, or the level.
 */
export function ShortsMap({ stocks: initial, asOf }: { stocks: HomeStock[]; asOf: string }) {
  const [view, setView] = useKept<View>("map view", "change");
  const [period, setPeriod] = useKept<HomePeriod>("map period", "3m");
  const [byPeriod, setByPeriod] = useKept<Partial<Record<HomePeriod, HomeStock[]>>>("map rows", {
    "3m": initial,
  });
  const [failed, setFailed] = useState(false);
  const wanted = useRef<HomePeriod>(period);
  const [loading, setLoading] = useState(false);
  const stocks = byPeriod[period] ?? initial;
  const periodName = HOME_PERIODS.find(({ value }) => value === period)!.name;

  const choose = async (next: HomePeriod) => {
    wanted.current = next;
    setFailed(false);
    if (byPeriod[next]) {
      setPeriod(next);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { loadRows } = await import("./load-rows");
      const industries = new Map(initial.map(({ code, industry }) => [code, industry]));
      const rows = (await loadRows(next, HOME_RANKED, 0)).map((row) => ({
        ...toHomeStock(row),
        industry: industries.get(row.code),
      }));
      if (rows.length === 0) throw new Error("no rows");
      setByPeriod((current) => ({ ...current, [next]: rows }));
      if (wanted.current === next) setPeriod(next);
    } catch {
      if (wanted.current === next) setFailed(true);
    } finally {
      if (wanted.current === next) setLoading(false);
    }
  };

  return (
    <ChartCard
      id="shorts-map"
      title="Where the shorts sit"
      sub={`The ${stocks.length} most shorted stocks by industry, ${asOf} report. Choose a tile to open the stock.`}
      tools={
        <div className="sh-map-tools">
          <RangePicker label="Colour by" options={VIEWS} value={view} onChange={setView} />
          {view === "change" && (
            <RangePicker
              label="Change over"
              options={HOME_PERIODS}
              value={loading ? wanted.current : period}
              onChange={(next) => void choose(next)}
            />
          )}
          <EmbedDialog target={{ kind: "treemap", period: "3m" }} />
        </div>
      }
    >
      <div className={cx("sh-tm-wrap", loading && "is-stale")} aria-busy={loading}>
        <MapCanvas stocks={stocks} view={view} periodName={periodName} />
        <div className="sh-tm-legend">
          {view === "change" ? (
            <>
              <span>Less shorted</span>
              <span className="sh-tm-legend-scale" aria-hidden>
                {LEGEND.map((key) => (
                  <span key={key} className={`sh-tile--${key}`} />
                ))}
              </span>
              <span>More shorted</span>
              <span className="sh-tm-legend-steps sh-mono">
                ±{CHANGE_STEPS.join(" / ±")} pp
              </span>
              <span>
                Size is short interest, colour is the change over {periodName}. A hatched tile has
                no comparable figure.
              </span>
            </>
          ) : (
            <>
              <span>Under {LEVEL_STEPS[0]}%</span>
              <span className="sh-tm-legend-scale" aria-hidden>
                {[0, 1, 2, 3, 4].map((key) => (
                  <span key={key} className={`sh-tile--${key}`} />
                ))}
              </span>
              <span>{LEVEL_STEPS.at(-1)}% and over</span>
              <span>Size and colour are short interest.</span>
            </>
          )}
          {failed && <span role="alert">That period did not load. Choose it again to retry.</span>}
        </div>
      </div>
    </ChartCard>
  );
}

interface Hover {
  stock: HomeStock;
  x: number;
  y: number;
}

function MapCanvas({
  stocks,
  view,
  periodName,
}: {
  stocks: HomeStock[];
  view: View;
  periodName: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<Hover | null>(null);
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      clearTimeout(hide.current);
    };
  }, []);

  const groups = useMemo(() => {
    const byIndustry = new Map<string, HomeStock[]>();
    for (const stock of stocks) {
      const name = stock.industry ?? "Other";
      byIndustry.set(name, [...(byIndustry.get(name) ?? []), stock]);
    }
    const weighed = [...byIndustry].map(([name, members]) => ({
      name,
      members: [...members].sort((a, b) => b.pct - a.pct),
      weight: members.reduce((sum, { pct }) => sum + pct, 0),
    }));
    weighed.sort((a, b) => b.weight - a.weight);
    return squarify(weighed, (group) => group.weight, { x: 0, y: 0, ...size }).map((group) => {
      const head = group.height > 60 && group.width > 70 ? GROUP_HEAD : 0;
      return {
        ...group,
        head,
        tiles: squarify(group.item.members, (stock) => stock.pct, {
          x: 0,
          y: head,
          width: group.width,
          height: group.height - head,
        }),
      };
    });
  }, [stocks, size]);

  const follow = (event: PointerEvent, stock: HomeStock) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(hide.current);
    setHover({ stock, x: event.clientX, y: event.clientY });
  };
  const leave = () => {
    clearTimeout(hide.current);
    hide.current = setTimeout(() => setHover(null), 250);
  };
  const frame = hover ? ref.current?.getBoundingClientRect() : undefined;

  return (
    <>
      <div ref={ref} className="sh-treemap sh-treemap--home" role="group" aria-label="Short interest by industry">
        {groups.map(({ item, x, y, width, height, head, tiles }) => (
          <div
            key={item.name}
            className="sh-tm-group"
            role="group"
            aria-label={item.name}
            style={{ left: x, top: y, width, height }}
          >
            {head > 0 && <GroupHead name={item.name} width={width} />}
            {tiles.map((tile) => (
              <StockTile
                key={tile.item.code}
                tile={tile}
                view={view}
                periodName={periodName}
                onPointerMove={(event) => follow(event, tile.item)}
                onPointerLeave={leave}
              />
            ))}
          </div>
        ))}
      </div>
      {hover && frame && (
        <TreemapTooltip
          key={hover.stock.code}
          productCode={hover.stock.code}
          shortPosition={hover.stock.pct}
          industry={hover.stock.industry ?? "Other"}
          x={hover.x}
          y={hover.y}
          containerWidth={frame.width}
          containerHeight={frame.height}
          containerX={frame.left}
          containerY={frame.top}
          onMouseEnter={() => clearTimeout(hide.current)}
          onMouseLeave={leave}
        />
      )}
    </>
  );
}

function GroupHead({ name, width }: { name: string; width: number }) {
  const icon = width > 120;
  const room = width - 16 - (icon ? 22 : 0);
  const label = name.length * 7.6 > room ? (SHORT_NAMES[name] ?? name) : name;
  const content = (
    <>
      {icon && <SectorIcon industry={name} size={14} />}
      <span>{label}</span>
    </>
  );
  const props = { className: "sh-tm-group-label", title: name, style: { width: width - 16 } };
  return industryLabel(name) ? (
    <Link href={`/industry/${createSlug(name)}`} prefetch={false} {...props}>
      {content}
    </Link>
  ) : (
    <span {...props}>{content}</span>
  );
}

function StockTile({
  tile: { item, x, y, width, height },
  view,
  periodName,
  ...pointer
}: {
  tile: Tile<HomeStock>;
  view: View;
  periodName: string;
  onPointerMove: (event: PointerEvent) => void;
  onPointerLeave: () => void;
}) {
  const reach = Math.min(width, height * 1.5);
  const pad = width < 64 || height < 40 ? 6 : 10;
  const roomX = width - pad * 2 - 4;
  const roomY = height - pad * 2 - 4;
  const codeSize = reach > 190 ? 15 : reach > 110 ? 13 : 12;
  const valueSize = reach > 230 ? 28 : reach > 150 ? 22 : reach > 90 ? 17 : 13;
  const value = `${fixed(item.pct, 1)}%`;
  const change =
    view === "level"
      ? null
      : item.change === null
        ? "n/c"
        : `${item.change > 0 ? "▲ " : item.change < 0 ? "▼ " : ""}${signed(item.change, 2)} pp`;

  const showCode = item.code.length * codeSize * 0.78 <= roomX && roomY >= codeSize * 1.25;
  const showValue =
    showCode && value.length * valueSize * 0.62 <= roomX && roomY >= codeSize * 1.25 + valueSize * 1.2;
  const showChange =
    showValue &&
    change !== null &&
    change.length * 6.8 <= roomX &&
    roomY >= codeSize * 1.25 + valueSize * 1.2 + 18;
  const showLogo = showCode && item.code.length * codeSize * 0.78 + 26 <= roomX && roomY >= 40;

  const spoken = [
    `${item.code}, ${item.name}`,
    `${fixed(item.pct, 2)}% short`,
    view === "change" &&
      (item.change === null
        ? `no comparable figure${item.note ? ` (${item.note.toLowerCase()})` : ""}`
        : `${signed(item.change, 2)} percentage points over ${periodName}`),
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <Link
      href={`/shorts/${item.code}`}
      prefetch={false}
      className={cx("sh-tile", `sh-tile--${tone(item, view)}`)}
      style={{ left: x, top: y, width, height, padding: pad }}
      aria-label={spoken}
      {...pointer}
    >
      {showCode && (
        <span className="sh-tile-label" style={{ fontSize: codeSize }}>
          {showLogo && <StockLogo code={item.code} size={20} />}
          <span className="sh-tile-name">{item.code}</span>
        </span>
      )}
      {showValue && (
        <span className="sh-tile-meta">
          <span className="sh-tile-value sh-num" style={{ fontSize: valueSize }}>
            {value}
          </span>
          {showChange && <span className="sh-tile-sub">{change}</span>}
        </span>
      )}
    </Link>
  );
}
