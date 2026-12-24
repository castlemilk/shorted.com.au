export interface Tile<T> {
  item: T;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Fills a rectangle with tiles whose areas follow `weight`, each as near a square as the
 * space allows (Bruls, Huizing and van Wijk's squarified treemap). Give it the heaviest
 * first. An item with no weight gets no tile.
 */
export function squarify<T>(
  items: readonly T[],
  weight: (item: T) => number,
  box: { x: number; y: number; width: number; height: number },
): Tile<T>[] {
  const weighed = items.map((item) => ({ item, w: weight(item) })).filter(({ w }) => w > 0);
  const total = weighed.reduce((sum, { w }) => sum + w, 0);
  let { x, y, width, height } = box;
  if (total <= 0 || width <= 0 || height <= 0) return [];
  const scale = (width * height) / total;
  const rest = weighed.map(({ item, w }) => ({ item, area: w * scale }));
  const tiles: Tile<T>[] = [];

  /** The least square tile's sides, as a ratio, if `row` were laid along `side`. */
  const worst = (row: typeof rest, side: number) => {
    const sum = row.reduce((s, { area }) => s + area, 0);
    const areas = row.map(({ area }) => area);
    const thick = (sum * sum) / (side * side);
    return Math.max(Math.max(...areas) / thick, thick / Math.min(...areas));
  };

  while (rest.length > 0) {
    const side = Math.min(width, height);
    const row = [rest.shift()!];
    while (rest[0] && worst([...row, rest[0]], side) <= worst(row, side)) row.push(rest.shift()!);
    const sum = row.reduce((s, { area }) => s + area, 0);
    if (width >= height) {
      const thick = sum / height;
      let top = y;
      for (const { item, area } of row) {
        tiles.push({ item, x, y: top, width: thick, height: area / thick });
        top += area / thick;
      }
      x += thick;
      width -= thick;
    } else {
      const thick = sum / width;
      let left = x;
      for (const { item, area } of row) {
        tiles.push({ item, x: left, y, width: area / thick, height: thick });
        left += area / thick;
      }
      y += thick;
      height -= thick;
    }
  }
  return tiles;
}
