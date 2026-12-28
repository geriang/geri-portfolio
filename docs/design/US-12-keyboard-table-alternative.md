# Design: US-12 Keyboard access and table alternative

Status: approved (owner, 2026-12-28)

## Story and traceability

- Story: US-12 — `docs/product/stories/US-12-keyboard-table-alternative.md` (Status: approved). Type: frontend. Branch: `agent/us-12-keyboard-table-alternative`.
- **Component: "Activity section"** — the row of the architecture Components table (`docs/architecture/architecture.md`: "Activity section | Front end, client component below the hero | Fetch, cache, aggregate, filter and render the heatmap, details, totals, streaks and splits"). Every module below lives inside that one component. The table carries no `CMP-<n>` IDs, so the row is cited by name (US-6/US-7/US-9/US-11 design precedent OQ-D1). This design adds no component, no inter-component dependency, no data store and no deployment change; the table alternative renders the already-loaded payload (ADR-5).
- Requirements: FR-2 (levels and legend), FR-3 (empty days visibly empty in the grid yet absent from the table), FR-5 (day details to the same depth without a mouse). Business rule: BR-4 (every day derives from `day_local` only — day cells, table rows and legend ranges alike).
- NFRs: **NFR-9** (the story's gate: shading never the sole carrier of meaning, text + table alternative, value-range legend, 3:1 heat contrast, full keyboard operability, Lighthouse ≥ 90 owner-run). Supporting: NFR-1 (the +30 KB gzip home-route budget the new code stays inside — measured, spec task 12), NFR-5/BR-1 (the table renders only the parsed allow-listed payload fields), NFR-8 (360 px: the stacked table reflow keeps the page single-direction-scrolling).
- ADRs: **ADR-5** (the table renders the same single client-side payload as the grid — zero new requests; offline-cached payloads render the table identically).
- UX baseline: `docs/ux/screens/US-12-keyboard-table-alternative.md` (Status: approved, owner 2026-12-26 — all seven screen OQs approved as proposed); `docs/ux/design-system.md` §6 (keyboard model adopted verbatim), §5 (Legend, Data table, Button secondary), §8.4/8.5/8.7/8.9/8.12/8.13, §9 (toggle/legend strings); `docs/ux/tokens.json` (heat colours, focus ring, control heights).
- Based on: `agent/us-11-offline-fallback-empty-states` `2de7bca` — the tree is content-identical to `origin/main` `ddc884c` (`git diff HEAD origin/main` is empty; the missing commit is US-11's own merge, PR #52), so every module this design touches was read at its post-US-11 state: `ActivityGrid.tsx` renders a flat span list in a column-flow CSS grid with the scroll container as the single tab stop (`tabIndex 0`, `role group`, `GRID_LABEL`), cells are `tabIndex -1` spans; `useDayDetails.ts` documents the seam ("US-12's key handler can later drive `activate`/`handleEscape` from its own seam"); `ActivitySection.tsx` holds the post-Retry focus effect targeting the scroll container; `intensity.levelFor`/`computeQuartiles`, `dayDetails.buildDayDetails/formatDayLabel/formatCount` (no `tools` field), `summaryStats.formatCountShort/formatDateInText`, `overlayPlacement.scrollForPin`, the `activityCopy` string-gate and the `tokenPurity` px-registry all exist as cited. `jest-axe` is a devDependency; `axe-core` resolves through it (`require.resolve('axe-core/axe.min.js')` verified); `package.json` needs no change.

## Analysis

**Domain concepts and responsibilities**

| Concept | Responsibility in this story |
|---|---|
| Roving tab stop | Exactly one grid element (the active cell) is in the tab order; arrow/Home/End/PageUp/PageDown keys move focus between cells; the active cell persists across re-renders and measure switches; initial active cell = last drawn day |
| Grid ARIA shape | `role="grid"` (named) → seven `role="row"` wrappers (Sunday→Saturday) → `role="gridcell"` cells with §6 accessible names; weekday/month labels stay `aria-hidden` |
| Cell accessible name | §6 verbatim pattern: `Tue 12 Mar 2024: 18,240 tokens, 12 prompts` / `Tue 12 Mar 2024: no activity` — measure-independent, full numbers, composed only from approved strings |
| Keep-in-view | Arrow movement positions the focused cell fully visible by direct `scrollLeft` assignment (never animated, never the page); `window.scrollY` never moves |
| R-L legend row | The non-colour key: `Less`, five swatch groups each with a range line naming the value range and the measure's unit, `More`; plus the table toggle; reserved-but-empty during loading and the no-copy unavailable state |
| Legend range | The min–max of the selected-measure values of the days `levelFor` actually assigned to that level — so the legend can never disagree with the shading; single-value when a level holds one day or equal endpoints; `–` when not computable (`rows: []`) |
| Table alternative (SCR-4) | Disclosure-gated (owner answer): not in the DOM while collapsed; one body row per populated day, newest first; seven columns (Date, Input tokens, Output tokens, Prompts, Models, Task types, Tools); real `<table>` with caption and `th scope` in every presentation; stacked pair-lines below 768 px |
| Table toggle | §5 secondary button; `aria-expanded` always, `aria-controls` only while the table exists; label pair verbatim §9; focus stays on it when expanding, returns to it when collapsing from any focus point inside the table |
| Keyboard-only walkthrough | The AC-2 proof: every sprint-4 control reachable and operable by Tab/Shift-Tab/arrows with a visible indicator and an accessible name, no trap, no pointer event |

**Responsibilities placed on new modules** (story "Design needed": the grid keyboard-navigation pattern, the table-alternative component and the legend model):

1. `gridKeyboard.ts` — the only module that owns the navigation maths (pure: index arithmetic over the drawn-day array + `dayGrid.addMonths` for the month keys). No DOM, no React, no tokens.
2. `legendModel.ts` — the only module that computes legend ranges (pure; reuses `intensity.levelFor` so bucket identity with the grid is structural, not conventional).
3. `dayTable.ts` — the only module that builds table rows (pure; groups payload rows by `day_local` through `dayGrid.dayIndex`, newest first, unique value lists).
4. `ActivityLegendRow.tsx` / `ActivityDataTable.tsx` — presentational components for R-L and SCR-4; all copy through `activityCopy`, all colour through the facade's CSS custom properties.
5. `ActivityGrid.tsx` (modified) — the DOM/ARIA restructure and the key handler that drives `gridKeyboard` + the shipped seams (`controls.activate`, the roving tabindex, `scrollForPin` keep-in-view).
6. `ActivitySection.tsx` (modified) — owns `tableOpen` + toggle focus-return policy + the amended post-Retry focus target (screen OQ-U12-2, owner-approved: the **grid active cell**, not the removed container tab stop).

**Existing code to reuse**

| Existing | Reused for |
|---|---|
| `intensity.levelFor` / `Quartiles` (+ the section memo's per-measure `computeQuartiles` input) | The legend's bucket boundaries verbatim — `legendModel.legendRanges` partitions cells with the *same* `levelFor(cell, quartiles, measure)` the grid paints with, so "the legend renders them, exact buckets are the tech-lead's module" (screen §Legend) is satisfied by construction |
| `dayGrid.dayIndex` / `isValidYmd` / `addMonths` / `weekdayOfYmd` / `monthOfYmd` | Table grouping gate; PageUp/PageDown month arithmetic (its clamp-to-month-end rule — 2026-03-31 −12 style — is exactly what the "same weekday one calendar month" key needs); column/row resolution from `day_local` only (BR-4) |
| `dayDetails.formatDayLabel` (`'Tue 12 Mar 2024'`) / `formatCount` (full, separators) | Cell accessible names (both forms) and the table's numeric text (§8.13 full numbers in tables) — no new date/number implementation |
| `summaryStats.formatCountShort` / `formatDateInText` | Legend range lines (full < 10 000, `k` only 10 000–999 999 — the shipped tile formatter the screen pins) and the table's Date cell (`'12 Mar 2024'`, §9 text form) |
| `useDayDetails.activate` / `unpin` / `handleEscape` / `openPreviewNow` | The pin/unpin/preview mechanics — the hook's header comment names US-12 as the future driver of exactly this seam; Enter/Space fires `activate`, Escape stays on the card-level handler that already catches bubbled keydown, arrow focus fires the shipped focus-preview path |
| `overlayPlacement.scrollForPin` + `PIN_MARGIN` | Arrow-movement keep-in-view: same direct-`scrollLeft`-assignment contract the US-7 pin-scroll uses (instant in every motion mode) |
| `ActivityGrid`'s delegation (`dayFromEvent` behind the `isValidYmd` gate) and its focus/blur handlers | The keydown handler resolves the pressed key's cell through the same gate; keyboard focus already opens the preview (fine-pointer gate) — untouched |
| `activityTokens` facade (`heatColor`, `tokenValue`) + `SECTION_VARS` | Swatch fills (`color.heat.levelN` via `heatColor`), ring/border colours via existing custom properties; **the facade needs no change** |
| `activityCopy` string-gate + composition-function convention (`meterName`, `meterFigureAt`) | The ten new strings and the three name/range composers live only here; copy-purity tests extend the shipped suite |
| `MeasureToolbar`'s roving-tabindex radio convention | The grid adopts the same APG mechanics at cell scale — one pattern, two widgets, matching keydown-delegation style |
| `MeasureToolbar`'s two radiogroup tab stops / `SplitsBlock`'s viewport+disclosure tab stops / `ActivityRetryButton` | The AC-2 walkthrough's control set — untouched by this story, walked by the new Playwright script |
| `__fixtures__/activityFixture` (`fixturePayload`, `FIXTURE_ACTIVE_DAYS`, `FIXTURE_GAP_DAY`, `emptyRowsFixture`, `splitsFixture`, `FIXTURE_TOOLS`) + `splitsFixture` | RTL/e2e payloads (generated names only); `FIXTURE_TOOLS` already covers the Tools column |
| tokenPurity registry (`allow(n, reason)`) | Registering the new fixed-height literals (screen Geometry: 123/127 stacked R-L; 728 table min-width) in the same change that writes them |
| `jest-axe` (RTL convention, US-9 task 2) + `axe-core` resolvable via `require.resolve` | Component-level axe runs (jsdom) and the AC-4 Playwright axe run injected via `page.addScriptTag` — **no package.json change** (owner-adopted decision; US-11 posture) |

**Impact analysis (files and modules affected)**

| File | Change |
|---|---|
| `frontend/src/components/activity/gridKeyboard.ts` | **new** — pure nav-key maths (`nextCellIndex`, `weekColumnOf`, key sets) |
| `frontend/src/components/activity/legendModel.ts` | **new** — pure `legendRanges` over the grid's own cells/quartiles |
| `frontend/src/components/activity/dayTable.ts` | **new** — pure `buildTableRows` (group by `day_local`, newest first, unique lists, text forms) |
| `frontend/src/components/activity/ActivityLegendRow.tsx` | **new** — R-L: legend + toggle (presentational; toggle ref lent by the section) |
| `frontend/src/components/activity/ActivityDataTable.tsx` | **new** — SCR-4 table block (presentational; exports `DATA_TABLE_ID`) |
| `frontend/src/components/activity/ActivityGrid.tsx` | **modified** — `role="grid"` + `GRID_NAME` on the cell grid; seven `role="row"` wrappers (`display: contents`) with **explicit** per-cell `gridRowStart`/`gridColumnStart`; cells become `role="gridcell"` + `aria-label` name + roving `tabIndex` 0/−1; scroll container loses `tabIndex`/`role`/`aria-label` (US-6 OQ-U6-1 absorbed); delegated keydown (nav + Enter/Space); keep-in-view; exported `focusActiveGridCell` |
| `frontend/src/components/activity/ActivitySection.tsx` | **modified** — R-L row + table block between `.activity-grid-block` and `.activity-details-block`; `tableOpen` state + `tableToggleRef` + collapse focus-return; memo gains `tableRows`; post-Retry focus calls `focusActiveGridCell` (replaces `gridScrollRef.current?.focus()` — screen OQ-U12-2, owner-approved) |
| `frontend/src/components/activity/activityCopy.ts` | **modified** — new constants + composers (below); `GRID_LABEL` retired (its only consumer, the container tab stop, is removed; US-12 screen retires the label) |
| `frontend/src/components/activity/activity.css` | **modified** — cell-row wrapper (`display: contents`), explicit cell placement, R-L row geometry, legend swatch/range-line styles, toggle button (§5 secondary + focus ring), table block (header/row 37 px rhythm, sticky Date ≥ 768, stacked pair-lines < 768, scroll-container ring); remove the dead `.activity-grid-scroll:focus-visible` rule |
| `frontend/src/components/activity/__tests__/ActivityGrid.test.tsx` | **modified** — the lent-ref focus case (lines ~185–205) targets the active cell; new ARIA-shape/name/roving cases |
| `frontend/src/components/activity/__tests__/OfflineFallback.test.tsx` | **modified** — the AC-7 post-Retry focus case (line ~289) asserts focus on the grid **active cell**, not the scroll container (OQ-U12-2) |
| `frontend/src/components/activity/__tests__/ActivitySection.test.tsx` | **modified (light)** — the "mount never focuses the scroll container" pin is kept and extended to the active cell (first ready paint steals no focus) |
| `frontend/src/components/activity/__tests__/activityCopy.test.ts` | **modified** — new-string purity cases (below) |
| `frontend/src/components/activity/__tests__/tokenPurity.test.ts` | **modified** — register 123/127/728 (and any literal the scan flags) with named derivations |
| `frontend/src/components/activity/__tests__/gridKeyboard.test.ts` | **new** — exhaustive key-maths table |
| `frontend/src/components/activity/__tests__/legendModel.test.ts` | **new** — bucket equality with `levelFor`, single-day levels, `rows: []`, both measures |
| `frontend/src/components/activity/__tests__/dayTable.test.ts` | **new** — rows-vs-fixture sums, newest-first, empty-day absence, malformed `day_local` dropped |
| `frontend/src/components/activity/__tests__/KeyboardGrid.test.tsx` | **new** — RTL keyboard-event tests on `ActivityGrid` (AC-1's "RTL keyboard-event tests") |
| `frontend/src/components/activity/__tests__/ActivityLegendRow.test.tsx` | **new** — legend text both measures + zero rows, toggle contract, focus-return, jest-axe |
| `frontend/src/components/activity/__tests__/ActivityDataTable.test.tsx` | **new** — table-vs-fixture diff, empty-day absence, `th scope`, caption, jest-axe |
| `frontend/src/components/activity/__tests__/contrastTokens.test.ts` | **new** — WCAG-ratio unit test over `docs/ux/tokens.json` heat levels vs `color.surface` (AC-4's token leg) |
| `frontend/tests/e2e/keyboard-table.spec.ts` | **new** — keyboard-only walkthrough (Tab/Shift-Tab/arrows only), Enter-pin, table-vs-fixture, Playwright axe (`addScriptTag` + `require.resolve('axe-core/axe.min.js')`), R-L heights at 1440/700/360 in both pointer modes |

Not touched: any backend file, the API contract, `page.tsx`, `useActivity`, `activityCache`, `bandModel`, `StatusBand`, `UnavailableNotice`, `ActivityRetryButton`, `dayDetails.ts`, `useDayDetails.ts`, `DayDetailsPanel`, `DayPreview`, `MeasureToolbar`, `SplitsBlock`, `summaryStats.ts`, `intensity.ts`, `measure.ts`, `activityTypes.ts`, `dayGrid.ts`, `overlayPlacement.ts`, `activityTokens.ts`, `docs/ux/*`, requirements, architecture, backlog. No `frontend/package.json` or lockfile change (owner-adopted axe-injection decision).

**Coupling and cohesion notes**

- The keyboard *policy* (which key means what) lives once in `gridKeyboard.ts` as pure maths; the *mechanics* (focus(), tabindex swap, scrollLeft) live once in `ActivityGrid.tsx`. Tests of behaviour-over-DOM stay in Playwright, per the repo's "geometry truth lives here, not jsdom" convention.
- Legend ↔ grid bucket identity is **by construction**: both call `levelFor` with the same `(cells, quartiles, measure)` triple the section memo computes once. No second quartile implementation can drift.
- The table consumes the payload rows directly (`dayTable.buildTableRows` in the memo), so US-7's closed six-field `DayDetail` and its 482-line suite stay untouched (owner-adopted decision); ~20 lines of first-occurrence-unique grouping follow the `buildDayDetails` pattern and are documented as such — the DRY cost was accepted over editing another story's contract.
- Disclosure state (`tableOpen`) lives in `ActivitySection` because the toggle (R-L) and the table (SCR-4) are sibling blocks; the toggle's DOM node is reached through a **lent ref** — the same one-way section→child ref posture US-11 introduced with `gridScrollRef`, so collapse can always restore focus.
- `ActivityGrid` stays constructible with its existing props (US-6/7 direct-construction tests keep compiling); the new focus helper is an exported module function, not a prop.
- Block-order coupling: R-L sits between `.activity-grid-block` and `.activity-details-block` (owner answer + flows SCR-4); the table block mounts **between R-L and the details block**, so DOM order equals the approved focus order (grid cell → legend (static) → toggle → table container → day-details close → splits). The US-9 UX screen's stale card-bottom toggle sentence (`docs/ux/screens/US-9-measure-switch-and-splits.md`) is superseded by the approved US-12 screen (OQ-U12-7); the US-11 spec's container-focus wording is amended per OQ-U12-2 — both owner-owned files, recorded here only.
- Size coupling: two components + three pure modules land on the home route inside NFR-1's +30 KB gzip budget (measured, spec task 12).

**Risks**

| Risk | Mitigation here |
|---|---|
| The CSS restructure from `grid-auto-flow: column` to explicit per-cell placement shifts US-6/7/8/9/11 geometry pins | Coordinates are computed with the *same* expressions auto-flow resolves (row = `weekdayOfYmd(day)+1`, column = `weekColumnOf(index, startWeekday)+1`); wrappers are `display: contents` (not boxes — gaps and track sizing are unaffected); the five shipped activity e2e specs (activity, day-details, totals, measure-splits, offline-fallback) re-run as a regression gate (spec tasks 9 and 12) |
| An empty trailing `role="row"` (last week's unwritten weekdays) trips axe's `aria-required-children` | Rows are emitted only when they contain at least one drawn cell — mirrors today's flat DOM, where those cells simply do not exist |
| `display: contents` on the row wrappers could drop them from the a11y tree in old browsers | Fixed-engine behaviour in all evergreen browsers; the NFR-9 verification set (axe in current Chromium + owner's manual pass) is the contract; documented, not silently assumed |
| Roving focus fights the US-11 post-Retry effect (container no longer focusable → focus lost) | One code path replaces it (`focusActiveGridCell`, querying the `tabIndex 0` cell — no attribute interpolation); the amended OfflineFallback case asserts focus lands on a cell, never `body` |
| Arrow/PageUp/PageDown/Home/End scroll the page while "no trap" is being proven | Every handled key is `preventDefault()`-ed (also Space), and the AC-2 walkthrough asserts `window.scrollY` unchanged (UI-8) |
| Toggle collapse destroys the focused scroll container → focus falls to `body` | Collapse always calls `tableToggleRef.current?.focus()` (the toggle is a persistent node), asserted from both focus positions in RTL (UI-6) |
| `Enter` on a focused cell double-fires with the click handler | Spans are not native buttons — Enter/Space never synthesise click on them; the keydown path calls `controls.activate` exactly once (RTL spy asserts one call) |
| Measure switch resets navigation state | `activeDay` is component state keyed on nothing but the drawn-day set; the measure is a prop (UI-7 preservation asserted) |
| New strings silently diverge from the approved set | `activityCopy.test.ts` extension: §9/§6 verbatim checks for the shipped-set strings, and the screen-sourced strings (`GRID_NAME`, `TABLE_CAPTION`, `COL_DATE`) checked verbatim against the **approved US-12 screen file** (`COL_DATE`'s `Date` exists in no §9 row; §8.9 is its source) |

## Use case

| Field | Content |
|---|---|
| Actor | Visitor using a keyboard and/or screen reader (public, no login — BR-2); the site owner acts as the keyboard-only visitor for the AC-6 gate |
| Goal | Operate every control and read every day of the section to the same depth a sighted mouse user can — grid, pin, measure switch, legend ranges, and the same data as a text table — without a pointer or colour perception |
| Preconditions | The section is `ready` (live or offline-cached payload — both render identically per ADR-5); the reserved blocks (measure toolbar, band, totals, grid, R-L, details, splits) are painted; the single `GET /activity` has already settled |
| Main flow | 1. Visitor Tabs forward from the measure radio; focus lands on the grid's **active cell** (initially the last drawn day — the far-right park already scrolled it into view). 2. Arrow keys move focus per the §6 map (Left/Right one week column, Up/Down one day, Home/End column ends, PageUp/PageDown one calendar month, clamped); the container's `scrollLeft` keeps every focus move visible; the AT reads each focused cell's name (`Tue 12 Mar 2024: 18,240 tokens, 12 prompts`). 3. Enter/Space pins the focused day: US-7's pinned outline, panel (date, input tokens, output tokens, prompts, models, task types) and §8.7 announcement. 4. Escape unpins. 5. Tab exits to the (static) legend row, then the table toggle; Enter on the toggle expands SCR-4 under the heatmap (`Hide data table`, `aria-expanded="true"`); focus stays on the toggle. 6. Tab reaches the table's scroll container (named by the caption string); the visitor tabs on to the day-details close and splits — every control reachable, focus exits both directions. |
| Alternative flows | **A1 zero data (`rows: []`):** legend renders `None` + four `–` lines; the toggle still opens the table — caption + header row, no body rows; the US-11 zero-data band explains. **A2 offline (cached copy):** legend ranges compute from the cached quartiles; the table renders the cached payload (same ADR-5 payload); the US-11 band is unchanged. **A3 unavailable (no copy):** R-L is reserved-but-empty (no payload → no ranges, no toggle). **A4 loading:** R-L reserved-but-empty; grid shows the skeleton. **A5 collapsing from inside the table:** activating the toggle while focus sits on the table's scroll container unmounts the table and returns focus to the toggle (never `body`). **A6 measure switch while navigating:** four range lines recompute instantly; the active cell and any open table persist; the only announcement stays US-9's `Showing prompts`/`Showing tokens`. **A7 Retry (US-11) succeeds:** focus moves to the grid **active cell** (OQ-U12-2). **A8 page reload:** table collapsed, active cell reset to the last drawn day — no persisted UI state. |
| Postconditions | Every drawn cell was focusable in `day_local` order; the pinned panel showed the §6 facts for the pinned day; the table listed one row per populated day equal to the payload grouped by `day_local` and no row for any empty day; no keyboard trap existed and the walkthrough used zero pointer events |
| Linked acceptance criteria | AC-1 (grid traversal + Enter pin + announcements), AC-2 (all controls, no trap, no pointer), AC-3 (table rows = payload, empty-day rule), AC-4 (axe 0 critical/serious + token contrast), AC-5 (legend ranges both measures), AC-6 (owner manual pass + Lighthouse ≥ 90) |

```mermaid
flowchart LR
    visitor(["Visitor keyboard or screen reader"])
    owner(["Site owner as visitor"])
    subgraph Section["Activity section SCR-2"]
        uc1(["UC-1 Navigate and pin the grid by keyboard FR-5"])
        uc2(["UC-2 Read the same data as a text table FR-2 FR-3"])
        uc3(["UC-3 Read value ranges without colour FR-2"])
        uc4(["UC-4 Operate every control without a pointer NFR-9"])
    end
    visitor --- uc1
    visitor --- uc2
    visitor --- uc3
    visitor --- uc4
    owner --- uc1
    owner --- uc2
```

## Design

All modules sit inside the "Activity section" component; `'use client'` stays only on `ActivitySection` — the new presentational components ride its boundary (US-9/US-11 convention). The pure modules import no DOM, no React and no tokens.

### Components and responsibilities

| Module | Responsibility | Knows about |
|---|---|---|
| `gridKeyboard.ts` | Which keys the grid handles and where focus goes for each (pure index maths over the drawn-day array) | `dayGrid` (`addMonths`, `Ymd`) |
| `legendModel.ts` | The min–max of each shading level's selected-measure values, using the grid's own `levelFor` assignment | `dayGrid.DayCell`, `intensity` (`levelFor`, `Quartiles`), `measure` |
| `dayTable.ts` | One row per populated day (sums, unique first-occurrence lists, display text), newest first | `dayGrid` (`dayIndex`, `Ymd`), `dayDetails.formatCount`, `summaryStats.formatDateInText`, `activityTypes.ActivityGroupRow` |
| `ActivityLegendRow.tsx` | Render R-L for a resolved legend: `Less`, five swatch+range groups, `More`, and the toggle button | `legendModel`, `activityCopy`, `activityTokens` (`heatColor`), lent `tableToggleRef` |
| `ActivityDataTable.tsx` | Render SCR-4 for prebuilt rows; owns the table element and its labelled scroll container id | `dayTable` (types), `activityCopy`, the section's CSS custom properties |
| `ActivityGrid.tsx` (modified) | ARIA grid shape + names, roving tabindex, keydown delegation → `gridKeyboard` + `controls.activate`, keep-in-view via `scrollForPin`; exports `focusActiveGridCell` | `gridKeyboard`, `dayDetails` (name formatters), `overlayPlacement`, `activityCopy` |
| `ActivitySection.tsx` (modified) | Composition order (R-L and SCR-4 between grid and details), `tableOpen` + collapse focus-return, memo `tableRows`, post-Retry focus → active cell | everything above + unchanged US-6…US-11 modules |

### Interfaces

```ts
// gridKeyboard.ts — pure calendar navigation maths. No DOM, no React, no tokens.
export type GridNavKey =
  | 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
  | 'Home' | 'End' | 'PageUp' | 'PageDown';

/** The eight §6 movement keys; the grid preventDefaults exactly these (plus ' '). */
export const GRID_NAV_KEYS: readonly GridNavKey[];

/** Keys that pin the focused day (§6: "Enter or Space pins"). */
export const GRID_ACTIVATE_KEYS: readonly string[]; // ['Enter', ' ']

/** Zero-based week column of a cell index given the grid's Sunday-first offset. */
export function weekColumnOf(index: number, startWeekday: number): number;

/**
 * Index of the cell that receives focus for `key` pressed on cell `current`,
 * returning `current` unchanged at a boundary (the handler still
 * preventDefaults, so an edge key is swallowed, never lost to page scroll).
 * `days` is the grid's drawn day_locals ascending (the contiguous enumerated
 * range — weekdayOfYmd(days[lo]) fixes each column's first row).
 * Semantics (§6, adopted verbatim by the US-12 screen):
 * - ArrowLeft/ArrowRight: previous/next week column, same weekday row,
 *   clamped to that column's drawn cells (partial first/last columns);
 * - ArrowUp/ArrowDown: previous/next day within the focused column
 *   (rows Sunday→Saturday); stays at the column's top/bottom;
 * - Home/End: first/last drawn day of the focused column;
 * - PageUp/PageDown: dayGrid.addMonths(day, ∓1) — its month-end clamp is the
 *   "same weekday one calendar month" rule — resolved to an index, clamped
 *   to the first/last drawn day.
 * Throws RangeError on an out-of-range current or a non-array days (the
 * toParts precedent: callers pass isValidYmd-proven values only).
 */
export function nextCellIndex(days: readonly Ymd[], current: number, key: GridNavKey): number;
```

```ts
// legendModel.ts — pure; no DOM. Reuses intensity.levelFor, so a legend range
// is by construction the range of the days the grid shades at that level.
import type { DayCell } from './dayGrid';
import type { Quartiles } from './intensity';
import type { Measure } from './measure';

export interface LegendRange {
  /** min–max of the level's selected-measure values; both null ⇒ renders '–'. */
  readonly min: number | null;
  readonly max: number | null;
}

/**
 * The four level-1…4 ranges for the selected measure over the grid's own
 * cells: value v = measureValue(cell, measure) is collected for every cell
 * with levelFor(cell, quartiles, measure) === level. A level with no days
 * (or quartiles === null, or rows: []) yields { min: null, max: null }.
 * Fewer than four active days still yields exactly the §6 rank buckets
 * levelFor assigns — single-day levels read as single-value ranges.
 * Index 0 = level 1 … index 3 = level 4 (level 0 is the fixed 'None' line).
 */
export function legendRanges(
  cells: readonly DayCell[],
  quartiles: Quartiles | null,
  measure: Measure,
): readonly [LegendRange, LegendRange, LegendRange, LegendRange];
```

```ts
// dayTable.ts — pure; no DOM. The single ADR-5 payload in, text rows out.
import type { Ymd } from './dayGrid';
import type { ActivityGroupRow } from './activityTypes';

/** One table body row: the AC-3 minimum six columns plus Tools (screen
 *  OQ-U12-5, owner-approved). Values are the payload sums; text fields are
 *  precomposed so the component renders no logic (Presentable Model). */
export interface TableRow {
  readonly day: Ymd;
  /** '12 Mar 2024' — §9 text form via summaryStats.formatDateInText. */
  readonly dateText: string;
  /** Σ input_tokens over the day's rows (rendered via dayDetails.formatCount). */
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Σ prompt_count over the day's rows. */
  readonly prompts: number;
  /** distinct model, first-occurrence payload order (buildDayDetails pattern). */
  readonly models: readonly string[];
  readonly taskTypes: readonly string[];
  /** distinct tool, first-occurrence payload order. */
  readonly tools: readonly string[];
}

/**
 * Group payload rows by day_local (dayIndex gates malformed keys — those
 * days are absent from the table AND already labelled empty in the grid),
 * newest first (day strings sort chronologically). Days with no rows never
 * appear. Empty input answers the empty array (caption + header render over
 * an honest empty tbody — screen States row "ready (zero data)").
 */
export function buildTableRows(rows: readonly ActivityGroupRow[]): readonly TableRow[];
```

```tsx
// ActivityDataTable.tsx — presentational SCR-4 block. No state, no copy beyond
// activityCopy, no colours beyond the section's custom properties.
export const DATA_TABLE_ID = 'activity-data-table'; // aria-controls target + scroll container id

export interface ActivityDataTableProps {
  readonly rows: readonly TableRow[];
}
export function ActivityDataTable(props: ActivityDataTableProps): React.JSX.Element;
```

```tsx
// ActivityLegendRow.tsx — presentational R-L row (legend + toggle). The legend
// part is fully static (swatches aria-hidden; Less/More/range lines are real
// text, no tab stops); the toggle is the row's only control.
import type { DayCell } from './dayGrid';
import type { Quartiles } from './intensity';
import type { Measure } from './measure';

export interface ActivityLegendRowProps {
  readonly cells: readonly DayCell[];
  readonly quartiles: Quartiles | null;
  readonly measure: Measure;
  readonly tableOpen: boolean;
  readonly onToggleTable: () => void;
  /** Lent by the section so table collapse can return focus (US-11 lent-ref
   *  posture, mirrored direction). */
  readonly toggleRef: React.RefObject<HTMLButtonElement | null>;
}
export function ActivityLegendRow(props: ActivityLegendRowProps): React.JSX.Element;
```

```tsx
// ActivityGrid.tsx — modified. Props unchanged (US-6/7 direct construction
// keeps compiling). New export replaces the removed container tab stop as
// the post-Retry focus target.
/**
 * Focus the grid's active (roving tabIndex 0) cell inside `container` — the
 * OQ-U12-2 post-Retry target. Queries the FIXED selector
 * '[data-day][tabindex="0"]' inside the container (no attribute
 * interpolation), focuses it when found; no-ops on null container, no cell
 * or skeleton — focus is never thrown to body.
 */
export function focusActiveGridCell(container: HTMLElement | null): void;
```

### DOM/ARIA contracts

**Grid (modified `ActivityGrid.tsx`)**

- Scroll container `.activity-grid-scroll`: **loses** `tabIndex`, `role="group"` and `aria-label` (US-6 OQ-U6-1 absorbed; the container label is retired with the tab stop). It stays the overflow container and the pinned ref.
- `.activity-cell-grid`: `role="grid"` + `aria-label={GRID_NAME}`. Children: up to seven `<div className="activity-cell-row" role="row">` wrappers — one per weekday that has at least one drawn cell, Sunday-first, **omitted when empty** (last week's unwritten days). Wrappers are `display: contents`, so cells remain direct grid items.
- Every cell span gains explicit placement and semantics: `style={{ gridRowStart: weekdayOfYmd(day) + 1, gridColumnStart: weekColumnOf(index, startWeekday) + 1, backgroundColor: heatColor(level) }}`, `role="gridcell"`, `aria-label` from `cellName`/`cellNameEmpty`, `tabIndex={day === activeDay ? 0 : -1}`. `data-day`/`data-level` hooks and the pinned class stay.
- `activeDay` is component state (`useState<Ymd | null>`), resolved as `stored !== null && drawnDays.includes(stored) ? stored : lastDrawnDay` — initial value, stale-cells fallback and re-render persistence are the one derived expression; the measure switch cannot reset it (UI-7).
- One delegated `onKeyDown` (alongside the shipped handler set) on `.activity-cell-grid`: resolve the cell through the existing `dayFromEvent` gate → nav key: `event.preventDefault(); index = nextCellIndex(drawnDays, drawnDays.indexOf(day), key); setActiveDay(drawnDays[index]);` focus the target via the container's `querySelector('[data-day="…"]')` (isValidYmd-proven value, the `getAnchor` precedent) → keep visible by direct `el.scrollLeft = scrollForPin(el.scrollLeft, el.scrollWidth, el.clientWidth, cellLeft − viewLeft + el.scrollLeft, cellWidth, PIN_MARGIN)`; activate key: `event.preventDefault()` (Space would scroll the page) + `controls.activate(day)` — US-7 owns the pin, outline, panel and announcement. Any other key bubbles (Tab leaves; Escape is answered by the card-level handler).
- Focus-in on a moved cell fires the shipped focus/blur delegation (preview opens on focus, fine-pointer gated) — unchanged.
- `GRID_LABEL` is removed from `activityCopy` (its only consumer disappears); `GRID_NAME` replaces it on the `role="grid"` element.

**Table (new `ActivityDataTable.tsx`)** — rendered only while `tableOpen`:

```tsx
<div className="activity-table-block">
  <div className="activity-table-scroll" id={DATA_TABLE_ID} role="region"
       aria-label={TABLE_CAPTION} tabIndex={0}>
    <table className="activity-table">
      <caption className="activity-table-caption">{TABLE_CAPTION}</caption>
      <thead><tr>{/* 7 th scope="col": COL_DATE, ROW_INPUT, ROW_OUTPUT,
        ROW_PROMPTS, ROW_MODELS, ROW_TASK_TYPES, ROW_TOOLS('Tools') */}</tr></thead>
      <tbody>
        {/* per row: th scope="row" = dateText; td = formatCount(inputTokens),
            formatCount(outputTokens), formatCount(prompts),
            models.join(', '), taskTypes.join(', '), tools.join(', ') */}
      </tbody>
    </table>
  </div>
</div>
```

Header row is visually hidden below 768 px (shipped `activity-sr-only` convention); there each `tbody` row renders as a stacked block: Date line + one `label`(real text node, muted)`value` pair line per remaining column — the pair labels are the same seven header constants, rendered as text, never CSS-generated content (§8.12 single-direction reflow). `aria-controls` on the toggle references `DATA_TABLE_ID` (the scroll container also carries it as its `id`).

**Legend row (new `ActivityLegendRow.tsx`)**

```tsx
<div className="activity-legend-row">
  <div className="activity-legend" >          {/* static, no tab stops */}
    <span className="activity-legend-end">{LEGEND_LESS}</span>
    {/* level 0: swatch(aria-hidden) + range line LEGEND_NONE
        levels 1–4: swatch + legendRangeLine(minText, maxText, unit)
        unit = measure === 'tokens' ? TOKEN_UNIT : PROMPT_UNIT_PLURAL */}
    <span className="activity-legend-end">{LEGEND_MORE}</span>
  </div>
  <button type="button" className="activity-table-toggle" ref={toggleRef}
          aria-expanded={tableOpen}
          aria-controls={tableOpen ? DATA_TABLE_ID : undefined}
          onClick={onToggleTable}>
    {tableOpen ? HIDE_TABLE : SHOW_TABLE}
  </button>
</div>
```

`aria-controls` is set **only while the table exists** (collapsed toggle pointing at a removed id would fail axe's `aria-valid-attr-value` — screen SCR-4 DOM rule). Swatch fills come from `heatColor(level)`; range lines and `Less`/`More` are `font.size.sm`/`color.textMuted` (§3, US-12 screen Legend section).

**Section wiring (modified `ActivitySection.tsx`)** — DOM order between the grid and the details block:

```tsx
{model === null ? (
  <div className="activity-legend-row" />                    // reserved-empty: loading, unavailable
) : (
  <ActivityLegendRow cells={model.cells} quartiles={model.quartiles} measure={measure}
                     tableOpen={tableOpen} onToggleTable={toggleTable} toggleRef={tableToggleRef} />
)}
{model === null || !tableOpen ? null : <ActivityDataTable rows={model.tableRows} />}
```

`model` additionally carries `tableRows: buildTableRows(state.payload.rows)`. The disclosure policy:

```ts
const [tableOpen, setTableOpen] = useState(false);            // memory only — reload resets (screen Interactions)
const tableToggleRef = useRef<HTMLButtonElement | null>(null);
const toggleTable = (): void => {
  const collapsing = tableOpen;
  setTableOpen(!collapsing);
  // The toggle never unmounts, so focusing it is safe in both directions;
  // on collapse this is what keeps focus off <body> when the table node is
  // removed under the active element (flows F-6, UI-6).
  if (collapsing) {
    tableToggleRef.current?.focus();
  }
};
```

The post-Retry focus effect changes by one call: `focusActiveGridCell(gridScrollRef.current)` replaces `gridScrollRef.current?.focus()` (owner-approved OQ-U12-2; the wasRetrying edge guard and the `ready`/`live` gate are untouched).

**Copy additions (`activityCopy.ts`)**

```ts
export const GRID_NAME = 'AI usage activity calendar grid';            // owner-approved screen OQ-U12-1
export const TABLE_CAPTION = 'AI usage activity by day, newest first'; // owner-approved screen OQ-U12-3
export const SHOW_TABLE = 'Show data as table';                        // §9 verbatim (asymmetric pair kept)
export const HIDE_TABLE = 'Hide data table';                           // §9 verbatim
export const LEGEND_LESS = 'Less';                                     // §9 Legend row
export const LEGEND_MORE = 'More';                                     // §9 Legend row
export const LEGEND_NONE = 'None';                                     // design-system §6 verbatim
export const LEGEND_NO_RANGE = '\u2013';                               // §5 Summary-tile '–' glyph
export const COL_DATE = 'Date';                                        // §8.9 header (design-system §9 "Panel rows"
                                                                       // supplies the six siblings; ROW_INPUT…
export const ROW_TOOLS = 'Tools';                                      // ROW_TASK_TYPES ship, ROW_TOOLS does not —
                                                                       // add it here (its §9 string is approved)
/** §6 cell name, verbatim pattern: `Tue 12 Mar 2024: 18,240 tokens, 12 prompts`. */
export function cellName(dayLabel: string, tokensText: string, promptsText: string): string;
/** §6 empty name: `Tue 12 Mar 2024: no activity`. */
export function cellNameEmpty(dayLabel: string): string;
/** `1,901–21.3k tokens` / equal endpoints `58 tokens` (en dash, unit always named). */
export function legendRangeLine(minText: string, maxText: string, unit: string): string;
```

`dayLabel` is `dayDetails.formatDayLabel(day)` (already the §9 "names" form); numbers arrive pre-formatted by the caller (`formatCount` for names — always full per §8.13; `formatCountShort` for legend lines — the shipped tile formatter). `GRID_LABEL` is deleted.

**Geometry additions (`activity.css`)** — px literals follow the shipped reserved-block convention; the tokenPurity scan must accept every one:

| Selector | Rule | Literal status |
|---|---|---|
| `.activity-cell-row` | `display: contents;` | — |
| `.activity-cell` | keeps shipped 12/20 px + gap geometry (explicit `grid-row`/`grid-column` arrive inline from React, same tracks as auto-flow resolved) | unchanged |
| `.activity-legend-row` | `height: 44px; margin-bottom: 16px; padding: 2px; display: flex; align-items: center;` from 768 px; `height: 48px` for coarse pointer; below 768 px `height: 123px` (coarse `127px`), `margin-bottom: 16px`, stacked legend + toggle rows; from 768 `margin-bottom: 24px` | 44/48 = toggle 40/44 + 2 px block padding ×2 (screen §Geometry), numerically equal to `controlHeightCoarse` 44 / `spacing.12` 48 so the shipped parity scan allows them unregistered; 16/24 = `spacing.4`/`spacing.6`, 2 = `focusRingWidth` — verbatim tokens; **123 and 127 register in `tokenPurity` with the screen-Geometry derivations** (legend 71 + `spacing.2` 8 + toggle 40/44 + 2×2 padding) |
| `.activity-legend-swatch` | `width/height 12px; border-radius 2px;` | `heatCellFine`, `radius.cell` verbatim |
| `.activity-legend-range`, `.activity-legend-end` | `font-size 14px; color: var(--a-muted);` gaps `spacing.1` 4 / `spacing.2` 8 | verbatim tokens |
| `.activity-table-toggle` | §5 secondary button: `height 40px` (coarse `44px`), `border 1px solid var(--a-border-strong)`, `border-radius 6px`, `:focus-visible` 2 px ring 2 px offset | `controlHeight`/`controlHeightCoarse`/`radius.md`/`focusRingWidth`/`focusRingOffset` verbatim |
| `.activity-table-scroll` | `overflow-x: auto; padding: 2px;` + `:focus-visible` ring (§5 Data table ring; container stays 2 px padding so the ring is never clipped, §8.4) | verbatim |
| `.activity-table` (≥ 768) | `min-width: 728px; border-collapse: collapse;` cells `padding-inline: 16px; padding-block: 8px; font-size: 14px; line-height: 1.5;` → 21 + 16 = **37 px rows naturally**; row separator `1px solid var(--a-border)`; Date column `position: sticky; left: 0; background: var(--a-surface);` cells `white-space: nowrap` | **728 registers in `tokenPurity`** (sum of the screen's per-column minimums: 93 + 100 + 110 + 65 + 120×3); 16/8/14/1 are token or unitless values |
| `.activity-table-block` (rebuild) < 768 | `tbody tr { display: block; }` pair-line styles (label sm muted real text, value sm text); header row `activity-sr-only`; **no horizontal scroll** (the page keeps its single scroll direction, §8.12) | — |
| removed | the dead `.activity-grid-scroll:focus-visible` rule (container tab stop gone) and `GRID_LABEL` | — |

The table block's height is **not** reserved: opening it is user-initiated growth (screen Geometry: the no-shift contract covers automatic state changes only); every block below keeps its own height.

## Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| **Roving Tabindex** (APG widget mechanics — the shipped `MeasureToolbar` radiogroup precedent at cell scale) | 366 cells must not each be an announced tab stop, yet every cell must be reachable and Enter-pinnable (§6, AC-1) | `ActivityGrid` cells: exactly one `tabIndex 0` (the `activeDay`-derived cell), all others `-1`; one delegated keydown moves focus and swaps the pair; `gridKeyboard` owns the movement maths purely | Full-tab grid (366 tab stops — §6 explicitly rejects it: "should not each be an announced tab stop"); keep the container as tab stop + programmatic focus only (fails AC-1 — the AT never reads per-cell names while arrows move a virtual cursor it does not own) | One tab stop in or out; movement keys `preventDefault`-ed (no page scroll, AC-2's `scrollY` pin); the roving pair is pure state so re-renders and the US-9 measure switch preserve the active cell for free (UI-7) |
| **Presentable Model** (reused from US-11 `statusBand` / US-9 `splits`) | Legend ranges and table rows are derivations; computing them in JSX makes them untestable without React and lets them drift from `levelFor` | `legendModel.legendRanges` (partitions cells **with** `levelFor` itself — bucket identity by construction), `dayTable.buildTableRows` (sums, unique lists, display text precomposed); `ActivityLegendRow`/`ActivityDataTable` only render resolved values | Branching/formating inside the components (four quartile lookups in JSX could disagree with the grid's shading; AC-3's row-equals-payload test would need React to state anything) | Three fast pure-module suites carry AC-3/AC-5's data truths; the components stay literal-free (copy via `activityCopy` composers, colour via facade custom properties) |
| **Delegated handler** (reused from US-7's single handler set on `.activity-cell-grid`) | One keydown across ≤ 366 cells without 366 listeners, behind one validation gate | The new `onKeyDown` joins the shipped `pointerover/focus/click` set; target resolves through `dayFromEvent` (`closest('.activity-cell')` + `isValidYmd`) | Per-cell `onKeyDown` props (366 closures re-created per render; unvalidated target paths) | One place gates hostile DOM; the key→focus mapping stays pure and testable (`gridKeyboard`) |
| **Null Object** (reused from US-6/7/9/11) | Missing buckets and missing nodes must produce honest renders, never `undefined` branches or `body` focus | `LegendRange {min:null,max:null}` renders the `–` glyph (the §5 tile placeholder — no new copy); `buildTableRows([]) → []` renders caption + header over an honest empty tbody; `nextCellIndex` returns `current` at edges; `focusActiveGridCell` no-ops when no cell carries the roving stop | Throwing on out-of-range (would surface console errors, breaking NFR-4's no-console-error gate); `undefined` ranges (would leak `NaN tokens` into the legend) | Total functions; the zero-data and offline states are the same code path as the live one (ADR-5's single-payload promise, checked at the pure boundary) |
| **Composition functions** (shipped `meterName`/`meterFigureAt` convention, extended) | §6 cell names, legend lines and table cells are §9/§6-approved strings + numbers; no component may assemble punctuation (copy-purity gate) | `cellName`, `cellNameEmpty`, `legendRangeLine` in `activityCopy.ts`; purity suite checks the constants against `design-system.md` §9/§6 and the three screen-sourced strings (`GRID_NAME`, `TABLE_CAPTION`, `COL_DATE`) against the owner-approved US-12 screen file | Inline template strings in JSX (the copy-purity suite exists precisely to forbid this) | Names are unit-testable against the §6 examples byte-for-byte; new copy cannot silently enter the bundle |
| Observer / pub-sub | not needed — one keydown path, one section-level Escape listener already shipped | — | An event emitter for pin/focus coordination (US-7's hooks already expose the seam verbatim: "US-12's key handler can drive activate/handleEscape") | — |
| Command | not needed — eight keys map to eight pure index transitions; no undo/queue semantics exist | — | A command object per key (ceremony without benefit) | — |

## Diagrams

The use-case view lives in §Use case (single source — not duplicated here, per review round 1).

```mermaid
sequenceDiagram
    actor V as Keyboard visitor
    participant G as ActivityGrid
    participant K as gridKeyboard
    participant D as useDayDetails
    participant P as DayDetailsPanel
    V->>G: Tab from measure radio
    G-->>V: focus lands on active cell, initially last drawn day
    V->>G: ArrowRight keydown, delegated
    G->>K: nextCellIndex(days, current, key)
    K-->>G: next index, unchanged at a column edge
    G->>G: roving tabindex swap then focus and scrollForPin keeps it visible
    V->>G: Enter keydown
    G->>D: activate(day)
    D-->>P: pinned panel renders date tokens prompts models task types, announced once
    V->>G: Escape keydown bubbles to card handler
    G->>D: handleEscape unpins and closes preview, focus stays on cell
```

```mermaid
sequenceDiagram
    actor V as Visitor
    participant L as ActivityLegendRow
    participant S as ActivitySection
    participant T as ActivityDataTable
    V->>L: Enter on the toggle
    L->>S: onToggleTable
    S->>S: tableOpen true, memo tableRows already derived from the payload
    S->>T: renders block after R-L row, before day-details block
    S-->>V: table appears, toggle reads Hide data table aria-expanded true, focus stays on toggle
    V->>T: Tab reaches the named scroll container
    V->>L: Shift-Tab back, Enter on toggle again
    L->>S: onToggleTable
    S->>S: tableOpen false and tableToggleRef focus, never body
    S-->>V: table unmounts from the DOM, focus returns to toggle, zero requests
```

```mermaid
classDiagram
    class gridKeyboard {
        <<module new>>
        +GRID_NAV_KEYS readonly GridNavKey[]
        +GRID_ACTIVATE_KEYS readonly string[]
        +weekColumnOf(index, startWeekday) number
        +nextCellIndex(days, current, key) number
    }
    class legendModel {
        <<module new>>
        +legendRanges(cells, quartiles, measure) LegendRange tuple
    }
    class LegendRange {
        <<interface>>
        +min number nullable
        +max number nullable
    }
    class dayTable {
        <<module new>>
        +buildTableRows(rows) TableRow[]
    }
    class TableRow {
        <<interface>>
        +day Ymd
        +dateText string
        +inputTokens number
        +outputTokens number
        +prompts number
        +models readonly string[]
        +taskTypes readonly string[]
        +tools readonly string[]
    }
    class ActivityLegendRow {
        <<component new>>
        +ActivityLegendRow(props) Element
    }
    class ActivityDataTable {
        <<component new>>
        +DATA_TABLE_ID string
        +ActivityDataTable(props) Element
    }
    class ActivityGrid {
        <<existing>>
        +focusActiveGridCell(container) void
        -activeDay state
        -onKeyDown delegated
    }
    class ActivitySection {
        <<existing>>
        -tableOpen state
        -tableToggleRef RefObject
        -toggleTable() void
    }
    class levelFor {
        <<existing>>
        +levelFor(cell, quartiles, measure) HeatLevel
    }
    class useDayDetails {
        <<existing>>
        +activate(day) void
        +handleEscape() void
    }
    class dayGrid {
        <<existing>>
        +dayIndex(rows) Map
    }
    legendModel --> levelFor : partitions with the grid bucketing
    dayTable --> dayGrid : dayIndex gates keys
    ActivityLegendRow --> legendModel : renders resolved ranges
    ActivityLegendRow --> ActivityDataTable : aria-controls ids
    ActivityDataTable --> TableRow : renders precomposed rows
    ActivityGrid --> gridKeyboard : resolves focus target
    ActivityGrid --> useDayDetails : activate on Enter or Space
    ActivitySection --> ActivityLegendRow : renders R-L between grid and details
    ActivitySection --> ActivityDataTable : renders only while open
    ActivitySection --> ActivityGrid : focusActiveGridCell after Retry
```

```mermaid
stateDiagram-v2
    [*] --> Collapsed : section ready
    Collapsed --> Expanded : toggle activated, focus stays on toggle
    Expanded --> Collapsed : toggle activated from any focus point, focus returns to toggle
    Collapsed --> Collapsed : measure switch, table absent from DOM
    Expanded --> Expanded : measure switch, same payload re-renders table
    Collapsed --> [*] : reload resets to collapsed (memory only)
```

```mermaid
flowchart TD
    s0(["keydown inside cell grid"]) --> r1{"dayFromEvent resolves a valid cell?"}
    r1 -- "no" --> bub["let it bubble"]
    r1 -- "yes" --> k1{"key in GRID_NAV_KEYS?"}
    k1 -- "yes" --> n1["preventDefault, nextCellIndex, swap roving tabindex, focus, keep visible via scrollForPin"]
    k1 -- "no" --> k2{"key in GRID_ACTIVATE_KEYS?"}
    k2 -- "yes" --> a1["preventDefault (Space scrolls), controls.activate(day)"]
    k2 -- "no" --> bub
    n1 --> fin(["focus stays in grid, zero requests"])
    a1 --> fin2(["US-7 pin path, zero requests"])
```

## Data model

**No database schema delta.** `activity.db` (`usage_event`, `import_run`), the API contract and the `localStorage` cache (`activity.payload.last-12m`) are untouched — the table renders the already-parsed payload (ADR-5, AC-3's "same single payload"), and the disclosure state is deliberately **not** persisted (screen Interactions: "Page reload — table collapsed … no persisted UI state"). No new stored key ships with this story; the schema tests from US-11 stay valid untouched.

Client-memory derived shapes (not persisted):

| Shape | Fields | Derivation |
|---|---|---|
| `TableRow` | `day`, `dateText`, `inputTokens`, `outputTokens`, `prompts`, `models[]`, `taskTypes[]`, `tools[]` | `dayIndex`-gated grouping of `ActivityGroupRow[]` by `day_local`, newest first; sums are plain integer sums; lists are unique first-occurrence (BR-1 allow-list fields only — no payload field beyond the seven `ActivityGroupRow` columns feeds the table) |
| `LegendRange` (×4) | `min`, `max` (null = `–`) | min–max of `measureValue(cell, measure)` over cells where `levelFor(cell, quartiles, measure) === level`; level 0 is the fixed `None` line, not a range |

Migration notes: none — no stored shape changes.

## Error handling and edge cases

| Case | Handling | Visible result |
|---|---|---|
| Arrow into a column with no same-weekday cell (partial first/last week) | `nextCellIndex` clamps to that column's last drawn cell (Never invents a day) | Focus stops at the column bottom/top |
| ArrowUp from the column top / ArrowDown from its bottom | returns `current`; key still `preventDefault`-ed | focus stays put; page never scrolls |
| PageUp/PageDown past the range ends | clamp to first/last drawn day (after `addMonths`' own month-end clamp — 2026-03-31 PageUp lands 2026-02-28) | focus jumps to the range edge |
| `nextCellIndex` fed an out-of-range index | `RangeError` (dayGrid `toParts` precedent) — unreachable in-app: `current` always comes from `indexOf` of an `isValidYmd`-resolved cell | — (bug surfaces loudly in tests, never silently) |
| Empty trailing weekday (last week) | its `role="row"` wrapper is not emitted | axe `aria-required-children` clean; grid looks as today |
| Enter/Space pressed on the scroll container or legend | no cell resolves through `dayFromEvent` → handler ignores | nothing (container tab stop no longer exists anyway) |
| Space on a cell | `preventDefault` before `activate` | cell pins; page does not scroll |
| Re-Enter on the already-pinned cell | `controls.activate` keeps US-7's toggle semantics | second press unpins (same as click) |
| Measure switch while a cell is focused | `activeDay` is state keyed on the drawn-day set only | active cell and table (when open) persist; single US-9 announcement (UI-7) |
| `rows: []` | all cells empty → `legendRanges` four × `{null,null}`; `buildTableRows → []`; toggle still renders | legend `None` + four `–`; table opens to caption + header, honest empty tbody |
| Offline (cached payload) | memo derives from the parsed cached rows | legend ranges from cached quartiles; table = cached data (AC-3, ADR-5) |
| Unavailable (no copy) / loading | R-L renders as the reserved-empty div; the disclosure branch never mounts | fixed height kept (UI-9); no toggle to get stranded |
| Toggle collapsed while focus sits on the table scroll container | collapse always re-focuses the persistent `tableToggleRef` | focus on the toggle, never `body`/null (UI-6) |
| Toggle activated twice rapidly | state flip + focus on a persistent node — no timers, no requests | idempotent per activation; `aria-expanded` matches |
| Retry (US-11) succeeds with the table previously open | focus effect runs the same `focusActiveGridCell`; `tableOpen` is independent state | focus lands on the active cell; table state unaffected |
| `focusActiveGridCell` finds no roving cell (skeleton mid-retry) | no-ops | focus never thrown to `body` |
| Rows with malformed `day_local` | `dayIndex` drops them from the table; the grid already labels those days as empty cells | absent from the table, labelled in the grid (AC-3's empty-day rule holds by construction) |
| Hostile crafted `data-day` values | every selector built from an `isValidYmd`-proven value (the `getAnchor` precedent); `focusActiveGridCell` uses a fixed selector | no attribute interpolation possible |
| StrictMode double render | roving state is derived, no effects arm timers; disclosure has no effects at all | no focus stealing on first ready paint (asserted) |
| `prefers-reduced-motion` | keep-in-view is direct `scrollLeft` assignment (never animated) | identical in every motion mode (UI-8) |
| 360 px | table stacks into pair-lines; page keeps one scroll direction | §8.12 satisfied for the new block |

## Security and privacy

- **BR-1/NFR-5:** the table renders only the seven `ActivityGroupRow` fields through React text children (no `dangerouslySetInnerHTML`, no attribute interpolation beyond the isValidYmd-gated selector); `Models`/`Task types`/`Tools` cells show exactly what the payload allow-lists. The marker fixture (`FIXTURE_MARKER`) DOM-scan convention covers any new rendered text (spec task 12's full-suite gate).
- **No new storage:** disclosure + active cell are component memory only — no `localStorage` write, no new key, so the cache's NFR-5 surface is unchanged.
- **No new network path:** every flow is zero-request (fetched-payload derivations); the request policy in `useActivity` is untouched (US-5 rate-limit posture intact).
- **Focus policy is passive:** `focusActiveGridCell` and the toggle focus never log, never read attacker-controlled attributes into selectors.
- **axe in Playwright injects only the vendored `axe-core` bundle** from the repo's own node_modules via `addScriptTag` — no remote script, no new dependency.
- Tests use generated fixtures only (existing `example/*` and `fixture-tool-*` naming); no DOM snapshot contains real data.

## Test strategy

| Level | What it covers | Mocked / stubbed |
|---|---|---|
| Unit (pure, `gridKeyboard.test.ts`) | The §6 key map exhaustively: both columns of partial first/last weeks, every weekday row, Home/End per column position, PageUp/PageDown month clamps incl. 29 Feb/31 Mar families, activate-key sets | nothing — a synthetic contiguous `enumerateDays` array + fixture range start weekdays |
| Unit (pure, `legendModel.test.ts`) | Ranges equal the days `levelFor` assigns (cross-checked against an independent quartile recomputation), single-day levels → equal endpoints, fewer-than-four active days (rank buckets), `rows: []` → all-null both measures, measure switch changes ranges instantly | nothing |
| Unit (pure, `dayTable.test.ts`) | Rows = fixture sums grouped by `day_local` (AC-3), newest first, empty days absent, malformed `day_local` dropped, unique first-occurrence lists incl. `tools` | nothing |
| Component (RTL, `KeyboardGrid.test.tsx`) | **AC-1:** exactly one `tabindex="0"` (initially last drawn day); arrow events move focus and swap the pair; Enter pins → panel shows date, input, output, prompts, models, task types + announcement; Escape unpins; §6 cell names byte-exact incl. `… : no activity`; container has no `tabindex`; measure switch preserves the active cell (UI-7) | `fetch` spy (`global.fetch = jest.fn()`) to prove zero requests during navigation; real `useDayDetails` via a host component; `matchMedia('(pointer: fine)')` mocked true as the shipped tests do |
| Component (RTL, `ActivityLegendRow.test.tsx` / `ActivityDataTable.test.tsx`) | **AC-5:** legend text for both measures + `rows: []` (`None`, four `–`, unit in every line, `formatCountShort` boundary fixtures); **AC-3:** table rows vs fixture-derived values, seven headers, `th scope`, caption, no row for empty days; toggle `aria-expanded`/`aria-controls`-only-when-open pair; collapse focus-return with `document.activeElement` on the container; jest-axe zero violations on both components | fetch spy; classlist/attribute queries; `jest-axe` per the US-9 task-2 convention |
| Unit (token scan, `contrastTokens.test.ts` + extended `tokenPurity`/`activityCopy`) | **AC-4 token leg:** WCAG relative-luminance ratio ≥ 3.0 for `heat.level1…4` vs `color.surface`; level 0's documented exemption is pinned (its ratio is asserted **below** 3 and the exemption is the flows OQ-3 owner confirmation — recorded, never silently skipped); R-L heights 123/127 and table 728 registered with derivations; new strings verbatim in §9/§6 or the approved US-12 screen file | reads `docs/ux/tokens.json` + `docs/ux/design-system.md` + the approved screen file |
| E2E (Playwright, `keyboard-table.spec.ts`) | **AC-1/AC-2:** Tab/Shift-Tab/arrows-only walkthrough of the full control set (measure radios, band Retry when present, grid cells, toggle, table container, day-details close, split viewports/disclosures) — each control focused once per cycle with non-empty accessible name and visible indicator, activation works, focus exits, `page.mouse`/`tap` never called, `window.scrollY` pinned; arrow sweep visits every drawn cell in `day_local` order; Enter pins the §6 facts. **AC-3:** opened-table rows diffed against the fixture payload computed test-side. **AC-4:** axe run over the whole `.activity-section` with splits+totals+table expanded via `page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })` → 0 critical/serious. **UI-9:** R-L height 44/48 px ≥ 768 and 123/127 px below at 1440/700/360, identical across the six states. **UI-8:** active-cell fully visible after arrow focus, `scrollY` unchanged | `/activity` route-intercepted with `fixturePayload()`/`splitsFixture()`/`emptyRowsFixture()` (offline legs reuse the US-11 `page.route` + seeded `localStorage` helpers); no server data |
| Manual (user) | **AC-6:** owner keyboard-only walkthrough of the whole flow at desktop and 360 px on a seeded scratch database + Lighthouse accessibility ≥ 90 on the home route; the repo's `npm run lighthouse` is a stub, so the owner runs the audit in the browser and reports agreement and the score only | — |

**Acceptance-criteria verification map:** AC-1 → KeyboardGrid RTL + e2e walkthrough (rows 1); AC-2 → e2e walkthrough + focus rings (rows 6); AC-3 → dayTable/dayDataTable unit+RTL diff and the e2e fixture diff (rows 3, 5, 6); AC-4 → contrastTokens unit + Playwright axe + tokenPurity registrations (rows 5, 6); AC-5 → legendModel unit + ActivityLegendRow RTL both measures + zero rows (rows 2, 5); AC-6 → Manual (user) row + the size-report/`npm test`/full-e2e gate.

## Deviations from architecture

None. No new component, dependency, data store or deployment change; no ADR or NFR is broken. The story's own "Design needed: yes" is honoured (grid keyboard-navigation pattern, table-alternative component, legend model — all new interaction patterns inside the existing "Activity section" component, per the ownership rules: classes, interfaces, feature-logic flowcharts and the test strategy are tech-lead artifacts).

Recorded owner-side amendments (owner-owned files, not edited here): US-11's approved spec wording "focus the grid scroll container" after Retry success is superseded by the approved screen's OQ-U12-2 (**focus the grid active cell**) — implemented in `ActivitySection`; the US-9 UX screen's sentence placing the toggle at the card bottom (`docs/ux/screens/US-9-measure-switch-and-splits.md`) is stale per OQ-U12-7 — the R-L row placement (flows SCR-4) is authoritative; the level-0 contrast exemption (flows OQ-3) is owner-confirmed per the screen change log and is pinned by test, not assumed.

## Open questions

None blocking. Assumptions carried: the 728 px table min-width is the screen Geometry table's column-minimum sum (registered in `tokenPurity` with that derivation); §9's asymmetric toggle pair is shipped exactly as approved; `GRID_LABEL` deletion (no remaining consumer) is the screen's "label retired with the container tab stop".

## Change log

| Change | Reason |
|---|---|
| Initial version | Per-story design from the approved story + approved US-12 screen (all 7 screen OQs owner-approved); three tech-lead decisions adopted with owner sign-off in-session: row-major `display: contents` grid wrappers, standalone `dayTable.ts` (US-7 `DayDetail` untouched), axe-core injected via `addScriptTag` (no package.json change) |
| Review round 1 (FIX → fixed) | R1 spec AC-3 restored the dropped "to assistive tech" clause (story-byte-exact now); R2 `ROW_TOOLS = 'Tools'` added as the 10th new string — the shipped `activityCopy.ts` never exported it (design had claimed it existed); R3 "four shipped e2e geometry suites" corrected to the five activity specs (tasks 9/12); R5 NFR-1 measurement citations moved spec task 11 → 12; R6 R-L 44/48 derivation re-cited to the screen's toggle + block-padding formula; R7 the stale US-9 toggle sentence attributed to its UX screen file; R9 class diagram declares `dayGrid` and the duplicated use-case flowchart was removed (single source in §Use case) |
