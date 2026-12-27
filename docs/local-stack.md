# The local copy of shorted

All of shorted on one machine, with nothing from production: the site as it is built for release, the real API, price service and strategy engine on a real Postgres, Redis, a Firestore emulator, the edge worker, and a stand-in for Flaggr. The figures and the people are made up. Use it to see a change work, and to catch what a check on fixed samples cannot: a slow page, a late ASIC report, a missing price.

```sh
cd web && npm ci --legacy-peer-deps && cd ..       # once
node web/scripts/local/stack.mjs up                # or: task local -- up
open http://localhost:3130/__local/sign-in?as=member
```

The first start builds the site and takes a few minutes. It is kept until a file of the site changes, so later starts take seconds.

It needs Node, Go and Java 21, plus Postgres 16 and Redis, or Docker for those two. On macOS use Micropod for the containers.

## What to do with it

| Command | |
| --- | --- |
| `up` | Start it, and return when it answers. `--data`, `--look`, `--dev`, `--rebuild` |
| `check` | Open every page as a visitor and as a member, without a browser, in under a minute. Says which are broken, bare or missing a chart. `check /top /shorts` keeps to those |
| `test` | The browser tests in `web/e2e-local`, on a phone and a computer. Needs `node web/scripts/playwright.mjs install chromium` once. `test search.spec.ts` runs one file |
| `set` | Change it while it runs: the data, the look, and what goes wrong |
| `status`, `down` | |

Go through both `check` and `test` before a pull request that touches a page. On a pull request that touches the redesign, `storybook-tests.yml` runs both on the Cuttlefish rigs.

## Who is looking

Sign in at `http://localhost:3130/__local/sign-in?as=member` (add `&to=/portfolio` to land somewhere), and out at `/__local/sign-out`.

- **member**, Sam Sample: Premium, with a portfolio, favourites, four alerts, saved strategies. Sees the redesign.
- **free**, Fran Free: no plan, nothing saved.
- Not signed in: the current look, as in production.

`--look everyone` shows the redesign to all, and `--look off` to nobody. The rule is the one Flaggr has.

## The state of the data

`--data`, on `up` or `set`:

- **usual**: five years for 176 stocks. ASIC's last report is four trading days old, as on most days.
- **late**: the last report is ten days old, as over Christmas. The home page then uses its saved ranking.
- **thin**: few reports, and stocks with no name, price or history.
- **empty**: every table, no rows.

A few stocks are awkward on purpose (`ODD` in `seed/market.mjs`): `WA1` listed this year, `SYR` consolidated ten to one, `APX` is suspended, `GMD`, `LTR` and `ZIP` issued shares, and `LIC` has a gap in its reports.

## Making things go wrong

```sh
node web/scripts/local/stack.mjs set --slow-pages 3000        # every page takes three seconds longer
node web/scripts/local/stack.mjs set --slow 2000              # every API answer
node web/scripts/local/stack.mjs set --fail GetStockDetails   # calls with this in their address answer 503
node web/scripts/local/stack.mjs set --empty GetTopShorts     # and these answer {}
node web/scripts/local/stack.mjs set --clear
```

A test does the same with `stack({ conditions: [...] })` from `e2e-local/kit.ts`. `scripts/local/conditions.mjs` lists the rules. The site keeps the pages it has drawn: to see a failure on one, open a page that nobody has opened since the start.

## Adding to it

- **A page** is covered the day it is added, because `check` and the tests read the list from `src/app`. One with a `[part]` in its address needs a line in `scripts/local/pages.mjs`, and `check` says so.
- **A test** goes in `web/e2e-local` and imports `test` from `./kit`. A script error or a failed request fails it by itself. Tag it `@late` to run it on the late report too, and `@alone` when it changes what others see. Those run one at a time.
- **A fault you leave for later** gets a line in `scripts/local/known.mjs` with its reason. The checks then say it and do not count it. Take the line out with the fix.
- **A table** gets its rows in `scripts/local/seed`. Make every figure with `chance(name, ...)`, never `Math.random`, so it is the same on every machine. The tables come from `services/migrations`.

## Safe to run anywhere

- Every address is on this machine, and `community-integration/local-network-only.cjs` stops the site from opening any other. The programs get none of your own settings, and `up` refuses to start next to a `web/.env` file.
- The repo holds no secret for it. Each machine makes its own, in `web/.local`, which git ignores.
- The companies are real names on made-up figures. The politicians, donors, directors and funds do not exist. Keep it so.

## What it leaves out

- Chat answers, e-mail, payments, Algolia and Discord, which need outside services.
- Company logos, which come from storage. The site shows its own fallback.
- Paper trades and signal history of the strategies, which build up night by night.
- Vercel and Cloudflare themselves. Reads go through the real edge worker, with a cache in memory.

## When it does not start

The logs are in `web/.local/logs`, one for each program, and `stack.log` says how far it got. It uses ports 3130, 3131 and 9130 to 9135. A second copy on the same machine needs a checkout and ports of its own: `SHORTED_LOCAL_SHIFT=10` (or 20, up to 890) moves them all, for every command that goes to that copy. To begin again, `down`, then delete `web/.local`. On a machine with little memory, start it with `SHORTED_LEAN_BUILD=1`.
