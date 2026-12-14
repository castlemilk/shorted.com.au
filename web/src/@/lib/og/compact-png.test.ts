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

test("serves the rendered card unchanged when sharp's native binary cannot load", async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock("sharp", () => {
      throw new Error('Could not load the "sharp" module using the linux-x64 runtime');
    });
    // Importing the helper must not throw: page renders import it.
    const { compactSocialPng: compact } = await import("./compact-png");
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    const res = await compact(new Response(png, { headers: { "content-type": "image/png", etag: '"old"' } }));
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
    expect(res.headers.get("content-length")).toBe(String(png.byteLength));
    expect(res.headers.has("etag")).toBe(false);
  });
  jest.dontMock("sharp");
});
