/**
 * Packs companies over a whole sphere, edge to edge: one cell each, its area in step with the
 * size it is given, the companies of an industry together in one region.
 *
 * Regular hexagons of different sizes cannot fill a ball, so the cells are a weighted
 * tessellation instead: a point belongs to the company whose `site · point × weight` is largest.
 * Moving each site to the middle of its cell, again and again, leaves cells of five to seven
 * sides. The same companies always give the same globe, and a small change in size moves it a
 * little: a company's place comes from its code, not from its rank on the day.
 *
 * `packGlobe` is the slow part and runs on the server. The browser gets sites and weights, and
 * `cellsOf` works the outlines out again from those.
 */
export type Vec = readonly [number, number, number];
export interface Site {
  /** A point on the unit sphere. */
  p: Vec;
  weight: number;
}
export interface PackItem {
  code: string;
  /** Which industry, as an index. */
  group: number;
  /** What its area is in step with. Above 0. */
  size: number;
}
/** A cell's corners in order, and for each side the cell across it. */
export interface Cell {
  corners: Vec[];
  across: number[];
}

export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (x: number, y: number, z: number): Vec => {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
};
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** The point `t` of the way from `a` to `b`. */
export const between = (a: Vec, b: Vec, t: number): Vec =>
  unit(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
export const angle = (a: Vec, b: Vec) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/** The point an angle away from `p`, in a direction. */
function away(p: Vec, distance: number, direction: number): Vec {
  const raw = cross(Math.abs(p[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], p);
  const x = unit(...raw);
  const y = cross(p, x);
  const [c, s] = [Math.cos(distance), Math.sin(distance)];
  const [u, v] = [Math.cos(direction) * s, Math.sin(direction) * s];
  return unit(p[0] * c + x[0] * u + y[0] * v, p[1] * c + x[1] * u + y[1] * v, p[2] * c + x[2] * u + y[2] * v);
}

/** Keeps the part of a cell where `point · normal >= depth`. */
export function clip(cell: Cell, normal: Vec, depth: number, by: number): Cell {
  const corners: Vec[] = [];
  const across: number[] = [];
  const count = cell.corners.length;
  for (let i = 0; i < count; i += 1) {
    const a = cell.corners[i]!;
    const b = cell.corners[(i + 1) % count]!;
    const da = dot(a, normal) - depth;
    const db = dot(b, normal) - depth;
    if (da >= 0) {
      corners.push(a);
      across.push(cell.across[i]!);
    }
    if (da >= 0 !== db >= 0) {
      corners.push(between(a, b, da / (da - db)));
      across.push(da >= 0 ? by : cell.across[i]!);
    }
  }
  return { corners, across };
}

/** One cell, cut by its neighbours, nearest first. `near` holds who could touch it. */
function cellOf(sites: readonly Site[], index: number, near: readonly number[]): Cell {
  const me = sites[index]!;
  const order = near
    .map((j) => [dot(sites[j]!.p, me.p), j] as const)
    .sort((a, b) => b[0] - a[0]);
  let cell: Cell = {
    corners: Array.from({ length: 8 }, (_, k) => away(me.p, 1.35, (k * Math.PI) / 4)),
    across: Array<number>(8).fill(-1),
  };
  for (const [, j] of order) {
    const other = sites[j]!;
    const x = me.p[0] * me.weight - other.p[0] * other.weight;
    const y = me.p[1] * me.weight - other.p[1] * other.weight;
    const z = me.p[2] * me.weight - other.p[2] * other.weight;
    if (x === 0 && y === 0 && z === 0) continue;
    const normal = unit(x, y, z);
    if (cell.corners.every((corner) => dot(corner, normal) >= 0)) continue;
    cell = clip(cell, normal, 0, j);
    if (cell.corners.length < 3) return { corners: [], across: [] };
  }
  return cell;
}

const score = (site: Site, { p }: Site) => dot(site.p, p) * site.weight;

/** `times` the way from `a` to `b`, which may be past it. */
function along(a: Vec, b: Vec, times: number): Vec {
  const whole = angle(a, b);
  const c = Math.cos(whole);
  const side = unit(b[0] - a[0] * c, b[1] - a[1] * c, b[2] - a[2] * c);
  const [cos, sin] = [Math.cos(whole * times), Math.sin(whole * times)];
  return unit(a[0] * cos + side[0] * sin, a[1] * cos + side[1] * sin, a[2] * cos + side[2] * sin);
}

/** Who could touch whom, from how far each cell reaches. Generous, because a miss is a hole. */
function neighbours(sites: readonly Site[], reach: readonly number[]): number[][] {
  const near: number[][] = sites.map(() => []);
  for (let i = 0; i < sites.length; i += 1) {
    for (let j = i + 1; j < sites.length; j += 1) {
      const limit = reach[i]! + reach[j]!;
      if (limit >= Math.PI || dot(sites[i]!.p, sites[j]!.p) > Math.cos(limit)) {
        near[i]!.push(j);
        near[j]!.push(i);
      }
    }
  }
  return near;
}

const triangle = (a: Vec, b: Vec, c: Vec) =>
  2 * Math.atan2(Math.abs(dot(a, cross(b, c))), 1 + dot(a, b) + dot(b, c) + dot(c, a));

/** A cell's area on the unit sphere and its middle. */
export function measure({ corners }: Pick<Cell, "corners">): { area: number; middle: Vec } {
  let area = 0;
  const sum: [number, number, number] = [0, 0, 0];
  for (let i = 1; i < corners.length - 1; i += 1) {
    const [a, b, c] = [corners[0]!, corners[i]!, corners[i + 1]!];
    const part = triangle(a, b, c);
    area += part;
    for (const k of [0, 1, 2] as const) sum[k] += (a[k] + b[k] + c[k]) * part;
  }
  return { area, middle: unit(...sum) };
}

const reachOf = (site: Site, cell: Cell) =>
  cell.corners.reduce((most, corner) => Math.max(most, angle(corner, site.p)), 0);

/** Every cell's outline. Together they cover the sphere. */
export function cellsOf(sites: readonly Site[]): Cell[] {
  // The first look takes in everyone within a wide ring; the second only those that can touch.
  const wide = Math.min(Math.PI, 7 / Math.sqrt(sites.length));
  const rough = neighbours(sites, sites.map(() => wide / 2));
  const reach = sites.map((site, i) => reachOf(site, cellOf(sites, i, rough[i]!)) || 0.05);
  const near = neighbours(sites, reach.map((r) => r * 1.02 + 1e-4));
  return sites.map((_, i) => cellOf(sites, i, near[i]!));
}

interface Moving extends Site {
  want: number;
  group: number;
}

/** Pushes discs as large as the cells apart until they hardly overlap, inside the walls. */
function spread(sites: Moving[], walls: readonly Vec[], rounds: number): void {
  const radius = sites.map(({ want }) => Math.sqrt(want / Math.PI) * 0.94);
  for (let round = 0; round < rounds; round += 1) {
    for (let i = 0; i < sites.length; i += 1) {
      for (let j = i + 1; j < sites.length; j += 1) {
        const a = sites[i]!;
        const b = sites[j]!;
        const need = radius[i]! + radius[j]!;
        if (dot(a.p, b.p) <= Math.cos(need)) continue;
        const apart = angle(a.p, b.p);
        if (apart < 1e-6) {
          b.p = away(b.p, need, j);
          continue;
        }
        // The smaller one moves further.
        const over = (need - apart) * 0.6;
        const mine = b.want / (a.want + b.want);
        const [p, q] = [a.p, b.p];
        a.p = along(q, p, 1 + (over * mine) / apart);
        b.p = along(p, q, 1 + (over * (1 - mine)) / apart);
      }
    }
    sites.forEach((site, i) => {
      for (const wall of walls) {
        const depth = radius[i]! * 0.8 - dot(site.p, wall);
        if (depth > 0) site.p = unit(site.p[0] + wall[0] * depth, site.p[1] + wall[1] * depth, site.p[2] + wall[2] * depth);
      }
    });
  }
}

/** Moves sites to the middle of their cells and weights towards the areas asked for. */
function* settle(
  sites: Moving[],
  rounds: number,
  pull: number,
  { hold = 0, walls = [] as readonly Vec[] } = {},
): Generator<void, void> {
  let near: number[][] = [];
  const radius = sites.map(({ want }) => Math.sqrt(want / Math.PI));
  const mean = sites.reduce((sum, { want }) => sum + want, 0) / sites.length;
  const reach = sites.map(({ want }) => Math.sqrt(Math.max(want, mean) / Math.PI) * 2.5 + 0.04);
  for (let round = 0; round < rounds; round += 1) {
    if (round % 6 === 0) near = neighbours(sites, reach);
    const seen = sites.map((site, i) => {
      const cell = walls.reduce((left, wall) => clip(left, wall, 0, -1), cellOf(sites, i, near[i]!));
      // `gain`: how much area a little more weight would win, as each side moves by that over its
      // neighbour's distance. `most`: the change that moves no side by more than a sixth of a cell.
      let gain = 0;
      let most = Infinity;
      cell.corners.forEach((corner, k) => {
        const j = cell.across[k]!;
        const other = sites[j];
        if (!other) return;
        const apart = angle(site.p, other.p) + 1e-6;
        gain += angle(corner, cell.corners[(k + 1) % cell.corners.length]!) / apart;
        most = Math.min(most, 0.16 * apart * Math.min(radius[i]!, radius[j]!));
      });
      return { ...measure(cell), gain, most };
    });
    let total = 0;
    sites.forEach((site, i) => {
      const { area, middle, gain, most } = seen[i]!;
      if (area > 0) {
        const change = (0.5 * (site.want - area)) / Math.max(gain, 1);
        if (gain > 0) site.weight += Math.max(-most, Math.min(most, change));
        site.p = between(site.p, middle, pull);
      } else {
        // Covered by a heavier neighbour: stepped out to its rim, with its own weight again.
        const cover = near[i]!.reduce((most, j) => (score(sites[j]!, site) > score(sites[most]!, site) ? j : most), i);
        if (cover !== i) {
          const over = sites[cover]!;
          const ahead = angle(over.p, site.p) || 1e-3;
          const out = (radius[cover]! + radius[i]!) / ahead;
          site.p = ahead < 1e-3 ? away(over.p, radius[cover]! + radius[i]!, i) : along(over.p, site.p, out);
          site.weight = (over.weight * Math.cos(radius[cover]!)) / Math.cos(radius[i]!);
        }
      }
      total += site.weight;
    });
    for (const site of sites) site.weight /= total / sites.length;
    if (hold > 0 && round % 5 === 4) gather(sites, hold);
    yield;
  }
}

/** A light pull on each company to the middle of its own industry, so that none drifts off alone. */
function gather(sites: Moving[], hold: number): void {
  const middles = new Map<number, [number, number, number]>();
  for (const { group, p, want } of sites) {
    const sum = middles.get(group) ?? [0, 0, 0];
    for (const k of [0, 1, 2] as const) sum[k] += p[k] * want;
    middles.set(group, sum);
  }
  for (const site of sites) site.p = between(site.p, unit(...middles.get(site.group)!), hold);
}

/** The same number from 0 to 1 for the same text, always. */
export function share(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

/**
 * Where each company goes. `homes` gives each group its place to start from. Returned in the
 * order of `items`. About two seconds of work for 800 companies, so it stops between rounds and
 * a server can answer others in the gaps.
 */
export function* packing(
  items: readonly PackItem[],
  homes: readonly Vec[],
  rounds = 80,
): Generator<void, Site[]> {
  const all = items.reduce((sum, { size }) => sum + size, 0);
  const wants = items.map(({ size }) => (size / all) * 4 * Math.PI);

  const used = [...new Set(items.map(({ group }) => group))].sort((a, b) => a - b);
  const regions: Moving[] = used.map((group) => {
    const want = items.reduce((sum, item, i) => (item.group === group ? sum + wants[i]! : sum), 0);
    return { p: homes[group]!, weight: 1 + want / (2 * Math.PI), want, group };
  });
  if (regions.length > 1) yield* settle(regions, 200, 0.35);
  const outlines = cellsOf(regions);

  const sites: Moving[] = items.map(({ group }, i) => ({ p: homes[group]!, weight: 1 + wants[i]! / (2 * Math.PI), want: wants[i]!, group }));
  for (const [at, group] of used.entries()) {
    const { corners } = outlines[at]!;
    const { middle } = measure(outlines[at]!);
    const walls = corners.map((a, i) => {
      const normal = unit(...cross(a, corners[(i + 1) % corners.length]!));
      return dot(normal, middle) < 0 ? unit(-normal[0], -normal[1], -normal[2]) : normal;
    });
    // The largest in the middle of its industry, the rest round it by size.
    let inside = 0;
    const own = items
      .map(({ code, size }, i) => ({ code, size, i }))
      .filter(({ i }) => items[i]!.group === group)
      .sort((a, b) => b.size - a.size || a.code.localeCompare(b.code))
      .map(({ code, i }, rank) => {
        const site = sites[i]!;
        let from = rank === 0 ? 0.002 : Math.sqrt((inside + site.want / 2) / Math.PI);
        inside += site.want;
        do {
          site.p = away(middle, from, share(code) * 2 * Math.PI);
          from *= 0.94;
        } while (walls.some((wall) => dot(wall, site.p) < 0.003));
        return site;
      });
    if (own.length < 2) continue;
    spread(own, walls, 60);
    yield;
    yield* settle(own, rounds, 0.35, { walls });
  }
  if (used.length < 2) return sites.map(({ p, weight }) => ({ p, weight }));

  // Then all together, so that cells on a border keep their shape too. Now and then that leaves a
  // company cut off from its industry: then again, held tighter, and the most whole one is kept.
  const groups = items.map(({ group }) => group);
  const start = sites.map(({ p, weight }) => ({ p, weight }));
  let best = start;
  let fewest = Infinity;
  for (const hold of [0.02, 0.05, 0.1, 0.2]) {
    sites.forEach((site, i) => Object.assign(site, start[i]));
    yield* settle(sites, rounds / 2, 0.3, { hold });
    yield* settle(sites, 90, 0);
    const pieces = [...piecesOf(cellsOf(sites), groups).values()].reduce((sum, count) => sum + count, 0);
    if (pieces < fewest) [fewest, best] = [pieces, sites.map(({ p, weight }) => ({ p, weight }))];
    if (pieces === used.length) break;
  }
  return best;
}

/** The same in one go. */
export function packGlobe(items: readonly PackItem[], homes: readonly Vec[], rounds?: number): Site[] {
  const work = packing(items, homes, rounds);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** How many separate pieces each group is in: 1 for a region that holds together. */
export function piecesOf(cells: readonly Cell[], groups: readonly number[]): Map<number, number> {
  const pieces = new Map<number, number>();
  const seen = new Set<number>();
  cells.forEach((_, start) => {
    if (seen.has(start)) return;
    const group = groups[start]!;
    pieces.set(group, (pieces.get(group) ?? 0) + 1);
    const waiting = [start];
    seen.add(start);
    while (waiting.length > 0) {
      for (const next of cells[waiting.pop()!]!.across) {
        if (next < 0 || seen.has(next) || groups[next] !== group) continue;
        seen.add(next);
        waiting.push(next);
      }
    }
  });
  return pieces;
}

/**
 * Gives each group one of `count` colours so that two that touch never share one. Four are always
 * enough while every region is in one piece; if one is not, the least clash is taken.
 */
export function colourGroups(cells: readonly Cell[], groups: readonly number[], count: number): Map<number, number> {
  const touching = new Map<number, Set<number>>([...new Set(groups)].map((group) => [group, new Set()]));
  cells.forEach((cell, i) =>
    cell.across.forEach((j) => {
      if (j < 0 || groups[j] === groups[i]) return;
      touching.get(groups[i]!)!.add(groups[j]!);
      touching.get(groups[j]!)!.add(groups[i]!);
    }),
  );
  const order = [...touching.keys()].sort(
    (a, b) => touching.get(b)!.size - touching.get(a)!.size || a - b,
  );
  const chosen = new Map<number, number>();
  // A group's own colour first, so that it seldom changes from one report to the next, then the
  // least used, so that no one colour takes over the globe.
  const choices = (group: number) => {
    const uses = Array<number>(count).fill(0);
    for (const colour of chosen.values()) uses[colour] += 1;
    const own = group % count;
    return uses
      .map((_, colour) => colour)
      .sort((a, b) => Number(b === own) - Number(a === own) || uses[a]! - uses[b]! || a - b);
  };
  const clashes = (group: number, colour: number) =>
    [...touching.get(group)!].filter((other) => chosen.get(other) === colour).length;
  let tries = 0;
  const place = (at: number): boolean => {
    const group = order[at];
    if (group === undefined) return true;
    for (const colour of choices(group)) {
      if (clashes(group, colour) > 0) continue;
      if ((tries += 1) > 20_000) return false;
      chosen.set(group, colour);
      if (place(at + 1)) return true;
      chosen.delete(group);
    }
    return false;
  };
  if (!place(0)) {
    chosen.clear();
    for (const group of order) {
      chosen.set(group, choices(group).sort((a, b) => clashes(group, a) - clashes(group, b))[0]!);
    }
  }
  return chosen;
}
