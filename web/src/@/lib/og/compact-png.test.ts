/** @jest-environment node */
import sharp from "sharp";
import { compactSocialPng } from "./compact-png";

// The shared Jest setup supplies a JSON-only fetch stub. Use binary fetch bodies here.
const fetchTypes = jest.requireActual<typeof import("undici")>("undici");
const globals = { Response: globalThis.Response, Headers: globalThis.Headers };
beforeAll(() => { Object.assign(globalThis, { Response: fetchTypes.Response, Headers: fetchTypes.Headers }); });
afterAll(() => { Object.assign(globalThis, globals); });

test("optimises a rendered card while preserving PNG dimensions and public response metadata", async () => {
  const png = await sharp({ create: { width: 1200, height: 630, channels: 4, background: "#15476b" } })
    .png({ compressionLevel: 0 }).toBuffer();
  const res = await compactSocialPng(new Response(new Uint8Array(png), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=3600", etag: '"old"' },
  }));
  const output = Buffer.from(await res.arrayBuffer());
  expect(await sharp(output).metadata()).toMatchObject({ format: "png", width: 1200, height: 630 });
  expect(output.byteLength).toBeLessThan(png.byteLength);
  expect(res.headers.get("content-length")).toBe(String(output.byteLength));
  expect(res.headers.get("content-type")).toBe("image/png");
  expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
  expect(res.headers.has("etag")).toBe(false);
});

test("keeps rendered bytes when the encoder declines the dimensions", async () => {
  const png = await sharp({ create: { width: 1200, height: 631, channels: 3, background: "#ccaded" } })
    .png().toBuffer();
  const res = await compactSocialPng(new Response(new Uint8Array(png)));
  expect(Buffer.from(await res.arrayBuffer()).equals(png)).toBe(true);
});
