# Feature flags

A flag puts a change in front of a few people first, and takes it back in seconds. Flags live in
[Flaggr](https://flaggr.dev), service "Shorted Web". This repository holds the list of them and the
code that reads them.

- **The list**: `web/src/@/lib/flags/registry.ts`. Every flag any part of the repository reads.
- **See it**: `node scripts/flags.mjs` prints each flag, what it does, where it is read, and
  which are due to go. `node scripts/flags.mjs check` fails when the list and the code disagree;
  the Repository Hygiene check runs it.

The registry says what a flag is. Only Flaggr says whether it is on.

## Add a flag to the site

1. Add it to `registry.ts`. A `release` flag needs a day to look at it again and what to delete
   when it goes. An `operational` flag is a switch we mean to keep.
2. Read it:

   ```ts
   import { isFlagOn } from "~/@/lib/flags/read";
   import { visitorFrom } from "~/@/lib/flags/visitor";

   if (await isFlagOn("my-flag", visitorFrom(session?.user))) { … }
   ```

   A key that is not in the registry, or is not for the site, does not compile. Where to read it:

   | The place | Read it with |
   | --- | --- |
   | A route handler, a server action, or a page that already renders on every request | `await isFlagOnForMember("my-flag")` from `~/@/lib/flags/member`, which finds the member itself |
   | The middleware, or anywhere that already has the visitor | `isFlagOn`, as above |
   | A whole page that is cached for everyone (ISR) | The middleware, as [web-ui-uplift.md](web-ui-uplift.md) does |
   | A part of a page that is cached for everyone | `useFlag("my-flag")` from `@/hooks/use-flag`, in a client component. Add `inBrowser: true` to the flag first: it lets anyone see the key |

   `useFlag` is `false` until the browser has asked, so a visitor with the flag sees the change
   swap in. Do not use it to keep something secret: both sides are in the page's script.
3. Test both answers: `jest.mock("~/@/lib/flags/read", () => ({ isFlagOn: jest.fn() }))`.
4. In Flaggr, create the flag as a boolean with default `false` and not enabled, in `production`.

**A page cached for everyone (ISR) must not call `isFlagOn` or `isFlagOnForMember`.** Knowing who is signed in makes it
render on every request, and one visitor's answer could be stored for the next. Choose in the
middleware instead, before anything renders, and keep the response out of the shared caches:
`@/lib/uplift/middleware.ts` does both, and [web-ui-uplift.md](web-ui-uplift.md) says how.

## Turn it on

| For | In Flaggr |
| --- | --- |
| Ben first | Enable the flag, default still `false`, and add an override with his email, value `true`. A rule `email` `equals` works too. |
| A share of members | A rule with no conditions, value `true`, and a percentage: 10, 25, 50, 100. |
| Everyone | A rule with no conditions, value `true`. |

A change reaches every visitor within 30 seconds. If Flaggr stops answering, the last answer holds
for up to 30 seconds and then every flag reads as its fallback, which for the site is off.

A signed-out visitor has no id, so a share of members never includes one.

## A switch that takes a feature down

Some features are for everyone, and have a flag only so that they can be taken down without a
release. **They show only while Flaggr says so**: off with no such flag, and off when Flaggr is down.

| Flag | Off, it takes away |
| --- | --- |
| `politician-interests` | What politicians declare in the registers of interests: the `/politicians` pages (404) and their menu link, and every answer about it from the API, the public one and MCP included |
| `stock-verdict` | The bear or bull card under a stock's short interest, and that answer from the API |
| `mcp-cards` | The cards that Claude, and other apps that show them, draw shorted's answers as. The answers themselves stay, and the most shorted list goes back to its old look |

Create one so that its Enabled toggle is the switch: a boolean with default `false`, **one rule with
no conditions and the value `true`**, and enabled, in `production`. **Do it before the release that
reads it**, or that release takes the feature down. Turn Enabled off and the feature is gone within
30 seconds; turn it on and it is back.

- **When Flaggr is down**, the last answer stands for up to 30 seconds. Then the feature is off, and it
  comes back within about 15 seconds of Flaggr. A request that finds no answer it can trust waits for
  one, two seconds at most. No empty answer is stored at the edge or in the site's own cache, and the
  404 is in no shared cache. The politicians' sitemap can leave them out for an hour or so after.
- **A release stops when the new version cannot read Flaggr.** Before a new version replaces the
  running one, `scripts/vercel-release.mjs` asks its `/api/flags` whether Flaggr answered, for up to
  90 seconds. Visitors keep the running version if not, so releases wait while Flaggr is down: re-run
  the release once it is back. A flag that is off never stops one.
- **It is one switch for everyone.** The edge and the pages ask as nobody, because what they answer
  is shared, so a rule for one email or for a share of members does not count.
- **How it works.** The edge worker reads the flag and names what is off in a request header,
  `X-Shorted-Off`, which it never takes from a caller. The API leaves that out
  (`services/shorts/internal/switches`), and no stored copy is used or made meanwhile. The API has no
  Flaggr settings of its own, so a caller that comes past the edge worker is not covered. A local
  run of the site without Flaggr's settings has no `/politicians` pages.
- **What stays a while.** Cloudflare can hold `/politicians/gifts` and `/politicians/compare` for up
  to six hours, and an investor's page keeps the gifts it lists until it is next drawn. The menu link
  goes when a menu is opened.
- **For a takedown that must hold whatever Flaggr says**, set `POLITICIAN_INTERESTS_ENABLED=false` on
  the shorts API as well. Donations have a switch of their own, `AEC_DONATIONS_ENABLED`, and their
  page stays.

To add one: add it with the requests it covers to `SWITCH_FLAGS` in `worker.js` and to `switches.go`,
and ask `switches.Off` in its handlers before their cache.

## What a rule can say

`web/src/@/lib/flags/evaluate.ts` answers a flag from Flaggr's rules, in Flaggr's order: disabled,
overrides, rules from the top, default. The properties a rule on the site can use are `email`,
`userId` and `targetingKey` (which takes either). The operators are `equals`, `not_equals`, `in`,
`not_in`, `contains`, `starts_with` and `ends_with`. Emails match in any letter case.

A rule that uses anything else (a schedule, a cohort, a regex, a date, a number) is skipped, and so
are weighted variants. `__tests__/cases.json` beside it holds the behaviour, case by case.

## "It is on, and I do not see it"

Sign in and open `/admin/flags`. It says what each flag answers for you and why, whether that
server can ask Flaggr, and which host and release drew it. For someone else, or when you cannot
open it, in order of how often it is the reason:

1. **You are not signed in**, or not with the email in the rule.
2. **The setting is missing.** The server that drew the page needs `FLAGGR_API_KEY` and
   `FLAGGR_SERVICE_ID`: for Vercel, in the project's production environment variables, and a
   release after adding them; for a DeepHost container, in that app's own. The server log says
   `[flags] FLAGGR_API_KEY or FLAGGR_SERVICE_ID is not set` once for each running instance.
3. **Another build drew the page.** `shorted-web-deephost-primary` can send one member to DeepHost
   while everyone else is on Vercel. Open `/api/version` in the same browser: the commit has to be
   one that contains the change.
4. **The flag is in another service or environment.** The log says
   `[flags] Flaggr has no flag <key> in this service and environment`.
5. **The rule is one that is skipped**, above.

## Retire a flag

When a release flag has been on for everyone and nobody wants the old side back:

1. Delete the old side and the check, as the flag's `retire` line says.
2. Take it out of `registry.ts`, in the same pull request. The check fails until both are done.
3. After the release, delete it in Flaggr. Not before: the running release still asks.

## Flags outside the site

Add these to the registry too, with their surface.

**The Cloudflare Workers** answer with the site's own `evaluate.ts`. Terraform uploads each Worker as
one file, so `node scripts/flags.mjs sync` writes the shared code into it, between two marked lines.
Edit the source, never the block, then run it: the check fails when a Worker carries an old copy.

- The three Workers in front of shorted.com.au also share
  `services/edge-worker/shared/deephost-choice.js`, which decides whether DeepHost serves a request.
  A page and its style files must come from the same build, so they must never decide apart.
- There a signed-out visitor does have a key, made from their address, so a share takes them in. A
  copy that every visitor shares is asked about as nobody: only a flag that is on for everyone moves it.
- The Workers know who is signed in from a signed cookie that `auth-session.js` sets when the site
  asks for the session, so someone newly signed in is recognised from their second page.

- `web-origin-router.js` and `worker.js` send Flaggr counts of their checks of the two origin flags,
  with how many failed, for a rollout's error limit. Failed means the flag fell back because Flaggr
  could not be read. A flag that is off or missing did not fail, nor did a check that a held answer
  covered. Counts Flaggr could not take go with the next ones, unless Cloudflare stops that copy of
  the Worker first. So an outage of Flaggr itself counts against a rollout that is running. The
  switches, and the site's own flags, send no counts.

**The chat service and the newsroom job** ask Flaggr to evaluate the flag, in `model_flag.go` and
`scripts/take-writer/src/flaggr.ts`.

A new file that asks Flaggr by itself fails the check until it is in `READERS` in `scripts/flags.mjs`.
