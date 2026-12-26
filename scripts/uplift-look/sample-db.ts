// Stands in for firebase-admin-db.ts on this branch only: made-up documents, held in memory.
import type { Firestore } from "firebase-admin/firestore";
type Doc = Record<string, unknown>;
// As Firestore hands a time back: with its toDate().
const ago = (hours: number) => { const at = new Date(Date.now() - hours * 36e5); return Object.assign(at, { toDate: () => new Date(at) }); };
const hold = (symbol: string, shares: number, averagePrice: number) => ({ symbol, shares, averagePrice });
const thread = (id: string, type: string, title: string, body: string, hours: number, n: number): [string, Doc] => [
  `stock_communities/BHP/threads/${id}`,
  { stockCode: "BHP", type, title, body, author: { userId: "sample-" + id, displayName: "Robin Sample" }, status: "active", commentCount: n, upvotes: n * 2, downvotes: 0, score: n * 2, evidence: [], tags: [], createdAt: ago(hours + 20), updatedAt: ago(hours), lastActivityAt: ago(hours) },
];
const store = ((globalThis as Record<string, unknown>).__sample ??= new Map<string, Doc>([
  ["portfolios/sample-member", { holdings: [hold("BHP", 420, 41.2), hold("PLS", 3000, 3.05), hold("WTC", 60, 96.4), hold("CBA", 85, 118.75), hold("LOT", 12000, 0.31), hold("NXT", 510, 14.9)], updatedAt: ago(30) }],
  ["watchlists/sample-member", { items: [{ symbol: "DMP", addedAt: ago(90) }], updatedAt: ago(30) }],
  thread("t1", "question", "Why did the short position jump in October?", "The reported position rose by a third in two weeks while the price barely moved. Has anyone tied it to index changes?", 3, 6),
  thread("t2", "bear", "Iron ore softness is not in the price yet", "Port stocks keep building and the forward curve has rolled over. My case, with the figures I used.", 26, 11),
  ["stock_communities/BHP/pulse/p1", { stockCode: "BHP", sentiment: "bearish", body: "Shorts added again this week.", author: { userId: "sample-p1", displayName: "Kim Sample" }, status: "active", upvotes: 4, downvotes: 0, score: 4, replyCount: 1, createdAt: ago(5), updatedAt: ago(5) }],
  ["discord_settings/user:200000000000000001", { code: "PLS", view: "chart", period: "6m" }],
])) as Map<string, Doc>;
const snap = (path: string) => ({ id: path.split("/").pop()!, ref: ref(path), exists: store.has(path), data: () => store.get(path) });
type Test = (d: Doc) => boolean;
function query(path: string, tests: Test[] = [], order?: [string, string], many = 1e3): Record<string, unknown> {
  const get = async () => {
    const deep = path.split("/").length + 1;
    let docs = [...store.keys()].filter((k) => k.startsWith(path + "/") && k.split("/").length === deep).map(snap).filter((d) => tests.every((t) => t(d.data()!)));
    if (order) docs.sort((a, b) => (Number(a.data()![order[0]]) - Number(b.data()![order[0]])) * (order[1] === "desc" ? -1 : 1));
    docs = docs.slice(0, many);
    return { docs, size: docs.length, empty: !docs.length, forEach: (f: (d: unknown) => void) => docs.forEach(f) };
  };
  return {
    get, doc: (id?: string) => ref(`${path}/${id ?? Math.random().toString(36).slice(2)}`),
    where: (f: string, _: string, v: unknown) => query(path, [...tests, (d) => d[f] === v], order, many),
    orderBy: (f: string, way = "asc") => query(path, tests, [f, way], many), limit: (n: number) => query(path, tests, order, n),
    add: async (d: Doc) => { const r = ref(`${path}/${Math.random().toString(36).slice(2)}`); store.set(r.path, d); return r; },
  };
}
function ref(path: string) {
  return {
    path, id: path.split("/").pop()!, get: async () => snap(path), collection: (name: string) => query(`${path}/${name}`),
    set: async (d: Doc) => void store.set(path, clean(d)), update: async (d: Doc) => void store.set(path, { ...store.get(path), ...clean(d) }), delete: async () => void store.delete(path),
  };
}
/** The server's own time marks become a time. */
const clean = (d: Doc): Doc => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, /At$/.test(k) && !(v instanceof Date) ? new Date() : v]));
export const adminDb = { collection: (name: string) => query(name) } as unknown as Firestore;
