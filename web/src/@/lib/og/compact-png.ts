import type sharpModule from "sharp";

// sharp is a native module. Load it on first use, never at import time: this
// module is imported by the stock and suburb opengraph-image files, and Next
// loads those while rendering every page under them. A deployment whose
// bundle lacks sharp's linux-x64 binary turned that import into a 500 on each
// /shorts/[stockCode] and /housing/[state]/[suburb] page (7,129 errors on
// 9-11 Dec 2026). Without sharp the card is served at its rendered size.
type Sharp = typeof sharpModule;
let loading: Promise<Sharp | null> | undefined;

function loadSharp(): Promise<Sharp | null> {
  loading ??= import("sharp").then(
    (mod) => (mod as { default?: Sharp }).default ?? (mod as unknown as Sharp),
    () => null,
  );
  return loading;
}

// Both callers generate 1200 × 630 public cards. Encode once during ISR so
// the first visitor to a cold CDN location also receives the smaller image.
export async function compactSocialPng(rendered: Response): Promise<Response> {
  const original = new Uint8Array(await rendered.arrayBuffer());
  let body = original;
  const sharp = await loadSharp();
  if (sharp) {
    try {
      const indexed = await sharp(original, { limitInputPixels: 1200 * 630 })
        .png({ palette: true, quality: 90, effort: 2, dither: 0.6 })
        .toBuffer();
      if (indexed.byteLength < original.byteLength) body = new Uint8Array(indexed);
    } catch {
      // An encoder failure must not turn an already rendered card into an error.
    }
  }
  const headers = new Headers(rendered.headers);
  headers.delete("etag");
  headers.set("content-length", String(body.byteLength));
  return new Response(body, { status: rendered.status, headers });
}
