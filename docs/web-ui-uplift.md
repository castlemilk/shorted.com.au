# The web UI uplift

The redesign of shorted.com.au, built beside the current site and switched on with one Flaggr
flag, `web-ui-uplift`. With the flag off, or Flaggr unreachable, the site is the current one.

## How a page is chosen

1. A page with an uplift version lives twice: `app/<path>` (current) and `app/uplift/<path>`.
2. `middleware.ts` asks `@/lib/uplift/middleware.ts` which one to serve, before anything
   renders. The flag on means an internal rewrite to `/uplift/<path>`; the address does not
   change and nothing flashes. The flag off adds no header, no cookie and no rewrite.
3. Each version is its own ISR page, so neither can be cached as the other. `/uplift/...` typed
   directly is a 404.
4. `config/uplift-rewrites.mjs` tells next.config the same rewrite again for pages with a parameter.
   Without it, `next start` (web/Dockerfile) renders them on every request. The file says why.

`@/lib/uplift/routes.ts` lists the pages that have an uplift version. A page that is not on the
list is never affected, and the visitor sees the current one.

## Turning it on

[feature-flags.md](feature-flags.md) covers flags in general, and what to check when one is on and
does not show.

Nobody but the owner of the accounts can do this; no key is in this repository.

1. **Flaggr**, service "Shorted Web": create a boolean flag `web-ui-uplift`, default `false`,
   enabled, in the `production` environment.
2. **Vercel**, project environment variables, server side only (no `NEXT_PUBLIC_`), then
   redeploy:

   | Name | Value |
   | --- | --- |
   | `FLAGGR_API_KEY` | An API key for that service that can read flags |
   | `FLAGGR_SERVICE_ID` | The service's id |
   | `FLAGGR_API_URL` | Optional, `https://flaggr.dev` when unset |
   | `FLAGGR_ENVIRONMENT` | Optional, `production` when unset |

   A site running from `web/Dockerfile` needs the same variables in its own environment.

3. **For one person**: add an override on the flag with their Shorted user id or email, value
   `true`. It applies while they are signed in.
4. **For everyone**: add a targeting rule with no conditions, value `true`.

A change reaches every visitor within 30 seconds. If Flaggr stops answering, the last answer holds
for 30 seconds and then the flag reads as off.

Do not use a percentage rollout to test on visitors. Signed-out visitors have no identity, so a
share of users leaves all of them out.

**Nothing but the flag shows it.** There is no preview address, cookie or header, on any
deployment. To look at it before anyone else, use step 3 with your own account. On your own machine,
set the variables above in `web/.env.local`, with `FLAGGR_ENVIRONMENT=development` and the flag on
in that environment.

## Building it

While both looks are in the repository the build compiles most pages twice, and `next build` needs
about 2.6 GB of heap, 3.3 GB of memory. The machine of the community integration check has less, so
that check sets `SHORTED_LEAN_BUILD=1`: no webpack cache, and a process each for the server and the
browser code. The build then stays under 2.7 GB. It changes how the build runs, not the site's code, and no
other build uses it. The need falls again when the current look is taken out.

## Caching and search

- Uplift responses carry `Cloudflare-CDN-Cache-Control: no-store`, so Cloudflare and the edge
  workers, which key pages by address alone, never store one. Vercel still serves it from ISR.
- So turning the flag **off** takes effect at once. Turning it **on for everyone** does not reach
  signed-out visitors whose page Cloudflare already holds until that copy expires (up to a day,
  or six hours for the copies `web-origin-router.js` keeps of DeepHost pages) or is purged.
- `/api/revalidate` and the warm-cache routes expire both versions of a page
  (`@/lib/uplift/revalidate.ts`).
- Titles, descriptions, canonical addresses, structured data and links match the current page.
  `app/uplift/__tests__/page.test.ts` holds the home page to that.

## Adding a page

1. Create `app/uplift/<path>/page.tsx`. It inherits the uplift header and footer. Two ways:
   - **Rebuilt**, as the home page: write the page and repeat the current one's metadata.
   - **Kept**, as the stock tabs: re-export the current page's `default` and
     `generateMetadata`, inside `.sh-kept` (`styles/uplift/kept.css`). Nothing is lost and the
     two can never disagree. A part that needs a new drawing asks `useUpliftLook()`, as the
     stock chart's loader does; the part it does not draw is never downloaded.

   Either way write `revalidate`, `dynamicParams` and `generateStaticParams` out in the file.
   Next reads them from its text and does not follow a re-export.
2. Add it to `UPLIFT_ROUTES` and its matcher to `config.matcher` in `middleware.ts`. Next reads
   that list at build time, so it cannot be derived. `routes.test.ts` fails if either is missing.
3. Build it from `@/components/uplift/primitives.tsx` and `styles/uplift/base.css`. Every class
   starts `sh-` or sits under `.sh-root`, because Next keeps a page's stylesheet after the
   visitor moves on to a current page.
4. In a component that renders on both sides, read the path with `useUpliftPathname`, never
   `usePathname`: the server sees `/uplift/...` and the browser does not.

Pictures and clips are in `public/assets/uplift/v1`, cached for a year. A changed file goes in a
new version folder (`@/components/uplift/assets.ts`).

## Removing the old look

Once the flag has been on for everyone and nobody wants it back: move each `app/uplift/<path>`
over `app/<path>`, make the uplift layout the root one, and delete `@/lib/uplift`, the middleware
call, and the flag as [feature-flags.md](feature-flags.md) says.
