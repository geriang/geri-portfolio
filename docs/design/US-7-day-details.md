# US-7 design: Day details preview and pinned panel

Status: approved

## Story and traceability

- Story: `docs/product/stories/US-7-day-details.md` (Status: approved, Type: frontend). Branch: `agent/us-7-day-details`.
- UX: `docs/ux/screens/US-7-day-details.md` (SCR-3a preview + SCR-3b panel, Status: approved), `docs/ux/design-system.md` §§5–8, `docs/ux/flows.md` F-3, `docs/ux/tokens.json`, wireframe `docs/ux/wireframes/US-7-day-details.html`.
- FR: FR-5. BR: BR-4. NFR: NFR-5, NFR-8, NFR-9. ADR: ADR-5. US-5 posture: no new requests on interaction (60/min budget).
- Builds on the merged US-6 tree (`docs/design/US-6-activity-heatmap-section.md`, merged at `3383135`) and its fixed seams: payload-returning `useActivity`, `dayIndex`, `data-day`/`data-level` cell hooks.
- **Component: "Activity section"** — the single row of the architecture Components table (`docs/architecture/architecture.md`); all classes/modules below live inside that one component. The table carries no `CMP-<n>` IDs; the row is cited by name (US-6 design precedent OQ-D1). No new component, dependency, data store or deployment change.
- **Based on: main `3383135`** (US-6 merged; `git log --oneline HEAD..origin/main` empty at design time).
- Story "Design needed" says *no* but pre-authorizes: "If the tech lead finds the overlay needs its own state architecture, they raise it as a design note rather than expanding the story." The preview/pin overlay does need one (`useDayDetails` + portal + delegation), so this document **is that design note**. No new endpoint, data source or GoF-classic pattern beyond US-6's catalog.

## Analysis

### Domain concepts

- **Day detail** — the per-day aggregate FR-5 fixes: `{ day, isEmpty, inputTokens, outputTokens, prompts, models[], taskTypes[] }`, derived in memory from the already-loaded payload rows `(day_local, tool, model, task_type, input_tokens, output_tokens, prompt_count)`. **Never** a second request (US-5 limit; story Notes).
- **Preview (SCR-3a)** — transient tooltip for the hovered/focused day; fine pointer only; opens 100 ms after hover-in, immediately on focus; overlay layer, never a scroll-container descendant (UX spec: no clipping, no shift).
- **Pinned day (SCR-3b)** — the panel at fixed reserved height (176 px fine / 200 px coarse) below the grid; prompt ⇄ pinned ⇄ pinned-empty; content swaps never resize the block (AC-5 no-shift).
- **Pin actions** — `activate(day)` (tap/click/Enter/Space — toggle), `unpin()`, `handleEscape()` (close preview **and** unpin; design-system §6).
- **Empty day** — no rows for the `day_local`: date + approved statement + three `0` rows; Models/Task types rows omitted (UX spec; keeps AC-6's displayed-field list exact).

### Responsibilities

US-7 alone: hover/focus preview content and placement, pin/unpin state, per-day aggregation, comma-separated model/task-type lists, date and count formatting from static tables, pinned-cell into-view scroll, reserved panel block (incl. the empty height-reserving div during US-6 loading), ARIA wiring (`role="tooltip"` + `aria-describedby`, `aria-live` panel, named close button), and the marker-safe display path.

**Not here** (story Out of scope): per-tool line (US-20), filters (US-10), measure switch (US-9), offline cache (US-11), roving tabindex/arrows/table (US-12 — US-7 adds only `tabIndex={-1}` on cells so focus handlers work from any means; US-12's roving logic replaces it), the panel **level number** (UX OQ-U7-2: AC-6's field list wins — never rendered).

### Reuse of existing code and patterns

| Existing | Reuse |
|---|---|
| `useActivity()` payload (US-6 seam) | sole data source; `ActivitySection` already memoizes the model — extend the memo with `buildDayDetails(rows)`; **no second fetch ever** (AC-5/US-6's single-request e2e must stay green) |
| `dayGrid.ts` | `dayIndex(rows)` (group by day), `weekdayOfYmd`, `monthOfYmd`, `isValidYmd`, `Ymd` — the date-authority pattern (BR-4) |
| `activityTokens.ts` facade | already exports `tokenPx('tooltipMax'|'controlHeight'|'controlHeightCoarse'|'minTarget')`, `surfaceColor('surfaceRaised'|'text'|'textMuted'|'border')` and generic `tokenValue('radius.md'|'zIndex.tooltip'|…)`. **Facade needs no edit**; new SECTION_VARS custom properties read through it |
| `activityCopy.ts` | extend with the owner-approved US-7 strings; components import, never inline (US-6 AC-6 whitelist style) |
| `__fixtures__/activityFixture.ts` | seeded LCG payload, `FIXTURE_BUCKET_DAYS` pattern → add deterministic `FIXTURE_DETAIL_DAY`, `FIXTURE_GAP_DAY`, `markerDayFixture()` |
| Token-gated stylesheet + `tokenPurity.test.ts` | every new px enters the same parity-allow-set mechanism |
| `ChatOverlay.tsx` close pattern + `@heroicons/react` (dep present) | `XMarkIcon` decorative + accessible name on the close button |
| US-6 `tokenPurity` hex scan / no-fetch assertions | extended, not duplicated |

### Impact analysis (files and modules)

| File | Change |
|---|---|
| `frontend/src/components/activity/dayDetails.ts` | **new** — pure aggregation + display formatting (no DOM/React) |
| `frontend/src/components/activity/overlayPlacement.ts` | **new** — pure tooltip placement + into-view scroll math |
| `frontend/src/components/activity/useDayDetails.ts` | **new** — Custom Hook for preview/pin state + hover timer |
| `frontend/src/components/activity/DayPreview.tsx` | **new** — `role="tooltip"` portal |
| `frontend/src/components/activity/DayDetailsPanel.tsx` | **new** — panel (prompt / pinned / pinned-empty) |
| `frontend/src/components/activity/ActivityGrid.tsx` | edit — delegated pointer/focus/click handlers on the cell grid, `tabIndex={-1}` + conditional `aria-describedby` on cells, pinned class, preview mount, into-view effect; new required props |
| `frontend/src/components/activity/ActivitySection.tsx` | edit — `details` memo, `useDayDetails()`, R2 `<div className="activity-details-block">` after the grid block, card-level `onKeyDown` (Escape), extra SECTION_VARS custom props |
| `frontend/src/components/activity/activityCopy.ts` | edit — +9 approved constants |
| `frontend/src/components/activity/activity.css` | edit — panel, tooltip, cell hover/focus/pinned rules; 2 px padding on `.activity-grid-scroll` (focus-ring clipping, design-system §8.4) |
| `frontend/src/components/activity/__fixtures__/activityFixture.ts` | edit — `FIXTURE_DETAIL_DAY`, `FIXTURE_GAP_DAY`, `markerDayFixture()` |
| `__tests__/` | new `dayDetails.test.ts`, `overlayPlacement.test.ts`, `DayDetails.test.tsx`; edit `tokenPurity.test.ts` (px allow-set) and `ActivityGrid.test.tsx` (**call-site props only** — the pinned month-label lists are locks and stay byte-equal) |
| `frontend/tests/e2e/day-details.spec.ts` | **new** — position/flip/scroll/touch/marker checks |
| Untouched | `useActivity.ts`, `activityTypes.ts`, `intensity.ts`, `dayGrid.ts`, `activityTokens.ts`, `ActivitySkeleton.tsx`, `page.tsx`, `ChatOverlay` and all off-limits files, everything under `backend/`, `docs/` except Progress-log appends |

Coupling/cohesion: pure modules stay DOM-free (US-6 pattern); the hook touches only React state + one `setTimeout`; components wire data, compute nothing except reading `getBoundingClientRect`. The card's bottom edge is the shift boundary — nothing below the card may move (AC-5), guaranteed by reserved heights, not by timing.

### Constraints from ADRs/NFRs

- ADR-5: everything client-side from the one in-memory payload; no new request.
- NFR-1: additions are two small components + a hook + two pure modules (single-digit kB gzipped); the US-6 `size-report` gate (baseline 98,636 B @ `8b920b1`, budget +30,000 B) must stay green — re-run, not re-baseline.
- NFR-8: 360 px touch — tap pins, no page h-scroll, coarse reserved height 200 px; into-view scroll touches the grid's own container only.
- NFR-9: preview via `aria-describedby`, panel `aria-live="polite"` + label, close button named; focus never clipped by `overflow` (→ the 2 px scroll-container padding fix; US-6's park assertion `scrollLeft == scrollWidth − clientWidth ±1` still holds because padding grows both sides).
- NFR-5/BR-1: display fields are date, three totals, `models`, `taskTypes` only; `tool` and every unknown field never reach the DOM.
- NFR-4 posture: no console output on any interaction path.
- US-6 pre-existing-red note carries over: `ChatOverlay.test.tsx`'s two failures stay red, off-limits (spec Assumptions).

### Risks

1. **Layout shift from panel content growth** — mitigated by the UX-fixed reserved heights (176/200 px) + `overflow-y: auto` + fixtures capped at ≤4 models/≤4 task types per day (fit without inner scroll); Playwright y-invariance is the gate.
2. **US-6 assertion breakage** — the merged RTL/e2e suites pin DOM shape (`section.textContent == heading+intro+LOADING_TEXT` in the *loading* state — the new R2 block ships **empty** during loading, so it adds no text), month-label lists, request counts. Mitigated: R2 empty-div rule, call-site-only edits in `ActivityGrid.test.tsx`, no fetch changes; full `npm test` + `npm run test:e2e` green is a task gate.
3. **Portal vs US-6 seam note** — the US-6 design suggested mounting the tooltip *inside the scroll container*; the approved UX spec forbids a scroll-container descendant (clipping). This design follows the newer approved artifact (UX screen spec) and records the seam amendment under Deviations.
4. **jsdom has no layout** — placement/scroll assertions belong to Playwright; RTL asserts structure, classes, attributes and content only.
5. **Timer leaks** — the 100 ms hover timer lives in a ref and is cleared on pointer-out, day change, Escape and unmount.

## Use case

```mermaid
flowchart LR
    visitor(["Visitor (FR-5)"])
    subgraph Details["Day details (SCR-3, US-7)"]
        uc1(["UC-7.1 See day preview on hover (FR-5)"])
        uc2(["UC-7.2 See day preview on keyboard focus (FR-5, NFR-9)"])
        uc3(["UC-7.3 Pin a day by tap or click (FR-5, NFR-8)"])
        uc4(["UC-7.4 Read an empty day as explicit zero usage (FR-3, FR-5)"])
        uc5(["UC-7.5 Dismiss preview or unpin with Escape or close (NFR-9)"])
    end
    visitor --- uc1
    visitor --- uc2
    visitor --- uc3
    visitor --- uc4
    visitor --- uc5
```

| Field | Value |
|---|---|
| Actor | Visitor (recruiter on phone / peer on desktop / keyboard user) |
| Goal | Understand a single day of the owner's AI usage without leaving the page |
| Preconditions | US-6 grid rendered ready from the single `/activity` fetch; payload in memory |
| Main flow | Hover (or focus) a cell → after 100 ms (hover) / at once (focus) the preview appears above the cell with date, summed `input_tokens`/`output_tokens`/`prompt_count`, distinct `model` and `task_type` lists → tap/click/Enter a cell → the pinned panel swaps from the prompt to that day's same values, pinned outline on the cell, cell scrolled into view inside its own container |
| Alternative flows | A1 gap day: date + “No recorded activity on this day.” + three `0` rows, no list rows (AC-4). A2 replace pin: activating another day swaps content + outline + into-view scroll in one paint. A3 re-activate the pinned day, press Escape, or press the close control → panel returns to “Select a day to see its details.” (A3-Escape also dismisses an open preview). A4 touch: `pointerType: touch` never opens the preview at any point (AC-2) |
| Postconditions | Zero network requests beyond US-6's single fetch; zero layout shift anywhere (card bottom and all content below it are pixel-constant across every open/close/replace transition); assistive tech received the same values as the display |
| Linked ACs | AC-1..AC-7; UI-1..UI-12 (UX spec) |

## Design

### Interaction dispatch (delegation activity)

```mermaid
flowchart TD
    s0(["pointer or key event on cell grid"]) --> d1{"closest .activity-cell with valid data-day?"}
    d1 -- no --> x0["ignore (weekday or month label, padding)"]
    d1 -- yes --> d2{"event kind"}
    d2 -- "pointerover, type mouse or pen" --> t1["requestPreview day — open after 100 ms"]
    d2 -- "pointerover, type touch" --> x1["nothing (no preview on touch, ever)"]
    d2 -- "pointerout / blur" --> t2["cancelPreview — close now, clear timer"]
    d2 -- "focus" --> t3["openPreviewNow day — immediate"]
    d2 -- "click" --> t4["activate day — pin or unpin"]
    d2 -- "keydown Escape" --> t5["handleEscape — close preview and unpin"]
    t4 --> t6["effect: scroll pinned cell into view via direct scrollLeft assignment"]
```

### Modules and interfaces (new/changed signatures)

`dayDetails.ts` — pure aggregation + display formatting (imports `dayGrid.ts` only):

```ts
export interface DayDetail {
  readonly day: Ymd;
  readonly isEmpty: boolean;            // no payload row for this day_local (AC-4)
  readonly inputTokens: number;         // Σ input_tokens over the day's rows
  readonly outputTokens: number;
  readonly prompts: number;             // Σ prompt_count (AC-1: summed across rows)
  readonly models: readonly string[];   // distinct model, first-occurrence payload order
  readonly taskTypes: readonly string[];
}
export function buildDayDetails(rows: readonly ActivityGroupRow[]): Map<Ymd, DayDetail>; // reuses dayIndex; rows with invalid day_local already dropped upstream and here again (defence)
export function detailFor(details: Map<Ymd, DayDetail>, day: Ymd): DayDetail;            // absent day → zero-filled isEmpty detail
export function formatDayLabel(day: Ymd): string; // 'Fri 27 Nov 2026' — static WEEKDAY_SHORT/MONTH_SHORT tables + weekdayOfYmd/monthOfYmd; throws RangeError on invalid Ymd; never Date/toLocaleString (BR-4, AC-5/UI-6)
export function formatCount(value: number): string; // exact integer grouping '18,240'; throws RangeError on non-integer or negative; never Intl/toLocaleString (deterministic everywhere)
```

`overlayPlacement.ts` — pure, no DOM:

```ts
export interface Box { readonly top: number; readonly left: number; readonly width: number; readonly height: number }
export type Placement = 'above' | 'below';
export interface Placed { readonly top: number; readonly left: number; readonly placement: Placement }
export function placeTooltip(cell: Box, tip: { width: number; height: number }, viewport: { width: number; height: number }, gap: number, gutter: number): Placed;
// centered horizontally: left = clamp(cell.left + cell.width/2 − tip.width/2, gutter, viewport.width − gutter − tip.width)
// above: top = cell.top − gap − tip.height; if top < gutter → flip below: top = cell.top + cell.height + gap (gap 8 = spacing.2, gutter 16 = spacing.4 — UX spec)
export function scrollForPin(scrollLeft: number, scrollWidth: number, clientWidth: number, cellLeft: number, cellWidth: number, margin: number): number;
// cell fully in view → scrollLeft unchanged; else minimal assignment putting the cell (plus margin) inside the viewport of the container, clamped to [0, scrollWidth − clientWidth]; margin 8 = spacing.2
```

`useDayDetails.ts` — the overlay's state architecture (the design note the story pre-authorized):

```ts
export const HOVER_OPEN_MS = 100; // design-system §6
export interface DayDetailsView { readonly previewDay: Ymd | null; readonly pinnedDay: Ymd | null }
export interface DayDetailsControls {
  readonly requestPreview: (day: Ymd) => void; // reset-and-restart the 100 ms timer
  readonly cancelPreview: () => void;          // clear timer + close (no close delay)
  readonly openPreviewNow: (day: Ymd) => void; // focus path: immediate
  readonly activate: (day: Ymd) => void;       // toggle pin
  readonly unpin: () => void;
  readonly handleEscape: () => void;           // close preview AND unpin
}
export type DayDetails = DayDetailsView & DayDetailsControls;
export function useDayDetails(): DayDetails;   // useState pair + timer ref cleared on every transition and unmount; no fetch, no console output
```

`DayPreview.tsx` — overlay tooltip (rendered only when `previewDay !== null`; the parent keys it by day):

```ts
export const TOOLTIP_ID = 'activity-day-tooltip';
export interface DayPreviewProps { readonly detail: DayDetail; readonly getAnchor: () => HTMLElement | null }
export function DayPreview(props: DayPreviewProps): JSX.Element | null;
```

- `createPortal(…, document.body)` — the **one** portal in the section; returns `null` during server/static render (no `window`) or when the anchor is missing (US-6 prerender unaffected: `previewDay` starts `null`).
- Layout phase: `useLayoutEffect` reads `anchor.getBoundingClientRect()` + own offset box → `placeTooltip` → inline `{ top, left }`; hidden (`visibility: hidden`) until measured so a never-flickering, never-clipped box is painted. Exposes `data-placement` (asserted by Playwright UI-8).
- Content (all `formatCount`/`formatDayLabel`): title `formatDayLabel(detail.day)`; `detail.isEmpty` → the statement + three `0` rows and **no** list rows; else three total rows + `Models` / `Task types` rows joined `', '` (UX: plain comma-separated text, no interactivity).

`DayDetailsPanel.tsx` — SCR-3b:

```ts
export interface DayDetailsPanelProps { readonly detail: DayDetail | null; readonly onUnpin: () => void }
export function DayDetailsPanel(props: DayDetailsPanelProps): JSX.Element;
```

- `<section className="activity-panel" aria-label={DAY_DETAILS_LABEL} aria-live="polite">` (announced on swap; US-7 a11y note satisfied without an extra live region).
- `detail === null` → `<p className="activity-panel-prompt">{PANEL_PROMPT}</p>`.
- Else: head row (`h3.activity-panel-date` = `formatDayLabel`, close `<button type="button" aria-label={CLOSE_DAY}>` + decorative `XMarkIcon`); `detail.isEmpty` → `<p className="activity-panel-none">{NO_ACTIVITY}</p>` between head and stats; `div.activity-panel-stats` with three columns (label `sm` muted / value `xl` bold, `formatCount`); `p.activity-panel-list` for Models and Task types — rendered only when `!isEmpty` **and** the list is non-empty.

`ActivityGrid.tsx` (edits — cell and handler contract):

```ts
export interface ActivityGridProps {
  cells: DayCell[]; quartiles: Quartiles | null;
  previewDay: Ymd | null; pinnedDay: Ymd | null;
  details: Map<Ymd, DayDetail>;
  controls: DayDetailsControls;   // from useDayDetails(), passed through
}
```

- Cells: `<span data-day data-level tabIndex={-1} aria-describedby={previewDay === cell.day ? TOOLTIP_ID : undefined} className={'activity-cell' + (cell.day === pinnedDay ? ' activity-cell--pinned' : '')} …>` — `tabIndex={-1}` is *programmatically focusable only* (no tab-stop regression; US-12 replaces with roving tabindex — UI seam OQ-U7-3 stands).
- One delegated handler set on `.activity-cell-grid` (pointerover/pointerout/focus/blur/click; each resolves `closest('.activity-cell')` and validates `data-day` with `isValidYmd` before calling `controls.*`); `onKeyDown` for `Escape` sits on the **card** (ActivitySection) so it also covers focus on the scroll container and the close button.
- Into-view effect (owner decision, UI-10): on `pinnedDay` change, `scrollRef.current!.scrollLeft = scrollForPin(current, scrollWidth, clientWidth, cell.offsetLeft, cell.offsetWidth, 8)` — direct assignment, instant in every motion mode (same posture as US-6's far-right park; never `scrollIntoView`/smooth).
- Preview mount: after the cell grid inside `.activity-canvas` — `previewDay !== null && <DayPreview key={previewDay} detail={detailFor(details, previewDay)} getAnchor={() => document.querySelector(\`[data-day="${previewDay}"]\`)} />` (the day is `isValidYmd`-proven, so the unquoted attribute selector is injection-safe).

`ActivitySection.tsx` (edits):

```ts
const details = useMemo(() => (state.status === 'ready' ? buildDayDetails(state.payload.rows) : null), [state]);
const dayDetails = useDayDetails();
```
R2 block after the grid block, inside the card:

```tsx
<div className="activity-details-block">
  {model === null ? null : <DayDetailsPanel detail={dayDetails.pinnedDay === null ? null : detailFor(model.details, dayDetails.pinnedDay)} onUnpin={dayDetails.unpin} />}
</div>
```
`<div className="activity-inner">` gains `onKeyDown` delegating `key === 'Escape'` → `dayDetails.handleEscape()`. SECTION_VARS gains `--a-raised` = `surfaceColor('surfaceRaised')` and `--a-tooltip-shadow` = `String(tokenValue('shadow.tooltip'))`. During `loading` the R2 div renders **empty** (no card, no text) — keeps US-6's loading-state `section.textContent == heading + intro + LOADING_TEXT` assertion green.

### State machine (preview + pin, one instance)

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Preview : hover-in mouse or pen, after 100 ms
    Closed --> Preview : focus lands on day
    Preview --> Closed : hover-out, blur or Escape
    Closed --> Pinned : activate day
    Preview --> Pinned : activate day
    Pinned --> Pinned : activate other day replaces content and outline
    Pinned --> Closed : close control, Escape or re-activate same day
```

Escape from `Preview` closes the preview only when nothing is pinned; when a day is pinned, Escape ends both states (design-system §6) — the hook's `handleEscape` is the single entry point.

### Geometry addendum (fixes the panel content budget)

The 40/44 px close control dominates the head row; the content budget the UX spec's reserved heights allow is fixed as: close button `margin: -4px -4px 0 0` (into the card padding per the UX spec's negative offset) → head row costs 36 px (40−4) / 40 px (44−4); `div.activity-panel-stats` gets `margin: 4px 0 8px 0` (`spacing.1` / `spacing.2`). Fine content: 36+4+48+8+(21+4+21) = **142 ≤ 144** (inner 176−2×16); coarse: **146 ≤ 168** (inner 200−2×16). No inner scrollbar for compliant fixtures; pathological lists fall back to `overflow-y: auto` without moving anything outside R2. `.activity-grid-scroll` gains `padding: 2px` (§8.4 non-clipped focus; US-6's `scrollLeft == scrollWidth − clientWidth ±1` park assertion is unaffected).

### Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Custom Hook | preview/pin lifecycle + hover-timer ownership kept out of components; US-12 can later drive `activate` from its key handler | `useDayDetails.ts` | state lifted into `ActivitySection` inline (grows the container, tempts timer misuse) | hook is the US-12 seam |
| Container / Presentational (US-6) | handlers wired by props, geometry untouched | `ActivityGrid` ↔ `DayPreview`/`DayDetailsPanel` | per-cell React handlers ×366 (rerender storm, 366 closures) | one handler set; cells are pure data |
| Event delegation | 365 cells × 5 listeners is waste; events resolve via `closest('.activity-cell')` keyed on `data-day` (US-6's own seam) | cell grid + card keydown | per-cell props | cells stay dumb spans; tests fire synthetic events on cells |
| Portal overlay | scroll container (`overflow: auto/hidden`) clips descendants; fixed layer at `zIndex.tooltip` cannot clip or shift (AC-5, UI-8) | `DayPreview` → `document.body` | absolute sibling in the card (stacking-context fights with the chat overlay at z 50; §8.4 edge cases) | RTL must scan `document.body`, RTL `container` misses the tooltip (documented in tests) |
| Pure-function modules | placement and scroll math unit-testable without DOM (jsdom has none) | `overlayPlacement.ts`, `dayDetails.ts` | inline in components (untestable) | jsdom-units tested by jest; pixel truth stays in Playwright |
| Static-table formatting (BR-4 posture) | date label must equal the `day_local` string's day, deterministically; counts must print `18,240` everywhere incl. jest | `formatDayLabel`, `formatCount` | `Intl`/`toLocaleString` (locale/env drift, timestamp temptation) | two audited tables in the diff; unit-pinned |
| Reserved geometry (US-6) | "no content shifts position" is a layout contract, not a timing trick | R2 176/200 px in every state incl. empty-div loading | conditionally mount panel (shifts footer — fails AC-5 outright) | content budget addendum above; Playwright y-locks |
| Null-Object detail | gap days must render a complete zero answer, never `undefined` branches | `detailFor` | `DayDetail \| null` through the components (per-component empty checks) | one place defines the empty answer |
| Token-gated stylesheet + parity test (US-6) | new px (176/200/280/6/12/40/44/18/22/14/2…) stay token-derived or named derivations | `activity.css` + `tokenPurity.test.ts` allow-set extension | Tailwind arbitrary values (second source of truth) | allow-set gains the named derivations below |

Named px derivations added to the purity allow-set: `176`/`200` (R2 reserved heights — UX screen spec fixed), `280` (`size.tooltipMax`), `6` (`radius.md`), `12` (`spacing.3`), `40`/`44` (`size.controlHeight`/`controlHeightCoarse`), `18`/`22`/`14`/`16`/`21`(=`14×1.5` unitless-safe — assert `line-height`, not px)/`27` (type scale `font.size.*` × `lineHeight` derivations), `40/44−4=36/40` head-row derivations, `2` (US-6 set), `8`/`4`/`24`/`16` (spacing tokens). Tooltip shadow enters as a custom property from `tokenValue('shadow.tooltip')` — no `rgba` literal in the stylesheet.

No GoF-classic pattern is forced: the overlay state is two pieces of `useState` + a ref-timer; no command/state-machine class for two booleans' worth of state (the stateDiagram above documents the contract).

### Static structure (new classes/types)

```mermaid
classDiagram
    class DayDetail {
        <<new>>
        +day Ymd
        +isEmpty boolean
        +inputTokens number
        +outputTokens number
        +prompts number
        +models string[]
        +taskTypes string[]
    }
    class DayDetailsControls {
        <<interface new>>
        +requestPreview(day) void
        +cancelPreview() void
        +openPreviewNow(day) void
        +activate(day) void
        +unpin() void
        +handleEscape() void
    }
    class DayPreviewProps {
        <<new>>
        +DayDetail detail
        +getAnchor() HTMLElement
    }
    class DayDetailsPanelProps {
        <<new>>
        +DayDetail detail
        +onUnpin() void
    }
    class ActivityGridProps {
        <<extended>>
        +previewDay Ymd
        +pinnedDay Ymd
        +details Map
        +controls DayDetailsControls
    }
    class useDayDetails {
        <<new hook>>
        +previewDay Ymd
        +pinnedDay Ymd
        +DayDetailsControls controls
    }
    ActivityGridProps --> DayDetailsControls : wired
    useDayDetails ..|> DayDetailsControls : provides
    DayPreviewProps --> DayDetail : renders
    DayDetailsPanelProps --> DayDetail : renders
```

## Main flow (sequence — hover then pin)

```mermaid
sequenceDiagram
    actor V as Visitor
    participant G as ActivityGrid cell grid (delegated)
    participant H as useDayDetails
    participant T as DayPreview portal body
    participant P as DayDetailsPanel
    V->>G: pointerover on cell, type mouse
    G->>H: requestPreview day, 100 ms timer
    H-->>T: previewDay set, tooltip placed above cell
    V->>G: click or tap on cell
    G->>H: activate day, pinnedDay set, timer cleared
    G->>G: scrollForPin direct scrollLeft assignment
    H-->>P: detail swaps prompt to values in place, aria-live announces
    V->>G: pointerout
    G->>H: cancelPreview, tooltip unmounted
    V->>P: click close, or Escape
    P->>H: unpin, panel returns to prompt text
```

## Data model

**No schema change, no migration, no new data store.** The payload contract is US-4's merged read-only shape (see the US-6 design's ER diagram — unchanged). New structures are in-memory only, all `useMemo`-cached per payload:

| Structure | Source | Bound |
|---|---|---|
| `Map<Ymd, DayDetail>` | `buildDayDetails(rows)` over `dayIndex` | ≤ 400 entries (range cap), ≤ 390 rows today |
| `previewDay` / `pinnedDay` | `useDayDetails` | 0/1 each |
| Timer ref | hover debounce | 0/1 |

`localStorage` remains untouched (US-11). `models`/`taskTypes` arrays hold payload strings verbatim (BR-5: any model name is shown as-is); a `{`/`}` in a displayed value is a US-23-class defect to report, never sanitised (story Notes).

## Error handling and edge cases

| Case | Behaviour | Test |
|---|---|---|
| Hover a gap day | full zero detail (statement + three `0`s, no list rows) | RTL UI-4 |
| Tap on gap day | same in panel (AC-4) | RTL + Playwright coarse |
| `data-day` missing/invalid on event target | handler returns without touching state (`isValidYmd` gate) | RTL |
| pointerover with `pointerType: touch` | preview never opens (AC-2) | RTL |
| Hover in → leave before 100 ms | timer cleared, nothing opens | RTL fake timers |
| Rapid A→B→A hover | timer restarts per UX; at most one preview; last pointer wins | RTL |
| Pin A → pin B → unpin | one paint per change; outline follows pin; prompt returns | RTL (Playwright for pixels) |
| Escape with focus on close button / scroll container / cell | card-level handler closes + unpins in all three | RTL keyDown on each |
| Pinned cell off-view (narrow container) | minimal `scrollLeft` assignment; `window` untouched | Playwright UI-10 |
| Preview anchor cell scrolled out from under an open preview | anchor rect read at open; preview stays put (GitHub behaviour); re-hover repositions | Playwright UI-8 |
| Tooltip would clip viewport top / left / right | flip below / clamp with 16 px gutter (`data-placement` asserted) | Playwright UI-8 |
| Extreme list length | R2 inner scroll only; page never moves | Playwright UI-5 (fixture fits; behaviour documented) |
| `tool`/metadata/marker bait in payload | nothing beyond the 6 fields reaches the DOM — scan `document.body.innerHTML` (portal!) | RTL UI-7 with `markerDayFixture()` |
| Interactions while `loading` | R2 empty div, grid absent → handlers unreachable, no crashes | US-6 suite (unchanged) + new no-op guard tests |
| Server/static prerender | `previewDay`/`pinnedDay` start `null`; portal renders nothing; panel renders prompt only after ready | hydration clean in `npm run test:e2e` |
| Console purity | no `console.*` call in any added path (NFR-4 posture) | review + grep check in task |

Security/privacy: display path is a closed six-field allow-list (AC-6/NFR-5); no new network surface (interactions never fetch — US-5's 60/min); fixtures remain generated-only (no real personal data, prompts or logs anywhere); close button and live regions carry no payload text beyond the allow-listed values.

## Test strategy

| Level | What | ACs |
|---|---|---|
| jest unit | `dayDetails.test.ts` — sums/dedup/order, `detailFor` gap, `formatDayLabel` table (incl. `2026-11-27 → Fri 27 Nov 2026`, leap-day), `formatCount` grouping (`0→'0'`, `999`, `1000→'1,000'`, `18240→'18,240'`), RangeError paths; `overlayPlacement.test.ts` — centering, gutter clamps, flip, `scrollForPin` (in-view unchanged, minimal shift, both ends) | AC-1, AC-4, AC-5 support |
| jest + RTL (`DayDetails.test.tsx`, queries `document.body` for the portal) | hover opens after 100 ms with sums from `fixturePayload().rows`; touch pointer never opens; replace/close/unpin transitions (panel prompt ⇄ pinned ⇄ pinned-empty); focus → instant preview, focus-move, Escape dismiss+unpin; gap-day full answer; `aria-describedby`/`aria-live`/close-name wiring; pinned class; marker scan in all three interaction modes via `markerDayFixture()` (markers in `tool` + `metadata.tools` only — fields US-7 must never show; parseable shape) | AC-1..AC-6; UI-1..4, 6, 7, 9, 11 |
| jest regression | full `npx jest` — all suites green except the two approved pre-existing `ChatOverlay.test.tsx` reds (US-6 Option A state); `ActivityGrid.test.tsx` month-label pins byte-equal after call-site prop updates | AC-5 posture |
| Playwright (`tests/e2e/day-details.spec.ts`, route-intercepted fixture, built static export) | fine 1440: footer/card-bottom y **±0** across prompt→pin→replace→hover→close→unpin; heights 176/200; top-row flip + right clamp via `data-placement` + geometry; scroll-to-0 then pin far day → cell visible, `window.scrollX/Y == 0`; coarse 360 hasTouch: tap pins, **no** tooltip ever (checked at +150 ms), y-invariance, no page h-scroll; `page.content()` marker scan on `markerDayFixture` route | AC-2, AC-5; UI-5, 8, 10 |
| Manual (user) | AC-7 / UI-11 axe portion: owner hover/tap/tab on the dev server against `GET /activity` numbers on screen, no shift, styled per wireframe; observations only, never values | AC-7, UI-11 |
| Mocking | jest: `global.fetch = jest.fn()` (fetch resolved with fixture, then all interaction assertions run timer-driven — no network); no new test deps | — |
| Size gate | `npm run size-report` re-run vs the US-6 baseline (+30,000 B budget) | NFR-1 |

Every acceptance criterion is served by at least one task in the spec; AC-7 and the axe half of UI-11 are Manual (user) and name the host-side run.

## Deviations from architecture

None. (Same single component; ADR-1/ADR-5 followed — client-side only, no new request; no new dependency, data store, component or deployment change. `createPortal` is React-DOM, already a dependency.)

**Seam amendment (US-6 design note, not architecture):** the US-6 design's seam 3 suggested US-7's tooltip "mount inside the scroll/canvas". The approved US-7 UX screen spec mandates a fixed overlay that is *never a scroll-container descendant* (clipping + AC-5). This design follows the newer approved artifact (portal to `document.body`); the US-6 file is left as merged history.

## Open questions

| ID | Question | Impact | Assumed default (proceeding) |
|---|---|---|---|
| OQ-D7.1 | design-system §2's "the pinned day shows its level number" vs AC-6's closed six-field display list (UX OQ-U7-2). | If §2 wins, AC-6 needs rewording (product-owner territory). | AC-6 wins — no level number anywhere in US-7; §2 reconciliation suggested to US-12's cell names/table. |
| OQ-D7.2 | Owner UI criteria UI-11 includes "axe run: Manual (user) alongside Playwright"; no axe tooling exists in `frontend/` today (US-6 NFR-9 set). | Adding `@axe-core/playwright` is a new dev-dependency (NFR-1 unaffected — test-only; but it is a package decision). | Keep UI-11's axe portion Manual (user); no new dependency in this story. Product owner can schedule an axe tooling follow-up. |
| OQ-D7.3 | `markerDayFixture()` places markers only in non-displayed fields (`tool`, `metadata.tools`), because `model`/`task_type` are legitimately displayed per AC-6's own wording while US-6's `markerFixture()` places markers there **and** is unparseable (stays in loading — cannot drive interaction tests). | A stricter reading of AC-6 ("rendered DOM contain none of the markers") against a marker-in-`model` payload would conflict with AC-1 ("the distinct `model` … values of that day") — they cannot both hold. | Marker bait in never-displayed fields only; AC-1's "display payload values" is the governing sentence. |
| OQ-D7.4 | `tabIndex={-1}` on cells makes click-focus land on a cell (fine pointer), keeping the preview open post-click until pointer-out (GitHub does the same). | Cosmetic; US-12's roving tabindex supersedes. | Accept. |

No decision in this design contradicts an ADR or NFR; nothing blocks.

## Change log

| Change | Reason |
|---|---|
| Initial version (draft) — doubles as the story's pre-authorized design note for the overlay's state architecture | US-7 design from approved story/UX set on main `3383135`; owner interview answers carried from the UX screen spec (stat-row panel, comma-separated lists, into-view pin scroll) |
