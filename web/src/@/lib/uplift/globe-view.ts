import {
  angle,
  between,
  cellsOf,
  clip,
  cross,
  dot,
  measure,
  unit,
  type Site,
  type Vec,
} from "./globe-pack";

/**
 * The industry globe on a canvas: what is turned, drawn and found under a finger. No page code
 * and no colours of its own: the page hands it a `GlobeLook` read from the stylesheet.
 */
export interface GlobeIndustry {
  name: string;
  /** What its tag says. */
  short: string;
  slug: string;
  /** Which edge colour. Two industries that touch never share one. */
  hue: number;
}
export interface GlobeCompany {
  code: string;
  name: string;
  /** Its place in `industries`. */
  industry: number;
  /** Percent of its shares sold short. */
  pct: number;
  /** Percentage points over the period, or null when the two reports cannot be compared. */
  change: number | null;
  /** In millions of dollars, or null when no price is held. */
  cap: number | null;
  site: Site;
}
/** A company with its outline worked out. */
export interface GlobeTile extends GlobeCompany {
  middle: Vec;
  /** How far its middle is from its nearest side. */
  room: number;
  corners: Vec[];
  whole: Vec[];
  edge: Vec[];
}
export interface GlobeRegion extends GlobeIndustry {
  index: number;
  own: GlobeTile[];
  middle: Vec;
  reach: number;
}
export interface Globe {
  tiles: GlobeTile[];
  regions: GlobeRegion[];
}
export type GlobeColour = "change" | "level";

export interface GlobeLook {
  ground: string;
  ring: string;
  flat: string;
  none: string;
  dim: string;
  /** Small to large. */
  rose: [string, string, string];
  fell: [string, string, string];
  level: [string, string, string, string, string];
  hue: string[];
  font: string;
  dark: boolean;
}

export const CHANGE_STEPS = [0.25, 1, 3] as const;
export const LEVEL_STEPS = [2, 4, 7, 10] as const;

/** How far a cell stands back from its own industry, and from the next one, whose colours show between. */
const INNER = 0.0026;
const OUTER = 0.0088;

/** An outline with its long sides bent round the sphere. */
const bend = (corners: readonly Vec[]): Vec[] =>
  corners.flatMap((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    const steps = Math.ceil(angle(a, b) / 0.09) || 1;
    return Array.from({ length: steps }, (_, k) => between(a, b, k / steps));
  });

/** The same with its corners a little rounded. */
function soften(corners: readonly Vec[], room: number): Vec[] {
  const count = corners.length;
  const points: Vec[] = [];
  for (let i = 0; i < count; i += 1) {
    const before = corners[(i + count - 1) % count]!;
    const corner = corners[i]!;
    const after = corners[(i + 1) % count]!;
    const [into, out] = [angle(before, corner), angle(corner, after)];
    if (into < 1e-5 || out < 1e-5) {
      points.push(corner);
      continue;
    }
    const radius = Math.min(room * 0.2, into * 0.42, out * 0.42);
    const p = between(corner, before, radius / into);
    const q = between(corner, after, radius / out);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) points.push(between(between(p, corner, t), between(corner, q, t), t));
  }
  return bend(points);
}

export function buildGlobe(industries: readonly GlobeIndustry[], companies: readonly GlobeCompany[]): Globe {
  const cells = cellsOf(companies.map(({ site }) => site));
  const thin = Math.min(1, Math.sqrt(171 / companies.length));
  const tiles: GlobeTile[] = [];
  companies.forEach((company, i) => {
    const cell = cells[i]!;
    if (cell.corners.length < 3) return;
    const { middle } = measure(cell);
    let inside = cell;
    cell.corners.forEach((a, k) => {
      const side = unit(...cross(a, cell.corners[(k + 1) % cell.corners.length]!));
      const inward = dot(side, middle) < 0 ? unit(-side[0], -side[1], -side[2]) : side;
      const next = companies[cell.across[k]!];
      const back = next && next.industry !== company.industry ? OUTER : INNER;
      const cut = clip(inside, inward, back * thin, -1);
      if (cut.corners.length > 2) inside = cut;
    });
    const { corners } = inside;
    const room = Math.min(
      ...corners.map((a, k) => Math.abs(Math.asin(dot(unit(...cross(a, corners[(k + 1) % corners.length]!)), middle)))),
    );
    tiles.push({ ...company, middle, room, corners, whole: bend(cell.corners), edge: soften(corners, room) });
  });

  const regions = industries.flatMap((industry, index): GlobeRegion[] => {
    const own = tiles.filter((tile) => tile.industry === index);
    if (own.length === 0) return [];
    const sum: [number, number, number] = [0, 0, 0];
    for (const { middle, room } of own) for (const k of [0, 1, 2] as const) sum[k] += middle[k] * room ** 2;
    const middle = unit(...sum);
    const reach = Math.max(...own.flatMap(({ corners }) => corners.map((corner) => angle(corner, middle))));
    return [{ ...industry, index, own, middle, reach }];
  });
  return { tiles, regions };
}

const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** `amount` of the way from one #rrggbb to another. */
export const mix = (from: string, to: string, amount: number): string => {
  const end = parts(to);
  return `#${parts(from)
    .map((value, i) => Math.round(value + (end[i]! - value) * amount).toString(16).padStart(2, "0"))
    .join("")}`;
};
/** Black or white, whichever reads on a fill. */
export function inkOn(fill: string): string {
  const [r, g, b] = parts(fill).map((part) => {
    const value = part / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.2 ? "#111111" : "#ffffff";
}

/** Red where short selling rose and green where it fell, or how much is short. */
export function fillOf({ pct, change }: Pick<GlobeCompany, "pct" | "change">, by: GlobeColour, look: GlobeLook): string {
  if (by === "level") {
    const step = LEVEL_STEPS.findIndex((edge) => pct < edge);
    return look.level[step < 0 ? LEVEL_STEPS.length : step]!;
  }
  if (change === null) return look.none;
  const size = Math.abs(change);
  if (size < CHANGE_STEPS[0]) return look.flat;
  return look[change > 0 ? "rose" : "fell"][size < CHANGE_STEPS[1] ? 0 : size < CHANGE_STEPS[2] ? 1 : 2];
}

/** Where the globe is on the canvas, and which way it faces. */
export interface GlobeView {
  yaw: number;
  pitch: number;
  radius: number;
  x: number;
  y: number;
}
export interface GlobeState {
  look: GlobeLook;
  by: GlobeColour;
  lit: (tile: GlobeTile) => boolean;
  region: GlobeRegion | null;
  picked: GlobeTile | null;
  over: GlobeTile | null;
  /** Canvas pixels to a page pixel. */
  scale: number;
}
/** An industry's name as drawn, so that a tap on it can be told from one on a company. */
export interface GlobeTag {
  region: GlobeRegion;
  x: number;
  y: number;
  width: number;
  height: number;
}
type Point = [number, number];

function within(outline: readonly Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [ax, ay] = outline[i]!;
    const [bx, by] = outline[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** The part of an outline inside a box, which a closer look may leave only a corner of. */
function inBox(outline: readonly Point[], [left, top, right, bottom]: readonly [number, number, number, number]): Point[] {
  const sides = [
    ([x]: Point) => x - left,
    ([x]: Point) => right - x,
    ([, y]: Point) => y - top,
    ([, y]: Point) => bottom - y,
  ];
  let points = [...outline];
  for (const depth of sides) {
    points = points.flatMap((a, i) => {
      const b = points[(i + 1) % points.length]!;
      const [da, db] = [depth(a), depth(b)];
      const kept: Point[] = da >= 0 ? [a] : [];
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        kept.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      return kept;
    });
  }
  return points;
}

/** An outline's middle, by area. */
function centre(outline: readonly Point[]): Point | null {
  let [area, x, y] = [0, 0, 0];
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length]!;
    const part = ax * by - bx * ay;
    area += part;
    x += (ax + bx) * part;
    y += (ay + by) * part;
  });
  return Math.abs(area) < 1 ? null : [x / (3 * area), y / (3 * area)];
}

/** How far an outline reaches to each side at a height, or null when it is not there. */
function spanAt(outline: readonly Point[], y: number): Point | null {
  let [left, right] = [Infinity, -Infinity];
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [ax, ay] = outline[i]!;
    const [bx, by] = outline[j]!;
    if (ay > y === by > y) continue;
    const x = ((bx - ax) * (y - ay)) / (by - ay) + ax;
    [left, right] = [Math.min(left, x), Math.max(right, x)];
  }
  return left < right ? [left, right] : null;
}

/** The highest place where a label lies wholly on touching shapes, as its middle. */
function roomFor(shapes: readonly Point[][], width: number, height: number, px: number): Point | null {
  const tall = shapes.map((shape) => {
    const heights = shape.map(([, y]) => y);
    return { shape, top: Math.min(...heights), bottom: Math.max(...heights) };
  });
  const highest = Math.min(...tall.map(({ top }) => top));
  const lowest = Math.max(...tall.map(({ bottom }) => bottom));
  // The widest unbroken stretch at a height.
  const stretch = (y: number): Point => {
    const spans = tall.flatMap(({ shape, top, bottom }) => {
      const span = y < top || y > bottom ? null : spanAt(shape, y);
      return span ? [span] : [];
    });
    spans.sort((a, b) => a[0] - b[0]);
    let best: Point = [0, 0];
    let open: Point | null = null;
    for (const [left, right] of spans) {
      open = open && left <= open[1] + px ? [open[0], Math.max(open[1], right)] : [left, right];
      if (open[1] - open[0] > best[1] - best[0]) best = open;
    }
    return best;
  };
  for (let y = highest + height / 2; y <= lowest - height / 2; y += px) {
    const lines = [-0.45, 0, 0.45].map((part) => stretch(y + part * height));
    const left = Math.max(...lines.map(([from]) => from));
    const right = Math.min(...lines.map(([, to]) => to));
    if (right - left >= width) return [(left + right) / 2, y];
  }
  return null;
}

/** Draws one frame and says where the industries' tags are. */
export function drawGlobe(ctx: CanvasRenderingContext2D, globe: Globe, view: GlobeView, state: GlobeState): GlobeTag[] {
  const { radius: R, x: cx, y: cy } = view;
  const { look, scale: px, region: chosen } = state;
  const { width: W, height: H } = ctx.canvas;
  const [sy, cyaw, sp, cp] = [Math.sin(view.yaw), Math.cos(view.yaw), Math.sin(view.pitch), Math.cos(view.pitch)];
  const turn = (p: Vec): Vec => {
    const z = p[0] * sy + p[2] * cyaw;
    return [p[0] * cyaw - p[2] * sy, p[1] * cp - z * sp, p[1] * sp + z * cp];
  };
  // A point past the rim is drawn on it.
  const outline = (points: readonly Vec[]): Point[] =>
    points.map((p) => {
      const [x, y, z] = turn(p);
      const out = z < 0 ? Math.hypot(x, y) || 1 : 1;
      return [cx + (x / out) * R, cy - (y / out) * R];
    });
  const trace = (points: readonly Point[]) => {
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };

  const near = globe.tiles.flatMap((tile) => {
    const middle = turn(tile.middle);
    if (middle[2] < -0.05 && tile.corners.every((corner) => turn(corner)[2] < 0)) return [];
    const [x, y] = [cx + middle[0] * R, cy - middle[1] * R];
    const far = tile.room * R * 3 + 60 * px;
    return x < -far || x > W + far || y < -far || y > H + far ? [] : [{ tile, z: middle[2], x, y }];
  });

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, 2 * Math.PI);
  ctx.clip();
  ctx.lineJoin = "round";
  const wholes = new Map<GlobeRegion, Point[][]>();
  // Each industry's own colour first, whole. The companies go on top and leave a band of it round them.
  for (const region of globe.regions) {
    const on = !chosen || region === chosen;
    const hue = look.hue[region.hue % look.hue.length]!;
    ctx.fillStyle = ctx.strokeStyle = on ? hue : mix(hue, look.dim, 0.72);
    ctx.lineWidth = 0.8 * px;
    const shapes = near.flatMap(({ tile }) => (tile.industry === region.index ? [outline(tile.whole)] : []));
    wholes.set(region, shapes);
    ctx.beginPath();
    for (const shape of shapes) trace(shape);
    ctx.fill();
    ctx.stroke();
  }
  const drawn = near.map((item) => {
    const lit = state.lit(item.tile);
    const full = fillOf(item.tile, state.by, look);
    const fill = lit ? full : mix(full, look.dim, 0.67);
    const points = outline(item.tile.edge);
    ctx.beginPath();
    trace(points);
    ctx.fillStyle = fill;
    ctx.fill();
    return { ...item, lit, fill, points };
  });
  // Light from above, darker towards the rim: this is what makes it read as a ball.
  const light = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.36, R * 0.05, cx, cy, R);
  const shade = look.dark ? "0,0,0" : "70,55,40";
  light.addColorStop(0, `rgba(255,255,255,${look.dark ? 0.07 : 0.16})`);
  light.addColorStop(0.45, `rgba(${shade},0)`);
  light.addColorStop(0.78, `rgba(${shade},${look.dark ? 0.16 : 0.1})`);
  light.addColorStop(1, `rgba(${shade},${look.dark ? 0.6 : 0.36})`);
  ctx.fillStyle = light;
  ctx.fillRect(Math.max(0, cx - R), Math.max(0, cy - R), Math.min(W, 2 * R), Math.min(H, 2 * R));
  for (const tile of [state.over, state.picked]) {
    if (!tile || turn(tile.middle)[2] <= 0) continue;
    ctx.beginPath();
    trace(outline(tile.edge));
    ctx.strokeStyle = look.ring;
    ctx.lineWidth = (tile === state.picked ? 4 : 2.5) * px;
    ctx.stroke();
  }
  ctx.restore();

  // A tag sits in its own region, as near the top as it fits, so that it never lies over another
  // industry's companies. A region too small to hold its tag waits for a closer look.
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const size = Math.max(10.5, Math.min(13, R / px / 24)) * px;
  const atPicked = state.picked ? turn(state.picked.middle) : null;
  const tags: GlobeTag[] = [];
  for (const region of globe.regions) {
    if ((chosen ?? region) !== region || turn(region.middle)[2] < 0.3) continue;
    ctx.font = `600 ${size}px ${look.font}`;
    const width = ctx.measureText(region.short).width + size * 1.3;
    const height = size * 1.75;
    const spot = roomFor(wholes.get(region) ?? [], width, height, px);
    if (!spot) continue;
    const [x, y] = spot;
    if (x - width / 2 < 4 || x + width / 2 > W - 4 || y < height || y > H - height) continue;
    // Never over the company that was picked.
    if (
      atPicked &&
      Math.abs(cx + atPicked[0] * R - x) < width / 2 + 8 * px &&
      Math.abs(cy - atPicked[1] * R - y) < height / 2 + 8 * px
    )
      continue;
    tags.push({ region, x, y, width, height });
  }

  // Codes as large as fits the cell as it is seen, clear of the tags, with the percent when there
  // is room. One that the edge of the picture cuts has its code in the part that shows, whole.
  const edge = 6 * px;
  const frame = [edge, edge, W - edge, H - edge] as const;
  const gap = 3 * px;
  for (const { tile, z, fill, lit, ...seen } of drawn) {
    const crossed = seen.points.some(([a, b]) => a < frame[0] || a > frame[2] || b < frame[1] || b > frame[3]);
    const points = crossed ? inBox(seen.points, frame) : seen.points;
    const middle = crossed ? centre(points) : ([seen.x, seen.y] as const);
    if (!middle || (!crossed && z < 0.16)) continue;
    const [x, y] = middle;
    const wide = tile.code.length * 0.36;
    const most = Math.min(30 * px, (2 * tile.room * R) / (wide * 1.7));
    let put: { size: number; y: number; two: boolean } | null = null;
    for (const two of most > 11.5 * px ? [true, false] : [false]) {
      for (let s = most; !put && s >= (two ? 11.5 : 7.5) * px; s *= 0.86) {
        for (const lift of [0, 0.5, -0.5, 1]) {
          const at = y + lift * s;
          const [w, h] = [s * (wide + 0.1), s * (two ? 0.88 : 0.46)];
          if (
            tags.some(
              (tag) =>
                Math.abs(tag.x - x) < tag.width / 2 + w + gap && Math.abs(tag.y - at) < tag.height / 2 + h + gap,
            )
          )
            continue;
          const low = two ? w * 0.8 : w;
          if (
            within(points, x - w, at - h) &&
            within(points, x + w, at - h) &&
            within(points, x - low, at + h) &&
            within(points, x + low, at + h)
          ) {
            put = { size: s, y: at, two };
            break;
          }
        }
      }
      if (put) break;
    }
    if (!put) continue;
    const ink = inkOn(fill);
    ctx.fillStyle = lit ? ink : mix(ink, fill, 0.45);
    ctx.font = `600 ${put.size}px ${look.font}`;
    ctx.fillText(tile.code, x, put.two ? put.y - put.size * 0.34 : put.y);
    if (!put.two) continue;
    ctx.font = `500 ${put.size * 0.72}px ${look.font}`;
    ctx.fillText(`${tile.pct.toFixed(1)}%`, x, put.y + put.size * 0.52);
  }

  for (const { region, x, y, width, height } of tags) {
    const r = height / 2;
    ctx.beginPath();
    ctx.arc(x + width / 2 - r, y, r, -Math.PI / 2, Math.PI / 2);
    ctx.arc(x - width / 2 + r, y, r, Math.PI / 2, Math.PI * 1.5);
    ctx.closePath();
    const hue = look.hue[region.hue % look.hue.length]!;
    ctx.fillStyle = hue;
    ctx.fill();
    ctx.lineWidth = 1.5 * px;
    ctx.strokeStyle = look.ground;
    ctx.stroke();
    ctx.fillStyle = inkOn(hue);
    ctx.font = `600 ${size}px ${look.font}`;
    ctx.fillText(region.short, x, y + size * 0.04);
  }
  return tags;
}

/** What is under a point: an industry's tag, else the company whose cell it is. Null off the ball. */
export function findOnGlobe(
  globe: Globe,
  tags: readonly GlobeTag[],
  view: GlobeView,
  x: number,
  y: number,
  slack = 0,
): { region: GlobeRegion } | { tile: GlobeTile } | null {
  const tag = tags.find(
    (item) => Math.abs(item.x - x) < item.width / 2 + slack && Math.abs(item.y - y) < item.height / 2 + slack,
  );
  if (tag) return { region: tag.region };
  const u = (x - view.x) / view.radius;
  const v = (view.y - y) / view.radius;
  const out = u * u + v * v;
  if (out > 1) return null;
  const w = Math.sqrt(1 - out);
  const z = w * Math.cos(view.pitch) - v * Math.sin(view.pitch);
  const p: Vec = [
    u * Math.cos(view.yaw) + z * Math.sin(view.yaw),
    v * Math.cos(view.pitch) + w * Math.sin(view.pitch),
    z * Math.cos(view.yaw) - u * Math.sin(view.yaw),
  ];
  let best: GlobeTile | null = null;
  let most = -Infinity;
  for (const tile of globe.tiles) {
    const reach = dot(tile.site.p, p) * tile.site.weight;
    if (reach > most) [most, best] = [reach, tile];
  }
  return best ? { tile: best } : null;
}
