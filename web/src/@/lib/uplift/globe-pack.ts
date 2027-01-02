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

/** Eight directions round a site, from which its cell is cut. */
const WIDEST = 1.35;
const ROUND = Array.from({ length: 8 }, (_, k) => {
  const turn = (k * Math.PI) / 4;
  return [Math.sin(WIDEST) * Math.cos(turn), Math.sin(WIDEST) * Math.sin(turn)] as const;
});

/** What is left of a cell once its neighbour across has taken its side. */
function cut(cell: Cell, me: Site, other: Site, by: number): Cell {
  const x = me.p[0] * me.weight - other.p[0] * other.weight;
  const y = me.p[1] * me.weight - other.p[1] * other.weight;
  const z = me.p[2] * me.weight - other.p[2] * other.weight;
  if (x === 0 && y === 0 && z === 0) return cell;
  if (cell.corners.every((corner) => corner[0] * x + corner[1] * y + corner[2] * z >= 0)) return cell;
  const left = clip(cell, unit(x, y, z), 0, by);
  return left.corners.length < 3 ? { corners: [], across: [] } : left;
}

/** One cell, cut by the walls and then by its neighbours, nearest first. */
function cellOf(sites: readonly Site[], index: number, near: readonly number[], walls: readonly Vec[]): Cell {
  const me = sites[index]!;
  const { p } = me;
  const x = unit(...cross(Math.abs(p[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], p));
  const y = cross(p, x);
  const deep = Math.cos(WIDEST);
  let cell: Cell = {
    corners: ROUND.map(([u, v]) => [
      p[0] * deep + x[0] * u + y[0] * v,
      p[1] * deep + x[1] * u + y[1] * v,
      p[2] * deep + x[2] * u + y[2] * v,
    ]),
    across: Array<number>(8).fill(-1),
  };
  for (const wall of walls) cell = clip(cell, wall, 0, -1);
  const order = near.map((j) => [dot(sites[j]!.p, p), j] as const).sort((a, b) => b[0] - a[0]);
  for (const [, j] of order) {
    if (cell.corners.length === 0) break;
    cell = cut(cell, me, sites[j]!, j);
  }
  return cell;
}

/** `times` the way from `a` to `b`, which may be past it. */
function along(a: Vec, b: Vec, times: number): Vec {
  const whole = angle(a, b);
  const c = Math.cos(whole);
  const side = unit(b[0] - a[0] * c, b[1] - a[1] * c, b[2] - a[2] * c);
  const [cos, sin] = [Math.cos(whole * times), Math.sin(whole * times)];
  return unit(a[0] * cos + side[0] * sin, a[1] * cos + side[1] * sin, a[2] * cos + side[2] * sin);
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

/**
 * Every cell's outline, cut first by a guess at its neighbours. A cell cut by too few is too
 * large, never too small, so how far those cells reach says who else could touch them, and
 * those are cut too: no guess leaves a hole or an overlap.
 */
function tile(sites: readonly Site[], walls: readonly Vec[], guess: readonly number[][]): Cell[] {
  const cells = sites.map((_, i) => cellOf(sites, i, guess[i]!, walls));
  const reach = cells.map((cell, i) => reachOf(sites[i]!, cell) + 1e-4);
  const [cos, sin] = [reach.map(Math.cos), reach.map(Math.sin)];
  const known = new Int32Array(sites.length).fill(-1);
  for (let i = 0; i < sites.length; i += 1) {
    for (const j of guess[i]!) known[j] = i;
    const a = sites[i]!;
    for (let j = i + 1; j < sites.length; j += 1) {
      const b = sites[j]!;
      if (known[j] === i) continue;
      if (dot(a.p, b.p) <= cos[i]! * cos[j]! - sin[i]! * sin[j]! && reach[i]! + reach[j]! < Math.PI) continue;
      cells[i] = cut(cells[i]!, a, b, j);
      cells[j] = cut(cells[j]!, b, a, i);
    }
  }
  return cells;
}

/** A first guess: everyone within a ring that holds about a dozen. */
function ring(sites: readonly Site[]): number[][] {
  const edge = Math.cos(Math.min(Math.PI, 7 / Math.sqrt(sites.length)));
  const near: number[][] = sites.map(() => []);
  for (let i = 0; i < sites.length; i += 1) {
    for (let j = i + 1; j < sites.length; j += 1) {
      if (dot(sites[i]!.p, sites[j]!.p) < edge) continue;
      near[i]!.push(j);
      near[j]!.push(i);
    }
  }
  return near;
}

/** The next guess once there are cells: the ones each touches, and the ones those touch. */
const around = (cells: readonly Cell[]): number[][] =>
  cells.map(({ across }, i) => {
    const near = new Set<number>();
    for (const j of across) {
      if (j < 0) continue;
      near.add(j);
      for (const k of cells[j]!.across) if (k >= 0) near.add(k);
    }
    near.delete(i);
    return [...near];
  });

/** Every cell's outline. Together they cover the sphere. */
export const cellsOf = (sites: readonly Site[]): Cell[] => tile(sites, [], ring(sites));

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

/**
 * How much to change the logarithm of each weight so that every area comes out as asked, were the
 * areas to follow in a straight line (a Newton step). Widening a cell moves each of its sides,
 * and what one cell gains its neighbours lose, so the steps solve one linear system together:
 * here by conjugate gradients.
 */
function stepFor(sites: readonly Moving[], cells: readonly Cell[], short: readonly number[]): number[] {
  const count = sites.length;
  const own = Array<number>(count).fill(1e-12);
  const links = cells.map((cell, i) =>
    cell.corners.flatMap((corner, k) => {
      const j = cell.across[k]!;
      if (j < 0) return [];
      const next = cell.corners[(k + 1) % cell.corners.length]!;
      const [a, b] = [sites[i]!, sites[j]!];
      const score = dot(between(corner, next, 0.5), a.p) * a.weight;
      const steep = Math.hypot(
        a.p[0] * a.weight - b.p[0] * b.weight,
        a.p[1] * a.weight - b.p[1] * b.weight,
        a.p[2] * a.weight - b.p[2] * b.weight,
      );
      const gain = (angle(corner, next) * score) / Math.max(steep, 1e-9);
      own[i] += gain;
      return [[j, gain] as const];
    }),
  );
  const change = Array<number>(count).fill(0);
  const left = [...short];
  let ready = left.map((value, i) => value / own[i]!);
  let along = [...ready];
  let size = left.reduce((sum, value, i) => sum + value * ready[i]!, 0);
  const enough = size * 1e-8;
  for (let round = 0; round < 200 && size > enough; round += 1) {
    const moved = along.map((value, i) => links[i]!.reduce((sum, [j, gain]) => sum - gain * along[j]!, own[i]! * value));
    const far = size / along.reduce((sum, value, i) => sum + value * moved[i]!, 0);
    for (let i = 0; i < count; i += 1) {
      change[i] += far * along[i]!;
      left[i] -= far * moved[i]!;
    }
    ready = left.map((value, i) => value / own[i]!);
    const next = left.reduce((sum, value, i) => sum + value * ready[i]!, 0);
    along = ready.map((value, i) => value + (next / size) * along[i]!);
    size = next;
  }
  return change;
}

/**
 * Moves sites to the middle of their cells, and weights until the areas are the ones asked for.
 * A step is halved until no cell is lost and the areas are nearer than before, which makes the
 * weights sure to arrive wherever the sites are. `pull` is how far to move, 0 to leave them.
 */
function* settle(
  sites: Moving[],
  rounds: number,
  pull: number,
  { hold = 0, walls = [] as readonly Vec[] } = {},
): Generator<void, void> {
  const least = Math.min(...sites.map(({ want }) => want));
  const look = (guess: readonly number[][]) => {
    const cells = tile(sites, walls, guess);
    const seen = cells.map(measure);
    return {
      cells,
      near: around(cells),
      seen,
      smallest: Math.min(...seen.map(({ area }) => area)),
      off: Math.sqrt(seen.reduce((sum, { area }, i) => sum + (area - sites[i]!.want) ** 2, 0)),
    };
  };
  let now = look(ring(sites));
  for (let round = 0; round < rounds; round += 1) {
    if (pull > 0 && round > 0) {
      sites.forEach((site, i) => {
        const { area, middle } = now.seen[i]!;
        if (area <= 0) return;
        // As strong at its own middle as it was.
        const was = dot(site.p, middle);
        site.p = between(site.p, middle, pull);
        site.weight *= was / dot(site.p, middle);
      });
      if (hold > 0 && round % 5 === 4) gather(sites, hold);
      now = look(now.near);
    }
    if (now.smallest <= 0) {
      // With equal weights every company has a cell, and the steps start again from there.
      for (const site of sites) site.weight = 1;
      now = look(ring(sites));
    }
    const change = stepFor(sites, now.cells, sites.map(({ want }, i) => want - now.seen[i]!.area));
    const weights = sites.map(({ weight }) => weight);
    const floor = 0.3 * Math.min(now.smallest, least);
    const was = now;
    for (let part = 1; part > 1e-3; part /= 2) {
      sites.forEach((site, i) => (site.weight = weights[i]! * Math.exp(Math.max(-1, Math.min(1, part * change[i]!)))));
      now = look(was.near);
      if (now.smallest > floor && now.off < was.off * (1 - part / 4)) break;
      if (part / 2 <= 1e-3) {
        sites.forEach((site, i) => (site.weight = weights[i]!));
        now = was;
      }
    }
    const mean = sites.reduce((sum, { weight }) => sum + weight, 0) / sites.length;
    for (const site of sites) site.weight /= mean;
    yield;
    if (pull === 0 && now.off < least * 0.01) return;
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

/** The most of the ball that one industry is given to start with. */
const LARGEST = 0.25;

/**
 * Where each company goes. `homes` gives each group its place to start from. Returned in the
 * order of `items`. About three seconds of work for 800 companies, so it stops between rounds and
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
  // No one cell can reach round half a ball, so an industry larger than this starts smaller and
  // grows into the rest once all the companies settle together.
  const regions: Moving[] = used.map((group) => {
    const whole = items.reduce((sum, item, i) => (item.group === group ? sum + wants[i]! : sum), 0);
    const want = Math.min(whole, LARGEST * 4 * Math.PI);
    return { p: homes[group]!, weight: 1 + want / (2 * Math.PI), want, group };
  });
  if (regions.length > 1) {
    const given = regions.reduce((sum, { want }) => sum + want, 0);
    for (const region of regions) region.want *= (4 * Math.PI) / given;
    yield* settle(regions, 80, 0.35);
    yield* settle(regions, 40, 0);
  }
  const outlines = cellsOf(regions);

  const sites: Moving[] = items.map(({ group }, i) => ({ p: homes[group]!, weight: 1 + wants[i]! / (2 * Math.PI), want: wants[i]!, group }));
  for (const [at, group] of used.entries()) {
    const { corners } = outlines[at]!;
    const { area, middle } = measure(outlines[at]!);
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
    // Exactly as much as there is room for, or the areas could not all be met.
    const fits = area / own.reduce((sum, { want }) => sum + want, 0);
    for (const site of own) site.want *= fits;
    spread(own, walls, 60);
    yield;
    yield* settle(own, rounds, 0.35, { walls });
    for (const site of own) site.want /= fits;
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
    yield* settle(sites, 40, 0);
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
