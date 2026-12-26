# US-12 screen: Keyboard access and table alternative

Status: approved (owner, 2026-12-26)

## Story and traceability
- Story: `docs/product/stories/US-12-keyboard-table-alternative.md` (Status: approved)
- FRs: FR-2 (levels/legend), FR-3 (empty days), FR-5 (day details to the same depth). BRs/NFRs: BR-4 (`day_local` only), NFR-9 (accessibility: axe, contrast, keyboard). ADR-5 (the table renders the same single payload as the grid).
- Flows: F-1 (keyboard pin path), **F-6 (read the data as a table)** — toggle → table → scroll/tab → hide; SCR-2 (this slice adds the **legend + toggle row (R-L, new)**), **SCR-4** (the table block, "Part of SCR-2, expands under the heatmap"); FR-5/NFR-9 rows of the flows.md map.
- Baseline: `docs/ux/design-system.md` (approved) §6 Heatmap grid specification — the keyboard model (single Tab stop, arrow map, Home/End, PageUp/Down, Enter/Space pin, Escape unpin, cell accessible names), §5 (Heatmap grid, Heat cell, Legend, Data table, Button secondary), §7 Motion, §8.4/8.5/8.7/8.9/8.12/8.13, §9 (toggle strings "Show data as table / Hide data table", Legend "Less … More", date/number formats); `docs/ux/tokens.json` (approved). US-6 (grid geometry, container tab stop + OQ-U6-1 "US-12 absorbs it"), US-7 (pin/hover/focus preview mechanics — US-7 already spec'd Enter/Space "US-12 fires these from its key handler" and Escape-on-focused-cell), US-9 (measure switch announces "Showing prompts"; legend deferred by OQ-U9-1), US-11 (status band; failure notices; hidden-but-reserved loading rule).
- Owner interview for this screen (2026-12-26): **disclosure-gated table** (collapsed = not in the DOM; the keyboard-reachable toggle is the AT entry — resolves the AC-3 "or exposed by default per the UX spec" clause); **table sits under the heatmap** (between the legend row and the day-details block, per flows SCR-4); **Tools column ships now** (payload rows already carry `tool`; §8.9, flows F-6 and the §9 "Panel rows" row all name it — AC-3's six columns are read as the minimum).

## Screens (US-12 slice of SCR-2)

### R-L: legend + table-toggle row (new block)
- ID: SCR-2 region "R-L". Purpose: the non-colour key (value ranges per shading level, unit included — AC-5) plus the entry to SCR-4.
- Position: inside the single section card, **between `.activity-grid-block` (US-6) and the US-7 day-details block** — the only vertical order the section keeps is shipped order; the new block drops in directly under the grid.
- Layout ≥ 768 px: one row — legend left ("Less", five swatch groups, "More"), toggle right. Layout < 768 px: legend lines stack, toggle on its own line below (heights in §Geometry).
- The row is reserved-but-empty in loading and in the unavailable (no copy) state — no payload, no ranges, no toggle (the US-11/US-8 hidden-but-reserved rule; the §5 Legend loading state "Hidden" is implemented as hidden-**but-reserved** — OQ-U12-4).

### SCR-4: table alternative (new block, expanded only)
- Purpose: the same data as text — one row per populated day, newest first (§8.9/AC-3); the no-colour-reliance and screen-reader surface.
- Position: **under the heatmap** — inserted directly after the R-L row, pushing the day-details block and splits down while open (owner answer + flows SCR-4; user-initiated growth, not an automatic layout shift: the blocks' own heights never change).
- DOM: **not rendered while collapsed** (owner answer — disclosure-gated). The toggle button carries `aria-expanded`; `aria-controls` is set **only while the table exists** (a collapsed toggle pointing at a removed id would fail axe's `aria-valid-attr-value` — AC-4): collapsed = `Show data as table` + `aria-expanded="false"`, expanded = `Hide data table` + `aria-expanded="true"` + `aria-controls="activity-data-table"`.
- Columns (7): **Date, Input tokens, Output tokens, Prompts, Models, Task types, Tools** — names verbatim from §8.9/§9; Date `th scope="row"`, headers `th scope="col"`; rows = payload rows grouped by `day_local` client-side (US-7 `dayDetails.ts` grouping — no new request), **newest first**; populated days only (empty days absent from the table, present in the grid as labelled level-0 cells — AC-3). Values are full numbers with separators (§8.13: short forms live only in tiles and legend ranges); Models/Task types/Tools are comma-separated unique values for that day (US-7 list-rows style).

## Keyboard model (the "approved UX keyboard spec" AC-1 refers to)
Adopted **verbatim from design-system §6** (no alternatives taken):
| Key (cell focused) | Action |
|---|---|
| Tab / Shift-Tab | enter/leave the grid — **one tab stop only** (§6/§8.5): the roving `tabindex` makes exactly one cell focusable (`0`), all others `-1` |
| Arrow Left / Right | previous / next **week** (move one column; Sunday-first columns — §6) |
| Arrow Up / Down | previous / next **day** (move one row inside the column; rows are Sunday→Saturday) |
| Home / End | first / last day of the week (top/bottom of the focused column) |
| Page Up / Page Down | move by month: same weekday one calendar month earlier/later, clamped to the first/last drawn day |
| Enter / Space | pin the focused day — fires **US-7's existing pin handler** (US-7 owns pinning; the panel, pinned outline and the §8.7 pin announcement are US-7's) |
| Escape | unpin + close the preview (US-7 shipped this handler on the cell keydown; US-12 activates it by making cells focusable) |
- Every cell's accessible name is §6's pattern: `Tue 12 Mar 2024: 18,240 tokens, 12 prompts` / `Tue 12 Mar 2024: no activity` — measure-independent (both values always named). Dates in name form "Tue 12 Mar 2024" (§9); full numbers in names (§8.13).
- The US-6 scroll container **loses its `tabindex="0"`** (US-6 OQ-U6-1: "US-12 absorbs it"): the tab stop becomes the grid's active cell. The `role="grid"` element needs its own accessible name — **proposed copy** `AI usage activity calendar grid` (drops ", scroll horizontally" from US-6's proposed OQ-U6-4 label, which no longer describes a focused container) — OQ-U12-1. Weekday and month labels stay decorative (`aria-hidden`): the cell name carries the date.
- Movement never announces via a live region (§8.7 last sentence); the AT reads the focused cell's own name. Focus changes keep the active cell visible by assigning the container's `scrollLeft` directly — instant in every motion mode (US-6/US-7 no-smooth posture); the page itself never scrolls.
- Hover preview opens on keyboard focus too (US-7 SCR-3a already spec'd "opens immediately when a cell receives focus by any means").
- Initial active cell: the **last drawn day** (right edge, matching US-6's scroll-to-most-recent). Roving tabindex persists within the visit; measure switch and re-renders keep the active cell.
- US-11 seam: US-11's approved spec focuses "the grid scroll container" after a successful Retry. Once this story merges, that tab stop no longer exists — Retry success focuses the **grid active cell** instead. The US-11 spec file is owner-owned → OQ-U12-2.

## Legend (AC-5)
- Composition (§6): `Less` [five swatch groups] `More`. Each group = 12 px swatch (`color.heat.levelN`, radius 2 px, the §4 heat-cell treatment) with its **range line beneath**: level 0 reads `None`; levels 1–4 read the measure's value range with the unit, e.g. `1,901–21.3k tokens` — full `min–max tokens`/`min–max prompts`. Number format follows US-8/US-9's shipped tile formatter (full with separators below 10 000; `k` short form only 10 000–999 999 — §8.13's legend allowance, the same `formatShort` the tiles use; §6's `1–4k` is the pattern, not a formatting rule). Equal endpoints render as the single value (`58 tokens`).
- Ranges are the min–max of each level's actual days for the selected measure — the same quartile buckets `intensity.ts` already assigns (§6 "quartiles of the non-zero days in view"); exact bucket boundaries are the tech lead's module, the legend only renders them. Fewer than four active days → rank assignment (§6) can make a level a single day → single-value range.
- **Measure switch** recomputes the four range lines instantly, no request (US-9 rule); the announcement stays US-9's single `Showing prompts` / `Showing tokens` — the legend reflow itself announces nothing new.
- **Zero data** (`rows: []`): all five swatches stay (form consistency, §8.15), range lines render `–` — the §5 Summary-tile placeholder glyph reused for "range not computable" (no new copy); the toggle still renders (see States).
- Legend range lines are `font.size.sm` `color.textMuted` (§3: Small covers "Labels, legend, table cells, notices"; `xs` is restricted to the grid's month/weekday labels); `Less`/`More` are `font.size.sm` `color.textMuted` (§9 approved strings).

## Geometry (derived from tokens; tests pin ±1 px)
| Thing | Rule | Derivation |
|---|---|---|
| R-L row height | **44 px fine / 48 px coarse from 768 px** (single row); **123 px fine / 127 px coarse below 768 px** (stacked) — constant in every state at a given (width, pointer) | Block carries US-9's toolbar convention: **2 px padding all round (+4 px)**. ≥ 768: tallest child = toggle 40/44 (§4 controls) + 2×2 padding = **44/48**; legend content = swatch 12 + `spacing.1` 4 + range line 21 (sm × 1.5) = 37 ≤ 40. <768: legend line A (`Less`/`More` sm 21 with five 12 px swatches) + `spacing.1` 4 + range-chip line reserved at **2 sm lines** 2×21 + `spacing.2` 4 = 46 (chips re-wrap between measures without height change) → legend 71 + `spacing.2` 8 + toggle 40/44 + block padding 2×2 = **123/127**. Reserve the 2-line budget at all times, single-line renders included |
| R-L margin-bottom | `spacing.4` (16 px) below 768; `spacing.6` (24 px) from 768 | mirrors the shipped band/totals/measure blocks |
| Legend group | swatch 12 px square (`radius.cell` 2 px), gap to range line `spacing.1` (4 px); horizontal gap between groups `spacing.1` (4 px); `Less`/`More` separated by `spacing.2` (8 px) | §4 spacing scale; worst-case range line `1,901–21.3k tokens` ≈ 18 sm chars × 7 px ≈ 126 px |
| Toggle button | §5 Button (secondary): 40 px fine / 44 coarse, 1 px `color.borderStrong`, radius 6 px (§4 controls radius = `radius.md`), text `color.text` | §5; right-aligned ≥ 768, full-row below |
| Table block | inserted after R-L (before the day-details block) when expanded; **height not reserved** — the toggle opening is user-initiated growth; every block below keeps its own height | no-shift contract covers automatic state changes (US-6 rule); a disclosure changing page height is user action |
| Table header / body rows | header row 37 px, body rows 37 px (sm line 21 + `spacing.2` 8 top and bottom); cells left-aligned; column separator = `spacing.4` 16 px cell padding-inline; row separator 1 px `color.border` | §4 spacing; tokens-only colours |
| ≥ 768 columns | table sits in its own horizontal scroll container (§5 Data table: sticky first column + ring on the scroll container; §8.4 container padding 2 px). Minimum width per column = max(header text, cell text) at ≈ 7 px/sm char + `spacing.4` 16 px padding-inline on one side: Date 93 (`12 Mar 2024` 11 chars, §9 text form), Input tokens 100 (header 12 chars), Output tokens 110 (header 13 chars), Prompts 65 (header `Prompts` 7 chars), Models 120 · Task types 120 · Tools 120 (flex floors) | sum of minimums = **728 px** > the 688 px card inner at 768 px → the container scrolls from 768 up to viewport ≈ 820 px (inner ≥ 728); sticky Date (`position: sticky; left: 0`, `color.surface` fill so rows do not bleed through). US-8's 700 px no-scroll pin is not contradicted: the table is user-opened, US-8's five tiles are always visible |
| < 768 reflow | **stacked rows** instead of horizontal scroll: each `tbody` row renders `display: block` — Date line (`font.size.sm` 500 weight) + one pair line per remaining column (`label` sm `color.textMuted` — rendered as real text nodes, not CSS-generated content — `value` sm `color.text`); the header row is visually hidden, the caption names the table | §8.12: two-direction scroll is exempted for the heatmap's own container **only** — a phone table with its own horizontal scroll would violate it; stacked keeps single-direction reflow |
| Table scroll container tab stop | `tabindex="0"` **only while expanded**; 2 px `color.focusRing` ring, 2 px offset (§8.4) | §5 "Ring on the scroll container"; no stray tab stop while collapsed |

## Content and microcopy
| Where | Text | Rule |
|---|---|---|
| Legend ends | `Less` … `More` | §9 Legend row, verbatim |
| Level 0 range | `None` | §6 verbatim |
| Level 1–4 ranges | `1,901–21.3k tokens` / `12–48 prompts` | §6 range-line pattern (`1–4k`) + measure unit (AC-5); numbers via the shipped tile formatter (full below 10 000, `k` only 10 000–999 999 — US-8/US-9); recomputed per measure |
| Range not computable (`rows: []`) | `–` | §5 Summary-tile "Value shows '–' when unavailable" glyph reused — no new string |
| Table toggle | `Show data as table` · `Hide data table` | §9 Table toggle row, verbatim (the pair is asymmetric as approved baseline copy — keep exactly); `aria-expanded` always, `aria-controls` only while the table exists (SCR-4 DOM rule); no live announcement on toggle (not in §8.7's list) |
| Table caption | `AI usage activity by day, newest first` | **PROPOSED new copy — OQ-U12-3** (§8.9 requires a caption; no §9 string exists). Enters via `activityCopy.ts` only after owner sign-off |
| Column headers | `Date` · `Input tokens` · `Output tokens` · `Prompts` · `Models` · `Task types` · `Tools` | §8.9 verbatim (the non-Date six equal the §9 "Panel rows" row — already approved); `<th scope>` required |
| Cell accessible name | `Tue 12 Mar 2024: 18,240 tokens, 12 prompts` · `Tue 12 Mar 2024: no activity` | §6 verbatim pattern; §9 "names" date form; full numbers (§8.13) |
| Grid name (`role="grid"` label) | `AI usage activity calendar grid` | **PROPOSED new copy — OQ-U12-1** (US-6's OQ-U6-4 container label is retired with the container tab stop) |
| Table Date cell | `12 Mar 2024` | §9 "Dates: … in text" form (no weekday in text; weekday lives in the cell name only) |
| Models/Task types/Tools cells | `example/Model-A, example/Model-B` | comma-separated unique values (US-7 list-rows owner convention); names as the payload allow-lists them (BR-1) |
| Anything else | **Nothing.** No row counts, no filter state (US-10), no per-row focus hints; §9 plain-English rules hold | — |

## Components (from the approved inventory — no new components)
| Component | Use here | States used |
|---|---|---|
| Legend (§5) | R-L legend group | default; loading = hidden-but-reserved (OQ-U12-4) |
| Heat cell (§5) | keyboard focus + pin targets | **focus**: US-7's shipped state — 2 px `color.focusRing` ring, 2 px offset, container keeps its 2 px inner padding so the ring is not clipped (§8.4); **pinned**: 2 px `color.heat.pinnedOutline`; roving `tabindex` 0/-1; `role="gridcell"` + §6 name |
| Grid rows / wrapper | `role="grid"` / `role="row"` (§6 roving-grid mechanics); grid element labelled per OQ-U12-1 | — |
| Button (secondary, §5) | table toggle | default, hover (border/text `primaryHover`), focus (2 px ring 2 px offset), active; **never disabled**; label swap + `aria-expanded`; no loading state (no request) |
| Data table (§5) | SCR-4 block | expanded only; header row, **hover row highlight** (§5 default state — cosmetic, no geometry effect; suppressed for the sticky Date fill), sticky first column (≥ 768), ring on the scroll container (focusable while expanded) |
| Tooltip (§5) | keyboard-focus preview | unchanged US-7 behaviour — activated by US-12's focus model |
| Notice, spinner, skeleton | unchanged (US-11/US-6) — the R-L row participates in the reserved-block loading rule | loading |

## States (US-12 slice)
| State | Trigger | What the user sees |
|---|---|---|
| loading | first fetch pending | R-L **reserved-but-empty** (no legend, no toggle — no payload to describe); US-6 skeleton unchanged elsewhere |
| ready (live) | payload rendered | R-L full (legend + toggle); grid keyboard-navigable; table collapsed |
| ready (zero data) | `rows: []` | legend renders (`None` + four `–` lines), toggle renders; opening SCR-4 shows the caption + header row with **no body rows** (the US-11 band already explains); empty tbody is honest — no new string |
| offline (saved copy) | fetch failed + cache (US-11) | legend ranges computed from the **cached** quartiles; toggle + table render the cached payload (same single ADR-5 payload — AC-3); US-11 band unchanged |
| unavailable (no copy) | fetch failed + no cache | R-L reserved-but-empty (no payload → no legend, no toggle); US-11 in-grid notice unchanged |
| table expanded | toggle activated | R-L toggle reads `Hide data table` (`aria-expanded="true"`); SCR-4 block appears under the heatmap with its scroll container in the tab order; everything below keeps its own height |
| cell focus | roving focus moved | focused cell: 2 px ring (US-7 state); preview opens (US-7); container `scrollLeft` keeps it visible |
| day pinned | Enter/Space (or click/tap — US-7) | pinned outline (US-7), panel content (US-7), §8.7 pin announcement (US-7's mechanism) |
| disabled | none — the toggle never disables; cells never disable | — |

## Interactions (event → result)
| Event | Result |
|---|---|
| Tab into the grid | focus lands on the active cell (initially the last drawn day) — one tab stop; container not focusable |
| Arrow key with cell focused | focus moves per the §6 map (roving tabindex: old cell `-1`, new cell `0` + focus); `scrollLeft` assignment keeps it visible; no live-region announcement; no request |
| Enter / Space on a cell | US-7 pin handler runs: panel content + pinned outline + announcement; grid scrolls the cell into view (US-7 direct-assignment); focus stays on the cell |
| Escape (cell focused, day pinned) | US-7 unpin: panel returns to prompt, outline removed; focus stays on the cell |
| Enter/Space on the focused scrollable grid area with no cell focus | n/a — outside US-12 the grid only had the container tab stop, which this story removes |
| Measure switch (US-9) with R-L rendered | four range lines recompute instantly from the same rows; single "Showing …" announcement (US-9); active cell and table (if open, re-rendered from the same payload) persist |
| Toggle activated (click, Enter, Space) — expanding | table block mounts in place under the heatmap; label → `Hide data table`, `aria-expanded="true"`; **focus stays on the toggle** (AT reads the state change via `aria-expanded`; the container becomes the next Tab stop); **0 requests** |
| Toggle activated — collapsing (from the toggle OR while focus sits inside the table/its scroll container) | table unmounts; label → `Show data as table`, `aria-expanded="false"`; **focus returns to the toggle button** (flows F-6: "Focus returns to the toggle button") — focus is never destroyed by the unmount; container leaves the tab order; **0 requests**; no live announcement beyond the button's own state |
| Tab while table expanded | … toggle → **table scroll container** → day-details controls → splits … (single pass, no trap; Shift-Tab mirrors) |
| Toggle while offline (cached render) | table renders from the cached payload (AC-3); US-11 notice/band untouched |
| Page reload | table returns collapsed (default), active cell resets to last drawn day — no persisted UI state (nothing in the baseline asks for it) |
| Retry (US-11) succeeds | per OQ-U12-2, focus moves to the grid active cell (replacing US-11's container-focus wording) |
| Anything else (hover on legend, focus on swatch) | nothing — the legend is static (swatches are not focusable) |

## Navigation
| From | Action | To |
|---|---|---|
| — | none | nothing here navigates or changes the URL (flows.md: SCR-4 is part of SCR-2) |

## Responsive behaviour
- ≥ 768 px: R-L single row 44/48; table in its own horizontal scroll container (sticky Date); legend inline worst case ≈ 625 px (None + four ≈ 126 px range lines + Less/More + group gaps and Less/More separations) ≤ the 688 px inner at 768.
- 640–767 px: R-L stacked 123/127 (same as phone — stacking follows the toggle/legend width test, not the sm breakpoint); table rules as phone reflow from < 768.
- < 640 px: R-L stacked 123/127; legend range chips (max ≈ 126 px each + 8 px margins) wrap inside the reserved 2-sm-line budget (chip total worst ≈ 560 px ≤ 2 × 328); page never gains a second horizontal scroll region (§8.12 — the stacked table reflow is the single-direction guarantee).
- Table open grows the card downward only; blocks below keep their fixed heights, so grid/tiles/splits geometry (US-6/8/9/11 pins) is untouched.
- 200 % text zoom: legend chip line grows within its wrap area; owner glances at 200 % in the UI-10 pass (US-8 OQ-U8-4 convention).
- `prefers-reduced-motion`: focus scrolling is direct-assignment (never animated); tooltip/pin behaviour unchanged (US-7 posture).

## Accessibility
- Focus order (ready, table collapsed): … toolbar radios → (band Retry, if US-11 notice) → totals (static) → **grid active cell (single tab stop)** → legend (static, no tab stops) → **table toggle** → day-details close (US-7) → splits (rows viewport when expanded, disclosures) → card bottom. With the table expanded, one more tab stop — the **table scroll container** — sits directly after the toggle and before the day-details close (DOM order = visual order: R-L row is above the day-details block). No traps; Tab always exits.
- Keyboard map and cell names: exactly §6 (adopted verbatim — AC-1's "approved UX keyboard spec"). Every control named: toggle by its label; grid by OQ-U12-1; cells by §6 names; scroll container keeps US-6's shipped label while it exists (OQ-U6-4) and loses it when US-12 removes the container tab stop.
- Focus visibility: 2 px ring + offset never clipped — the grid container keeps its 2 px inner padding (US-7/§8.4), the table container gets the same 2 px padding.
- Announcements (§8.7): pin announces the panel (US-7); measure switch announces once (US-9); **no** live announcements for arrow movement or table open/close — the AT reads the toggle's `aria-expanded`, focus stays on (expanding) or returns to (collapsing) the toggle per flows F-6, and the caption is read when Tab reaches the table's scroll container; notices carry their own `role="status"` (US-11 rule).
- Not colour alone (AC-4/AC-5): every value exists as text (cell name, preview, panel, table); the legend's range lines make each level's meaning explicit with the unit; level 0 keeps its name (`None`/`no activity`); notices pair icon + words (§8.8).
- Contrast (AC-4): heat levels 1–4 each ≥ 3:1 against `color.surface` (§2 values: #b83b43 3.1:1 lowest); level 0 (#2e2e2e, 1.3:1) is the low-contrast neutral exempted by **flows OQ-3** — "it carries no data and the table/labels give the same facts" — owner to confirm at the sprint-start gate (OQ-U12-6). Text on `surface`: 16.9:1 (US-9 precedent).
- Table semantics (§8.9): real `<table>` in every presentation; `<caption>`; `th scope="col"` header row (visually hidden below 768 — the pair-line labels are real text nodes); Date cells `th scope="row"`; newest first; populated days only.
- The grid is `role="grid"` with `role="row"`/`role="gridcell"`, roving tabindex (§6 "Because 365 cells should not each be an announced tab stop"); weekday/month labels `aria-hidden` (cell names carry dates).
- `localStorage`/payload rules untouched — everything renders from the same parsed payload (ADR-5, BR-1 allow-list; NFR-5 posture).

## UI criteria (Given/When/Then; each traced and verifiable)
| ID | Criterion | Traces to | Verification |
|---|---|---|---|
| UI-1 | Given the rendered section, when a keyboard-only user Tabs into the grid, then exactly one grid element is in the tab order, arrows move focus per the §6 map, every drawn day cell becomes focusable in turn (all reached in `day_local` order over a scripted sweep), and Enter pins the day showing US-7's panel content (date, input/output tokens, prompts, models, task types) with the pin announcement. | US-12/AC-1 (FR-5, FR-2, NFR-9) | RTL key events + Playwright keyboard sweep |
| UI-2 | Given the sprint-4 control set (radios, band Retry when present, grid cells, day-details close, table toggle, table container when expanded, split viewports/disclosures), when a Playwright script drives Tab/Shift-Tab/arrows only, then every control receives focus once per cycle with a visible focus indicator and non-empty accessible name, Enter/Space activates each, and focus exits the section both directions without a pointer event. | US-12/AC-2 (NFR-9) | Playwright keyboard-only walkthrough |
| UI-3 | Given a loaded fixture, when the table is opened, then it has one body row per payload day (grouped by `day_local`), newest first, values equal to the fixture sums (full separated numbers), the seven §8.9 column headers, and no row for any empty day — while the grid still renders those empty days as level-0 cells named `… : no activity`. | US-12/AC-3 (FR-2, FR-3, FR-5, BR-4, NFR-9, ADR-5) | RTL table-vs-fixture diff + empty-day assertion |
| UI-4 | Given the section with splits, totals and the table expanded, when axe runs in Playwright, then 0 critical/serious violations; given the token values, then levels 1–4 each contrast ≥ 3:1 against `color.surface` (unit test over `docs/ux/tokens.json`), with level 0 exempted per flows OQ-3. | US-12/AC-4 (NFR-9) | Playwright axe + token contrast unit test |
| UI-5 | Given the tokens measure, when the legend renders, then level 0 reads `None` and levels 1–4 read `min–max tokens` strings (shipped tile formatter: full < 10 000, `k` only ≥ 10 000) taken from the active-day quartiles; when the Prompts radio is activated, then the four range lines equal the prompt quartiles with the `prompts` unit and the only announcement is US-9's `Showing prompts`; given `rows: []`, the range lines render `–` and the toggle is still present. | US-12/AC-5 (NFR-9, FR-2) | RTL legend table-driven (both measures + zero rows) |
| UI-6 | Given the collapsed section, when the DOM is inspected, then no table element exists under the card and the toggle's accessible name is `Show data as table` with `aria-expanded="false"`; when it is activated, then the table block renders directly after the R-L row (day-details block follows it), the name becomes `Hide data table` with `aria-expanded="true"`, focus remains on the toggle, and no request fires; when collapsing with `document.activeElement` on the table scroll container, focus is the toggle afterwards (never body/null — flows F-6). | US-12/AC-3 (FR-5) + §8.9 + flows F-6 + owner answer (disclosure-gated) | RTL + fetch spy + focus assertions |
| UI-7 | Given the merged section, then the US-6 scroll container has no `tabindex`, exactly one gridcell carries `tabindex="0"` (the active cell; last drawn day initially), arrow movement updates the roving pair (0/−1), and a measure switch preserves the active cell. | US-12/AC-1 (NFR-9) + US-6 OQ-U6-1 owner answer | RTL attribute assertions |
| UI-8 | Given the active cell outside the container's scroll viewport, when it receives focus by any means, then the container's `scrollLeft` positions it fully visible (within the 2 px padding), `window.scrollY` is unchanged, and no animation is used under reduced motion. | US-12/AC-1/AC-2 (NFR-9) + §6/§7 motion | Playwright geometry |
| UI-9 | Given the six R-L states (loading, live, zero-data, offline, unavailable, expanded-toggle) at one pointer mode, then the R-L row height is 44/48 px from 768 and 123/127 px below, identical across states, and the grid block above and card layout below move by nothing while the table stays collapsed. | design-system §1.5 no-shift rule, US-6/US-11 conventions (NFR-9 supports) | Playwright geometry suite (1440, 700, 360) |
| UI-10 | Given the merged branch and the dev server at `http://localhost:3000` on a seeded scratch database, when the owner performs the whole section flow using keyboard only (into the grid, navigate a month, pin a day, switch measure, open the table) at desktop width and at 360 px, and runs the Lighthouse accessibility audit on the home route, then every step works, focus order follows visual order, and the score is at least 90; the owner reports agreement and the score only. | US-12/AC-6 (NFR-9) | Manual (user) |

## Open questions
| ID | Question | Suggested default |
|---|---|---|
| OQ-U12-1 | The grid element needs an accessible name once it becomes `role="grid"`; US-6's proposed container label ("AI usage activity calendar grid, scroll horizontally", OQ-U6-4) dies with the container tab stop. Proposed replacement copy: `AI usage activity calendar grid` (owner sign-off required; new string enters `activityCopy.ts` only after approval). | Approve the proposed label. |
| OQ-U12-2 | US-11's approved spec sends post-Retry-success focus to "the grid scroll container (existing tab stop)". This story removes that tab stop (US-6 OQ-U6-1). Decision recorded here: focus the **grid active cell** instead; the US-11 spec file is owner-owned, so the owner records the amendment. Confirm. | Focus the active cell; owner amends US-11's spec wording. |
| OQ-U12-3 | §8.9 mandates a table caption but §9 has none. Proposed: `AI usage activity by day, newest first`. Sign-off makes it an approved string (activityCopy-gated). | Approve the proposed caption. |
| OQ-U12-4 | §5's Legend loading state says "Hidden"; implementing it literally would change the section height when data arrives. This spec keeps the R-L row reserved-but-empty during loading and in the unavailable state (US-8 OQ-U8-2/3, US-11 OQ-U11-3 pattern). Confirm the deviation. | Reserved-but-empty. |
| OQ-U12-5 | The table ships the **Tools column** now (owner interview answer 2026-12-26) although AC-3's column list omits it — §8.9, flows F-6 and the §9 "Panel rows" row all include Tools and the payload already carries it; US-12's Out-of-scope defers only the tool **splits** (US-20). The reading of AC-3's list as a minimum is recorded here; story files are owner-owned if the owner wants the AC text aligned. | Ship 7 columns; owner optionally amends the story wording. |
| OQ-U12-6 | AC-4 requires ≥ 3:1 for each shading level but exempts the empty cell as "the low-contrast neutral assumed by flows OQ-3 (owner to confirm at the sprint start gate)". This spec claims the exemption; the owner's gate confirmation is still owed (levels 1–4 do pass ≥ 3:1 on token values). | Confirm the level-0 exemption per flows OQ-3. |
| OQ-U12-7 | US-9's approved spec forward-references this story from the splits region: "inserted after `.activity-details-block` … The US-12 table toggle will follow it" — i.e. a toggle at the card bottom. This screen puts the toggle in the R-L row under the grid (flows SCR-4: the table "expands under the heatmap" + owner answer 2026-12-26), which **supersedes** that forward reference; the US-9 spec file is owner-owned, so the owner records the update. Confirm. | Confirmed — R-L placement follows flows SCR-4 and is authoritative; US-9's sentence is stale text. |

## Change log
| Change | Reason |
|---|---|
| Initial version | Screen spec for the R-L legend/toggle row + SCR-4 table from the approved baseline (§6 keyboard model verbatim, §8.9 table rules, §9 toggle/legend strings) + owner interview answers (disclosure-gated table; under the heatmap; Tools column now) + US-6 OQ-U6-1 absorption (container tab stop → roving grid cell) |
| Review round 1 (FIX → fixed) | Focus order corrected to DOM/visual order (grid cell → toggle → table container → day-details close; R1); collapse now returns focus to the toggle per flows F-6, asserted in UI-6 (R2); legend range lines moved to `font.size.sm` per §3 (xs is grid-labels-only) with heights re-derived (44/48 and 123/127 incl. US-9's 2 px block padding; R3/R4); US-9's stale toggle-placement forward reference recorded as OQ-U12-7 (R5); table column minimums made derivable (sum 728 > 688 inner at 768; R7); legend worst-case width restated (≈ 594 inline / ≈ 500 chips; R8); legend number format pinned to the shipped tile formatter (k only ≥ 10 000; R9); §5 row-highlight hover recorded (R10f); wireframe mirrors all (token tooltip shadow, 4 px group gaps, toolbar blocks, aria-controls) |
| Review round 2 (PASS, NITs applied) | Legend worst-case widths restated to include Less/More separations and chip margins (≈ 625 inline / ≈ 560 chips; NIT-1); `aria-controls`-only-while-expanded qualifier added at the microcopy toggle row and the wireframe frame-1 note and quick-ref Toggle row (NIT-2); Prompts column minimum derivation restated as header-driven, 7 chars × 7 + 16 = 65 (NIT-3); wireframe header comment no longer claims inline SVG icons (none exist) (NIT-4) |
| Status: approved (owner, 2026-12-26) | Owner approved all seven open questions as proposed: grid name `AI usage activity calendar grid` (OQ-1); Retry-success focus → grid active cell, owner amends US-11 wording (OQ-2); table caption `AI usage activity by day, newest first` enters `activityCopy.ts` as an approved string (OQ-3); legend loading = hidden-but-reserved (OQ-4); Tools column ships now (OQ-5); level-0 contrast exemption confirmed per flows OQ-3 (OQ-6); R-L toggle supersedes US-9's card-bottom forward reference, stale sentence noted against the owner-owned US-9 spec (OQ-7) |
