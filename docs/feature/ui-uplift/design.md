# UI uplift: the design system, for contributors

The UI uplift is a new look for the whole web app that ships behind one Flaggr
flag, `web-ui-uplift` (operator notes: [README.md](README.md)). While the flag
exists, the site has two looks drawn from the same HTML:

- **classic**: today's site, exactly. `DESIGN.md` at the repo root describes it.
- **uplift**: this document. It applies when `<html data-ui="uplift">` is set,
  which the head script does before the first paint for a visitor whose
  `shorted-ui` cookie says `uplift`.

**The rule: off must be today's site.** Style the uplift with its tokens and the
`uplift:` variants; never change, remove or reorder a classic class, prop or
line in a shared file. `web/scripts/ui-uplift-strip-check.mjs` (below) proves
it for a file that adds only uplift tokens; a file it lists as `DIFF` (a CSS
variable with a classic fallback, the gate's wiring) needs the comparison
against `main` described there.

## Tokens

Every token is an HSL triplet (`9 100% 59%`) read as `hsl(var(--name))`, so
every colour utility takes an opacity: `bg-loss/10`, `border-primary/30`,
`ring-primary/25`. Values live in `web/src/styles/globals.css` under
`:root[data-ui="uplift"]` (light) and `:root[data-ui="uplift"].dark` (dark);
the registry with each token's role and both values is
`web/src/@/lib/uplift/design-tokens.ts`, and `design-tokens.test.ts` holds the
two together. Classic's values at `:root` and `.dark` are main's and stay that
way.

| Token | Tailwind | Meaning |
|---|---|---|
| `--background` | `bg-background` | The page (warm paper in light, near-black in dark) |
| `--card`, `--popover` | `bg-card`, `bg-popover` | A raised surface |
| `--sunken` | `bg-sunken` | A recessed surface: a field, a track, a code block |
| `--foreground` | `text-foreground` | Ink |
| `--muted-foreground` | `text-muted-foreground` | Secondary ink |
| `--muted`, `--secondary`, `--accent` | `bg-muted`, `bg-secondary`, `bg-accent` | Quiet neutral fills: a hovered row, a chip, a selected item |
| `--border` | `border-border` (the default) | The hairline round a surface |
| `--border-subtle` / `--border-strong` | `border-border-subtle` / `border-border-strong` | A rule inside a surface / a hovered edge |
| `--input` | `border-input` | A control's own boundary (3:1, WCAG 1.4.11) |
| `--ring` | `ring-ring` | The focus mark |
| `--primary` | `bg-primary`, `border-primary` | Coral, the one brand accent, as a fill or a mark |
| `--primary-foreground` | `text-primary-foreground` | Ink on a coral fill |
| `--primary-ink` | `text-primary` | Coral as text and links (in the uplift `text-primary` IS the ink) |
| `--primary-soft` | `bg-primary-soft` | The tint behind coral text |
| `--gain` / `--gain-soft` | `text-gain`, `bg-gain-soft` | A fall in short interest, a rise in price |
| `--loss` / `--loss-soft` | `text-loss`, `bg-loss-soft` | A rise in short interest, a fall in price |
| `--info` | `text-info` | A neutral notice |
| `--warn` | `text-warn` | A caution: stale, pending, partial |
| `--destructive` | `text-destructive`, `bg-destructive` | A destructive action, an error |
| `--chart-1` .. `--chart-8` | `text-chart-1`, `fill-chart-1`, `stroke-chart-1` | Series in assignment order (1 is short interest, 2 is price) and categories |
| `--chart-grid`, `-axis`, `-band`, `-cursor` | `stroke-chart-grid`, ... | Chart furniture |
| `--heat-0` .. `--heat-4`, `--on-heat` | `bg-heat-0` .. `bg-heat-4`, `text-heat-ink` | The level ramp (how short a stock is) |
| `--tm-flat`, `--tm-gain-1..3`, `--tm-loss-1..3`, `--on-tm-strong` | `bg-tm-flat`, `bg-tm-gain-2`, `text-tm-ink` | The change ramp (treemap tiles) |
| `--highlight`, `--shadow-pop` | `shadow-highlight`, `shadow-pop` | The top edge a raised surface catches; the lift under a menu or dialog |
| `--ease-out`, `--dur-fast/base/slow` | `ease-out`, `duration-fast/base/slow` | Motion: 120, 200, 320 ms |

Shape: `rounded-sm` 4px, `rounded-md` 8px (controls), `rounded-lg` 12px,
`rounded-xl` 16px (cards), `rounded-2xl` 20px. The page measure is 1344px of
content inside a fluid gutter (`.container`).

Contrast: every text token is AA on the page and on a card in both schemes. On
a tinted chip use a `/10` to `/15` background with the full-strength token as
text. Tight pairs to avoid for small text: `text-loss` on `bg-loss-soft` or
`bg-muted` in dark, `text-gain` on `bg-gain-soft` in light, and `bg-primary` as
a text colour anywhere.

## Faces and type ramp

Three faces, each loaded by `next/font` in `web/src/app/layout.tsx` and mapped
onto the stacks under the attribute in `globals.css` (Inter and Space Grotesk
are never preloaded, so classic's critical path is unchanged):

| Face | Stack | Use |
|---|---|---|
| Inter | `font-sans` | Body text |
| Space Grotesk | `font-display` (and `font-serif` in the uplift) | Headings, weight 600 |
| IBM Plex Mono | `font-mono` | Figures, tickers, kickers, table heads |

| Step | Class | Size / line height |
|---|---|---|
| Display | `text-display` | 4rem / 1, -0.03em |
| Page title | `text-h1` | clamp(2rem .. 2.75rem) / 1.1 |
| Section title | `text-h2` | 1.5rem / 1.875rem |
| Sub title | `text-h3` | 1.125rem / 1.5rem |
| Label | `text-label` | 0.8125rem / 1.125rem, 500 |
| Kicker | `text-kicker` | 0.6875rem, 0.1em tracking, 600, uppercase |
| Large figure | `text-figure-lg` | 2rem / 2.25rem, 500 |

Plus Tailwind's `text-xs/sm/base/lg`. `tabular-nums` on every figure. The
helpers in `web/src/@/lib/uplift/typography.ts` compose these: `pageTitle`,
`sectionTitle`, `subTitle`, `lede`, `eyebrow`, `kicker`, `figure`,
`figureLarge`, `ticker`. (`web/src/@/lib/typography.ts` is classic's.)

## The direction rule (uplift only)

Green and red mean direction and nothing else. Short interest rising reads
`loss` (red), falling reads `gain` (green); price is the reverse. A change that
rounds to zero for display is flat (`text-muted-foreground`): "+0.0 pp" is flat.
When code colours by a sign, check which quantity it is. Category colours
(ownership holder kinds, the strategy kit, party colours) never use gain or
loss (`kind-chroma`, `desk-ramp-contrast` and `colour-rules` tests guard this).
Classic never coloured a short-interest change and still does not.

A figure a source did not supply renders `<NotAvailable />` ("n/a" with its
reason, `@/components/ui/pending`), never 0 or a dash.

## Where the kit lives

The uplift's components are uplift-only modules, mounted only in the twins
(`web/src/app/uplift/**`) or inside an uplift tree (way 5 below):

- Primitives, all server unless noted, under `web/src/@/components/ui/`:
  `kicker`, `pending` (`Pending`, `NotAvailable`), `delta`, `stock-logo`,
  `logo-stack`, `ticker-chip`, `logo`, `sparkline`, `sparkline-live` (client),
  `sector-icon`, `art`, `range-picker` and `segmented` (client), `range-links`,
  `search-field`, `field`, `chart-card`, `figure-strip`, `row-list`,
  `callout-band`, `feature-card`, `stat-card`, `icon-tile`, `side-card`,
  `reading-layout`, `page-header`, `empty-state`.
- Short-interest views under `web/src/@/components/shorts/`: `short-table`,
  `short-list` (client island), `stock-spark-card`, `short-treemap` and
  `short-treemap-card` (client); `web/src/@/components/charts/price-short-panel.tsx`
  (static SVG).
- Data: `web/src/@/lib/shorts/rows.ts` (`ShortRow`, `ShortRowGroup`),
  `web/src/@/lib/format-figures.ts` (rounding, direction, AU dates),
  `web/src/@/lib/home/*`.
- The uplift chrome: `web/src/@/components/chrome/uplift/*`.
- Component variables: `web/src/styles/uplift/{controls,surfaces,chrome,charts,home}.css`.

The full API is in the wave A build contract; the live showcase is
`/uplift/design-system` (reached as `/design-system` with the uplift on, for
example `?ui=uplift`).

## Six ways to make something uplift-only

Use the first that works.

**1. Tokens (no markup change).** Anything coloured through a token switches on
its own: `bg-card text-foreground border-border` is already the uplift inside
the uplift. Add a new token to both uplift blocks in `globals.css` and to the
registry, never to classic's `:root` / `.dark`.

**2. Utility meaning through a CSS variable** (`tailwind.config.ts`). When a
utility's uplift value differs, the utility reads a private `--ui-*` variable
with classic's value as the fallback, declared only under the attribute:

```ts
md: 'var(--ui-radius-md, calc(var(--radius) - 2px))',  // rounded-md
```

The radius scale, `font-mono`, `ease-out`, `text-primary`, the accent text and
edge and the glows work this way.

**3. Component variables** for a root property a caller overrides with
`className` (height, padding, gap, radius, font size). Write the variable with
classic's value as its fallback and declare the uplift value in
`web/src/styles/uplift/<area>.css`:

```tsx
sm: "h-[var(--btn-h-sm,2.25rem)] rounded-[var(--btn-r-sm,calc(0.375rem-2px))] px-3",
```
```css
[data-ui="uplift"], [data-ui="uplift"] .dark { --btn-h-sm: 2rem; --btn-r-sm: 6px; }
```

A caller's `h-8` still replaces the base class through `cn()`, in both looks.

That works because `cn()` drops the base class. Where classes reach an element
without it, stylesheet order decides, and Tailwind emits `gap-[…]` after
`gap-2`, so the variable class beats the caller's. Two paths skip `cn()`: a raw
call of a class helper, and an `asChild` child's own classes, which Radix
`Slot` appends to the component's. The exported helpers (`buttonVariants`,
`badgeVariants`, `toggleVariants`) return merged classes, which closes the
first. For the second, a component that renders a `Slot` (today only `Button`)
sets a property its classic version never set only in the uplift, at zero
specificity, so classic has no class for it and any class beats it in the
uplift:

```tsx
"[:where([data-ui=uplift]_&)]:gap-[var(--btn-gap)]"  // :where([data-ui=uplift] .…) { gap: … }
```

A base `gap-[var(--btn-gap,normal)]` took the 8px gap out of three `asChild`
links on /subscribe/success, and a base border width the edge off a raw outline
link on /docs/discord, before this rule. Preflight's element rules (a button's
colour, font, line height, padding and background, at (0,0,1)) beat zero
specificity too, so the form suits only properties preflight leaves alone: gap,
border width and colour, an icon's size. An `asChild` caller that changes the
size puts the class on the `Button` (`<Button asChild className="h-8">`), where
`cn()` merges it, not on the child.

**4. Variant classes** for anything a caller does not override (inner
elements, a sub-part's border, transitions, an icon's size):

```tsx
<span className="text-amber-700 dark:text-amber-300 uplift:text-warn">
```

- `uplift:` is `html[data-ui="uplift"] &`, specificity (0,2,1). ONE `uplift:`
  class beats every classic class of (0,2,0) in both schemes: plain
  (`text-amber-700`), `dark:text-amber-300`, `hover:`, `focus-visible:`, and a
  breakpoint + state pair (`sm:hover:`). The tokens are scheme-aware, so there
  is no need to repeat the class for dark. The `html` type selector is
  load-bearing: Tailwind emits `dark:` after every plugin variant, so at
  (0,2,0) classic's dark colour would win in the dark uplift (the
  `uplift-variant-cascade` test holds this).
- `uplift-dark:` is `:is([data-ui="uplift"].dark, [data-ui="uplift"] .dark) &`,
  specificity (0,3,0). Use it only for a dark value that differs from what the
  token already gives (a deeper tint, a different shadow).
- Classic three-part classes still beat a bare `uplift:` class: `group-hover:`,
  `peer-*:`, `group-data-[…]:` and `dark:hover:` are (0,3,0). Where one of
  those sets a colour the uplift should not keep, give the uplift the same
  state: `uplift:group-hover:text-primary`, `uplift:hover:bg-primary/15`.
- Never write `uplift:dark:` or `dark:uplift:`: both marks sit on `<html>`, so
  stacked they never match.
- `classic:` is `:root:not([data-ui="uplift"]) &`, for a class that must apply
  only to today's site.
- State variants stack after: `uplift:hover:bg-primary/15`,
  `uplift:group-hover:text-primary`.
- Never put an `uplift:` class on a root property a caller might override: it
  beats the caller's plain class and silently breaks that caller in the uplift.
  Use way 3, or put the class on an inner element.

**5. Both trees, one hidden**, only where structure differs (the chrome, rarely
anything else):

```tsx
<LookOnly look="classic"><SiteHeader /></LookOnly>
<LookOnly look="uplift"><UpliftSiteHeader /></LookOnly>
```

`LookOnly` (`web/src/@/components/chrome/look-only.tsx`) wraps each tree in a
`display: contents` element with `ui-classic-only` / `ui-uplift-only`, which
`globals.css` hides under the other look, and keeps the hidden tree from
hydrating (no effects, no listeners). Ids in the uplift tree must not repeat
classic's.

**6. `useUiVariant()`** (`web/src/@/hooks/use-ui-variant.ts`), only inside
components that never render on the server (`ssr: false` charts) or for
behaviour after hydration. It reads "classic" during hydration.

```tsx
const look = useUiVariant();
const stroke = look === "uplift" ? "hsl(var(--chart-1))" : CLASSIC_STROKE;
```

A page whose uplift differs in structure gets a twin under
`web/src/app/uplift/` and an entry in `upliftPathFor`
(`web/src/config/ui-variant.mjs`); the middleware rewrites to it.

**What never works**: reading cookies, headers or `searchParams` in a page (the
HTML is ISR and shared by both looks), and switching anything the server
renders with JavaScript.

## Colour: classic palette to uplift token

When a shared file colours with raw palette classes, add the uplift token beside
them:

| What the classic colour means there | Uplift classes |
|---|---|
| Short interest rising, price falling, a loss, a negative change | `loss` (`uplift:text-loss`, `uplift:bg-loss/10`, `uplift:border-loss/30`) |
| Short interest falling, price rising, a gain | `gain` |
| Error, failure, a destructive action | `destructive` |
| Success or OK status (not market direction) | `gain` |
| Warning, stale, pending, partial, "check this" | `warn` |
| Information, neutral notice, links styled as info | `info` |
| The old brand accent (amber or orange used to highlight: Premium, featured figures, active states, CTAs, "terminal" mono figures) | `primary` (`uplift:text-primary`, `uplift:bg-primary/10`, `uplift:border-primary/30`) |
| A category (industry, sector, stock colour, series, tag) | `chart-1` .. `chart-8`, keeping classic's grouping (same classic colour, same chart slot) |
| Neutral greys (`stone-*`, `neutral-*`) | `muted`, `muted-foreground`, `border`, `foreground`, `sunken` |

Out of scope until the cleanup: OG and Twitter image routes, `app/discord/**`,
email templates, anything rendered outside the DOM.

Something that cannot be an added class (an inline `style`, an SVG `fill`
attribute, a hex constant in TypeScript) reads a CSS variable whose fallback is
the classic value, declared only under the attribute:

```tsx
<path fill="var(--spark-up, #10b981)" />
```

## The strip check

```bash
cd web
node scripts/ui-uplift-strip-check.mjs                      # every file changed against origin/main
node scripts/ui-uplift-strip-check.mjs src/@/components/x.tsx   # just these files
node scripts/ui-uplift-strip-check.mjs --base <tree-ish> ...    # another base
```

For each file it deletes every `uplift:` / `uplift-dark:` class token, and every
token behind a zero-specificity uplift variant (`[:where([data-ui=uplift]_…)]:`),
from the current version and compares the rest with the base version (default
`origin/main`; default files: every `.ts`, `.tsx`, `.mjs` and `.css` under
`web/src` that differs from it, less tests, stories, `src/app/uplift/**` and
`src/styles/uplift/**`). Per file:

- `ok`: only uplift tokens were added, so today's site cannot have changed
  through it.
- `DIFF`: something else changed, with a short diff. Undo it or express it one
  of the six ways; a deliberate exception (a CSS variable with a classic
  fallback, the gate's own wiring) is listed with its reason in the pull
  request. A `DIFF` is not proved by its fallback: a variable class on a
  property the component never set changed today's site while every test was
  green (way 3 above), so compare the file's rendered output against an
  untouched `main` (computed styles element by element, both widths, and the
  responses).
- `NEW` / `GONE`: a file the base does not have, or one the change deleted.
  Not checkable by stripping; a reviewer confirms nothing classic mounts a new
  file.

It exits 1 when any file is `DIFF`, so it is a review aid, not a CI gate. Run
it on the files you touched before you ask for review. The comparison against
`origin/main` is the second proof; the strip check is the one that runs in
seconds.

## What the cleanup pull request will do

Once the uplift is the site and the flag is retired (the operator steps are in
[README.md](README.md#cleanup-once-the-uplift-is-the-site)):

1. Make the uplift's token values the defaults at `:root` / `.dark` and delete
   classic's; drop the `--ui-*` indirections in `tailwind.config.ts` so each
   utility carries the uplift value directly.
2. Fold every `uplift:` / `uplift-dark:` class into a plain class, delete the
   classic palette classes beside it, and delete every `classic:` class.
3. Replace each component variable with its uplift value and delete
   `web/src/styles/uplift/*.css` once empty.
4. Delete the classic chrome and every `ui-classic-only` tree; unwrap
   `LookOnly`.
5. Move each twin over its classic page and delete `web/src/app/uplift/`.
6. Remove the gate: the middleware's variant step, `web/src/@/lib/flags/`,
   `ui-variant.mjs` and `@/lib/ui-variant`, the head script,
   `UiVariantAttribute`, `useUiVariant`, the analytics attribution, the
   `FLAGGR_*` variables and this strip check.
7. Rewrite `DESIGN.md` from this document and delete this document.
