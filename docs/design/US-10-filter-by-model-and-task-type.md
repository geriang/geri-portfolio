# US-10 design: Filter by model and by task type

Status: approved (owner, 2026-12-29)

## Story and traceability

- Story: `docs/product/stories/US-10-filter-by-model-and-task-type.md` (Status: approved, Type: frontend). Branch: `agent/us-10-filter-by-model-and-task-type`.
- UX: `docs/ux/screens/US-10-filter-by-model-and-task-type.md` (Status: approved (owner, 2026-12-28); the four start-gate decisions and all ten UX OQs stand as recorded with their suggested defaults accepted — owner change log), wireframe `docs/ux/wireframes/US-10-filter-by-model-and-task-type.html`, `docs/ux/design-system.md` §5 (Select, Filter chip, Button (secondary), Notice), §6, §7, §8.4–8.8/8.12/8.13, §9, `docs/ux/tokens.json` (no new entry — the screen's § Tokens lists existing token paths), `docs/ux/flows.md` F-4 and A-7.
- FR: FR-10, FR-11, FR-7 (streaks follow the filter), FR-14 ("Uncategorised" as an ordinary value). FR-2/3/5/6/8/9 are re-rendered under the filter, not newly delivered. BR: BR-1, BR-4, BR-5, BR-6. NFR: NFR-1 (+30 KB gzip), NFR-9. ADR: ADR-5 (client-side transformation of the one loaded payload; the response cache keeps holding the unfiltered copy).
- **Component: "Activity section"** — the single row of the architecture Components table (`docs/architecture/architecture.md`); every module below lives inside that one component. The table carries no `CMP-<n>` IDs; the row is cited by name (US-7/US-9 design precedent). No new component, no new dependency between components, no new data store, no deployment change.
- **Based on: `agent/ux-screens-us10` `48e0458`** — tree byte-identical to `origin/main` `7606327` (`git diff` empty; owner-approved to design on this checkout — `origin/main`'s tip is this UX branch's own merge commit, so the trees match exactly).
- Builds on merged US-4/US-23 (payload + `models` metadata), US-6 (section/grid/reserved blocks/copy discipline), US-7 (panel + zero-day state), US-8 (parameterised `computeTotals`/`computeStreaks` — the "US-10 re-confirmation" row in its notes), US-9 (`measure.ts`, splits, the one polite status region), US-11 (`useActivity`/cache — untouched), US-12 (legend rows, table, tab-stop discipline). Story "Design needed": yes — the filter control pair, the active-filter state module every figure component consumes, and the no-match branch.

## Analysis

### Domain concepts

- **FilterState** — the visitor's at-most-one-value-per-dimension choice: `{ model: string | null, taskType: string | null }` (screen § Filter state). `"All"` is the `null` state of a dimension, never a payload string; the option carries `value=""`. Comparison is byte-equal `===` on payload strings — no trimming, casing, sorting or normalisation anywhere (BR-5/BR-6; the US-8/US-9 no-`new Date(`/no-`Intl.` posture extends to filter values).
- **Filtered rows** — the single derivation: `applyFilter(state.payload.rows, filter)` computed once in the section's existing `model` `useMemo`; every consumer (grid cells + quartiles, legend ranges, totals, streaks, both splits, day preview, pinned panel, table rows) takes that one set. The served rows are never mutated (display-only transformation; US-11's cache stays the unfiltered response).
- **Option lists ≠ row enumeration** — the selects render `metadata.models` / `metadata.taskTypes` verbatim plus the `All` option (AC-1/AC-2 literal reading, UX OQ-U10-6 default): a listed value with no rows is selectable and yields the no-match view. US-9's splits keep their rows ∩ metadata enumeration — a deliberate, owner-accepted asymmetry.
- **Streak bounds are filter-invariant** — `computeStreaks(filteredRows, { from, to, asOf })` keeps the period's metadata bounds and `asOfDate`; only the row set narrows. `day_local` stays the sole grouping authority (AC-4, BR-4): the US-8 helper is reused verbatim, no timestamp re-parsing anywhere (ADR-5 rows carry no instants).
- **Quartile rescale (owner start-gate decision 2)** — the shading levels and US-12's legend range lines recompute over the filtered active-day totals for the current measure: `computeQuartiles` + `legendRanges` are already input-agnostic, they simply receive filtered cells. §6's per-level min–max lines make the basis self-disclosing; no legend note is added.
- **No-match** — `isFilterActive(filter) && state.payload.rows.length > 0 && filteredRows.length === 0`. A `rows: []` payload is US-11's "No data yet" territory and must never raise R-M (screen R-M trigger boundary).
- **Pinned day persistence (owner start-gate decision 3)** — `pinnedDay` survives every filter change; the panel re-renders from the filtered details map and falls back to US-7's zero state via the existing `detailFor` Null-Object. The pin's outline stays on the (level-0) cell — the grid already draws it from `pinnedDay`.
- **One announcement per action, one region (owner start-gate decision 4)** — US-9's single `<p role="status">` region carries the filter strings too. The mechanism (UX OQ-U10-5, "the mechanism is design's"): a one-shot `muted` flag silences the US-7 panel's `aria-live` region during a filter-driven re-render, and the R-M notice's `role="status"` is decided once at mount — silent when a filter action mounted it, live when a US-11 Retry settle did.
- **Retry keep-and-clear (UX OQ-U10-8)** — after a successful Retry, a filter value no longer listed in the new payload's metadata is pruned before render (never a stale-filter flash) and announced with `Filters reset: … is not in the latest data.`; focus follows US-12 OQ-U12-2 (grid active cell — the existing Retry focus effect, no new code).

### Responsibilities

US-10 alone: the `FilterState` value + its pure operations (`activityFilter.ts`), the R-F select block, the R-C chip band, the R-M notice, the filtered-row injection point in the section's `model` memo, the filter/clear/chip handlers with their focus rules, the single-region filter announcements and their suppression, the Retry prune, the new `activityCopy` constants/composers, the new CSS blocks at the screen's pinned heights, and the test layers that pin all of it.

**Not here** (story Out of scope): server-side filtering or query params (`useActivity`/`activityCache` untouched — the cache keeps holding the unfiltered response), tool filter (US-20), earlier-period behaviour under filters (US-19), URL/storage persistence, classifier/payload changes, re-styling beyond the screen's blocks, US-11's Retry outside the fetch-spy window.

### Reuse of existing code

| Need | Reuse | File |
|---|---|---|
| Parameterised aggregation | `computeTotals(rows)`, `computeStreaks(rows, bounds)` — the row-set parameter US-8 left for this story | `summaryStats.ts:56,104` |
| Per-day both-series cells | `buildDayCells(range, rows)` — pass filtered rows; gap days fill `isEmpty` as today | `dayGrid.ts:168` |
| Quartiles + level contract | `computeQuartiles(readonly number[])`, `levelFor` unchanged — filtered input only | `intensity.ts` |
| Legend ranges | `legendRanges(cells, quartiles, measure)` — rescale for free; `quartiles === null` → four `–` lines + `None` (US-12 glyph) | `legendModel.ts:30` |
| Splits over any row set | `computeSplits(rows, metadataValues, dimension, measure)` — "US-10 will pass a filtered row set" comment at `splits.ts:70` | `splits.ts:84` |
| Day preview + pinned panel | `buildDayDetails(rows)` + `detailFor` Null-Object zero state | `dayDetails.ts:56,97` |
| Table rows | `buildTableRows(rows)` | `dayTable.ts:47` |
| Streak bounds triple | existing `{ from: range.from, to: range.to, asOf: metadata.asOfDate ?? range.to }` — filter-invariant | `ActivitySection.tsx:128` |
| Reserved-block + loading pattern | `model === null ? <div className="…" /> : <Control …/>` exactly as R-T ships | `ActivitySection.tsx:203` |
| Single polite region | US-9's `announcement` state + trailing `<p role="status" className="activity-sr-only">` — reused, not extended with a second region | `ActivitySection.tsx:298` |
| No-op guard | `selectMeasure`'s early-return pattern for the re-select case | `ActivitySection.tsx:154` |
| Lent-ref focus restore | US-12 `tableToggleRef` posture — the section owns the select refs | `ActivitySection.tsx:168` |
| Full-figure formatting | `formatCount` (announcements are full with separators, §8.13) | `dayDetails.ts:120` |
| Unit words | `TOKEN_UNIT` / `PROMPT_UNIT_PLURAL` from US-9/US-8 copy | `activityCopy.ts` |
| Icons (decorative) | `XMarkIcon`, `InformationCircleIcon` from shipped `@heroicons/react` | `DayDetailsPanel.tsx:73` precedent |
| Status-info surface | `statusColor('info')` already in `SECTION_VARS` (US-11) | `ActivitySection.tsx:67` |
| Test helpers | fetch spy (`global.fetch = jest.fn()`), fixture-module payload, `jest-axe`, e2e `page.route` + geometry `sampleBlock` pattern | `__tests__/OfflineFallback.test.tsx`, `tests/e2e/*` |

**No new runtime or dev dependency.** `activityTypes.ts`, `useActivity.ts`, `activityCache.ts`, `activityFailure.ts`, `bandModel.ts`, `gridKeyboard.ts`, `dayGrid.ts`, `intensity.ts`, `splits.ts`, `summaryStats.ts`, `dayDetails.ts`, `dayTable.ts`, `legendModel.ts` and the backend are all untouched.

### Impact analysis (files and modules)

| File | Change |
|---|---|
| `frontend/src/components/activity/activityFilter.ts` | **new** — pure `FilterState`, `applyFilter`, guards, stats, prune (clock/locale/DOM-free) |
| `frontend/src/components/activity/activityCopy.ts` | new constants + announcement composers (byte-exact from the screen's Content/microcopy tables) |
| `frontend/src/components/activity/FilterToolbar.tsx` | **new** — R-F: two labelled native selects (presentational) |
| `frontend/src/components/activity/ActiveFilterChips.tsx` | **new** — R-C: chip list + Clear filters (presentational) |
| `frontend/src/components/activity/NoMatchNotice.tsx` | **new** — R-M: info notice with Clear filters (presentational, mount-pinned role) |
| `frontend/src/components/activity/ActivitySection.tsx` | `filter` + `muted` state; filtered rows into the `model` memo; five handlers; prune effect; renders R-F/R-C/R-M in DOM order; panel `live` prop |
| `frontend/src/components/activity/DayDetailsPanel.tsx` | gains `live: boolean` prop → `aria-live={live ? 'polite' : 'off'}` (default path unchanged) |
| `frontend/src/components/activity/activity.css` | new blocks `.activity-filter-block`/`-field`/`-label`/`-select`, `.activity-chip-band`/`-list`/`-chip`/`-label`/`-remove`, `.activity-clear-filters`, `.activity-notice(--info)` at the screen's pinned heights per (width band, pointer) |
| `frontend/src/components/activity/__fixtures__/activityFixture.ts` | new builders: screen wireframe payload, hostile AND fixture, day_local-adjacency streak fixture |
| `frontend/src/components/activity/__tests__/activityFilter.test.ts` | **new** — pure unit suite + BR-4 zero-tolerance source scan |
| `frontend/src/components/activity/__tests__/ActivityFilters.test.tsx` | **new** — RTL section suite (UI-1…UI-10) |
| `frontend/src/components/activity/__tests__/activityCopy.test.ts` | extended — new constants scanned byte-exact against the screen doc (US-12 `GRID_NAME` pattern) |
| `frontend/src/components/activity/__tests__/tokenPurity.test.ts` | extended — the new class names registered for the 2 px ring-room padding + 1 px borders (US-9 toolbar / US-12 R-L allowance); no new token |
| `frontend/tests/e2e/filters.spec.ts` | **new** — geometry (UI-13), keyboard (UI-11), axe + marker scan (UI-12) |
| `frontend/tests/e2e/keyboard-table.spec.ts` | expected unchanged (filtering is never activated there; the chip band renders reserved-but-empty, adding no tab stop) — verify, touch only if red |

Coupling/cohesion: `activityFilter.ts` depends only on `ActivityGroupRow`/`ActivityMetadata` types, `Measure`, `isValidYmd` and nothing else — no copy, no DOM, no React (mirror of `splits.ts`). Announcement composition lives only in `activityCopy.ts` composers (copy-module-only rule, US-6/AC-4 precedent); the section composes call-sites, components render props. The `muted` flag is section-internal; components receive a plain `live: boolean` and stay presentational. The single `model` memo remains the only derivation point (US-6/7/8/9 convention) — adding `filter` to its keyset is what makes "no component shows a stale unfiltered figure" structural rather than per-component discipline.

### Risks

- **Announcement suppression is commit-ordered.** RTL cannot hear assistive tech; the mechanism is verified by DOM posture (notice role pinned at mount, panel `aria-live` off in the mutating commit, exactly one `[role="status"]` region carrying the action string in settled DOM) plus the owner's keyboard pass (AC-8/UI-16). Mitigated by pinning each piece in its own focused test.
- **Regression surface.** The memo now feeds seven consumer blocks from a filtered set; every prior figure test (US-6 loading pin, US-7 panel, US-8 tiles, US-9 splits + `Showing tokens/prompts` pins, US-11 cache-write equality, US-12 legend + tab-stop list) is the safety net — all must stay green untouched.
- **Hostile fixture adequacy.** If any listed surface coincidentally equals its unfiltered value, AC-3 fails to detect a forgotten filter; the test asserts the not-equals pair for every surface (AC-3's own wording) and the fixture gains a row until all pairs differ.
- **Pixel-exact reserved heights.** 69/73/150/158 px and 44/48/76/100 px are pinned by the e2e geometry suite; CSS must derive from the screen tables (ring-room padding on the blocks), not approximate.

## Use case

- **Actor:** Visitor (no login, BR-2).
- **Goal:** see how much of the recorded usage belongs to one model and/or one kind of work, across every figure of the section, without any new request.
- **Preconditions:** the section is ready (live or US-11 cached payload) and `metadata.models` / `metadata.taskTypes` are non-empty (else the selects render disabled with `All` only).
- **Main flow:** 1) Visitor opens the Model select (Tab/type-ahead/arrows) and commits a value M (Enter or click). 2) Section sets `filter.model = M`, recomputes the filtered rows once, re-renders grid, legend, totals, streaks, splits, preview, panel and table from them. 3) The chip band shows `Model: M` + Clear filters. 4) One announcement appears in the single polite region. 5) Visitor repeats on Task type T — both filters combine with AND. 6) Visitor removes a chip (x) or activates Clear filters; focus lands on the Model select; unfiltered figures return.
- **Alternative flows:** A1 re-selecting the current value is a no-op (no recompute, no announcement, no duplicate chip). A2 selecting `All` clears that dimension only. A3 a combination matching zero rows shows the all-level-0 grid + the info no-match notice owning the sole Clear filters button (band's is suppressed) + zero-state tiles/splits/table; Clear restores unfiltered figures and announces. A4 a day pinned across a filter change keeps its outline and renders US-7's zero state when no matching row survives. A5 a successful Retry prunes filter values absent from the new metadata and announces the reset line; focus follows US-12 OQ-U12-2.
- **Postconditions:** every figure equals the value derived from the filtered rows (or the unfiltered set after a clear); 0 added network requests; stored payload and localStorage cache byte-identical to the unfiltered response; `FilterState` never persisted.
- **Linked acceptance criteria:** AC-1…AC-8 (story), UI-1…UI-16 (screen).

```mermaid
flowchart LR
    visitor([Visitor])
    subgraph System["Activity section (client-side, ADR-5)"]
        uc1(["UC-1 Filter by one model (FR-10)"])
        uc2(["UC-2 Filter by one task type (FR-11, FR-14)"])
        uc3(["UC-3 Combine both with AND (flows A-7)"])
        uc4(["UC-4 Read filtered streaks (FR-7, BR-4)"])
        uc5(["UC-5 Recover from no-match (flows F-4)"])
        uc6(["UC-6 Keep filters honest across Retry (OQ-U10-8)"])
    end
    visitor --- uc1
    visitor --- uc2
    visitor --- uc3
    visitor --- uc4
    visitor --- uc5
    visitor --- uc6
```

| UC | Use case | Actor | Traces to |
|---|---|---|---|
| UC-1 | Filter all figures by one model, options = `All` + `metadata.models` verbatim | Visitor | FR-10, BR-5, AC-1, UI-2/UI-3 |
| UC-2 | Filter all figures by one task type incl. `Uncategorised` as an ordinary option | Visitor | FR-11, FR-14, BR-6, AC-2 |
| UC-3 | Both dimensions at most one value each, AND-combined, no stale unfiltered figure anywhere | Visitor | FR-10/11, flows A-7, AC-3, UI-4 |
| UC-4 | Current/longest streaks follow the active filter over `day_local` only | Visitor | FR-7, BR-4, AC-4, UI-5 |
| UC-5 | No-match notice + one Clear filters restoring unfiltered figures, keyboard-operable | Visitor | flows F-4, AC-6, UI-7 |
| UC-6 | Retry keep-and-clear with the reset announcement | Visitor | OQ-U10-8, AC-7 (announcement posture) |

## Design

### Components and responsibilities

| Module | Responsibility | Existing or new |
|---|---|---|
| `activityFilter.ts` | The `FilterState` vocabulary and every pure operation over it: AND filtering, active/no-op/no-match predicates, announcement stats, Retry prune | new |
| `activityCopy.ts` | The new strings + composers; sole source of UI text | existing (extended) |
| `FilterToolbar.tsx` | R-F: render two `<label for>` + `<select>` pairs from verbatim metadata; disabled at an empty list; emit `string | null` | new |
| `ActiveFilterChips.tsx` | R-C: at most two chips (Model first) with untruncated AT text, Clear filters when `showClear` | new |
| `NoMatchNotice.tsx` | R-M: info notice, message, Clear filters; role pinned at mount | new |
| `ActivitySection.tsx` | Owns `filter` + `muted`; injects `applyFilter` into the one memo; five handlers with focus rules; prune effect | existing (extended) |
| `DayDetailsPanel.tsx` | Renders `aria-live` from the `live` prop; everything else unchanged | existing (extended) |

The filtered set is derived **once**: `model = useMemo(..., [state, measure, effectiveFilter])` computes `rows = applyFilter(state.payload.rows, effectiveFilter)` first and feeds it to `buildDayCells` (then per-measure `computeQuartiles` over filtered active cells, unchanged filter `!cell.isEmpty && measureValue(cell, measure) > 0`), `buildDayDetails`, `computeTotals`, `computeStreaks` (bounds triple unchanged), both `computeSplits` (allow-list = full metadata lists), `buildTableRows`. Option lists and the US-11 cache read the **unfiltered** payload — the only two places any component may touch `state.payload.rows` directly.

### Interfaces

```ts
// activityFilter.ts — pure: no DOM, no React, no clock, no locale (zero-tolerance scan).
export interface FilterState {
  readonly model: string | null;      // null ⇔ "All"
  readonly taskType: string | null;
}
export const UNFILTERED: FilterState;                       // { model: null, taskType: null }
export type FilterDimension = 'model' | 'taskType';

export function isFilterActive(filter: FilterState): boolean;
/** New array; identity (same reference) when unfiltered. Byte-equal === on payload strings. */
export function applyFilter(rows: readonly ActivityGroupRow[], filter: FilterState): readonly ActivityGroupRow[];
/** True ⇔ re-selecting the shown value (container no-ops, US-9 selectMeasure posture). */
export function filterChangeIsNoop(
  filter: FilterState, dimension: FilterDimension, value: string | null,
): boolean;
/** R-M trigger: filter active AND served payload has rows AND filtered set is empty. */
export function isNoMatch(
  servedRows: readonly ActivityGroupRow[],
  filteredRows: readonly ActivityGroupRow[],
  filter: FilterState,
): boolean;
export interface FilterStats {
  /** distinct valid-day day_locals with ≥ 1 matching row (screen microcopy rule). */
  readonly activeDays: number;
  /** Σ measure over matching rows: tokens = Σ(input+output), prompts = Σ prompt_count. */
  readonly figure: number;
}
export function filterStats(rows: readonly ActivityGroupRow[], measure: Measure): FilterStats;
/** Render-time prune (never a stale-filter flash): drop dimensions whose value left metadata. */
export function pruneFilter(filter: FilterState, metadata: ActivityMetadata): FilterState;
/** Vanished values in chip order: Model first, then Task type. */
export function removedFilterValues(filter: FilterState, metadata: ActivityMetadata): readonly string[];
```

```ts
// activityCopy.ts — additions (values byte-exact from the approved screen tables).
export const MODEL_FIELD_LABEL = 'Model';
export const TASK_FIELD_LABEL = 'Task type';
export const FILTER_ALL = 'All';
export const CLEAR_FILTERS = 'Clear filters';                         // §5/§7/§9 verbatim
export const NO_MATCH_MESSAGE = 'No activity matches these filters.'; // §9 verbatim, full stop
export const ACTIVE_FILTERS_LIST = 'Active filters';                  // aria-label of the chips ul
export const ACTIVE_DAY_SINGULAR = 'active day';
export const ACTIVE_DAY_PLURAL = 'active days';
/** `Model: example/Model-A` — dimension word + ': ' + value (chip text). */
export function chipText(dimensionWord: string, value: string): string;
/** `Remove filter Model: example/Model-A` (§8.6 rule verbatim). */
export function chipRemoveName(dimensionWord: string, value: string): string;
/** `Model filter on: 3 active days, 18,400 tokens` (§8.7 example composition). */
export function filterOnAnnouncement(
  dimensionWord: string, activeDays: number, figureText: string, unitWord: string,
): string;
/** `Model filter cleared: …` / `Task type filter cleared: …` — same shape. */
export function filterClearedAnnouncement(
  dimensionWord: string, activeDays: number, figureText: string, unitWord: string,
): string;
/** `Filters cleared: 5 active days, 21,400 tokens` — one announcement for both dimensions. */
export function filtersClearedAnnouncement(activeDays: number, figureText: string, unitWord: string): string;
/** `Filters reset: example/Model-A is not in the latest data.` (OQ-U10-8, US-11 Retry path only). */
export function filtersResetAnnouncement(value: string): string;
```

`figureText` always arrives pre-formatted via `dayDetails.formatCount` (full with separators — §8.13); `unitWord` is `TOKEN_UNIT`/`PROMPT_UNIT_PLURAL`; `dimensionWord` is `MODEL_FIELD_LABEL`/`TASK_FIELD_LABEL` (the chip shape and §8.7's example use the same words — one vocabulary, §7 chip form). The singular `1 active day` rule lives inside the composers.

```ts
// FilterToolbar.tsx (R-F) — presentational; no 'use client' (rides the section boundary).
export const MODEL_SELECT_ID = 'activity-filter-model';
export const TASK_SELECT_ID = 'activity-filter-task';
export interface FilterToolbarProps {
  readonly models: readonly string[];        // metadata.models verbatim — never rows
  readonly taskTypes: readonly string[];     // metadata.taskTypes verbatim
  readonly filter: FilterState;
  /** '' from the select maps to null; the container guards no-ops. */
  readonly onSelectModel: (value: string | null) => void;
  readonly onSelectTaskType: (value: string | null) => void;
  /** Section-owned refs (US-12 tableToggleRef posture): focus targets for chip/Clear. */
  readonly modelSelectRef: React.MutableRefObject<HTMLSelectElement | null>;
  readonly taskSelectRef: React.MutableRefObject<HTMLSelectElement | null>;
}
// DOM: div.activity-filter-block > div.activity-filter-field ×2 > label.activity-filter-label[for]
//      + select.activity-filter-select > option[value=""] + option[value=<verbatim>] ×N
// disabled per dimension when its metadata list is empty (screen States, §5 rule).
```

```ts
// ActiveFilterChips.tsx (R-C).
export interface ActiveFilterChipsProps {
  readonly filter: FilterState;
  /** false while R-M shows (owner decision: one Clear at a time). */
  readonly showClear: boolean;
  readonly onClearModel: () => void;    // section handlers also move focus (see below)
  readonly onClearTaskType: () => void;
  readonly onClearAll: () => void;
}
// DOM: div.activity-chip-band > ul.activity-chip-list[aria-label="Active filters"]
//        > li.activity-chip ×0–2 (Model first): span.activity-chip-label[aria-hidden]
//          + span.visually-hidden (untruncated) + button.activity-chip-remove[named per §8.6]
//      > button.activity-clear-filters when showClear.
```

```ts
// NoMatchNotice.tsx (R-M).
export interface NoMatchNoticeProps {
  /** true → role="status"; captured ONCE at mount in a ref, never flipped (see Patterns). */
  readonly live: boolean;
  readonly onClear: () => void;
}
// DOM: div.activity-notice.activity-notice--info [role="status" when live-at-mount]
//      > InformationCircleIcon[aria-hidden] + p NO_MATCH_MESSAGE + button.activity-clear-filters.
```

```ts
// DayDetailsPanel.tsx — one prop added; existing rendering untouched.
export interface DayDetailsPanelProps {
  readonly detail: DayDetail | null;
  readonly onUnpin: () => void;
  /** false in the commit a filter action produced: aria-live "off" so the panel never double-announces. */
  readonly live: boolean;
}
```

```tsx
// ActivitySection.tsx — state and handlers (signatures).
const [filter, setFilter] = useState<FilterState>(UNFILTERED);
const [muted, setMuted] = useState(false);
const effectiveFilter = useMemo(               // render-time keep-and-clear (OQ-U10-8)
  () => (state.status === 'ready' ? pruneFilter(filter, state.payload.metadata) : filter),
  [state, filter],
);
const model = useMemo(() => { /* applyFilter first; key [state, measure, effectiveFilter] */ }, …);
const selectModelFilter = (value: string | null): void => void;      // noop guard → setFilter, stats, announce, setMuted(true)
const selectTaskTypeFilter = (value: string | null): void => void;
const clearModelFilter = (): void => void;                             // + modelSelectRef.current?.focus()
const clearTaskTypeFilter = (): void => void;                          // + taskSelectRef.current?.focus()
const clearAllFilters = (): void => void;                              // + modelSelectRef.current?.focus()
useEffect(() => { if (muted) setMuted(false); }, [muted]);             // one-shot unmute after the commit paints
useEffect(() => {
  // Retry keep-and-clear: on ready && source === 'live', when filter ≠ pruneFilter(filter, metadata),
  // setFilter(pruned) + setAnnouncement(filtersResetAnnouncement(removedFilterValues(…)[0])).
  // Model first (chip order); focus is moved by the existing Retry focus effect (grid active cell).
}, [state, filter]);
```

Section render order (DOM = tab = visual order): heading → intro → `.activity-measure-block` → **`.activity-filter-block` (R-F)** → **`.activity-chip-band` (R-C)** → `StatusBand` → `.activity-totals-block` → `.activity-grid-block` → **`.activity-notice` (R-M, mount-only)** → `.activity-legend-row` → table (when open) → `.activity-details-block` → `.activity-splits-block` → the single `<p role="status">` region. During `model === null` (loading/unavailable) R-F and R-C render as empty height-reserving `<div>`s with the same class names — no labels, no `All`, no chips (US-6 `textContent` byte-pin stays byte-equal).

Announcement semantics per action (all through the single region; exactly one string per user action):

| Action | Region string (composer) | Also |
|---|---|---|
| Set model M | `filterOnAnnouncement(MODEL_FIELD_LABEL, stats(filtered).activeDays, formatCount(stats.figure), unit)` | chip appears; other select untouched |
| Set task type T | same, `TASK_FIELD_LABEL` | chip second |
| Select `All` in a select | `filterClearedAnnouncement(<dim>, stats(after clear))` | that chip only removed |
| Chip × (one dimension) | same cleared string | focus → that dimension's select |
| Clear filters (band or notice) | `filtersClearedAnnouncement(stats(unfiltered))` | focus → Model select; R-M unmounts |
| Re-select shown value | none (no-op) | nothing |
| Retry settle, value vanished from metadata | `filtersResetAnnouncement(value)` (Model first) | render-time prune already applied; focus per US-12 OQ-U12-2 |

`stats` always describes the **resulting** row set of the action (what the visitor now sees); `unit` follows the current measure. `setMuted(true)` rides the same state batch as every filter/clear action; an effect clears it after the commit paints.

## Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Single derivation point (extended `useMemo`) | AC-3's "no component shows a stale figure" must be structural, not per-component | `ActivitySection.tsx` `model` memo, keyed `[state, measure, effectiveFilter]`, `applyFilter` first | per-component filtering (seven places to forget — the exact AC-3 failure); context/store (heavier, NFR-1 bytes, breaks the shipped convention) | one filtered array shared by all seven consumers; measure switch and filter change share the same recomputation path |
| Pure module + source scan (US-8 grouping-authority precedent) | BR-4/AC-4: filtering must never re-parse a date; testability of AND semantics | `activityFilter.ts` with a zero-tolerance `new Date(`/`Intl.`/`toLocaleString` scan (it needs no clock at all) | filtering inside components (untestable, scan impossible per file) | AND semantics pinned by table-driven unit tests; reuse of `computeStreaks` verbatim |
| Presentational components + section-owned state | focus rules (chip x → its select, Clear → Model select) need refs only the parent can lend | `FilterToolbar`/`ActiveFilterChips`/`NoMatchNotice` receive props + refs only | self-focusing components (focus policy leaks into the leaf, mirrors nothing shipped) | leaves are trivially RTL-renderable; all policy sits in the section |
| Copy-module composers (US-6/AC-4 precedent) | no UI string in JSX; byte-exact screen strings; review scans one file | `activityCopy.ts` constants + composers owning all punctuation | inline template strings in chips/notice (breaks the copy scan and the sprint-5 review bullet) | the screen doc is the byte-exact source, `activityCopy.test.ts` scans it |
| One-shot suppression flag + mount-pinned role | OQ-U10-5: one announcement per action — panel and notice must never double-announce with the filter region | section `muted` state (set in the same batch as the filter change, cleared by a post-paint effect); `NoMatchNotice` captures `role` once in a `useRef` | second live region (§8.7 expects one); `aria-hidden` on the notice (would remove its Clear button from the a11y tree — rejected); parent-flipped `role` post-mount (adding `role="status"` to mounted content is an unpredictable AT announcement — rejected) | suppression is commit-local and observable in DOM posture; US-7's `aria-live="polite"` default is restored by every non-filter action |
| Render-time prune (keep-and-clear) | OQ-U10-8: after Retry, a vanished value must not flash a stale-filter/no-match view | `pruneFilter` inside a memo before render; the announce-and-sync effect only announces | effect-only prune (one rendered commit with a stale filter — R-M could mount then unmount) | render is always consistent with the new metadata; state syncs in the same tick's effect |
| Native `<select>` (no custom listbox) | UX affordance decision 1 + NFR-1 bytes | R-F selects with visible `<label for>`, native arrow, `color-scheme: dark` | clickable US-9 split rows (rejected by UX decision — split rows stay non-interactive `li`); custom combobox (bytes, keyboard surface) | keyboard/type-ahead/Enter semantics are the browser's; `option[value=""]` cannot collide with a payload string |

## Diagrams

### Sequence — filtering one model (main flow, zero requests)

```mermaid
sequenceDiagram
    actor Visitor
    participant FT as FilterToolbar (new)
    participant Sec as ActivitySection
    participant AF as activityFilter (new)
    participant Fig as Figure blocks (grid, legend, tiles, splits, panel, table)
    Visitor->>FT: select M in the Model select (Enter or click)
    FT->>Sec: onSelectModel(M)
    Sec->>AF: filterChangeIsNoop? then applyFilter(rows, filter')
    AF-->>Sec: filteredRows (new array, payload untouched)
    Sec->>AF: filterStats(filteredRows, measure)
    AF-->>Sec: activeDays, figure
    Sec->>Fig: one memo recompute (cells, quartiles, totals, streaks, splits, details, tableRows)
    Sec-->>Visitor: re-filtered view + chip + one announcement (setMuted(true) in the same batch)
    Note over Sec,Fig: 0 network requests (ADR-5) — fetch spy records none
```

### Class — new types and props

```mermaid
classDiagram
    class FilterState {
        <<new>>
        +model string
        +taskType string
    }
    class FilterStats {
        <<new>>
        +activeDays number
        +figure number
    }
    class FilterToolbarProps {
        <<new>>
        +models readonly string[]
        +taskTypes readonly string[]
        +filter FilterState
        +onSelectModel(value) void
        +onSelectTaskType(value) void
    }
    class ActiveFilterChipsProps {
        <<new>>
        +filter FilterState
        +showClear boolean
        +onClearModel() void
        +onClearTaskType() void
        +onClearAll() void
    }
    class NoMatchNoticeProps {
        <<new>>
        +live boolean
        +onClear() void
    }
    class DayDetailsPanelProps {
        <<existing>>
        +detail DayDetail
        +onUnpin() void
        +live boolean "new"
    }
    class ActivitySection {
        <<existing>>
        -filter FilterState
        -muted boolean
        -model memo
    }
    ActivitySection --> FilterState : owns
    ActivitySection --> FilterToolbarProps : renders R-F
    ActivitySection --> ActiveFilterChipsProps : renders R-C
    ActivitySection --> NoMatchNoticeProps : renders R-M
    ActivitySection --> DayDetailsPanelProps : renders R2
    FilterState --> FilterStats : filterStats()
```

### Activity — one filter action (section flow)

```mermaid
flowchart TD
    s0([Visitor activates a control]) --> g1{"Same value already shown?"}
    g1 -- Yes --> noop(["No-op: no state set, no announcement (US-9 rule)"])
    g1 -- No --> a1["setFilter(next) + setAnnouncement(composer(stats)) + setMuted(true) — one batch"]
    a1 --> d1{"isNoMatch(served, filtered, next)?"}
    d1 -- No --> a2["One memo recomputes all seven figure blocks from filteredRows"]
    a2 --> a3["Panel aria-live off in this commit; region announces once"]
    a3 --> fin([Paint — 0 requests])
    d1 -- Yes --> a4["Grid all level 0; notice mounts role-pinned from muted (silent under a filter action, live after a Retry)"]
    a4 --> a5["Band Clear suppressed; tiles/splits/table show zero states"]
    a5 --> fin
```

### State — R-M notice live mode (mount-pinned)

```mermaid
stateDiagram-v2
    [*] --> Silent : mount via filter action (muted true) — div, no role
    [*] --> Live : mount via US-11 Retry settle (muted false) — role status
    Silent --> Silent : filter action re-renders it (filter region announces)
    Live --> Live : unrelated re-renders (region keeps role from mount ref)
    Silent --> [*] : Clear filters or rows start matching
    Live --> [*] : Clear filters or rows start matching
```

### Use case view

See the flowchart in the Use case section (Mermaid has no use case type; the textual table stands with it).

## Data model

**No schema delta.** The payload shape is frozen by US-4/US-23 and validated by `activityTypes.ts` (allow-list parser); `activityFilter.ts` reads `rows[].model` / `rows[].task_type` and `metadata.models` / `metadata.taskTypes` only. The `localStorage` cache (US-11) keeps storing the **unfiltered** response — filtering never touches `useActivity`/`activityCache`, and US-11's cache-write equality test must stay green untouched. `FilterState` is memory-only: never `localStorage`, never the URL, never a request (story Out of scope; reload resets to unfiltered).

## Error handling and edge cases

| Case | Behaviour | Verified by |
|---|---|---|
| Metadata lists a value with no rows | Selectable; selecting it yields the no-match view (owner-accepted OQ-U10-6 asymmetry vs splits) | RTL option diff + no-match test |
| `rows: []` payload (US-11 zero-data) | Selects **disabled** with `All` only; chip band empty; **no R-M** (that is "No data yet") | RTL zero-payload test |
| Re-select the shown value | No-op: no recompute, no announcement, no duplicate chip | RTL no-op test |
| Byte-different filter value (case/space vs rows) | Never matches — honest no-match view; no normalisation anywhere (BR-5/BR-6) | unit equality test |
| Matching rows carry a malformed `day_local` | Row participates in `applyFilter` (row-level match) but is dropped by the `isValidYmd` gates downstream exactly as today; `filterStats.activeDays` counts valid days only | unit table |
| Streak bounds | Stay the period's `from`/`to`/`asOfDate` under any filter (screen Filter-state contract); `day_local`-only grouping (AC-4) | adjacency fixture test + scan |
| Focus on a chip x when it unmounts | Handler focuses that dimension's select synchronously before re-render removes the chip — focus is never destroyed, never `body` | RTL activeElement |
| Clear filters while focus sits on the (unmounting) Clear button | Focus moves to the Model select (US-12 unmount rule) | RTL activeElement |
| Filter action while a day is pinned with zero matching rows | Pin + outline persist; panel shows US-7 zero state; no stale unfiltered number (AC-3 invariant); no pin announcement | RTL UI-10 |
| Filter action while focus is in the grid / table open | Active cell keeps focus and re-colours; table rows are replaced inside the surviving scroll container | e2e + RTL |
| Retry drops an active filter value | Render-time prune (no stale-filter flash) + `Filters reset: V is not in the latest data.` in the one region; focus follows US-12 OQ-U12-2 | RTL prune test |
| Retry drops **both** dimensions' values | Both pruned at once; the Model value's reset line is announced (chip order), the other silently removed — no approved combined string exists (OQ-D1) | RTL prune test |
| Same announcement text twice in a row | No AT re-announcement — shipped US-9 limitation inherited deliberately (composers emit no value word; see OQ-D2) | recorded, not tested |
| StrictMode double effect | `setMuted(false)` idempotent; prune effect converges (prune of a pruned filter is identity) | existing suite green |
| Retry mid-filter-session (fetch-spy window) | The spy window covers filter operations only (AC-5); US-11's Retry stays outside this story's criterion | RTL spy window |
| A metadata string containing `{`/`}` | Rendered verbatim — a US-23-class payload defect, not UI-sanitiser territory (screen microcopy) | unit pass-through |

## Security and privacy

- Option, chip and announcement text arrives **only** from the allow-list-parsed `metadata.models` / `metadata.taskTypes` (US-4/US-23 surface) and payload-derived sums via `formatCount` — never free text, never prompt- or response-like content (BR-1). The DOM marker scan over a filtered render (fixture `MK-activity-*` marker bait) must find nothing (AC-7/UI-12).
- No new storage key, no URL/state persistence, no new request path — the public surface stays `GET /activity` exactly (NFR-6, ADR-2 untouched).
- No `dangerouslySetInnerHTML`, no string-to-HTML path anywhere in the new modules; native `<select>`/`<button>` elements only.
- Native select popup painted dark via `color-scheme: dark` — cosmetic, no token involved.
- Focus ring / contrast / target-size budgets come from the existing tokens the screen's § Tokens table lists (2 px ring-room padding + 1 px borders are the only non-token numbers, registered as derivations in `tokenPurity.test.ts` — OQ-U10-10 accepted).

## Test strategy

- **Unit (node, `activityFilter.test.ts`)** — `applyFilter` AND semantics + byte-equality + payload non-mutation (deep-freeze + deep-compare), identity-when-unfiltered, `filterChangeIsNoop`, `isNoMatch` trigger boundary (served rows > 0 required; zero payload never fires), `filterStats` (≥1-row day counting, per-measure sums), `pruneFilter`/`removedFilterValues` (chip order), and a **zero-tolerance BR-4 source scan** of the module (no `new Date(`, no `Intl.`, no `toLocaleString` — it needs no clock at all). Serves AC-1…AC-4 at the semantic level.
- **RTL section (`ActivityFilters.test.tsx`, jsdom)** — mock policy per US-11: `global.fetch = jest.fn()`, one mount GET; the filter-window spy asserts 0 added requests (AC-5). Suites render `ActivitySection` with `filterFixture()` / `hostileFilterFixture()` / `adjacencyStreakFixture()` and assert every figure against **test-side recomputation** from the same fixture rows (never by calling production helpers for expected values): UI-1 loading byte-pin; UI-2 option lists (order, membership, byte-equal labels, `Uncategorised` selectable, `value=""` default, disabled-at-empty-list per States row); UI-3 model-filtered grid/legend/tiles/splits/preview/panel equality + fetch spy 0; UI-4 AND-filtered equality **and** unfiltered inequality on every AC-3 surface; UI-5 adjacency current/longest streaks + `1 day` singular + the US-8 grouping-authority posture; UI-6 rescaled legend ranges and the `–`/`None` lines at no-match; UI-7 no-match notice text + one Clear + restore-to-unfiltered + `jest-axe` on the no-match DOM; UI-8 chip names/untruncated strings; UI-9 exactly one announcement string in `[role="status"]`, no `role="status"` on the filter-mounted notice, `Showing tokens/prompts` pins untouched; UI-10 pin persistence + zero state + `document.activeElement` after each clear (never `body`).
- **Copy + purity scans** — `activityCopy.test.ts` extended to scan the new constants/composers byte-exact against the screen doc (US-12 `GRID_NAME` pattern) and to fail on any string literal in the three new component files; `tokenPurity.test.ts` extended for the new class names (2 px ring-room, 1 px borders). Serves AC-7's marker posture and the sprint-5 review bullet.
- **Regression (untouched pins)** — `ActivitySection.test.tsx`, `DayDetails*.test.tsx`, `TotalsStreaks.test.tsx`, `MeasureSplits.test.tsx`, `OfflineFallback.test.tsx` (cache-write equality), `legendModel`/`ActivityLegendRow`, `keyboard`/`gridKeyboard` all green without edit; `DayDetails.test.tsx`'s `aria-live polite` pin passes because `live` is true for every non-filter action.
- **e2e (Playwright, `tests/e2e/filters.spec.ts`)** — geometry at 1440/700/360 fine+coarse for all six states (UI-13 heights incl. the no-match growth deltas); keyboard-only walkthrough pinning the five new tab stops after the measure radio, Enter commits a select, Enter/Space activates chip x and Clear (UI-11); axe 0 critical/serious with filters active + marker scan on the filtered DOM (UI-12); `keyboard-table.spec.ts` verified unchanged-green.
- **NFR-1 budget** — `npm run size-report` in CI (existing `frontend/scripts/sizeReport.js` vs `frontend/scripts/size-baseline.json`, US-9's step); the report artifact is attached to the story's PR (AC-5). No model loading or stored-data growth in this story, so no further resource measurement is needed; the only manual host-side check is AC-8's own pass (below).
- **AC-8 / UI-16** — Manual (user): owner runs the dev server (`cd frontend && npm run dev -- -H 0.0.0.0`, bound to all interfaces and logging to a file per the repo's dev-server convention) with the local API on a seeded or fresh scratch database, applies one model + one task-type filter and reads every surface against `GET /activity` sums in a second tab; reports agreement + wireframe match only, never values.

## Deviations from architecture

None. One component ("Activity section"), one payload, zero new requests (ADR-5 honoured to the letter: the fetch spy proves it); no new component, dependency, data store, deployment or CI job; `GET /activity` unchanged (story Out of scope); tokens.json unchanged (accepted reading of the sprint-5 "tokens.json entries" gate: existing entries listed by path).

## Open questions

- **OQ-D1 (both-dimension Retry prune):** when a successful Retry drops *both* active filter values, only one approved string exists (`Filters reset: <value> is not in the latest data.`) and the single region announces one line. Proposed default: announce the Model dimension's line (chip order), prune both, the Task-type chip disappears silently. An owner-approved combined string would replace it if desired.
- **OQ-D2 (identical consecutive announcements):** the region re-announces only when its text changes (US-9 shipped shape). Two consecutive filter actions can compose byte-identical strings (same day count and figure) and the second is silent to AT. Inherited US-9 limitation — no approved mechanism adds a nonce; flagged for owner awareness, not fixed here.
- All ten screen-doc OQs (OQ-U10-1…10) are settled by owner approval of 2026-12-28 at their suggested defaults and are design input, not open here.

## Change log

| Change | Reason |
|---|---|
| Initial version | Design from the approved story + approved US-10 screen (start-gate decisions 1–4); filtering rides the US-8/US-9 parameterised aggregation verbatim; suppression mechanism (screen OQ-U10-5) = one-shot `muted` flag + mount-pinned notice role |
