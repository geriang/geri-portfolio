# US-9 design: Measure switch and model / task splits

Status: approved (owner, 2026-12-26)

## Story and traceability

- Story: `docs/product/stories/US-9-measure-switch-and-splits.md` (Status: approved, Type: frontend). Branch: `agent/us-9-measure-switch-and-splits`.
- UX: `docs/ux/screens/US-9-measure-switch-and-splits.md` (Status: approved (owner, 2026-12-26); all six UX OQs accepted by the owner), wireframe `docs/ux/wireframes/US-9-measure-switch-and-splits.html`, `docs/ux/design-system.md` §5 (Segmented toggle, Meter row), §3, §4, §7, §8.6–8.8, §9 (Split headings), `docs/ux/tokens.json` (`meter.track`/`meter.fill`, `size.controlHeight(Coarse)`, `size.minTarget`, `motion.fast`, `radius.sm`), `docs/ux/flows.md` F-4 (switch-measure leg) and OQ-7 (default Tokens — settled by the UX screen).
- FR: FR-4, FR-8, FR-9. BR: BR-1, BR-4, BR-5, BR-6. NFR: NFR-1 (+30 KB gzip), NFR-9, NFR-11. ADR: ADR-4 (labels are classifier output — render, never re-map), ADR-5 (one pre-grouped payload; measure switch is client-side, zero requests).
- **Component: "Activity section"** — the single row of the architecture Components table (`docs/architecture/architecture.md`); every class/module below lives inside that one component. The table carries no `CMP-<n>` IDs; the row is cited by name (US-7 design precedent, OQ-D1). No new component, dependency between components, data store or deployment change. The one CI addition (spec task 11) is a run step + artifact upload inside the existing `build-test` job (the one holding "Build and export frontend") — the architecture's "no new job needed" holds.
- **Based on: `origin/main` `ecbfb7d`** (US-12 UX merged; `git fetch` run at design time; local `main` is checked out in another worktree, so the design branch `agent/design-us9` was created from the fetched `origin/main`).
- Builds on merged US-6 (`docs/design/US-6-activity-heatmap-section.md`), US-7 (`docs/design/US-7-day-details.md`) and the US-8 shipped tree (`summaryStats.ts`, reserved-block conventions). Story "Design needed": yes — measure-switch control, intensity bucketing module, two split components, new aggregation interface.

## Analysis

### Domain concepts

- **Measure** — the visitor's choice (`FR-4`) of what shading and split figures express: `'tokens'` (input+output per day/value) or `'prompts'` (Σ `prompt_count`). A pure client concept: the payload is measure-free (ADR-5), the server never sees it, reload resets it to `tokens` (UX OQ-U9-5 — no new `localStorage` key).
- **Per-day measure value** — `DayCell` already carries both `tokens` (Σ input+output) and `prompts` (Σ `prompt_count`), computed once in `dayGrid.buildDayCells` (`dayGrid.ts:163–164`). US-9 is a *selection* over two precomputed series, not new arithmetic.
- **Intensity re-level** — quartile bucketing (`computeQuartiles` + `levelFor`, `intensity.ts`) is already input-agnostic: it takes `readonly number[]`. US-9 feeds it the selected series. **Measure-true zero rule (UX OQ-U9-4, owner-accepted):** an active day (has rows) whose selected measure value is 0 renders level **0 under `prompts`** (a day with 0 prompts is empty in prompts shading) but keeps the shipped US-6 floor of level **1 under `tokens`** (assistant-only rows). The asymmetry is per-measure policy inside `levelFor`, not caller logic.
- **Split** — the FR-8/FR-9 view of the *served range* (not the visible grid — story Notes) over one dimension (`model` or `task_type`): entries `{ name, value, sharePercent }`, names byte-verbatim from the payload (BR-5; US-23 `provider/id`; BR-6 classifier labels incl. `Uncategorised` — ADR-4). Ordered share desc, then name asc. Share: whole percents via **largest remainder** so visible + hidden rows sum to 100 (UX microcopy rule).
- **Top 5 + "Show all N"** — owner-settled UX decision: the rows viewport is a fixed 197 px window; collapsed shows the first 5 (all entries stay in the DOM; `overflow: hidden`), expanded makes the same window scrollable, focusable (`tabindex 0`, name `All models` / `All task types`) and flips the disclosure label. Outer geometry never changes (no-shift contract).
- **Measure announcement** — one dedicated visually-hidden `role="status"` region used *only* for `Showing tokens` / `Showing prompts` (§8.7's measure example); appears solely after user activation, so US-6's loading `textContent` byte-pin (never-empty during loading) stays intact.
- **Reserved blocks** — R-T toolbar (44 px fine / 48 px coarse) between `.activity-intro` and `.activity-totals-block`; R-S splits region after `.activity-details-block`; each sub-block a constant 255 px in **every state and value count**, empty while loading (UX OQ-U9-3, owner-accepted deviation from §5's "Skeleton rows").

### Responsibilities

US-9 alone: measure state + radiogroup control, per-measure quartile input and level selection, model/task aggregation over the served range, top-5 disclosure + focusable inner scroll, meter bars, figure/AT formatting, the measure status region, new copy constants, new `--a-*` vars, CSS blocks, fixtures and three test layers.

**Not here** (story Out of scope + UX "Anything else: Nothing"): legend and its range lines (US-12 — UX OQ-U9-1: the recompute ships invisibly), filters (US-10 — `computeSplits` is already row-set-parameterised like US-8's tiles), tool split (US-20), offline/empty copy and Retry (US-11), table alternative (US-12), period picker (US-19), totals/streaks re-skin (US-8 — tiles show both measures regardless and never change with the switch).

### Reuse of existing code

| Need | Reuse | File |
|---|---|---|
| Per-day both-series values | `DayCell { day, tokens, prompts, isEmpty }` (no new day arithmetic) | `dayGrid.ts:21` |
| Quartiles (input-agnostic) | `computeQuartiles(readonly number[]): Quartiles \| null` unchanged | `intensity.ts:23` |
| Level comparison chain | `levelFor` body (≤ q1/q2/q3, else 4; equal values share a level) | `intensity.ts:41` |
| Row day-gating | `isValidYmd` gate before any aggregation (US-8 `usedDays` precedent) | `dayGrid.ts:49` |
| Full + short figures | `formatCount` (AT spans) + `formatCountShort` (visible short, `12,410 → 12.4k`) | `dayDetails.ts:120`, `summaryStats.ts:148` |
| Dedupe/order pattern | first-occurrence payload-order lists (pattern only — splits order by share, not occurrence) | `dayDetails.ts:76–79` |
| Reserved-block + loading-`null` pattern | `.activity-totals-block` wiring and `model === null ? null : …` | `ActivitySection.tsx` |
| Button/keyboard pattern | `.activity-panel-close` sizing/focus-ring CSS as the control template | `activity.css:326` |
| Client-boundary posture | children ride `ActivitySection.tsx:1` `'use client'` — new components carry **no** directive | US-6/7/8 precedent |
| Icon as decoration | `@heroicons/react` (`^2.2.0`, shipped dep) `CheckIcon aria-hidden`, mirroring `XMarkIcon` in the panel close | `DayDetailsPanel.tsx:73` |
| Tokens facade | `tokenValue('meter.track' \| 'meter.fill' \| …)`, `SECTION_VARS` extension | `activityTokens.ts:89` |
| Test helpers | fetch-spy (`global.fetch = jest.fn()` + `toHaveBeenCalledTimes(1)`), `page.route` + `ySamples`/`sampleBlock` shift pattern, fixture module as single payload source | `__tests__/*`, `totals.spec.ts:96–122` |

**No new runtime dependency** — the only package change is the test-only `jest-axe` devDependency (owner decision 2026-12-26 for AC-6/UI-6; `axe-core` already sits in the lockfile via `eslint-plugin-jsx-a11y`).

### Impact analysis (files and modules)

| File | Change |
|---|---|
| `measure.ts` | **new** — `Measure`, `DEFAULT_MEASURE`, `measureValue` |
| `intensity.ts` | `levelFor` gains a third parameter + measure-true zero rule; `computeQuartiles` untouched |
| `splits.ts` | **new** — aggregation + largest-remainder apportionment (pure, clock/locale/`fetch`-free) |
| `MeasureToolbar.tsx` | **new** — R-T radiogroup (presentational) |
| `SplitsBlock.tsx` | **new** — R-S region: two `SplitPanel`s (presentational) |
| `ActivitySection.tsx` | `measure` + `announcement` state; extend the `model` memo; render toolbar + splits + status region |
| `ActivityGrid.tsx` | `ActivityGridProps` gains `measure`; per-cell `levelFor(cell, quartiles, measure)` |
| `activityCopy.ts` | new constants + disclosure label functions (all strings, incl. §9 byte-comparisons) |
| `activityTokens.ts` | `SECTION_VARS`-feeding additions: `primary`, `primaryHover`, `onPrimary`, `borderStrong`, `meter.track`, `meter.fill` |
| `activity.css` | `.activity-measure-*`, `.activity-splits-block`, `.activity-split-*`, `.activity-meter-*` rules (fixed heights from the UX geometry table) |
| `__fixtures__/activityFixture.ts` | `splitsFixture()` (9-model × 3-task marginals + metadata decoy + UTC-straddle `lastUpdated`) |
| `__tests__/intensity.test.ts` | per-measure level tables incl. the OQ-U9-4 asymmetry |
| `__tests__/measure.test.ts`, `__tests__/splits.test.ts` | **new** unit suites |
| `__tests__/MeasureSplits.test.tsx` | **new** RTL suite (UI-1..UI-4, UI-6 incl. jest-axe) |
| `__tests__/tokenPurity.test.ts` | register the new px derivations (44/48, 255, 197, 24, 22, bars 8, gaps) |
| `tests/e2e/measure-splits.spec.ts` | **new** Playwright suite (UI-5, UI-7, keyboard-only, reduced motion) |
| `frontend/package.json` / `-lock.json` | `jest-axe` devDependency |
| `.github/workflows/ci.yml` | one `size-report` run step + artifact-upload step in the existing `build-test` job (AC-5) |

### Coupling and cohesion notes

- Direction of dependencies stays one-way: components → pure modules (`measure`, `intensity`, `splits`, `dayGrid`, `summaryStats`) → types/tokens. `splits.ts` imports only `activityTypes`/`dayGrid`/`measure` — no React, no clock, no `Intl`, no `toLocaleString` (NFR-11 source-scan, US-8 `summaryStats` posture).
- The `model` memo in `ActivitySection` remains the **single derivation point** (US-6/7/8 convention): adding `[state, measure]` deps re-derives cells-levels/splits together, so grid, splits and announcement can never disagree.
- `levelFor`'s zero-rule asymmetry is the one place where "measure" carries semantics beyond selection — kept inside `intensity.ts` so the grid stays policy-free.
- Coupling risk: existing RTL suites assert exact `textContent`/structure of the ready card (US-6/7/8 pins). New blocks legitimately add text; tasks must keep every **pin** green (byte-equality of `ACTIVITY_HEADING+INTRO+LOADING_TEXT` while loading; month-label pins) and adjust only assertions that legitimately enumerate card content (e.g. body-wide marker scans get the richer fixture, not a relaxed regex).
- `MeasureToolbar`/`SplitsBlock` take plain props + one callback each; no context, no store (bundle weight, NFR-1).

### Constraints from ADRs/NFRs

- **ADR-5**: zero re-fetch on switch — the fetch spy must keep seeing exactly one parameterless `GET ${NEXT_PUBLIC_API_URL}/activity` per mount (RTL spy + e2e `page.on('request')`). No new `localStorage` key (OQ-U9-5; the response cache stays the only stored value — US-11 owns that key).
- **ADR-4 / BR-6 / FR-14**: task-type labels render the classifier's strings verbatim; `Uncategorised` is an ordinary row. No mapping table anywhere.
- **BR-5**: model names byte-verbatim (incl. US-23-normalised `provider/id`); names may contain `{`/`}` — rendered as React text nodes (auto-escaped), never `dangerouslySetInnerHTML`.
- **BR-1 / NFR-5**: names come only from the payload allow-list fields; fixture marker `MK-…` strings must appear nowhere in the rendered DOM in **both** measures (AC-6).
- **BR-4 / NFR-11**: all grouping keys off `day_local`; source scan (regex over `splits.ts`/`intensity.ts`/`measure.ts` sources in tests) bans `new Date(` / `Intl.` / `toLocaleString`.
- **NFR-1**: home-route gzip ≤ baseline `98,636 B + 30,000 B` (`scripts/sizeReport.js`, gate `BUDGET_DELTA_BYTES`); no new runtime dep; `jest-axe` is dev-only and jest-bundled → outside the production bundle. Never re-baseline.
- **NFR-9**: WCAG radiogroup (APG single-select) + disclosure semantics, contrast per §2 (all cited colours are token values), `jest-axe` clean in both measures — pinned at **0 violations**, stricter than UI-6's "no new violations" (the tightening is this design's; no `exclude`/`disabled` rules as the escape hatch).
- **§7 no-shift**: heights are per (width band, pointer mode) and constant across loading/ready/empty-payload/expanded — including the disclosure hidden⇄shown flip and 9-model payloads (inner scroll, never grows).

### Risks

- **Breaking US-6/7/8 byte-pins** by adding text into the card while loading or changing existing ready-state DOM → tasks gate on the existing suites staying green; loading renders `null` inside both new reserved divs.
- **Size creep** past +30 KB: only small pure modules + two presentational components; `CheckIcon` is tree-shaken from `@heroicons/react` (single icon — verify delta in the size report, do not import the barrel naively). Any breach stops the story; no re-baselining.
- **Largest-remainder off-by-one**: rounding must sum visible+hidden rows to exactly 100 incl. exact ties and total 0; table-driven unit tests pin the boundary cases.
- **Fixture transportation determinism**: honouring per-model *and* per-task-type marginals per measure simultaneously is a small transportation problem; a non-deterministic builder breaks byte-stable fixture pins (deterministic greedy fill over fixed orders only).
- **jest-axe in jsdom**: false positives on `position: fixed`/portal nodes (US-11 posture: axe runs with no preview mounted — RTL never hovers before the axe case); `toHaveNoViolations` matcher registered locally, not globally.
- **CI size-report runtime**: the script re-runs `next build`; `set -o pipefail` before `tee` so a budget breach actually fails the job.

## Use case

| Field | Content |
|---|---|
| Actor | Visitor (no login, BR-2) |
| Goal | Read the same period as tokens or prompts and see how it splits across models and task types |
| Preconditions | US-6 section rendered; `GET /activity` payload fetched and parsed successfully (ready state) |
| Main flow | 1. Payload arrives; toolbar shows `Measure: [Tokens ✓][Prompts]` (Tokens selected — flows OQ-7 via UX screen); splits show Models/Task types top-5 by token sums. 2. Visitor activates `Prompts` (click, tap, Space, or arrow key inside the group). 3. Cell shading re-levels from `prompt_count` quartiles; split figures/shares/bars switch to prompt sums; status region announces `Showing prompts`; **no request fires**. 4. Visitor activates `Show all 9 models`; the rows viewport scrolls inside its fixed 197 px window; disclosure reads `Show first 5 models`. 5. Visitor tabs to the viewport, arrow-scrolls the rows; activates the disclosure again → back to first 5, still no outer movement. |
| Alternative flows | A1: reload → measure resets to Tokens (OQ-U9-5), disclosure collapsed. A2: clicking the already-selected radio → no-op: nothing re-renders, nothing announces. A3: zero rows (`rows: []`) → toolbar renders selected; switch still announces; splits show headings only. A4: `prefers-reduced-motion` → bar width transition instant. A5: offline cached payload (US-11, later) → both regions render from the cached payload identically. |
| Postconditions | Selected measure held in component state only (memory); page geometry identical to before the switch; one request total per page load |
| Acceptance criteria | AC-1 … AC-7 (all; UI-1..UI-7 automate, AC-7 is Manual (user)) |

```mermaid
%% Use case view (Mermaid has no use case type — flowchart per templates)
flowchart LR
    visitor([Visitor])
    subgraph Section["Activity section (SCR-2)"]
        uc1(["UC-1 Switch measure (FR-4)"])
        uc2(["UC-2 Read model split (FR-8)"])
        uc3(["UC-3 Read task split (FR-9)"])
        uc4(["UC-4 Expand a split (UX: top 5 + Show all)"])
    end
    visitor --- uc1
    visitor --- uc2
    visitor --- uc3
    uc2 --- uc4
    uc3 --- uc4
```

## Design

### Modules and interfaces (new/changed signatures)

**`measure.ts` (new — pure)**

```ts
export type Measure = 'tokens' | 'prompts';
export const DEFAULT_MEASURE: Measure = 'tokens';              // flows OQ-7 via UX screen
/** Per-day or per-value accessor; structural param so DayCell (Σ) and SplitEntry-like
 *  partials both fit. Returns the series the measure selects. */
export function measureValue(
  cell: { readonly tokens: number; readonly prompts: number },
  measure: Measure,
): number;
```

**`intensity.ts` (changed)** — `computeQuartiles` and `Quartiles` **unchanged** (already input-agnostic).

```ts
import type { Measure } from './measure';
/** prompts is optional so the ~20 existing two-arg intensity.test.ts literals
 *  ({ tokens, isEmpty } — no prompts field) stay type-clean under ts-jest/tsc:
 *  a missing prompts reads as 0 (never a real payload case — buildDayCells always
 *  fills both). Every existing call site (cell, quartiles) keeps its exact behaviour. */
export function levelFor(
  cell: Pick<DayCell, 'tokens' | 'isEmpty'> & Partial<Pick<DayCell, 'prompts'>>,
  quartiles: Quartiles | null,
  measure?: Measure,            // = DEFAULT_MEASURE
): HeatLevel;
```

Rule order inside `levelFor`: `isEmpty → 0`; `value = measureValue(cell, measure)` (with `cell.prompts ?? 0` when the optional field is absent); `value <= 0 → measure === 'tokens' ? 1 : 0` (**US-6 floor vs OQ-U9-4 measure-true**, the asymmetry documented at the function); `quartiles === null → 1`; then the shipped `≤ q1 → 1 … else 4` chain. Active-day quartile *input selection* lives in the caller memo: `cells.filter(c => !c.isEmpty && measureValue(c, m) > 0).map(c => measureValue(c, m))` — the tokens path reproduces the shipped filter exactly (`c.tokens > 0`, US-6/7 pin).

**`splits.ts` (new — pure; no React/clock/Intl/fetch)**

```ts
export type SplitDimension = 'model' | 'task_type';
export const TOP_N = 5;                                          // UX "top 5 + Show all"
export interface SplitEntry {
  readonly name: string;            // payload string, byte-verbatim (BR-5)
  readonly value: number;           // Σ (input+output) or Σ prompt_count per name
  readonly sharePercent: number;    // whole %, largest-remainder
}
/** Group the served rows over one dimension for the whole payload (US-10 will pass a
 *  filtered row set — same parameterisation as US-8 tiles).
 *  rows: gated by isValidYmd(row.day_local); Σ per row[dimension] over the selected measure.
 *  metadataValues: payload metadata list; enumeration = names present in rows ∩ metadataValues.
 *  Order: value desc, then name asc (code-unit compare — deterministic, source-scan-safe). */
export function computeSplits(
  rows: readonly ActivityGroupRow[],
  metadataValues: readonly string[],
  dimension: SplitDimension,
  measure: Measure,
): SplitEntry[];
/** Whole percents summing to 100 (visible + hidden together); all-zero in → all-zero out;
 *  exact ties broken by earlier index (stable). Exported for unit testing. */
export function largestRemainderShares(values: readonly number[]): number[];
```

**`activityCopy.ts` (extended)** — all new strings here, byte-compared against §9/UX screen (US-6/7/8 convention; components import, never inline):

```ts
export const MEASURE_LABEL = 'Measure';                  // visible sm muted label, §8.6
export const MEASURE_TOKENS = 'Tokens';
export const MEASURE_PROMPTS = 'Prompts';
export const SHOWING_TOKENS = 'Showing tokens';           // composed per the approved screen (§8.7 names the prompts example)
export const SHOWING_PROMPTS = 'Showing prompts';         // §8.7 example string, verbatim
export const SPLIT_MODELS = 'Models';                     // §9 Split headings, verbatim
export const SPLIT_TASK_TYPES = 'Task types';
export const ALL_MODELS = 'All models';                   // expanded viewport accessible name
export const ALL_TASK_TYPES = 'All task types';
export const TOKEN_UNIT = 'tokens';                       // AT figure unit word
// PROMPT_UNIT_PLURAL ('prompts') is reused for the prompts AT word
export function showAllModels(count: number): string;     // `Show all 9 models`
export function showFirstModels(top: number): string;     // `Show first 5 models`
export function showAllTaskTypes(count: number): string;  // `Show all 6 task types`
export function showFirstTaskTypes(top: number): string;  // `Show first 5 task types`
```

**`MeasureToolbar.tsx` (new — presentational, no `'use client'`; rides `ActivitySection` boundary)** — R-T DOM per the UX screen sketch:

```ts
export interface MeasureToolbarProps {
  readonly measure: Measure;
  readonly onSelect: (measure: Measure) => void;   // fires only for the UNSELECTED option
}
export function MeasureToolbar(props: MeasureToolbarProps): React.JSX.Element;
```

Structure: `div.activity-measure-block > span.activity-measure-label#activity-measure-label + div[role=radiogroup][aria-labelledby=activity-measure-label].activity-measure-pill > button[role=radio][aria-checked][tabIndex = checked ? 0 : −1].activity-measure-radio ×2`; selected button carries `CheckIcon` from `@heroicons/react` with `aria-hidden` (§8.8 word+glyph; mirrors `XMarkIcon` at `DayDetailsPanel.tsx:73`). Keyboard: APG single-select — Arrow Left/Right/Up/Down move **and select** (2-option group ⇒ any arrow activates the other option, calls `onSelect`, and focuses it); Home/End omitted (no §6/UX requirement). Click/Space/Enter on the selected radio: no-op (`onSelect` guarded in `ActivitySection`).

**`SplitsBlock.tsx` (new — presentational)** — R-S region, Models first at all widths (reading order):

```ts
export interface SplitsBlockProps {
  readonly measure: Measure;
  readonly models: readonly SplitEntry[];
  readonly taskTypes: readonly SplitEntry[];
}
export function SplitsBlock(props: SplitsBlockProps): React.JSX.Element;

interface SplitPanelProps {            // module-private
  readonly heading: string;            // copy: SPLIT_MODELS | SPLIT_TASK_TYPES
  readonly scrollName: string;         // ALL_MODELS | ALL_TASK_TYPES
  readonly entries: readonly SplitEntry[];
  readonly measure: Measure;
  readonly viewportId: string;         // internal id for aria-controls
}
function SplitPanel(props: SplitPanelProps): React.JSX.Element;
```

`SplitPanel` DOM: `section.activity-split-block > h3.activity-split-heading + div.activity-split-viewport (+ id) > ul.activity-split-rows > li.activity-meter-row × all entries + button.activity-split-more (only when entries.length > TOP_N)`. Row internals per screen sketch: `span.activity-meter-name` (ellipsis, `title` attr = full name) + `span.activity-meter-figure` (visible `aria-hidden` short `formatCountShort(value) · share%` + `span.activity-sr-only` full `formatCount(value) TOKEN_UNIT|PROMPT_UNIT_PLURAL, share percent` — li accessible name ⇒ `example/Model-A: 12,410 tokens, 39 percent`) + `div.activity-meter-bar[aria-hidden] > i` fill width `share%`. **All entries always render inside the viewport**; collapsed = `overflow: hidden`, expanded = `overflow-y: auto` + `tabIndex = 0` + `aria-label = scrollName` (§8.4 ring via `:focus-visible`). Disclosure always in DOM after its viewport (visual order), `aria-expanded`, `aria-controls = viewportId` (target always present ⇒ axe-safe); hidden (not rendered) when `entries.length ≤ TOP_N` — outer 255 px unchanged either way. Per-panel `expanded` is local `useState` (two independent disclosures).

**`ActivitySection.tsx` (changed)** — container keeps sole ownership of state and derivation:

```ts
const [measure, setMeasure] = useState<Measure>(DEFAULT_MEASURE);
const [announcement, setAnnouncement] = useState<string | null>(null);
// model memo — deps [state, measure]:
interface SectionModel {
  cells: DayCell[]; quartiles: Quartiles | null;      // quartiles over measureValue series
  details: Map<Ymd, DayDetail>; totals: Totals; streaks: Streaks; range: ActivityRange;
  splitsModels: SplitEntry[];                          // computeSplits(rows, metadata.models, 'model', m)
  splitsTaskTypes: SplitEntry[];                       // computeSplits(rows, metadata.taskTypes, 'task_type', m)
}
function selectMeasure(next: Measure): void;           // no-op when next === measure; else
                                                       // setMeasure(next) +
                                                       // setAnnouncement(next === 'tokens' ? SHOWING_TOKENS : SHOWING_PROMPTS)
```

Render order inside `.activity-card`: `h2 → p.activity-intro → **MeasureToolbar** (loading ⇒ `<div className="activity-measure-block" />` empty) → `.activity-totals-block` → `.activity-grid-block` (`<ActivityGrid … measure={measure} />`) → `.activity-details-block` → **`<SplitsBlock …>`** (loading ⇒ reserved empty `div.activity-splits-block`) → status region `{announcement !== null ? <p role="status" className="activity-sr-only">{announcement}</p> : null}`. The status region is mounted only after the first interaction ⇒ US-6's loading `textContent` pin (never-empty during loading; `section.textContent === ACTIVITY_HEADING + ACTIVITY_INTRO + LOADING_TEXT`) and the ready-state suites are untouched by it. Tokens/prompts announcement alternation always changes the text ⇒ AT re-announces each switch.

**`ActivityGrid.tsx` (changed)** — `ActivityGridProps` gains `readonly measure: Measure`; the per-cell call becomes `levelFor(cell, quartiles, measure)` (`ActivityGrid.tsx:277`). No other grid change (park, pin scroll, delegation, month labels untouched).

**`activityTokens.ts` / `SECTION_VARS` (changed)** — `SECTION_VARS` gains `--a-primary`, `--a-primary-hover`, `--a-on-primary`, `--a-border-strong`, `--a-meter-track`, `--a-meter-fill` via existing `tokenValue`/`surfaceColor` accessors (`tokenPurity.test.ts` hex exception stays confined to this file).

**CSS (`activity.css`)** — geometry table is normative (UX screen "Geometry"): measure block 44 px fine / 48 px coarse (`@media (pointer: coarse)`, US-6 grid precedent; padding 2 px ring-room + pill 40/44), pill `radius.pill` 1 px `--a-border-strong`, radio buttons fill pill (38/42); `.activity-splits-block` `margin-top: spacing.6` (24 px), `grid-template-columns: 1fr` / `1fr 1fr` @768 (gap 16 → 24); `.activity-split-block` fixed **255 px** (22 heading + 8 + 197 viewport + 4 + 24 disclosure); `.activity-split-heading` `font.size.lg` 700 lh 1.2 mb 8; rows `33 px` (21 line + 4 + 8 bar), row gap 8; viewport **197 px** fixed (5×33 + 4×8); bar 8 px `--a-meter-track`, fill `--a-meter-fill` `radius.sm`, `transition: width motion.fast` (off under `prefers-reduced-motion`); disclosure 24 px `size.minTarget`, `font.size.sm`, `color.primary`, no border, `:focus-visible` 2 px ring 2 px offset. Every new px registered in `tokenPurity.test.ts` via `allow(value, 'why')`.

### Fixtures (`__fixtures__/activityFixture.ts` extended)

```ts
/** AC-3/UI-2/UI-3/UI-7 payload: exactly the UX screen's nine-value model set and three
 *  task-type sets per measure — tokens/models 12,410·8,600·4,000·2,300·1,400·1,100·900·700·500
 *  (Σ 31,910; shares 39/27/13/7/4/3/3/2/2); prompts/models 620·420·260·230·200·120·90·70·40
 *  (Σ 2,050; shares 30/21/13/11/10/6/4/3/2); tokens/tasks 17,200·8,000·6,710 (54/25/21);
 *  prompts/tasks 900·640·510 (44/31/25). */
export function splitsFixture(): ActivityPayload;
```

Rules: 9 distinct model names `example/Model-A…I` (BR-5/US-23 `provider/id` forms allowed), 3 task types from the BR-6 list incl. `Uncategorised`; `metadata.models` additionally lists one **decoy** `example/Model-Z` present in metadata but in **no row** (UI-3's "present in rows" exclusion case); model names deliberately vary case/punctuation incl. one name containing `{`/`}` (AC-3 render-as-text case, no `MK-` marker text); rows built by a deterministic greedy two-way fill over the (model × task_type) grid honouring the token **and** prompt marginals per measure (fixed iteration order, seeded only by index — no clock, no `Math.random` beyond the module's existing LCG); days spread across the last ~45 days of the fixed range so the grid shows a sensible 5-level spread under **both** measures (asserted test-side by recomputing quartiles from the same fixture); `metadata.lastUpdated` is a UTC instant whose UTC date differs from its `Asia/Singapore` calendar date (AC-4: any code deriving days from that instant misreads `day_local`-keyed figures — grouping authority test, US-8 assumption pattern); parseable by `parseActivityPayload` (exact key sets) and byte-stable across loads (US-6/8 fixture pins).

### Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| **Parameterised module (Strategy as data)** | One shading/split pipeline, two measure series, zero duplication — and US-10/US-12 later pass filtered row sets and legend ranges through the same door | `measureValue(cell, m)`; `levelFor(…, m)`; `computeSplits(rows, values, dimension, m)` | measure-specific parallel functions (dies under US-10's filter matrix); strategy objects/closures (overkill for a 2-value union) | Callers stay policy-free; the measure-true zero rule has exactly one home (`levelFor`) |
| **Apportionment — largest remainder** | Whole-percent shares must sum to 100 across visible + hidden rows (UX rule: no 99 %/101 % columns) while each row stays an integer string | `largestRemainderShares` in `splits.ts` | naïve per-row `round` (sums drift); floor + pad-first-row (biases the leader) | One exported pure function, exhaustively unit-testable incl. ties/zero-total |
| **Roving tabindex (2-stop group)** | ADR-5's instant switch needs radio semantics without 2 tab stops; §8.5 radiogroup = one tab stop | `MeasureToolbar` — checked radio `tabIndex 0`, other `−1`; arrows move+select | native `<input type=radio>` (fights the pill styling; §5 fixes `button[role=radio]`); listbox (wrong semantics for ≤ 7 exclusive options) | 4 lines of keydown; AT hears `radio` + `aria-checked`; focus stays inside the pill |
| **Container / Presentational (house convention)** | Keep derivations in one memo so grid, splits and announcement cannot disagree; keep components prop-pure for RTL | `ActivitySection` owns `measure`/`announcement` state + memo; `MeasureToolbar`/`SplitsBlock` are props+callback only | context per concern (bundle weight, indirection); zustand (new dep — NFR-1 forbids the temptation) | New components are trivially renderable in RTL; state resets for free on reload (OQ-U9-5) |
| **Null Object (reused)** | Zero-payload renders headings, never placeholder copy | `computeSplits([]) → []`; empty arrays render heading-only; `announcement` starts `null` (region absent) | `–` placeholders (§5 reserves them for *unavailable*, and UX forbade new strings) | Honest empty; US-11's band carries the explanation later |
| no further GoF pattern | Disclosure, bars, status region are plain local state + CSS — a pattern here would be ceremony | — | — | — |

### Static structure (new classes/types)

```mermaid
%% Only US-9-touched shapes; unchanged US-6/7/8 collaborators omitted
classDiagram
    class ActivitySection {
        <<existing changed>>
        -measure : Measure
        -announcement : string null
        +selectMeasure(next Measure) void
    }
    class MeasureToolbar {
        <<new>>
        +measure : Measure
        +onSelect(measure) void
    }
    class SplitsBlock {
        <<new>>
        +measure : Measure
        +models : SplitEntry list
        +taskTypes : SplitEntry list
    }
    class SplitPanel {
        <<new private>>
        -expanded : boolean
    }
    class Measure_fns {
        <<new module measure.ts>>
        +DEFAULT_MEASURE Measure
        +measureValue(cell, measure) number
    }
    class intensity_change {
        <<existing intensity.ts>>
        +computeQuartiles(values) Quartiles null
        +levelFor(cell, quartiles, measure) HeatLevel
    }
    class splits_module {
        <<new module splits.ts>>
        +TOP_N 5
        +computeSplits(rows, metadataValues, dimension, measure) SplitEntry list
        +largestRemainderShares(values) number list
    }
    class SplitEntry {
        <<new interface>>
        +name string
        +value number
        +sharePercent number
    }
    class ActivityGrid {
        <<existing changed>>
        +measure : Measure
    }
    ActivitySection --> MeasureToolbar : props
    ActivitySection --> ActivityGrid : props + measure
    ActivitySection --> SplitsBlock : props
    SplitsBlock *-- SplitPanel : two
    SplitPanel --> SplitEntry : renders rows
    ActivitySection --> splits_module : memo
    ActivitySection --> intensity_change : memo
    ActivityGrid --> intensity_change : levelFor
    intensity_change --> Measure_fns : measureValue
    splits_module --> Measure_fns : measureValue
```

### Main flow (sequence — initial paint then a Prompts switch)

```mermaid
%% One fetch per mount; the switch is pure recomputation
sequenceDiagram
    actor Visitor
    participant TB as MeasureToolbar
    participant Sec as ActivitySection
    participant Pure as intensity + splits (pure)
    participant Grid as ActivityGrid
    participant St as status region
    Visitor->>Sec: page load
    Sec->>Sec: useActivity fetch (exactly 1 request)
    Sec->>Pure: cells, rows, measure = tokens
    Pure-->>Sec: quartiles(tokens) + splits(tokens)
    Sec-->>Visitor: grid + top-5 splits (top 5 by token sums)
    Visitor->>TB: activate Prompts (click / Space / arrow)
    TB->>Sec: onSelect("prompts")
    Sec->>Sec: setMeasure + setAnnouncement("Showing prompts")
    Sec->>Pure: re-derive memo [payload, prompts] — no fetch
    Pure-->>Sec: quartiles(prompts) + splits(prompts)
    Sec->>Grid: cells + prompt quartiles + measure (re-level repaint)
    Sec->>St: mount text "Showing prompts"
    St-->>Visitor: polite announcement (fetch spy: still 1 request)
```

### Expand a split (activity — process)

```mermaid
%% Disclosure never changes outer geometry (inner scroll)
flowchart TD
    s0([Splits ready]) --> d1{"entries.length > TOP_N?"}
    d1 -- No --> h1["no disclosure (255 px block unchanged)"]
    d1 -- Yes --> c1["collapsed: viewport overflow hidden, first 5 visible, disclosure 'Show all N …'"]
    c1 -- activate --> e1["expanded: overflow-y auto, tabindex 0 + name 'All models', 'Show first 5 …'"]
    e1 -- Tab to viewport --> sc1["arrow keys scroll rows, no per-row announcement"]
    sc1 -- activate disclosure --> c1
    e1 -- activate disclosure --> c1
    c1 --> fin([geometry ±0 throughout])
```

### Sub-block lifecycle (state — per SplitPanel)

```mermaid
stateDiagram-v2
    [*] --> ReadyCollapsed : payload ready (entries.length > 5)
    ReadyCollapsed --> Expanded : activation (click / Enter / Space)
    Expanded --> ReadyCollapsed : activation
    ReadyCollapsed --> ReadyCollapsed : focus elsewhere (no state change)
    note right of Expanded : fixed 197 px viewport, tabindex 0, aria-label, focus ring
```

## Data model

**No schema delta.** US-9 changes no table, column, index or migration: it renders the frozen US-4 payload (parsed by `parseActivityPayload`, `activityTypes.ts` — key sets unchanged) and stores **nothing new** — `measure` lives in React memory only (resets on reload, UX OQ-U9-5; adding a `localStorage` key is explicitly rejected) and `expanded` lives in panel state. The payload shape ER (unchanged, shown for context):

```mermaid
%% Unchanged — no new tables, columns or keys in US-9. Partial by design:
%% only the fields US-9 reads are listed (full shape is activityTypes.ts,
%% enforced key-for-key by parseActivityPayload — timeZone/asOfDate omitted here)
erDiagram
    PAYLOAD_ROW {
        string day_local "grouping key - BR-4"
        string tool "unused by US-9 (US-20)"
        string model "model split dimension - BR-5"
        string task_type "task split dimension - BR-6"
        int input_tokens "measure tokens"
        int output_tokens "measure tokens"
        int prompt_count "measure prompts"
    }
    PAYLOAD_METADATA {
        string_list models "enumeration ∩ rows"
        string_list taskTypes "enumeration ∩ rows"
        string lastUpdated "UTC instant - never a day key"
    }
```

## Error handling and edge cases

- **`rows: []` (ready)** — toolbar renders (Tokens selected) and the switch still announces (States row: zero-row switch must announce); splits show the two `h3` headings, viewport empty (`computeSplits` → `[]`), disclosure not rendered. No new string (US-11's band explains later).
- **Value 0 in a present name** (e.g. rows exist but `prompt_count` all 0 for one model) — the row renders `0 · 0 %` with a 0-width bar; name stays listed because rows exist (UI-3 "present in rows").
- **Total 0 for a dimension** (all rows 0 prompts) — `largestRemainderShares` all-zero, no `NaN`, no division (`total === 0` short-circuit before the remainder pass); unit-tested.
- **Name in rows but not in `metadata` list** — excluded from enumeration (payload-authority UI-3), counted in US-8 tiles as before (tiles sum rows, US-8 pin). A unit case plants one such row and pins the exclusion.
- **Invalid `day_local` rows** — gated by `isValidYmd` before any aggregation (US-8 `usedDays` precedent): excluded from splits **and** from the served-range sums.
- **Exact share ties / 100-sum edges** — largest remainder pads by largest fractional remainder, earlier index wins exact ties; the visible five may sum < 100 (hidden rows carry the rest) — pinned in RTL (the 9-model fixture: `39/27/13/7/4` visible).
- **`asOfDate`/`lastUpdated` null** — splits don't read either (range comes from the existing `resolveRange` memo); a null-`lastUpdated` UTC-straddle variant is a unit case.
- **`{`/`}` in names** — rendered as React text (auto-escaped); DOM marker scan and `innerHTML` matchers stay clean; never `dangerouslySetInnerHTML`.
- **Selected-radio click** — guarded in `selectMeasure` (`next === measure → return`): no state set, no re-render, no announcement.
- **Switch while expanded** — entries re-render in place (all rows always mounted); `expanded` persists; scroll position may land mid-list — acceptable (user-initiated view, no spec requirement); outer geometry untouched.
- **Coarse pointer** — pill 44 px, block 48 px via the existing `pointer: coarse` media precedent; tap selects (click), no hover states (US-6/7 posture).
- **Reduced motion** — bar `transition: width motion.fast` inside the `@media (prefers-reduced-motion: reduce)` kill list (US-6 skeleton-pulse precedent).

## Security and privacy

- BR-1/NFR-5: the only payload strings reaching the DOM are `model` and `task_type` names — already allow-listed fields; fixture marker text (`MK-…`) is asserted absent from the DOM in both measures (AC-6), planted only in never-displayed fields.
- No new storage (no `localStorage` key), no new request, no new third-party dependency; `jest-axe`/axe-core are test-only and never ship in the home-route bundle (size report proves it).
- Names are attacker-influenceable only via the owner's own tool metadata (public payload, BR-2); React's text-node escaping is the render path; CSP/XSS posture unchanged (US-5).
- `tokenPurity` + BR-4 source scans (no `new Date(`/`Intl.`/`toLocaleString` in `measure.ts`/`splits.ts`; `new Date(`/`Intl.` stay confined to the existing `dayGrid` touchpoints — `todayInTimeZone` and `isValidYmd`'s UTC construction) run in jest and gate every task.

## Test strategy

| Level | What | How criteria are verified |
|---|---|---|
| **Unit (jest)** | `measure.test.ts` (accessor both measures), `intensity.test.ts` extension (per-measure level tables incl. OQ-U9-4 asymmetry: active day, prompts 0 → 0 under prompts / 1 under tokens; quartiles-null cases), `splits.test.ts` (marginal sums vs hand-computed fixture derivations, order incl. code-unit ties, `largestRemainderShares` table: sums 100 incl. exact ties and all-zero; metadata-decoy exclusion; invalid-`day_local` gating), fixture self-pins (parseability, byte-stability, marginals), BR-4 source scans | supports AC-2..AC-4 |
| **Component (RTL + jest-axe)** | `MeasureSplits.test.tsx` on the real `ActivitySection` with `global.fetch = jest.fn()`: radiogroup roles/names/`aria-checked` + Tokens checked at first paint (UI-1); Prompts via click **and** arrow key → fetch spy `toHaveBeenCalledTimes(1)`, cell `data-level` equals in-test `prompt_count` quartiles, figures/shares equal prompt-derived fixture values, status region `Showing prompts` (UI-2); splits over the 9-model fixture = metadata ∩ rows, share-desc/name-asc, byte-verbatim names incl. `{`/`}` (UI-3); `day_local`-authority fixture case (UI-4); marker scan `MK-` clean in both measures, Tab reachability + `jest-axe` `toHaveNoViolations` 0 violations in both measures (UI-6) | AC-1..AC-4, AC-6 |
| **E2E (Playwright)** | `measure-splits.spec.ts` (route-intercepted fixtures, `ySamples`/`sampleBlock` patterns): heights 44/48 + 255 + pair 526 constant across loading(delayed)/ready/empty at 1440 & 360 incl. 9 models, footer `.activity-card` bottom y ±0 (UI-5); expand → re-label, `aria-expanded`, scrollable at fixed 197 px, `tabindex 0`, name `All models`, focus ring, viewport-before-disclosure, outer geometry unchanged (UI-7); keyboard-only toggle; fetch count 1 via `page.on('request')`; reduced motion (no bar transition) | AC-1, AC-2, AC-5 support |
| **Regression locks (every code task)** | existing `npx jest` suites green except the two approved `ChatOverlay.test.tsx` reds; US-6 loading `textContent` + month-label pins byte-equal; `tokenPurity.test.ts` (new px registered via `allow`); `npx tsc --noEmit` at main's single recorded baseline error | AC-1..AC-6 guards |
| **Build gate** | `npm run size-report` ≤ baseline + 30,000 B gzipped, output attached to the PR (local run + new CI step/artifact); CI step uses `set -o pipefail` before `tee` | AC-5 |
| **Manual (user)** | AC-7 / UI-9 on the owner's machine against the seeded/fresh scratch DB — agreement reported, never values; environment cannot see host resources | AC-7 |

What is mocked: `global.fetch` (RTL), `page.route` (e2e) — never the pure modules; `jest-axe` runs on rendered DOM (no browser APIs stubbed); the single fixtures module (extended, deterministic) is the only payload source in jest **and** Playwright.

## Deviations from architecture

None. ADR-5 (client-side switch, one request, no new cached value) and NFR-1 (no new runtime dep) are honoured exactly. The CI workflow gains a **run step + artifact-upload step inside the existing `build-test` job** (AC-5's "report artifact attached to the PR" — currently `size-report` is not wired into CI); the architecture's CI row ("existing GitHub Actions workflow; no new job needed") is satisfied — no new job, no deployment, environment or dependency change. Test-only `jest-axe` devDependency: owner decision (2026-12-26) inside the existing Jest+Testing-Library stack row's remit.

## Open questions

- **OQ-D1 (reading conflict between two approved clauses — recorded, non-blocking):** UI-3 (verbatim: "names byte-equal to payload strings **and containing no `{` or `}`**") vs the same screen's content table ("`0` values may contain `{` or `}` (AC-3)" — a render-as-text case) and story AC-3's verbatim-display rule. Reading adopted (the newer content table + AC-3): the UI-3 clause bans braces **leaked by formatting/templating** into rendered figure text; a model name that itself contains braces renders byte-verbatim as a React text node. The fixture plants one such name; a UI-3 literalism test would fail on the story's own payload. Story/screen files are owner-owned if the wording should be aligned.
- **OQ-D2 (older AC vs newer UI clause — recorded, non-blocking):** story AC-3 says the split "lists each payload `models` entry"; the owner-approved UI-3 says the split lists "exactly the payload-metadata values **present in rows**". UI-3 (newer, owner-approved 2026-12-26) controls: enumeration = metadata ∩ rows, pinned by the `example/Model-Z` decoy. US-8's tiles keep summing all rows (pin unchanged).
- None otherwise blocking. Carried: UI-9/AC-7 stays owed to the Manual (user) gate at sprint exit (US-8 precedent); the US-12 legend renders the per-measure ranges this design computes invisibly (UX OQ-U9-1 accepted).

## Change log

| Change | Reason |
|---|---|
| Initial version | Design for the measure switch (R-T), split region (R-S), per-measure bucketing and the splits/largest-remainder modules from the approved US-9 UX screen + shipped US-6/7/8 code; jest-axe tooling per owner answer 2026-12-26 |
| Review round 1 (FIX → fixed) | `levelFor` param widened with **optional** `prompts` (`Partial<Pick<DayCell,'prompts'>>`, missing reads 0) so the ~20 existing two-arg `intensity.test.ts` literals stay type-clean (R1, MUST); brace-name fixture conflict recorded as OQ-D1 and metadata∩rows enumeration as OQ-D2 (R2/R3); CI wording pinned to the `build-test` job (R4); dayGrid UTC fact corrected (R6); §8.7 comment moved to `SHOWING_PROMPTS` (R7); axe 0-violations tightening stated (R8); ER marked partial (R9); diagrams stay embedded per US-6/7 house precedent (R10, accepted as-is) |
| Status: approved (owner, 2026-12-26) | Owner approved the design and spec as submitted, adopting the OQ-D1/OQ-D2 readings (UI-3 controls; brace-in-name render-as-text case) and the jest-axe tooling decision; implementation may start on `agent/us-9-measure-switch-and-splits` per the spec's task 1 |
