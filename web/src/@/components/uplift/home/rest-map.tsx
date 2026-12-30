"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import Link from "next/link";
import { EmbedDialog } from "~/@/components/ui/embed-dialog";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { createSlug } from "~/@/lib/industry-slug";
import { isPlainLeftClick } from "~/@/lib/utils";
import { HOME_ART } from "~/@/lib/uplift/home-pictures";
import type { HomeStock } from "~/@/lib/uplift/home-shorts";
import { SHORT_NAMES } from "~/@/lib/uplift/industry-short-names";
import { useKept } from "../page/use-kept";
import { cx, fixed, signed } from "../format";
import { RangePicker } from "../range-picker";
import { squarify } from "../squarify";
import { StockLogo } from "../stock-logo";
import { OpenStock } from "./open-stock";

const VIEWS = [
  { value: "change", label: "Change" },
  { value: "level", label: "Level" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const CHANGE_STEPS = [0.25, 1.5, 4] as const;
const LEVEL_STEPS = [2, 4, 7, 10] as const;
const PHONE = 700;
const PHONE_TILES = 30;
const HEAD = 24;
const GAP = 3;
const CARD = { height: 190, width: 264, phone: 236 };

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

interface Group {
  name: string;
  members: HomeStock[];
  weight: number;
}

/** By industry, heaviest first. Industries of one or two companies share a group when room is short. */
function groupsOf(stocks: readonly HomeStock[], phone: boolean): Group[] {
  const byIndustry = new Map<string, HomeStock[]>();
  for (const stock of stocks) {
    const name = stock.industry ?? "Other";
    byIndustry.set(name, [...(byIndustry.get(name) ?? []), stock]);
  }
  if (phone || byIndustry.size > 9) {
    const small = [...byIndustry].filter(
      ([name, members]) => name !== "Other" && members.length < (phone ? 3 : 2),
    );
    if (small.length > 1) {
      const other = [...(byIndustry.get("Other") ?? []), ...small.flatMap(([, members]) => members)];
      for (const [name] of small) byIndustry.delete(name);
      byIndustry.set("Other", other);
    }
  }
  return [...byIndustry]
    .map(([name, members]) => ({
      name,
      members: [...members].sort((a, b) => b.pct - a.pct),
      weight: members.reduce((sum, { pct }) => sum + pct, 0),
    }))
    .sort((a, b) => b.weight - a.weight);
}

interface Picked {
  stock: HomeStock;
  /** The tile, within the map. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The companies that rank after the list, by industry. A tile's size is its short interest and its
 * colour the change over the list's period, or the level. Pressing one opens a card beside it.
 */
export function RestMap({
  stocks,
  periodName,
  stale,
  failed,
}: {
  stocks: HomeStock[];
  periodName: string;
  stale: boolean;
  failed: boolean;
}) {
  const [view, setView] = useKept<View>("map view", "change");
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [picked, setPicked] = useState<Picked | null>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
      setPicked(null);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // A company that has gone up into the list, or a new period's figures.
  useEffect(() => setPicked(null), [stocks]);

  useEffect(() => {
    if (!picked) return;
    const onPress = (event: Event) => {
      const target = event.target as Element;
      if (!target.closest(".sh-rm-card, .sh-rm-tile")) setPicked(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setPicked(null);
      box.current?.querySelector<HTMLElement>(`[data-code="${picked.stock.code}"]`)?.focus();
    };
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("keydown", onKey);
    };
  }, [picked]);

  const phone = size.width > 0 && size.width < PHONE;
  const groups = useMemo(() => {
    if (!size.width) return [];
    const shown = phone ? stocks.slice(0, PHONE_TILES) : stocks;
    return squarify(groupsOf(shown, phone), ({ weight }) => weight, { x: 0, y: 0, ...size }).map(
      (group) => ({
        ...group,
        tiles: squarify(group.item.members, ({ pct }) => pct, {
          x: 0,
          y: HEAD,
          width: group.width,
          height: Math.max(0, group.height - HEAD),
        }),
      }),
    );
  }, [stocks, size, phone]);

  const words =
    view === "change"
      ? `How each one changed over ${periodName}, by industry. Red is more sold short, green is less.`
      : `How much of each one is sold short, by industry. The stronger the colour, the more, up to ${LEVEL_STEPS.at(-1)}% and over.`;

  return (
    <section className="sh-rm" aria-labelledby="shorts-map">
      <div className="sh-rm-band" aria-hidden>
        {(["night", "dawn"] as const).map((time) => (
          // Cut to size and compressed by hand. CSS shows one; a lazy hidden image never loads.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={time}
            className={`sh-art-${time}`}
            src={`${HOME_ART}/map-band-${time}.webp`}
            alt=""
            loading="lazy"
            decoding="async"
          />
        ))}
      </div>
      <div className="sh-wide">
        <header className="sh-rm-head">
          <div>
            <h2 id="shorts-map">
              <span className="sh-rm-wide">The rest of the top 100</span>
              <span className="sh-rm-phone">The next {Math.min(PHONE_TILES, stocks.length)}</span>
            </h2>
            <p>{words}</p>
          </div>
          <div className="sh-rm-tools">
            <RangePicker label="Colour by" options={VIEWS} value={view} onChange={setView} />
            <EmbedDialog target={{ kind: "treemap", period: "3m" }} />
          </div>
        </header>
        {failed && (
          <p role="alert" className="sh-rm-note">
            The map still shows three months: that period did not load.
          </p>
        )}
        <div
          ref={box}
          className={cx("sh-rm-map", stale && "is-stale")}
          role="group"
          aria-label="Short interest by industry"
          aria-busy={stale}
        >
          {groups.map(({ item, x, y, width, height, tiles }) => (
            <div
              key={item.name}
              className="sh-rm-group"
              role="group"
              aria-label={item.name}
              style={{ left: x, top: y, width, height }}
            >
              <GroupName name={item.name} width={width - GAP} />
              {tiles.map((tile) => (
                <Tile
                  key={tile.item.code}
                  stock={tile.item}
                  view={view}
                  periodName={periodName}
                  open={picked?.stock.code === tile.item.code}
                  style={{
                    left: tile.x,
                    top: tile.y,
                    width: tile.width - GAP,
                    height: tile.height - GAP,
                  }}
                  onPick={() =>
                    setPicked((now) =>
                      now?.stock.code === tile.item.code
                        ? null
                        : {
                            stock: tile.item,
                            x: x + tile.x,
                            y: y + tile.y,
                            width: tile.width - GAP,
                            height: tile.height - GAP,
                          },
                    )
                  }
                />
              ))}
            </div>
          ))}
          {picked && (
            <Card key={picked.stock.code} picked={picked} within={size.width} periodName={periodName} />
          )}
        </div>
      </div>
    </section>
  );
}

function GroupName({ name, width }: { name: string; width: number }) {
  const label = name.length * 7.4 > width ? (SHORT_NAMES[name] ?? name) : name;
  const props = { className: "sh-rm-name", title: name, style: { width } };
  return industryLabel(name) ? (
    <Link href={`/industry/${createSlug(name)}`} prefetch={false} {...props}>
      {label}
    </Link>
  ) : (
    <span {...props}>{label}</span>
  );
}

function Tile({
  stock,
  view,
  periodName,
  open,
  style,
  onPick,
}: {
  stock: HomeStock;
  view: View;
  periodName: string;
  open: boolean;
  style: { left: number; top: number; width: number; height: number };
  onPick: () => void;
}) {
  const { code, name, pct, change, note } = stock;
  const { width, height } = style;
  const big = width > 92 && height > 74;
  const value =
    view === "level" ? `${fixed(pct, 1)}%` : change === null ? "n/c" : signed(change, 2);
  const showCode = width > code.length * 9 + 16 && height > 20;
  const showValue = height > 40 && width > 44 && value.length * (big ? 12 : 8.8) + 14 < width;
  const showLogo = width > 84 && height > 46;
  const spoken = [
    `${name}, ${code}`,
    `${fixed(pct, 2)}% sold short`,
    change === null
      ? `no comparable figure${note ? ` (${note.toLowerCase()})` : ""}`
      : `${signed(change, 2)} points over ${periodName}`,
  ].join(", ");
  return (
    <a
      href={`/shorts/${code}`}
      data-code={code}
      className={cx("sh-rm-tile", `sh-tile--${tone(stock, view)}`, open && "is-open")}
      style={style}
      aria-label={spoken}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={(event: MouseEvent) => {
        if (!isPlainLeftClick(event)) return;
        event.preventDefault();
        onPick();
      }}
    >
      {showCode && (
        <span className="sh-rm-code">
          {showLogo && <StockLogo code={code} size={big ? 24 : 18} />}
          {code}
        </span>
      )}
      {showValue && <span className={cx("sh-rm-value sh-num", big && "is-big")}>{value}</span>}
    </a>
  );
}

/** Beside its tile and never over it: above it, or below one that is near the top. */
function Card({
  picked: { stock, x, y, width, height },
  within,
  periodName,
}: {
  picked: Picked;
  within: number;
  periodName: string;
}) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => card.current?.querySelector("a")?.focus({ preventScroll: true }), []);
  const wide = within < PHONE ? CARD.phone : CARD.width;
  const left = Math.max(0, Math.min(within - wide, x + width / 2 - wide / 2));
  const below = y < CARD.height + 12;
  const style: CSSProperties = {
    width: wide,
    left,
    ...(below ? { top: y + height + 8 } : { top: y - 8, translate: "0 -100%" }),
    transformOrigin: `${x + width / 2 - left}px ${below ? "0" : "100%"}`,
  };
  const { code, name, pct, change, industry } = stock;
  return (
    <div ref={card} className="sh-rm-card" role="dialog" aria-label={name} style={style}>
      <div className="sh-rm-card-id">
        <StockLogo code={code} size={36} />
        <span>
          <b>{name}</b>
          <span>
            {code}
            {industry ? ` · ${industry}` : ""}
          </span>
        </span>
      </div>
      <dl>
        <div>
          <dt>sold short</dt>
          <dd className="sh-num">{fixed(pct, 2)}%</dd>
        </div>
        {change !== null && (
          <div>
            <dt>over {periodName}</dt>
            <dd className={cx("sh-num", change > 0 ? "is-up" : change < 0 && "is-down")}>
              {signed(change, 2)}
            </dd>
          </div>
        )}
      </dl>
      <OpenStock code={code} name={name} full />
    </div>
  );
}
