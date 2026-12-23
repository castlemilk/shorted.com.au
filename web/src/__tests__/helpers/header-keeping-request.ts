// The shared jest setup (src/test/setup.ts) replaces Request with a stub whose
// headers are always an empty Map, so a NextRequest built under it carries no
// cookie and no header at all. The uplift gate is about cookies and request
// headers, so its tests need a Request that keeps them.
//
// Import this module BEFORE next/server (and before anything that imports it):
// NextRequest extends whichever Request is global when next/server loads.
// Each jest test file has its own module registry, so this does not leak.

const SetupHeaders = global.Headers;

class HeaderKeepingRequest {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
  bodyUsed = false;

  constructor(input: string | { url: string }, init?: { method?: string; headers?: Record<string, string>; body?: unknown }) {
    this.url = typeof input === "string" ? input : input.url;
    this.method = init?.method ?? "GET";
    this.headers = new SetupHeaders(init?.headers);
    this.body = init?.body;
  }
}

(global as unknown as { Request: unknown }).Request = HeaderKeepingRequest;

export {};
