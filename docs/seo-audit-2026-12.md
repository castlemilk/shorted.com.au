# SEO Audit — December 2026 (Closing October's Open Items & Beating Shortman)

**Date:** 2026-12-24  
**Follows:** `docs/seo-audit-2026-10.md`, `docs/seo-audit-2026-11.md`  
**Scope:** Live production DB checks, Cloudflare Super Bot Fight Mode (SBFM) / AI-crawler verification, Vercel origin cache verification, and execution of the four open workstreams (technical/credibility cleanup, backlink/embed engine, politician deduplication + newsroom staging, and AI-SEO fixes).

---

## 1. Live Production Measurements (2026-12-24)

### 1.1 Screener & Battlegrounds Staleness (`mv_screener_data`)

Read-only probe against production Supabase prior to migration `000175_bound_mv_screener_latest_shorts`:

| Metric | Before (`000080`) | After (`000175`, applied 2026-12-24) |
|---|---:|---:|
| Total rows in `mv_screener_data` | 3,313 | **807** |
| Rows with no ASIC short report in the last month (`> 1 mon` stale) | 2,487 (75.1%) | **0** |
| Stale tickers `CSJ`, `EHE`, `CZZ`, `TPD`, `RDH`, `CAN` present | 6 | **0** |
| Runtime grants (`shorted_api_runtime`, `shorted_job_strategies_daily`, `service_role`) | Preserved | **Preserved** |

### 1.2 Duplicate Politician Profiles

All 19 duplicate parliamentary slug pairs flagged in `docs/seo-audit-2026-10.md` were still unmerged on 2026-12-24 (38 active slugs).

- **Action taken:** Atomic merge of all 19 pairs in production (`pairs_resolved=19`, `statements_moved=205`, `items_moved=1,877`, `rows_merged=19`), copied `aph_phid=182468` onto `matt-thistlethwaite`, and refreshed `mv_register_politician_rollup`, `mv_register_politician_monthly`, and `mv_register_public_holdings`.
- **Live redirect check on Vercel origin:**
  - `/politicians/hom-keith-pitt` → `HTTP/2 308` → `/politicians/keith-pitt`
  - `/politicians/james-chalmers` → `HTTP/2 308` → `/politicians/jim-chalmers`
- **Prevention:** Added canonical given-name diminutive collapsing (`canonicalPersonKey`) and `"HOM"` honorific typo stripping in `services/jobs/internal/jobs/influence/aph_identity.go` (preserving raw `personKey` for Senator `PreferredKey` alias seeding).

### 1.3 Internal 404 Stock Links (`AYM`, `SET`, `NMD`, `ERL`)

Production check confirmed all four sample 404 tickers from October (`AYM`, `SET`, `NMD`, `ERL`) exist in `"company-metadata"` (4/4) with 0 rows in `shorts`.

- **Fix shipped:** `postgresStore.GetStock` (`services/shorts/internal/store/shorts/postgres.go`) now falls back to `"company-metadata"` + 20-day `stock_prices` when a valid ASX code has no rows in `shorts`, returning a real `Stock` with `PercentageShorted=0` rather than `NotFound`. `/shorts/<CODE>` renders company context honestly without fabricating a short percentage (`statedShortPercent(0)` omits `0.00%`).

### 1.4 Cloudflare SBFM & AI Crawler Probe (2026-12-24)

Probed `https://shorted.com.au` directly:

| Path | Non-verified automated client (`-A "my-agent/1.0"`) | Status |
|---|---|---|
| `/llms.txt` | `200` (244 ms) | OK (`.txt` static bypass) |
| `/docs/api.md` | `200` (656 ms) | OK (SBFM skip covers `/docs/`) |
| `/blog/shorted-custom-dashboards/llm` | **`403 cf-mitigated: challenge`** (118 ms) | **Broken — fixed in Terraform** |

- Verified AI crawlers (`cf.verified_bot_category in {"AI Crawler", "AI Search"}`) pass SBFM under Cloudflare's verified-bot policy and are governed by the Terraform rate limit; `AI Assistant` fetchers (`ChatGPT-User`, `Claude-User`, `Perplexity-User`) are exempt.
- **Fixes shipped:**
  1. Added `GET`/`HEAD` skip for `(starts_with(http.request.uri.path, "/blog/") and ends_with(http.request.uri.path, "/llm"))` in `terraform/modules/cloudflare-edge/main.tf` (+ regression tests in `security-skip-expression.test.mjs`).
  2. Added `OAI-SearchBot` explicitly to `AI_CRAWLERS` in `web/src/app/robots.txt/route.ts`.

### 1.5 Vercel Origin Cache & Cold-Render Verification (2026-12-24)

Measured against `https://shorted-com-au.vercel.app` (Chrome UA):

| Route | Status | `x-vercel-cache` | `cache-control` | Finding |
|---|---:|---|---|---|
| `/` | 200 | `HIT` | `public, max-age=0, must-revalidate` | Healthy ISR |
| `/top` | 200 | `REVALIDATED` | `public, max-age=0, must-revalidate` | Cold after daily purge |
| `/battlegrounds` | 200 | `REVALIDATED` | `public, max-age=0, must-revalidate` | Cold after daily purge |
| `/statistics` | 200 | `REVALIDATED` | `public, max-age=0, must-revalidate` | Cold after daily purge |
| `/pulse` | 200 | `REVALIDATED` | `public, max-age=0, must-revalidate` | Public ISR (no longer paywalled — keep indexed) |
| `/press` | 200 | `REVALIDATED` | `public, max-age=0, must-revalidate` | Cold after daily purge |
| `/market-moves` | 200 | `REVALIDATED` | `public, max-age=0, must-revalidate` | Cold after daily purge |
| `/screener` | 200 | **`MISS`** | **`private, no-cache, no-store`** | **Dynamic SSR due to `searchParams` in `generateMetadata`** |
| `/shorts/LYC` | 200 | `MISS` | `public, max-age=0, must-revalidate` | Cold ISR |

- **Fixes shipped:**
  1. Converted `/screener` to static `metadata` canonicalised to `/screener` with `revalidate = 3600` (client reads `?preset=` interactively without busting ISR or splitting canonicals).
  2. Added `mode=shorts` to `/api/static-pages/warm-cache` and wired `platform.PingWarmCache("short-data-sync", "shorts")` into `shortdatasync.finishRun` right after `pingRevalidation` so the 12 core shorts hubs re-prime immediately after each ASIC sync.

---

## 2. Thin-Page Pruning & Backlink/Authority Shipped

- **Glossary thin stubs (`/glossary/[term]`):** 62 of 85 terms are one-sentence stubs without `details`. Added `isIndexableGlossaryTerm` / `getIndexableTermSlugs`: the 23 substantive multi-paragraph terms stay indexed and in `sitemap-core.xml`; the 62 short stubs remain live on `/glossary` with `robots: { index: false, follow: true }`.
- **Pulse embed backlinks:** Added `{ kind: "pulse" }` to `buildEmbedSnippet` (`<figure> + <iframe> + <figcaption>` with host-page deep link) and upgraded `CopyDigestButton` off bare `<iframe>`.
- **Press Embed Studio (`/press#embed`):** Added an interactive `PressEmbedBuilder` client component on `/press` so journalists and newsletter writers can copy attributed HTML snippets or 1200×630 PNG chart card URLs (`/chart/<CODE>/image`) for any ASX ticker, Top 20 table, Big-Four Bank basket, Industry Heatmap, or Market Pulse directly from the media kit.
- **Shortman counter-positioning & Big Movers internal links:** Updated `/learn/asx-short-interest-trackers-compared` (targeting `"Shorted vs Shortman"` / `"Shortman alternative"` with embeddable chart comparison + FAQ) and added server-rendered cross-links on `/top`, `/market-moves`, and `/press`.

---

## 3. Newsroom December 2026 Batch Status

All 6 December 2026 articles from `content/news/` passed `take-writer`'s MDX & citation gate and are staged as drafts in production `editorial_takes`:

- `lynas-tops-asx-shorts-december-2026-rotation` (957 words)
- `uranium-nuclear-shorts-surge-bmn-pdn-slx-december-2026` (919 words)
- `asx-software-short-split-wtc-nxt-vs-xro-sdr-december-2026` (867 words)
- `lithium-shorts-split-pls-vul-cover-while-ltr-cxo-build-december-2026` (687 words)
- `asx-reits-and-regional-banks-shorts-build-ina-dxs-boq-december-2026` (663 words)
- `genesis-minerals-vault-merger-short-drop-dilution-and-covering-december-2026` (597 words)

`publish-content --no-images` aborted cleanly at its required vision check because their cover WebP files (`/assets/news/<slug>/cover-editorial-v1.webp`, merged in PR `#1260`) are not yet deployed on Vercel production (`404` on `shorted-com-au.vercel.app`). Once the web deploy carrying PR `#1260` + this PR completes, run `publish-content --slug=<slug> --dir=../../content/news --no-images` for each slug to pass vision validation and flip `published_at`.

---

## 4. Next Measurement Window (OpenSEO / Search Console)

OpenSEO / Google Search Console CLI was not installed on this local machine during the 2026-12-24 session. Once connected to OpenSEO (`sc-domain:shorted.com.au`), record 28-day comparisons for:

1. **Per-ticker CTR experiment (`short-change-clause.ts`):** Compare Overview pages (`/shorts/<CODE>`) at average positions 3–7 against October's baseline (`docs/seo-audit-2026-10.md` §6).
2. **Strategy top-10 switch (`/strategies/*` + redirected `/picks/*`):** Compare against `docs/seo-audit-2026-11.md` (baseline: 227 impressions, 2 clicks / 28d).
3. **Head-term split (`/` vs `/top`):** Check whether `"most shorted ASX stocks"` consolidates clicks on `/` and `"top 100 shorted"` on `/top`.
4. **New December content & `/learn/asx-short-interest-trackers-compared`:** Verify indexation and impressions for the 7 blogs from PR `#1260`, the 6 `/news/` articles once published, and `"shortman alternative"` queries.
5. **Post-deploy verification:** Confirm `/screener` serves `x-vercel-cache: HIT` + `public, max-age=0, must-revalidate`, `/blog/shorted-custom-dashboards/llm` returns `200` to `-A "my-agent/1.0"` after Terraform apply, and `/shorts/ERL` returns `200` after API deploy.
