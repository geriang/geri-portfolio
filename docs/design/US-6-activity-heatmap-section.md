# US-6 design: Activity section with heatmap below the hero

Status: draft

## Story and traceability

- Story: `docs/product/stories/US-6-activity-heatmap-section.md` (Status: approved, Type: frontend)
- Sprint: `docs/product/sprints/sprint-3.md` (US-6 is story 1 of 3; US-7 day-details and US-8 totals/streaks build on these components)
- UX: `docs/ux/screens/US-6-activity-heatmap-section.md` (SCR-2, approved), `docs/ux/design-system.md`, `docs/ux/flows.md` (F-1 ready + loading leg), `docs/ux/tokens.json`, wireframe `docs/ux/wireframes/US-6-activity-heatmap-section.html`
- FR: FR-1, FR-2, FR-3, FR-20. NFR: NFR-1, NFR-8, NFR-9 (partial). ADR: ADR-1, ADR-5. BR-4 (day authority).
- API contract: `GET {NEXT_PUBLIC_API_URL}/activity` as merged in US-4 (`docs/specs/us-4-activity-api.md` normative shapes; `backend/src/activity/activityService.ts`, `timeRange.ts`).
- **Component: "Activity section"** — the single row of the architecture Components table (`docs/architecture/architecture.md`, "Activity section | Front end, client component below the hero"). All classes/modules below live inside that one component. No new component, no new inter-component dependency, no new data store, no deployment change. The table carries no `CMP-<n>` IDs; this row is referenced by name (see Open questions OQ-D1).

## Analysis

### Domain concepts

- **Served range** — the inclusive `[from, to]` pair echoed in the response `metadata` (US-4 rule: `to := asOfDate`, `from := addMonths(to, -12)`). Both ends included; for a 12-month default this is up to 366 calendar days. The range in `metadata` is the sole grid authority. When the API has no data at all it echoes `null`s (US-4 AC-3); only then the client derives its own default range from the current instant formatted in `Asia/Singapore` (never a re-derivation of *data days* — no rows exist; BR-4 stays intact because rendered days still come only from `day_local` strings).
- **Day cell** — one calendar day in the served range: `{ day, tokens, prompts, isEmpty }`. `isEmpty` ⇔ no rows carried that `day_local` (the client fills it — FR-3).
- **Day total (measure)** — `input_tokens + output_tokens` summed over all rows of the day (all tools/models/task types). Prompts are collected in the cell but not used for shading in US-6 (measure switch is US-9).
- **Intensity level** — 0–4, a rank-quartile of the day totals of active days (see Design → intensity mapping). Colour value comes only from `docs/ux/tokens.json` `color.heat.level0…level4`.
- **Week column / row** — layout concepts only: columns = weeks (Sunday first, A-8), rows = days Sunday→Saturday. Weekday index is taken from the `day_local` string via UTC calendar arithmetic (`Date.UTC`-based `getUTCDay`), which is time-zone stable and is *not* a timestamp→day re-derivation.

### Responsibilities

This story alone: section placement below the hero, one fetch per page load, response validation, day filling, quartile shading, fixed geometry (skeleton + ready), horizontal scroll parked at the most recent week, and the static approved copy (heading, intro, visually-hidden loading text, proposed container label).

Explicitly **not** here (per story Out of scope): hover/tap/focus per-day behaviour (US-7), totals/streaks (US-8), measure switch (US-9), filters (US-10), failure notices/retry/offline cache/5 s timeout (US-11), roving keyboard grid and legend (US-12), earlier periods (US-19), "Last updated" line (US-11, UX OQ-U6-2).

### Reuse of existing code and patterns

| Existing | Reuse |
|---|---|
| `ChatOverlay.tsx` fetch pattern | `fetch(\`${process.env.NEXT_PUBLIC_API_URL}/...\`)` — same runtime env read as the merged chat path; keeps AC-5's URL rule identical in style. |
| `Layout.tsx` / `page.tsx` | Section is inserted as the next sibling after the hero `<section>` inside `<Layout>`; footer stays below it. Hero untouched. |
| `docs/ux/tokens.json` | The only colour/size/spacing source; `resolveJsonModule: true` is already on in `frontend/tsconfig.json`, so a typed re-export module is enough. |
| Backend `timeRange.ts` semantics | `addMonths` (calendar-month, clamp to month end) and inclusive-range rules are mirrored as a client-side pure module and unit-tested against the backend's own documented cases (`2028-02-29 → 2027-02-28`, `2026-03-31 → 2025-03-31`). |
| `backend/tests/fixtures/activitySeed.ts` pattern | Frontend fixture mirrors its generated-only constants (`fixture-tool-a/b`, `example-provider/example-model-a`, `fixture-model-a`, `unknown`, `Coding/implementation`, `Debugging/fixing`, `Uncategorised`, `MK-…` marker bait). No real personal data, prompts or logs anywhere. |
| `scripts/verifyLazy.js` | Post-build Node script pattern (reads `.next`/`out` artefacts, exits non-zero on breach) — the size report follows it. |
| Test setup as found | jest + ts-jest + jsdom + RTL 16 (`src/setupTests.ts`), Playwright config `testDir: './tests/e2e'` with `test:e2e` = build static export + `serve -s out` + wait-on + `playwright test`. Caveat (owner-approved Option A, 2026-11-30): main's jest run is red — 9 suites fail to run under the bare ts-jest transform because `tsconfig.json` sets `"jsx": "preserve"` (fixed by the single transform override in Impact analysis); `src/components/__tests__/ChatOverlay.test.tsx` carries two pre-existing failures that cannot pass (spy on nonexistent `global.fetch`; stale committed snapshot) — file off-limits, stays red, listed as pre-existing red in the PR body; follow-up cleanup story recommended to the product owner. |

### Impact analysis (files and modules)

| File | Change |
|---|---|
| `frontend/src/app/page.tsx` | +2 meaningful lines: import and render `<ActivitySection />` after the hero section. Additive only. |
| `frontend/src/components/activity/**` | New (10 modules + fixtures + tests, listed in Design). |
| `frontend/jest.config.js` | Add a CSS module mock to `moduleNameMapper` (`^.+\.css$`) so client-component CSS imports don't break jest; **and** apply the owner-approved (2026-11-30, Option A) ts-jest transform override `'^(.+)\\.(ts|tsx)$': ['ts-jest', { tsconfig: { jsx: 'react-jsx' } }]` — a single transform-option change (the committed `tsconfig.json` sets `"jsx": "preserve"`, so bare ts-jest emits raw JSX and every tsx suite fails to run on main); no other jest config changes. |
| `frontend/package.json` | `test:e2e`: bake the e2e API origin into the build step via `NEXT_PUBLIC_API_URL` (concrete value committed in that file); add `size-report` script. No new dependencies. |
| `frontend/scripts/sizeReport.js`, `frontend/scripts/size-baseline.json` | New: NFR-1 measurement (see below). |
| Untouched | `Layout.tsx`, `globals.css`, all legacy routes (`/portfolio`, `/resume`, `/skill`, framework), chat overlay, all backend files. |

Coupling/cohesion: the section talks to the rest of the app only through (a) one import in `page.tsx`, (b) `docs/ux/tokens.json` (read-only), (c) the frozen US-4 response shape. All shading/grid/date logic is pure modules with no DOM/React imports — independently unit-testable and directly reusable by US-7/US-8. Risk of accidental coupling to avoid: components must never import from `src/data/content.ts` or chat modules.

### Constraints from ADRs/NFRs

- ADR-1/ADR-5: static export, one pre-grouped dataset, client-side aggregation and shading levels; no charting library; no server proxy. The client fills absent days.
- NFR-1: ≤ +30 KB gzipped client JS on the home route; no request before first paint (fetch inside `useEffect`, after render); measurement method fixed below.
- NFR-8: fixed grid-block height in every state (122 px fine / 184 px coarse), inner horizontal scroll only, parked far right, page never scrolls sideways.
- NFR-9 (US-6 slice): `<section aria-labelledby>` + `h2`, `role="status"` hidden loading text, focusable scroll container with the proposed label (OQ-U6-4 default accepted by the owner's round-2 approval), reduced-motion: no pulse.
- NFR-4 posture: nothing thrown to console on fetch failure; the section simply stays in the placeholder (US-11 owns real failure handling).
- US-5 surface: one request per page load, no polling, no retry loop (429 past 60/min would otherwise burn visitor quota).

### Risks

1. **Hydration/pointer detection vs. reserved height** — switching cell geometry from JS (`matchMedia('(pointer: coarse)')`) would render fine-sized first paint on touch and reflow to 184 px after mount: exactly the layout shift NFR-8/AC-1 forbids. Mitigated by expressing the two pointer variants as CSS media queries (see Patterns: *token-gated stylesheet* + parity test).
2. **Marker leakage** — the payload is untrusted-ish (public endpoint): any free-text field could carry content. Mitigated by allow-list parsing (US-4 key allow-list is the whitelist), rendering zero payload-derived text, and dropping rows whose `day_local` fails `YYYY-MM-DD`.
3. **Dev-mode double fetch** — the tree has no `React.StrictMode` (checked `layout.tsx`/`next.config.js`), so production and dev both fetch once; AC-5 asserts against the built export anyway (`test:e2e` serves `out/`).
4. **`test:e2e` env change** — baking `NEXT_PUBLIC_API_URL` changes the chat overlay's fetch target from the relative `undefined/chat` (currently fails silently) to the baked e2e API origin's `/chat` path. `chat.spec.ts` is only green when a backend answers on that origin (its tool card comes from the network `data.tool`); the task list verifies the e2e suite with the API up on that origin and treats this as an improvement, not a regression. Recorded as a spec risk.
5. **jsdom has no layout** — px assertions belong to Playwright; RTL asserts structure/classes and inline token colours only. Documented per test below.

## Use case

### UC-6.1 Visitor sees the 12-month activity grid

```mermaid
flowchart LR
    visitor(["Visitor (FR-1, FR-2)"])
    subgraph Section["Activity section (US-6 slice of SCR-2)"]
        uc1(["UC-6.1 See first paint with reserved placeholder (FR-1, NFR-8)"])
        uc2(["UC-6.2 See 12-month grid, empty days filled (FR-2, FR-3, FR-20)"])
        uc3(["UC-6.3 Read the grid without colour-only meaning (NFR-9 slice)"])
    end
    visitor --- uc1
    visitor --- uc2
    visitor --- uc3
```

| Field | Value |
|---|---|
| Actor | Visitor (recruiter on phone / peer on desktop) |
| Goal | See the owner's 12-month AI usage as a day grid below the hero, before/without interaction |
| Preconditions | Home page loads; `NEXT_PUBLIC_API_URL` baked at build; API reachable or not (both render a stable layout) |
| Main flow | Open page → hero + section shell paint (heading, intro, fixed-height skeleton) → exactly one `GET {NEXT_PUBLIC_API_URL}/activity` resolves → payload parses → skeleton replaced in place by one cell per served day, shaded 0–4 → scroll container parked at the most recent week |
| Alternative flows | A1 fetch still pending → shell and skeleton stay painted (AC-2). A2 fetch fails/times out/non-2xx/invalid shape → section stays in placeholder silently (interim state per UX states table; US-11). A3 payload has zero rows → all level-0 cells, no message (US-11). A4 narrow/touch viewport → grid block 184 px, inner scroll only, starts far right (NFR-8) |
| Postconditions | One network request issued; grid shows exactly the served days; no layout shift below the section |
| Linked ACs | AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7; UI-1..UI-8 |

## Fetch flow (sequence)

```mermaid
sequenceDiagram
    actor V as Visitor browser
    participant P as page.tsx (server) + Layout
    participant S as ActivitySection (client)
    participant H as useActivity hook
    participant A as API GET /activity (via tunnel, US-4)
    V->>P: load home page (static export)
    P-->>V: hero + section shell + skeleton (fixed height) painted
    S->>H: mount → useEffect
    H->>A: fetch `${NEXT_PUBLIC_API_URL}/activity` (once, no query)
    Note over H: no timer, no retry, no polling
    A-->>H: 200 {metadata, rows}
    H->>H: parseActivityPayload(allow-list) → ok | null
    alt ok
        H->>S: state ready(payload)
        S->>S: buildDayCells(range, rows) + computeQuartiles + levelFor
        S-->>V: skeleton → cells in place; scrollLeft = max (instant)
    else reject / !ok / bad shape
        H->>H: swallow silently (no console output)
        S-->>V: skeleton remains (US-11 replaces)
    end
```

## Design

All new code lives in `frontend/src/components/activity/`. One container component owns state; everything below it is presentational; all computation is in pure modules.

### Modules and interfaces

| Module | Responsibility | Key exports |
|---|---|---|
| `activityTokens.ts` | Single read-point for `docs/ux/tokens.json` (relative import; typed). No component touches the JSON directly. | `heatColor(level: HeatLevel): string` (`#rrggbb` verbatim from tokens); `tokenPx(name: 'heatCellFine'\|'heatGapFine'\|'heatCellCoarse'\|'heatGapCoarse'\|…): number`; `tokenValue(path: string): string \| number` |
| `activityCopy.ts` | Approved static copy only (OQ-6 set + OQ-U6-4 label). Components import, never inline strings. | `ACTIVITY_HEADING`, `ACTIVITY_INTRO`, `LOADING_TEXT` (`'Loading activity…'`), `GRID_LABEL` (`'AI usage activity calendar grid, scroll horizontally'`) |
| `activityTypes.ts` | Frozen US-4 shape as types + allow-list parser. Rejects unknown/invalid payloads → `null` (section keeps placeholder). | `interface ActivityGroupRow { day_local: string; tool: string; model: string; task_type: string; input_tokens: number; output_tokens: number; prompt_count: number }`; `interface ActivityMetadata { timeZone: string; asOfDate: string \| null; lastUpdated: string \| null; from: string \| null; to: string \| null; taskTypes: string[]; models: string[]; tools: string[] }`; `interface ActivityPayload { metadata: ActivityMetadata; rows: ActivityGroupRow[] }`; `parseActivityPayload(unknown): ActivityPayload \| null` |
| `dayGrid.ts` | Pure date/grid maths. No clock inside except `todayInTimeZone` (Intl, `Asia/Singapore`) used only when metadata range is null. Never re-derives a data day from a timestamp (BR-4). | `type Ymd = string`; `addMonths(v: Ymd, months: number): Ymd` (mirror of backend, clamped); `isValidYmd(v: unknown): v is Ymd`; `enumerateDays(from: Ymd, to: Ymd): Ymd[]` (throws on invalid input or length > `MAX_RANGE_DAYS = 400`); `weekdayOfYmd(v: Ymd): 0\|1\|...\|6` (UTC-based); `monthOfYmd(v: Ymd): 0..11`; `dayIndex(rows): Map<Ymd, ActivityGroupRow[]>`; `buildDayCells(range: ActivityRange, rows: ActivityGroupRow[]): DayCell[]` — `DayCell = { day: Ymd; tokens: number; prompts: number; isEmpty: boolean }` ascending by day, absent days filled `isEmpty: true` (FR-3); rows whose `day_local` fails `isValidYmd` are dropped; `todayInTimeZone(instant: Date): Ymd` |
| `intensity.ts` | The shading contract. Pure. | `type HeatLevel = 0\|1\|2\|3\|4`; `interface Quartiles { q1: number; q2: number; q3: number }`; `computeQuartiles(activeTotals: number[]): Quartiles \| null` (null when fewer than 1 positive value); `levelFor(cell: Pick<DayCell,'tokens'\|'isEmpty'>, q: Quartiles \| null): HeatLevel` |
| `useActivity.ts` | The only network touchpoint. | `type ActivityState = { status: 'loading' } \| { status: 'ready'; payload: ActivityPayload }`; `useActivity(): ActivityState` |
| `ActivitySection.tsx` | Container: `'use client'`; hook + section/card/copy + fixed grid block; mounts skeleton or grid; inserts `activity.css`. | `export default function ActivitySection(): JSX.Element` |
| `ActivityGrid.tsx` | Presentational: weekday label column, scroll container (`tabIndex 0`, `role="group"`, `aria-label={GRID_LABEL}`), canvas (month row + cell grid), one span per cell with `data-day` and inline `backgroundColor` from `heatColor(level)`; effect parks `scrollLeft = scrollWidth − clientWidth` once when ready. | `interface ActivityGridProps { cells: DayCell[]; quartiles: Quartiles \| null }` |
| `ActivitySkeleton.tsx` | Presentational loading grid (same block class, skeleton cell rows + uniform month bars every 4 columns — UX OQ-U6-3) and the visually-hidden `role="status"` `LOADING_TEXT` wrapper. | `export function ActivitySkeleton(): JSX.Element` |
| `activity.css` | Geometry stylesheet (see Patterns). Classes only, no hex; px values guarded by the parity test. | — |
| `__fixtures__/activityFixture.ts` | Deterministic 12-month payload for jest **and** Playwright (seeded LCG, no `Math.random`). Fixture days anchored at `FIXTURE_TO_DAY = '2026-11-27'`, `FIXTURE_FROM_DAY = '2025-11-27'` (366 days incl. ≥ 100 no-row days ≥ 300-day floor). Fixture names from the approved backend vocabulary only; `markerFixture()` adds `MK-activity-content-7c41d9e3`-style bait in every free-text field, an unknown key and one row with malformed `day_local`. | `fixturePayload(): ActivityPayload`; `fixtureDayTotals(): Map<Ymd, number>`; `FIXTURE_BUCKET_DAYS: { level1: Ymd; level2: Ymd; level3: Ymd; level4: Ymd }` (known totals for the AC-4 unit test); `markerFixture(): ActivityPayload` |

`page.tsx` insertion point (the whole change to the existing file):

```tsx
import ActivitySection from '@/components/activity/ActivitySection';
// … inside <Layout>, directly after the hero </section>:
<ActivitySection />
```

### Component tree and US-7/US-8 seams

```mermaid
flowchart TD
    page["page.tsx (server)"] --> layout["Layout.tsx (existing)"]
    layout --> hero["hero section (existing, unchanged)"]
    layout --> sec["ActivitySection (client, new)"]
    sec --> card["card region (surface/border/radius.lg)"]
    card --> h2["h2 #activity-heading"]
    card --> intro["p intro (approved copy)"]
    card --> block["div.activity-grid-block (fixed height)"]
    block -->|"status loading"| skel["ActivitySkeleton (month bars + raised cells + role=status text)"]
    block -->|"status ready"| grid["ActivityGrid"]
    grid --> wk["weekday label column (aria-hidden)"]
    grid --> scroll["scroll container tabindex=0 role=group"]
    scroll --> canvas["canvas: month row + 7-row cell grid"]
    hook["useActivity()"] -.->|"payload (state)"| sec
    us7["US-7 preview overlay → attaches inside scroll/canvas"] -. planned .-> scroll
    us8["US-8 totals row → between intro and block, reads same payload"] -. planned .-> sec
```

Seams fixed now so US-7/US-8 do not rework this story: (1) `useActivity()` exposes the **whole validated payload** (rows included) — US-8 totals/streaks consume the same object, no second fetch; (2) `dayIndex(rows)` already groups rows per day — US-7's day panel reads it; (3) the scroll container is the single positioned ancestor inside the card — US-7's tooltip/panel mount there; (4) cells carry stable `data-day` + `data-level` hooks for US-7 hover/pin delegation and US-12's roving grid; (5) the card region is a plain styled `<div>` inside `ActivitySection` — US-8 tiles slot in as siblings of the grid block.

### Intensity mapping (the tech-lead-fixed contract)

Shading measure: day total tokens = Σ(`input_tokens` + `output_tokens`) over the day's rows. Five buckets (levels 0–4) against the `color.heat.level0…level4` ramp in `tokens.json`. ADR-5 and design-system §6 already **mandate** the scale family — quartiles of non-zero days in view ("empty plus four levels based on quartiles of the non-zero days in view, as in GitHub"); it is therefore neither a linear nor a log absolute-token scale. The exact contract fixed here:

1. `V` = sorted ascending list of day totals of **active days with `tokens > 0`** in the served range (days from the payload only; filled days excluded).
2. `n = |V|`; boundaries: `q1 = V[floor((n−1)·0.25)]`, `q2 = V[floor((n−1)·0.5)]`, `q3 = V[floor((n−1)·0.75)]` (nearest-rank-low; integer floor, no interpolation).
3. `levelFor`: `isEmpty → 0`; `!isEmpty && tokens ≤ 0 → 1` (a day with rows but zero tokens is still activity — GitHub shades by presence of commits); `tokens ≤ q1 → 1`; `tokens ≤ q2 → 2`; `tokens ≤ q3 → 3`; `tokens > q3 → 4`.
4. Ties: comparison-based ⇒ equal totals always receive the identical level and therefore the identical hex (AC-4/UI-3). Duplicate values never straddle a boundary.
5. Fewer than 4 active days: with `n ≥ 1` the minimum active total `≤ q1` ⇒ every active day is ≥ level 1 — design-system §6's special case holds **by construction**; unit-tested for `n = 1, 2, 3, 4`.
6. Colour lookup: `heatColor(level)` reads `tokens.json` at runtime; components receive only the returned string. No hex literal in any component (AC-4 lint scan).
7. Interpretation note (not a deviation): AC-4's phrase "the token-count intensity scale in `docs/ux/tokens.json`" is implemented as *palette values* from `tokens.json` + *scale semantics* from design-system §6/ADR-5 (which the tokens ramp was defined for). `tokens.json` holds no threshold fields and this story must not add any (it is UX-owned). Recorded under Assumptions in the spec.

### Grid geometry

All values derive from `tokens.json` (`size.heatCellFine 12 / heatGapFine 3 / heatCellCoarse 20 / heatGapCoarse 4`, `spacing.1 4`, `spacing.4 16`, `spacing.8 32`):

| Quantity | Fine (`pointer: fine`) | Coarse (`pointer: coarse`) |
|---|---|---|
| cell / gap / pitch | 12 / 3 / 15 px | 20 / 4 / 24 px |
| 7-row grid height | 7×12 + 6×3 = 102 | 7×20 + 6×4 = 164 |
| month band + gap | 16 + 4 | 16 + 4 |
| **grid-block height (fixed, both states)** | **122** | **184** |
| weekday label column | 32 + 4 (does not scroll) | 32 + 4 |
| canvas width (53 week cols) | 53×15 − 3 = 792 px | 53×24 − 3 = 1269 px |

Layout mechanics: cell grid = CSS grid, `grid-template-rows: repeat(7, var(--heat-cell))`, `grid-auto-flow: column`, `grid-auto-columns: var(--heat-cell)`, `gap: var(--heat-gap)`; the **first cell** gets inline `gridRowStart = weekdayOfYmd(from) + 1` so the leading partial week starts at its true weekday row (no phantom cells before `from` — cell count stays exactly the served-day count for AC-3). Month row = sibling grid with identical column template; each month label gets `gridColumnStart` = its first week column index + 1 (label text from a static `JAN…DEC` lookup keyed by `monthOfYmd`, never `toLocaleString` on a Date). **Every month-start label is rendered — none is ever dropped** (owner decision 2026-12-24, GitHub-parity per flows A-2): a label is placed at its start week column and, when it would sit fewer than `MONTH_LABEL_MIN_COLUMN_GAP` week columns after the last rendered label (a named constant derived from a three-character `font.size.xs` caption against the pitch — ≥ 2; spec task 18), it is advanced forward one column at a time until the gap holds, bounded by the canvas's last week column — never wrapped, duplicated or omitted; a shifted label sits a column or two after its true month start (owner-accepted). The band carries `overflow: hidden` (as in the approved wireframe's months band) so nothing paints beyond the canvas. The weekday column's top offset is `calc(var(--heat-band) + var(--heat-band-gap))`: the month band (`--heat-band` = 16 px, `spacing.4`) plus band gap (`--heat-band-gap` = 4 px, `spacing.1`) as custom properties declared next to `--heat-cell`/`--heat-gap`, and each weekday label flex-centers inside `height: var(--heat-cell)` with `line-height: var(--heat-cell)` — the label center is tied to the row center by layout, never by a whitelisted literal (spec task 17). Canvas is `width: max-content`; the scroll container is `overflow-x: auto` and is `flex: 1` next to the fixed 32 px label column. Reserved width: the grid block is `width: 100%` of the card inner box in every state (block-level), and the canvas keeps `max-content` width before data via the skeleton's full-width cell rows — so nothing reflows when data arrives; Playwright asserts pixel heights, RTL asserts class presence (jsdom has no layout). "Future days in the last week are not drawn" holds trivially: only `[from, to]` days exist as cells and `to = asOfDate ≤ today` per US-4.

`prefers-reduced-motion`: skeleton pulse (`animation: heat-pulse 200ms ease-out infinite` opacity) is disabled under `reduce` via media query; the final "park far right" is a direct `scrollLeft` assignment (never `scrollTo({behavior:'smooth'})`), so it is instant in every mode and unaffected by the site's `html { scroll-behavior: smooth }`.

### Fetch hook contract (`useActivity`)

- URL: `` `${process.env.NEXT_PUBLIC_API_URL}/activity` `` — plain string, **no query params ever** (AC-5/UI-4); env read inside the effect (test-settable, mirrors `ChatOverlay`).
- Trigger: once per mount in `useEffect(…, [])`. Mount is once per page load (static export, no StrictMode in the tree — verified `layout.tsx`, `next.config.js`).
- No `AbortController` timeout, no `setTimeout`/`setInterval`, no retry, no re-fetch on focus/visibility: AC-5's "no timers" is asserted by advancing fake timers. The 5 s timeout belongs to US-11's failure path (design-system §7) and is deliberately absent now.
- Result mapping: `fetch` resolves → `response.ok` → `await response.json()` (guarded) → `parseActivityPayload` (key allow-list per US-4 `ACTIVITY_TOP_LEVEL_KEYS`/`ACTIVITY_METADATA_KEYS`/`ACTIVITY_ROW_KEYS` values mirrored as constants) with a valid `from`/`to` (or both null → client default range via `todayInTimeZone`) → `{ status: 'ready', payload }`. Everything else (reject, `!ok` incl. 429/500, bad JSON, failed parse, `enumerateDays` range cap breach) → **silent**: state stays `{ status: 'loading' }`, nothing logged (NFR-4 posture; US-11 replaces this interim state).
- Unmount safety: a `cancelledRef` (or effect cleanup flag) — a response landing after unmount never calls `setState`.
- Single source of truth for US-8: hook returns the payload; any future consumer must come through `ActivitySection` props (or share the hook state via a context introduced in US-8) — never a second `fetch`.

### Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Custom Hook | Encapsulate the one-fetch lifecycle + unmount safety so the section component stays presentational-orchestrating | `useActivity.ts` | fetch in `ActivitySection` inline (harder to test in isolation, tempts a second call) | small extra module; hook contract becomes the US-8 seam |
| Pure-function modules | Deterministic unit tests for FR-3 filling, BR-4-safe date maths, quartiles (ADR-5 "aggregation logic needs thorough unit tests") | `dayGrid.ts`, `intensity.ts` | class-based aggregator (ceremony for team-of-one, no state to hold) | every branch testable without DOM |
| Null-Object result (`parse → null`) | Untrusted-shaped public payload must degrade to "keep placeholder", never throw (NFR-4, AC-6) | `parseActivityPayload` | throwing + catch (invites console noise, harder to prove silent) | validation must mirror the US-4 allow-list constants |
| Container / Presentational split | US-7/US-8 add regions (tiles, overlay) by wiring data, not by editing geometry | `ActivitySection` ↔ `ActivityGrid`/`ActivitySkeleton` | one monolithic section component (documented UX region table already suggests the seams) | prop types are the extension API — keep them payload-shaped, not fetch-shaped |
| Token facade | "colours only from the tokens module" (AC-4) — one import edge to `docs/ux/tokens.json` | `activityTokens.ts` | per-component `import tokens from '...'` (scan can't distinguish read-point from stray hex) | facade is the single allowed direct JSON import (scan allow-lists only it + fixtures/tests) |
| Token-gated stylesheet + parity test | Pointer-dependent geometry via CSS media queries (hydration-safe, zero layout shift) while keeping tokens as the numeric source of truth | `activity.css` + `__tests__/tokenPurity.test.ts` | JS `matchMedia` variant (122→184 post-mount reflow on touch — breaches AC-1); Tailwind arbitrary values (doubles the source of truth, no media-pointer variant) | px values are hand-written in CSS but a jest test parses both sides and fails on drift from any token-derived number |
| Seeded fixture (LCG) | ≥300-day deterministic payload incl. empty days and marker bait, no `Math.random` (mirrors `backend/tests/fixtures/activitySeed.ts`) | `__fixtures__/activityFixture.ts` | `faker` dependency (NFR-1 pressure for no reason) | fixtures must stay the only source of payload data in tests |

No GoF-classic pattern is forced where none is needed (e.g. no strategy for the measure — US-9 introduces that when prompts actually exist).

### Use-case activity (loading → ready process, feature logic)

```mermaid
flowchart TD
    s0(["mount"]) --> paint["paint shell: card + h2 + intro + fixed block (122/184)"]
    paint --> f1["GET {NEXT_PUBLIC_API_URL}/activity (once)"]
    f1 --> r1{"response.ok?"}
    r1 -- "no (429/500/network/bad JSON)" --> keep["stay loading placeholder, silent (US-11)"]
    r1 -- yes --> p1{"parseActivityPayload valid?"}
    p1 -- "null (foreign keys / bad metadata)" --> keep
    p1 -- yes --> rng{"metadata.from/to non-null?"}
    rng -- yes --> e1["enumerateDays(from,to)"]
    rng -- "null (US-4 AC-3 empty dataset)" --> e2["range = [addMonths(todaySGT,-12), todaySGT]"]
    e1 --> fill["buildDayCells: dayIndex + fill absent days level0"]
    e2 --> fill
    fill --> q["computeQuartiles(active totals>0)"]
    q --> draw["render cells level0-4 (heatColor) + month/weekday labels"]
    draw --> park["scrollLeft = max, instant"]
    park --> fin(["ready"])
    keep --> fin2(["still placeholder (accepted interim)"])
```

## Data model

**No schema change, no migration, no new data store.** The client consumes the merged US-4 read-only contract verbatim (`usage_event`-derived grouped rows; the API owns `activity.db`):

```mermaid
erDiagram
    IMPORT_RUN {
        string finished_at "metadata.lastUpdated (newest success)"
    }
    USAGE_EVENT {
        string day_local PK_composite "authoritative YYYY-MM-DD (BR-4)"
        string tool PK_composite
        string model PK_composite
        string task_type PK_composite
        int input_tokens "summed per group"
        int output_tokens "summed per group"
        int prompt_count "summed per group"
    }
    IMPORT_RUN ||--o{ USAGE_EVENT : "populated by importer (not this story)"
```

Client-side derived structures (in-memory only, not persisted in US-6 — `localStorage` cache is US-11): `Map<Ymd, ActivityGroupRow[]>` (from `dayIndex`), `DayCell[]` (grid model, ≤ 400 entries hard cap), `Quartiles | null`, `ActivityState`.

## Error handling and edge cases

| Case | Behaviour | Test |
|---|---|---|
| Network reject / offline API | stay loading, silent | RTL deferred/fail test |
| 429, 500, non-JSON body | same (parse never runs) | RTL test |
| Unknown top-level/metadata/row keys | rejected → placeholder (allow-list) | `activityTypes` unit test |
| Row with malformed `day_local` (incl. marker text) | row dropped, never a cell; other rows render | unit + AC-6 RTL |
| Rows for days outside `[from,to]` | not rendered (grid enumerates the metadata range only) | unit |
| `metadata.from/to` null (empty DB) | all-level-0 grid over client default range | RTL all-empty test |
| Range longer than 400 days (hostile/mis-set API) | treated as invalid payload → placeholder | unit |
| Day totals all zero (rows with prompts only) | every active day level 1, empties level 0 | intensity unit |
| `tokens.json` missing/renamed key | build/type error at `activityTokens.ts` (typed re-export) | compile time |
| Reduced motion | no pulse; instant park | Playwright UI-7 |

Security/privacy: the section renders **no** payload-derived text (cells are `<span>`s with data attributes; labels come from fixed tables/copy), so BR-1/NFR-5 hold even if the API were compromised; nothing is sent by the client beyond the parameterless GET; no secrets, no personal data in fixtures (generated vocabulary mirrors `docs/specs/us-4-activity-api.md` fixture plan); `CORS` is the API's concern (US-4/US-5), not this component's.

## Test strategy

| Level | What | ACs |
|---|---|---|
| jest unit (`src/components/activity/__tests__/`) | `intensity.test.ts` — boundary maths, ties, n<4, zero-token, bucket→hex equality via tokens module (AC-4); `dayGrid.test.ts` — fill/order/drop-invalid/addMonths clamp/timezone day (AC-3 support, BR-4); `activityTypes.test.ts` — allow-list parse; `tokenPurity.test.ts` — no `#hex` literal under `src/components/activity/**` (except `activityTokens.ts`, `__fixtures__`, `__tests__`) + every px in `activity.css` ∈ token-derived allowed set (AC-4 lint check) | AC-3, AC-4 |
| jest + RTL | `ActivitySection.test.tsx` — section after hero before footer (AC-1 DOM part); deferred-fetch paint (AC-2); fixture cell count/order/attrs incl. level-0 fills (AC-3); same-bucket same background (AC-4); single `fetch` call to exact URL with fake timers advanced 10 min (AC-5 component part); marker fixture → `container.innerHTML` scan + textContent equals heading+intro only (AC-6) | AC-1..6 |
| Playwright (`tests/e2e/activity.spec.ts`, served static export) | footer y-position equal before/after fill, block height 122 before data (AC-1); fixture route-mock renders cells (AC-3); request counter to `/activity` = 1, no query, still 1 after 5 s (AC-5); 360 px touch: no page h-scroll, `scrollLeft` at max, height 184 (UI-6); reduced-motion emulation: computed `animation-name: none` on skeleton, park instant (UI-7) | AC-1, AC-3, AC-5, UI-6, UI-7 |
| Mocking | RTL/jest: hand-rolled `global.fetch = jest.fn()` (no `fetch-mock` package — jsdom has no fetch anyway; keeps NFR-1 weight at zero); fixture module is the only payload source. Playwright: `page.route` intercepting the baked e2e API origin's `/activity` URL with fixture JSON; chat e2e verified against the real API on that origin | — |
| Manual | AC-7 / UI-8: owner runs the story branch with a seeded scratch `activity.db`; observation report only, never values (see spec task) | AC-7 |

Jest run note (owner-approved Option A, 2026-11-30): the green criterion for the suites above is "all suites pass except the two pre-existing `ChatOverlay.test.tsx` failures, which are red on main and stay untouched" (see Reuse table and spec Assumptions).

How each acceptance criterion is verified is mapped one-to-one in the spec's task list; AC-7 stays Manual (user).

## NFR-1 size measurement (method + baseline)

- **Method** (picked per story note): post-build script `frontend/scripts/sizeReport.js` (follows the `verifyLazy.js` pattern). It reads the static export `out/index.html`, takes every `<script src=…\.js>` (that *is* the home route's client JS), excludes `polyfills-*.js` (matching Next's own First Load JS definition, which omits the polyfill bundle), gzips each file (`zlib`, level 9) and sums bytes. It compares the sum against the committed `frontend/scripts/size-baseline.json` and exits 1 when the delta exceeds **+30,000 B** (decimal kB — the conservative reading of "30 KB", and the unit `next build` prints: the baseline sum reproduces its reported figure to the printed precision). npm script: `"size-report"` — `next build` prefixed with `NEXT_PUBLIC_API_URL` set to the baked e2e API origin (exact committed text in `frontend/package.json`), then `node scripts/sizeReport.js`. No stdout scraping (fragile); no new size-limit dependency.
- **Cross-check** (printed, not gating): the `/` row "First Load JS" from the same `next build` run must agree within ±1 kB — guards against the script missing a chunk category.
- **Pre-story baseline (recorded now, per story Notes):**

| Item | Value |
|---|---|
| Commit | `8b920b1` (= origin/main at design time, pre-story) |
| Build command | `npx next build` prefixed with `NEXT_PUBLIC_API_URL` set to the baked e2e API origin (concrete value as committed in `frontend/package.json`; next 14.2.0, webpack, `output: 'export'`) |
| Environment | the check environment, node `v22.23.4` |
| Home-route client JS (script tags − polyfills) | **98,636 bytes gzipped** (8 script tags, 7 counted) |
| `next build` report for `/` | Size 538 B, First Load JS **98.6 kB**; shared 87 kB |
| `size-baseline.json` content | `{ "root": "/", "bytesGzip": 98636, "commit": "8b920b1", "measuredAt": "2026-11-30", "buildEnv": { "NEXT_PUBLIC_API_URL": "<the baked e2e API origin — exact committed text in frontend/scripts/size-baseline.json>" } }` |
| Gate | story sum ≤ 128,636 B |
| Gate caveat | +30 KB is a planning stand-in; owner confirms the NFR-1 wording at sprint exit (story AC-5) — the confirmation, not the number, is the gate |

The section's own additions (small components + two pure modules + inlined tokens JSON ≈ low single-digit kB gzipped) sit far under the budget; the gate exists to catch an accidental dependency (e.g. a charting or date library) sneaking in.

## Deviations from architecture

None. (Same single component as planned; ADR-1/ADR-5 followed; no new dependency, data store, component or deployment change. The `test:e2e` script env prefix is test plumbing inside the frontend package, not an architecture element.)

## Open questions

| ID | Question | Impact | Assumed default (proceeding) |
|---|---|---|---|
| OQ-D1 | The architecture Components table carries no `CMP-<n>` IDs; role rules ask designs to cite one. | Cosmetic traceability only | Cite the "Activity section" row by name |
| OQ-D2 | AC-4 wording "intensity scale in `docs/ux/tokens.json`" vs. tokens.json holding only the palette (no thresholds; quartiles mandated by ADR-5/design-system §6). | If the owner reads AC-4 literally (thresholds inside tokens.json), that file is UX-owned and this story may not edit it | Palette from tokens.json + scale from design-system §6/ADR-5, as specified above; unit test maps bucket→token value (AC-4's own verification sentence) |
| OQ-D3 | `test:e2e` change bakes the e2e API origin into the build via `NEXT_PUBLIC_API_URL`; `chat.spec.ts`'s tool card needs a live API on that origin (pre-existing property — its data comes only from the network). | CI job may need the API started for the e2e step | Verify `npm run test:e2e` green with the backend API on that origin; flag CI otherwise |
| OQ-D4 | `frontend/AGENTS.md` (auto-written by `next dev`) warns this is "not the Next.js you know" and points at `node_modules/next/dist/docs/`; the installed `next@14.2.0` here ships no such directory (verified after `npm ci`). | Build-time note | After `npm ci`, if `node_modules/next/dist/docs/` exists, read the relevant guide there before coding; otherwise treat standard App Router 14.2 rules as authoritative |
| OQ-D5 | UX OQ-U6-4 container label is owner-approved "as proposed" per the screen spec's round-2 note; if the owner later rejects the wording, `activityCopy.ts` and the AC-6 textContent assertion change together. | Copy-only | Ship the proposed label |

## Change log

| Change | Reason |
|---|---|
| Initial version (draft) | US-6 design from approved story/sprint/UX/ADR set; baseline 98,636 B measured at 8b920b1 in the check environment |
| 2026-11-30 spec amendment (this file: Impact analysis + Reuse + Test strategy notes) | Owner-approved remedy Option A for the pre-existing jest red on main: single ts-jest transform override (`jsx: 'react-jsx'`) permitted in `jest.config.js`; the two `ChatOverlay.test.tsx` failures documented as pre-existing red (file off-limits; cleanup story recommended to the product owner). No AC/UI/copy changes |
| 2026-12-18 amendment (OQ-D3 resolution only) | The PR's CI build-test job failed on the chat e2e spec; traced to the workflow's live-backend origin differing from the origin baked into the e2e build (`NEXT_PUBLIC_*` bakes at build). Resolved by workflow-origin alignment to the baked origin — spec task 13b; both e2e files untouched, activity-endpoint e2e stays route-intercepted and deterministic. No AC/UI/copy changes |
| 2026-12-24 amendment (Grid geometry paragraph only) | Owner visual pass found colliding month labels on a mid-month range start and both label sets sitting off the cell rows. Geometry now prescribes the width-aware month-label spacing (named gap constant + band clipping per the wireframe) and the derived weekday-column offset (`--heat-band`/`--heat-band-gap` custom properties, flex-centered labels); fix prescription and mandatory label-position tests are spec task 17. No AC/UI/copy changes |
| 2026-12-24 amendment 2 (Grid geometry paragraph — month labels) | Owner manual-check decision: dropping a colliding month label is not acceptable — the geometry now prescribes the bounded shift rule (every month start renders; colliding labels advance to the gap constant, clamped at the canvas's last week column; a shifted caption may sit a column or two late — GitHub-parity, owner-accepted). Prescription and strengthened exact-list tests are spec task 18. Caption style unchanged (`JAN…DEC`). No AC/UI/copy changes |
| 2026-12-24 amendment 3 (hygiene scrub — no design change) | Owner-approved pre-merge scrub of this document and its spec: workflow-process vocabulary, absolute paths and environment decorations in added text replaced with neutral repo-relative phrasing; API-origin references now point at the committed build scripts as the single source of truth instead of restating the value; the size-report environment line reads as the check environment. No technical-meaning, AC/UI or copy changes |
