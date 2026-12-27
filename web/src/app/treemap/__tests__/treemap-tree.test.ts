import { stratify } from "@visx/hierarchy";
import { industryTree, type TreemapNode } from "../treemap-tree";

const stock = (productCode: string, industry: string) => ({ productCode, industry, shortPosition: 1 });
const build = (nodes: TreemapNode[]) =>
  stratify<TreemapNode>().id((d) => d.id).parentId((d) => d.parent)(nodes);

it("draws a stock whose industry is not in the list, or that has none", () => {
  const root = build(industryTree(["Energy"], [stock("BOE", "Energy"), stock("PLS", "Materials"), stock("XYZ", "")]));
  expect(root.children?.map((box) => [box.id, box.children?.map((leaf) => leaf.id)])).toEqual([
    ["Energy", ["BOE"]],
    ["Materials", ["PLS"]],
    ["Other", ["XYZ"]],
  ]);
});

it("draws nothing but the root when nothing came", () => {
  expect(build(industryTree([], [])).children).toBeUndefined();
});
