import sharp from "sharp";

// Both callers generate 1200 × 630 public cards. Encode once during ISR so
// the first visitor to a cold CDN location also receives the smaller image.
export async function compactSocialPng(rendered: Response): Promise<Response> {
  const original = new Uint8Array(await rendered.arrayBuffer());
  let body = original;
  try {
    const indexed = await sharp(original, { limitInputPixels: 1200 * 630 })
      .png({ palette: true, quality: 90, effort: 2, dither: 0.6 })
      .toBuffer();
    if (indexed.byteLength < original.byteLength) body = new Uint8Array(indexed);
  } catch {
    // An encoder failure must not turn an already rendered card into an error.
  }
  const headers = new Headers(rendered.headers);
  headers.delete("etag");
  headers.set("content-length", String(body.byteLength));
  return new Response(body, { status: rendered.status, headers });
}
