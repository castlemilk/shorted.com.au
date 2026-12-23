/** @jest-environment node */
import sharp from "sharp";
import { compactSocialJpeg, compactSocialPng } from "./compact-png";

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

test("compactSocialJpeg re-encodes 1200x630 photographic cards to much smaller progressive JPEG and preserves cache headers", async () => {
  // Smooth multi-stop gradient + film grain simulates a photographic OG card where PNG bloats.
  const raw = Buffer.alloc(1200 * 630 * 3);
  let seed = 0x12345678;
  for (let y = 0; y < 630; y++) {
    for (let x = 0; x < 1200; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grain = ((seed >>> 24) & 7) - 3;
      const idx = (y * 1200 + x) * 3;
      raw[idx] = Math.min(255, Math.max(0, Math.round((x / 1200) * 180 + (y / 630) * 40) + grain));
      raw[idx + 1] = Math.min(255, Math.max(0, Math.round((y / 630) * 160 + 20) + grain));
      raw[idx + 2] = Math.min(255, Math.max(0, Math.round(120 - (x / 1200) * 80) + grain));
    }
  }
  const png = await sharp(raw, { raw: { width: 1200, height: 630, channels: 3 } }).png().toBuffer();
  const res = await compactSocialJpeg(new Response(new Uint8Array(png), {
    headers: {
      "content-type": "image/png",
      "cache-control": "public, immutable, no-transform, max-age=31536000",
      etag: '"old"',
    },
  }));
  const output = Buffer.from(await res.arrayBuffer());
  expect(await sharp(output).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
  expect(output.byteLength).toBeLessThan(png.byteLength / 5);
  expect(res.headers.get("content-type")).toBe("image/jpeg");
  expect(res.headers.get("cache-control")).toBe("public, immutable, no-transform, max-age=31536000");
  expect(res.headers.get("content-length")).toBe(String(output.byteLength));
  expect(res.headers.has("etag")).toBe(false);
});

test("compactSocialJpeg serves the rendered PNG unchanged when sharp cannot load", async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock("sharp", () => {
      throw new Error('Could not load the "sharp" module using the linux-x64 runtime');
    });
    const { compactSocialJpeg: compact } = await import("./compact-png");
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    const res = await compact(new Response(png, { headers: { "content-type": "image/png", etag: '"old"' } }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
    expect(res.headers.has("etag")).toBe(false);
  });
  jest.dontMock("sharp");
});
