// Asks for every page once from each rough.sh server, without a browser: what it answers, how long
// it took and what its words say. sweep.mjs OUT mode:port…
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [out, ...servers] = process.argv.slice(2);
const PAGES = readFileSync(new URL("./pages.txt", import.meta.url), "utf8").trim().split("\n");
const key = (p) => (p === "/" ? "home" : p.slice(1).replace(/[^\w-]+/g, "_").slice(0, 60));
const words = (html) => html.replace(/<(script|style|svg|head)\b[\s\S]*?<\/\1>/g, " ").replace(/<(?:\/(?:p|div|h\d|li|tr|section|dt|dd|td|th|button|a|span)|br)[^>]*>/g, "\n").replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
const ODD = [/\bNaN\b/, /\bundefined\b/, /\bnull\b/, /Invalid Date/, /Infinity/, /\[object/, /1970|1 Jan 0001|0001-01/, /as of (?:[.,]|$)/m, /\(\)/, /\bof 0\b/];
await Promise.all(servers.map(async (s) => {
  const [mode, port] = s.split(":"); const dir = join(out, mode); mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 60; i++) { if (await fetch(`http://localhost:${port}/about`).then((r) => r.text(), () => "").then((t) => t.includes("sh-root"))) break; await new Promise((r) => setTimeout(r, 1000)); }
  const queue = [...PAGES], rows = [];
  await Promise.all(Array.from({ length: mode === "slow" ? 16 : 4 }, async () => {
    for (let path; (path = queue.shift()); ) {
      const t = Date.now(); const row = { path };
      try {
        const r = await fetch(`http://localhost:${port}${path}`, { redirect: "manual", signal: AbortSignal.timeout(90000) });
        row.first = Date.now() - t; const html = await r.text(); const text = words(html); row.status = r.status; row.ms = Date.now() - t;
        row.uplift = /sh-root/.test(html); row.h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1].replace(/<[^>]+>/g, "").slice(0, 60);
        row.odd = ODD.flatMap((o) => { const m = o.exec(text); return m ? [text.slice(Math.max(0, m.index - 50), m.index + 40).replace(/\n/g, " | ")] : []; });
        writeFileSync(join(dir, `${key(path)}.txt`), text);
      } catch (e) { row.broke = String(e.message); row.ms = Date.now() - t; }
      rows.push(row);
    }
  }));
  writeFileSync(join(out, `${mode}.json`), JSON.stringify(rows.sort((a, b) => a.path < b.path ? -1 : 1), null, 1)); console.log(mode, rows.length);
}));
