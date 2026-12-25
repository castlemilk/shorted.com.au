import { fmtDropsDate } from "./drops-freshness";

/**
 * How the discounting index of /price-drops is read and dated. Pure, so the
 * server-rendered page of the uplift and the client boards of the current one
 * say the same.
 */

/**
 * Plain-object mirror of the generated `DropIndexPoint` proto message — kept
 * structural (not imported from the gen module) so a client component's
 * props stay trivially serializable across the RSC boundary.
 */
export interface DropIndexPointView {
  snapshotDate: string;
  dropRate: number;
  medianDropPct: number;
  panelSuburbs: number;
  coverageRatio: number;
  isGap: boolean;
  activeAddresses: number;
  droppedAddresses: number;
  withdrawnThenRelisted: number;
  delistedCount: number;
  /** Set when medianDropPct is withheld (fewer than 3 dropped addresses). */
  medianWithheld?: boolean;
}

// A small dead-band so day-to-day noise in the equal-weighted rate isn't
// reported as a trend reversal.
const TREND_DEAD_BAND = 0.005; // 0.5 percentage points

// Tracking only started 2026-08-13 (see dropIndexTrackingSince in
// house_prices.go), so early on there are only a handful of trustworthy daily
// points. Five points cannot support a rising/falling/flat claim — that reads
// as manufactured precision off noise. Below this count we still show the
// current level (a real, single-day reading) but withhold any direction
// claim until there is enough history to make one honestly.
const MIN_POINTS_FOR_DIRECTION = 14;

export function fmtDate(isoDate: string): string {
  // Snapshot dates are plain calendar dates. UTC midnight falls on the same
  // calendar day in Sydney, so the shared formatter never shifts them.
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return fmtDropsDate(d, { withYear: false });
}

export function fmtPercent(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`;
}

/**
 * A change between two rates is a difference of percentages: percentage
 * POINTS, never "%". 3.9% -> 6.4% is "up 2.5 percentage points", not "up 2.5%"
 * (which would be a 64% rise).
 */
function fmtPoints(fraction: number): string {
  return `${(Math.abs(fraction) * 100).toFixed(1)} percentage points`;
}

export interface DropIndexReading {
  /** The latest publishable (non-gap) point. */
  latest: DropIndexPointView;
  /** "Reading for 22 Sep" or "Last reliable reading 26 Aug". */
  label: string;
  /**
   * Set when newer snapshots exist but every one of them is a gap: the date
   * of the first gap day after the reading. The reading is then older than the
   * series and must say so.
   */
  gapsSince?: string;
  /**
   * Set when the crawl data behind the reading ends on an earlier day than
   * the reading's own snapshot date: the day it ends.
   */
  dataTo?: string;
}

/**
 * Dates the reading both the hero and the capitulation board show. Gap days
 * are dropped before plotting, so when the crawl's coverage falls below the
 * index's threshold the "latest" reading silently becomes an old one — on
 * 2026-09-23 the page showed 26 Aug's figures, undated, a month after every
 * later day had been a gap. Returns undefined when nothing is publishable.
 */
export function describeReading(
  points: DropIndexPointView[],
  dataThroughIso?: string,
): DropIndexReading | undefined {
  const usable = points.filter((p) => !p.isGap);
  const latest = usable[usable.length - 1];
  if (!latest) return undefined;
  const dataTo = crawlEndsBefore(latest.snapshotDate, dataThroughIso);
  const newest = points[points.length - 1]!;
  if (newest.snapshotDate === latest.snapshotDate) {
    return { latest, label: `Reading for ${fmtDate(latest.snapshotDate)}`, dataTo };
  }
  const firstGap = points.find((p) => p.snapshotDate > latest.snapshotDate);
  return {
    latest,
    label: `Last reliable reading ${fmtDate(latest.snapshotDate)}`,
    gapsSince: firstGap ? fmtDate(firstGap.snapshotDate) : undefined,
    dataTo,
  };
}

/**
 * The collector writes a snapshot every day whether or not the crawl ran, and
 * the 14-day sweep window keeps coverage above the gap threshold for up to ~13
 * days after the crawl stops — so "Reading for 23 Sep" can sit over data that
 * ended on 15 Sep (measured on prod 2026-09-24, VIC). Returns the day the data
 * ends when that is before the snapshot date. Both are compared as UTC
 * calendar days: snapshot dates are UTC dates (the collector's `from` is
 * yesterday in UTC).
 */
function crawlEndsBefore(snapshotDate: string, dataThroughIso?: string): string | undefined {
  if (!dataThroughIso) return undefined;
  const through = new Date(dataThroughIso);
  if (Number.isNaN(through.getTime())) return undefined;
  const throughDay = through.toISOString().slice(0, 10);
  return throughDay < snapshotDate ? fmtDate(throughDay) : undefined;
}

/** The reading's date line: label, plus why it should be read with care. */
export function readingCaption(reading: DropIndexReading): string {
  const notes: string[] = [];
  if (reading.gapsSince) {
    notes.push(`crawl coverage has been too thin to publish a reading since ${reading.gapsSince}`);
  }
  if (reading.dataTo) {
    notes.push(`the listing data behind it runs only to ${reading.dataTo}`);
  }
  return notes.length > 0 ? `${reading.label} — ${notes.join("; ")}` : reading.label;
}

/** Which way the index has moved over the publishable points, once there are enough to say. */
export function indexTrend(
  plotted: DropIndexPointView[],
  latest: DropIndexPointView,
  trackingSince: string,
) {
  const earliest = plotted[0]!;
  const delta = latest.dropRate - earliest.dropRate;
  const hasEnoughHistoryForDirection = plotted.length >= MIN_POINTS_FOR_DIRECTION;

  let direction: "rising" | "falling" | "flat" = "flat";
  if (delta > TREND_DEAD_BAND) direction = "rising";
  else if (delta < -TREND_DEAD_BAND) direction = "falling";

  const directionLabel = !hasEnoughHistoryForDirection
    ? `Not enough history yet to call a direction — tracking since ${fmtDate(trackingSince || earliest.snapshotDate)}`
    : direction === "rising"
      ? `up ${fmtPoints(delta)} since ${fmtDate(earliest.snapshotDate)}`
      : direction === "falling"
        ? `down ${fmtPoints(delta)} since ${fmtDate(earliest.snapshotDate)}`
        : `flat since ${fmtDate(earliest.snapshotDate)}`;

  return { earliest, direction, hasEnoughHistoryForDirection, label: directionLabel };
}
