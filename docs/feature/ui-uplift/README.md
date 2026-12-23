# UI uplift flag

One Flaggr flag, `web-ui-uplift`, switches the whole UI uplift on or off per
visitor. Off is today's site exactly. The flag is read in the web middleware;
nothing is decided in the browser and no page reads cookies.

Design system for contributors (tokens, faces, the six ways to make something
uplift-only, the strip check, the cleanup): [design.md](design.md).

## How it works

| Piece | File |
|---|---|
| Constants, route twins, the head script | `web/src/config/ui-variant.mjs` (re-exported for TypeScript by `web/src/@/lib/ui-variant.ts`; Jest transforms the `.mjs`) |
| Flaggr snapshot client and local evaluator | `web/src/@/lib/flags/flaggr.ts` (ported from the edge worker, same semantics, parity-tested against `services/edge-worker/worker.js`) |
| The decision | `web/src/@/lib/flags/ui-uplift.ts` |
| Cookies, previews, twin rewrites | `applyUiVariant` in `web/src/middleware.ts` |
| Analytics attribution | `web/src/@/components/flaggr-analytics.tsx` |

1. On a document request for a page, the middleware decides, in this order:
   the kill switch (the flag exists and is switched off: classic for everyone,
   previews included), then a preview cookie, then the flag evaluated for the
   visitor. Flaggr unconfigured, or without the flag, means classic. Flaggr
   unreachable (no snapshot in time) keeps the look the visitor already has
   (classic without the cookie), so a slow cold start never flips anyone.
2. When the answer is uplift it sets `shorted-ui=uplift` (7 days, readable by
   scripts). The first script in `<head>` copies that cookie onto
   `<html data-ui="uplift">` before the first paint, and every uplift style is
   scoped under that attribute. The ISR HTML is shared by both looks.
3. Pages whose uplift differs in structure have a twin under `/uplift`: `/`
   is served by `/uplift/home`, `/design-system/...` by
   `/uplift/design-system/...`. The middleware rewrites to the twin; a direct
   request for `/uplift/...` gets the site's not-found page with a 404, as on
   today's site (it is rewritten to `/_uplift-twin-not-found`, a path no route
   can claim). A twin needs an entry in UPLIFT_EXACT or
   UPLIFT_MIRRORED_PREFIXES and in the middleware's matcher;
   `middleware-ui-variant.test.ts` fails when a page under `app/uplift` has
   either missing.
4. Client navigation (RSC and prefetch requests) and server actions never
   evaluate the flag. On a page with no twin they skip the middleware
   altogether, as before the gate (the gate's every-page matcher entry is
   `missing` the `RSC` and `Next-Action` headers); on `/` and
   `/design-system/...` they run it, reuse the cookie and are rewritten to the
   twin like the document, and on `/uplift/...` they get the same 404 as a
   document. The page's chrome and `data-ui` are fixed when the
   document loads, so a tab keeps its look until its next full load; but the
   cookie belongs to the browser, so if another tab's page load sets or deletes
   it (or the kill switch does), this tab's next client navigation to `/`
   fetches the other look's home inside this tab's look. Both homes read
   correctly in either look; the next full load puts them back in step.

The gate's matcher entries reach pages the older entries never did (every page
document), so the older branches of `middleware()` (sign-in for protected
pages, stock-code case, weekly report slugs) are held to the older entries'
reach: `/developer` itself is protected but nothing below it, and an
insider-trading code is canonicalised only with nothing after it, as before
(`/developer/x` and `/insider-trading/bhp/x` answer 404, not a redirect). A
page only the gate reaches gets the gate and nothing else; "pages only the
gate's entries reach" in `middleware-ui-variant.test.ts` holds this for every
older branch. The converse holds too: a new protected route needs its own
matcher entry, or it would be protected on a page load and not on a client
navigation (the same test file fails when one is missing).

The snapshot (every flag of the service in one `GET /api/sdk/v1/flags`) is held
in the middleware's memory for 30 s and served stale for up to 5 min while a
refresh runs in the background. A cold instance waits at most 300 ms for it,
then keeps the visitor's current look for that request. After a failed fetch
it does not try again for 5 s. A fetch holds its slot for at most 5 s (the edge
worker's refresh lock), so one that never settles cannot stop later refreshes,
and a response whose body is not read has its body cancelled, as in the worker
since #1220/#1221. `flaggr-worker-drift.test.ts` reads the worker's source and
fails when its snapshot fetch changes in those respects.

### The chrome (header, footer)

The chrome differs in structure between the two looks, so the root layout's
mounts (`app/conditional-header.tsx`, `app/conditional-footer.tsx`) render BOTH
trees inline through `LookOnly` (`web/src/@/components/chrome/look-only.tsx`),
each in a `display: contents` wrapper that CSS hides under the other look
(`.ui-classic-only`, `.ui-uplift-only`). In the browser the hidden tree renders
as an empty, never-hydrated wrapper (`dangerouslySetInnerHTML` with
`suppressHydrationWarning`), so none of its components run. The look is read
once, at the first client render, because a client fallback from the root
strips `<html data-ui>` (`ui-variant-attribute.tsx` puts it back).

Suspense plus `lazy()` is deliberately not used: React 19.2's server renderer
moves any Suspense boundary over 500 bytes in a shell over 12.8 kB out of line
(a hidden segment swapped in by a script on a later animation frame), which
would make the classic header arrive late. The cost is that both looks' chrome
modules are downloaded by every visitor; only the visible one runs.

## Setting it up

In Flaggr, in the **Shorted Web** service: create a flag with key
`web-ui-uplift`, type boolean, default `false`, enabled.

In Vercel (Production, and Preview if wanted), server-side only, never
`NEXT_PUBLIC_`:

| Variable | Value |
|---|---|
| `FLAGGR_API_KEY` | an SDK key for the Shorted Web service (secret) |
| `FLAGGR_SERVICE_ID` | the Shorted Web service id |
| `FLAGGR_ENVIRONMENT` | optional, default `production` |
| `FLAGGR_API_URL` | optional, default `https://flaggr.dev` |

Without `FLAGGR_API_KEY` and `FLAGGR_SERVICE_ID` everyone gets classic; the
preview links below still work (local dev, preview deployments).

## Turning it on for someone

Add an **override** to the flag with value `true` and the person's user id or
email as an identifier. The middleware evaluates with
`{ targetingKey: user id (or email), userId, email }` (email lower-cased), and
only for a signed-in visitor: it decodes the session only when a session
cookie is present and the flag is enabled. The person sees the uplift from
their next page load.

Percentage rules bucket by `targetingKey`, so they split signed-in visitors.
Every anonymous visitor has the same (empty) key and lands in bucket 5: a
percentage above 5 turns the uplift on for all anonymous visitors, 5 or below
for none. Use overrides or conditions for a partial rollout, not a percentage.

## Preview links

- `?ui=uplift` on any page: the uplift for this browser for 30 days.
- `?ui=classic`: today's site for this browser for 30 days, whatever the flag says.
- `?ui=reset`: forget the choice; the flag decides again.

Each answers a 307 to the same address without the parameter (other
parameters kept). The choice lives in `shorted-ui-preview` (HttpOnly).

## The kill switch

Switch the flag off (disabled) in Flaggr. Within about 30 s (one snapshot
TTL) every document request decides classic, previews included, and deletes
the visitor's `shorted-ui` cookie. A tab already open keeps its look for client
navigation until its next full page load. If Flaggr itself is down, instances
keep the last snapshot for up to 5 min and then keep each visitor's current
look until Flaggr answers again. To force classic without Flaggr, remove
`FLAGGR_API_KEY` in Vercel and redeploy (unconfigured means classic for
everyone but explicit `?ui=uplift` previews).

## Cloudflare

Cloudflare caches a document only when the request carries no cookie and the
response sets none. So the middleware writes `shorted-ui` only when the request
does not already carry it, and deletes it only when the request does: a
cookie-free visitor with a classic answer gets no `Set-Cookie` at all
(pinned by `web/src/__tests__/middleware-ui-variant.test.ts`). Do not add a
cookie to classic responses.

Two consequences:

- A Cloudflare-cached document never reaches the middleware, so a cookie-free
  visitor served from the cache gets classic, whatever the flag says. They get
  their answer on their first document that reaches the origin.
- Everyone who has the uplift carries a cookie, so their documents bypass
  Cloudflare's cache.

The public-documents worker (`services/edge-worker/public-documents.js`)
caches `/`, `/top`, `/calculators`, `/housing/calculators`, the housing state
pages, `/ownership/connections`, `/ownership/notices` and
`/strategies/short-backtest` the same way: only for requests with no cookie
but Cloudflare's own, filled by an anonymous request, and only from a response
with no `Set-Cookie` that carries the page's `data-public-document` marker.
Never give an uplift twin a `data-public-document` marker: `/uplift/home`
deliberately has none, so it can never be stored as `/`.

An everyone-on rollout therefore has a limitation: a visitor's first
Cloudflare-cached document is classic (documents cached before the switch
live on until they expire, up to 24 h for `/` and `/top`), and once they carry
the cookie every document they load bypasses Cloudflare's document cache.
While the flag answers uplift to anonymous visitors, the cache fills see a
`Set-Cookie` and store nothing, so those routes stop being edge-cached. Keep
that phase short and follow it with the cleanup below.

## Limits

- **Cookies blocked, and crawlers.** A visitor whose browser does not keep the
  cookie (or a crawler that ignores `Set-Cookie`) gets the uplift's rewrite but
  never the attribute: on `/` that is the uplift home drawn in today's chrome
  and type (it reads correctly; checked 2026-12-18), everywhere else today's
  site. While the flag answers uplift to anonymous visitors, this is what
  search engines render for `/`. Their head (title, canonical, JSON-LD, LLM
  meta) is the same either way.
- **Warming the uplift home.** The twin cannot be requested directly, and a
  request without `Accept: text/html` is not a document, so `/?ui=uplift` from
  a server-side `fetch` is served today's home. Warm it as an uplift visitor's
  page load: `GET /` with `Accept: text/html` and
  `Cookie: shorted-ui-preview=uplift; shorted-ui=uplift` (no `Set-Cookie`
  comes back, and the kill switch still wins).

## What the flag period costs

Measured 2026-12-19 against `origin/main` with production builds under
`next start` (gzip sizes; paints on a phone profile with a 4x slower CPU and
1.6 Mbps, medians of three interleaved runs; the builds were compile-only, so
each page rendered per request and the paints include that server time):

- **Every page, both looks.** The other look's header and footer ride along
  hidden: 8.8 to 11 kB more HTML and 437 more elements per page (the uplift
  header is 234 elements, its footer 197; today's are 47 and 162). The root
  layout's JS grows by 14.2 kB and the render-blocking stylesheet by about
  13 kB (52.7 kB against 39.5 kB), both cached after the first page. The
  bundle-budget check sees none of this: it budgets page entries, and this
  growth is in the layout. On a first view a classic visitor's first paint
  comes 120 to 180 ms later than today (`/` 1.28 s against 1.10 s, `/learn`
  1.12 s against 1.00 s).
- **The uplift home**: 4,935 elements against today's 2,377, total blocking
  time 169 ms against 52 ms, first paint 1.37 s against 1.10 s, and 134 kB of
  HTML against 62 kB. Half its elements are the closed "Rankings as a table"
  disclosure (100 rows of 23 elements; today's home carries the same links as
  plain anchors), and each row of its top-20 list draws a three-month curve
  twice, as a line and a filled area (about 3.5 kB of path per row).

- **The middleware** runs on every page document, where before the gate it
  ran on the rewrite-proxied API paths and nine page path families; client
  navigation and server actions still skip it except on the twin paths. With
  Flaggr configured, a document waits for Flaggr only when the instance holds
  no snapshot younger than five minutes (a cold instance, or one that has not
  reached Flaggr for five minutes), and then for at most 300 ms. It decodes
  the session only when the flag is on, the visitor has made no preview
  choice, and a session cookie is present.

The cleanup removes the first and the middleware's page entries, apart from
the uplift chrome's own weight, which becomes the site's. The second is the
uplift home itself.

## What today's look still differs in

Off is meant to be today's site in everything a visitor sees or does:
computed styles, layout, behaviour, responses (a cookie-free classic visitor
still gets no `Set-Cookie`), the fonts downloaded and React's ids. The markup
is not identical, and these differences are deliberate:

- Both chrome trees in every page, the other look's hidden (above), so two
  React ids more per page; today's ids keep their values (`UiVariantAttribute`
  wraps the providers rather than adding a child to `<body>`).
- Class tokens that match only under the attribute (`uplift:`, `uplift-dark:`,
  `[:where([data-ui=uplift]_…)]:`), hook classes the uplift's CSS keys on
  (`sf-card`, `sf-alert`, …, no classic rule names one), and component
  variables in place of plain classes (`h-[var(--btn-h-sm,2.25rem)]`, whose
  fallback is today's value).
- A few uplift-only nodes inside shared components, hidden by
  `.ui-uplift-only` (the stock header's unavailable state, the rankings
  table's high and low figures and its "Last 6 months" heading).
- In `<head>`: the look's head script, the uplift's pre-paint tokens and face
  variables under `:root[data-ui="uplift"]` in the inline critical style, and
  the analytics bootstrap's two settings (it tags each event with
  `web-ui-uplift`, false for a classic visitor). The stylesheet carries the
  uplift's rules, every one scoped under the attribute.

`web/scripts/ui-uplift-strip-check.mjs` lists every shared file whose classic
reading changed beyond those tokens; each listed file is one of the cases above
or the gate's own wiring. A review on 2026-12-19 compared today's look on
`main` and on this branch, element by element in computed style and response
by response, and found three differences, all fixed: a raw `buttonVariants()`
link lost its 1px edge on /docs/discord, three `asChild` links on
/subscribe/success lost their 8px gap (design.md, way 3, says why and how it is
held), and the middleware's older branches reached pages they never had (the
redirects above).

## Analytics

Flaggr's browser collector attributes page views, vitals and errors to the
flags in `window.__FLAGGR_FLAGS__`. The analytics bootstrap sets
`web-ui-uplift: true | false` there from the `shorted-ui` cookie before the
collector loads, so it holds for cached and uncached documents alike. Only the
boolean is sent. (The collector also merges `X-Flaggr-Flags` response headers,
but only from `fetch` responses it observes; documents never pass through it.)

## Cleanup, once the uplift is the site

1. Remove the classic token values (`:root`, `.dark`) and make the uplift values
   the defaults.
2. Remove the classic chrome and every `ui-classic-only` tree; unwrap the
   `ui-uplift-only` trees.
3. Move each twin over its classic page (`/uplift/home` becomes `/`, the
   design-system showcase replaces the old one) and delete `web/src/app/uplift`.
4. Remove every `classic:` class and fold the `uplift:` / `uplift-dark:`
   classes into plain classes; drop the component variables that only switch.
5. Then the gate: `applyUiVariant` and the gate's matcher entries in the
   middleware (with the two conditions that hold the older branches to the
   older entries' reach), `web/src/@/lib/flags/`, `ui-variant.mjs` and its
   TypeScript re-export (`@/lib/ui-variant`), the head script, the `data-ui`
   attribute and `UiVariantAttribute`, the face variables in the inline
   style (back to next/font classes on `<html>`), the analytics attribution,
   the Flaggr env vars, and the flag in Flaggr. Visitors' leftover
   `shorted-ui` and `shorted-ui-preview` cookies expire on their own (7 and
   30 days).
