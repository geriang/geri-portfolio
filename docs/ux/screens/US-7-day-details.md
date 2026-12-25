# US-7 screen: Day details preview and pinned panel (SCR-3)

Status: approved

## Story and traceability
- Story: `docs/product/stories/US-7-day-details.md` (Status: approved)
- FRs: FR-5 (day details on hover/tap). FR-3 (empty cells are interactable), FR-14 (Uncategorised shown as a normal task type) apply to content.
- BRs: BR-4 (`day_local` shown verbatim, never re-derived). NFRs: NFR-5 (no free text), NFR-8 (touch parity, 360 px), NFR-9 (a11y slice; grid parity is US-12).
- Flows: F-3 (explore a single day) — the whole story is SCR-3 of `docs/ux/flows.md`.
- Screens: SCR-3 (day details) — two parts: **SCR-3a** hover/focus preview (tooltip) and **SCR-3b** pinned details panel. Both live inside SCR-2's card; no new route, no URL change.
- Baseline: `docs/ux/design-system.md` (approved), `docs/ux/tokens.json` (approved), `docs/ux/screens/US-6-activity-heatmap-section.md` (approved — grid geometry it fixes is unchanged by US-7).
- Owner interview for this screen (2026-12-24): stat-row + list-rows panel layout; models/task types as plain comma-separated text; grid auto-scrolls the pinned cell into view.

## Data contract (display-only)
Rows of the US-4 payload carry `(day_local, tool, model, task_type, input_tokens, output_tokens, prompt_count)`. Per-day values shown are derived client-side from the in-memory payload only — no new requests on hover/tap/focus (US-5 rate limit):

| Field | Derivation | Display |
|---|---|---|
| Date | payload `day_local` (`YYYY-MM-DD`) verbatim | `Tue 12 Mar 2024` — weekday/month from static lookup tables on the string parts (US-6 pattern); **never** `new Date(...)` or locale formatting (BR-4, AC-5) |
| Input tokens | sum of `input_tokens` over the day's rows | full number, comma separators (design-system §9) |
| Output tokens | sum of `output_tokens` | as above |
| Prompts | sum of `prompt_count` | as above |
| Models | distinct `model` values of the day, payload order | comma-separated text, `color.text` |
| Task types | distinct `task_type` values of the day, payload order | as above |

Nothing else is displayed. `tool` is not shown (US-20). No element has a slot for prompt/response text (BR-1, AC-6). If a displayed `model` value contains `{` or `}`, it is reported as a US-23-class defect, not sanitised in the UI (story notes).

## Screen SCR-3a: hover/focus preview (tooltip)
- Purpose: instant at-a-glance detail for the day under the pointer or under keyboard focus, without pinning.
- Layer: rendered in a **fixed-position overlay layer** (portal) at `zIndex.tooltip` (30). Never a DOM descendant of the grid scroll container, so it is never clipped (design-system §8.4) and its appearance can never shift page content (AC-5).
- Surface: `color.surfaceRaised` fill, 1 px `color.border`, radius `radius.md` (6 px), shadow `shadow.tooltip`, padding `spacing.3` (12 px), max-width `size.tooltipMax` (280 px). **Arrow-free** (design-system §5).
- Placement: horizontally centred on the cell, 8 px (`spacing.2`) above the cell; clamped to the viewport with a 16 px gutter; flips below the cell when there is no room above (top row). At 360 px the 280 px tooltip plus 2×16 px gutter fits.
- Interior (top to bottom), regions:

| Region | Content | Style (tokens) |
|---|---|---|
| T1 Title | `Tue 12 Mar 2024` | `font.heading` 700 `font.size.base` (16 px), `color.text`, margin-bottom 8 px (`spacing.2`) |
| T2 Stat rows | three rows: `Input tokens` / `Output tokens` / `Prompts` | row = label left `font.size.sm` `color.textMuted`, value right `font.size.sm` 700 `color.text`; row height 21 px, gap 4 px (`spacing.1`) |
| T3 List rows | `Models` and `Task types` | label `sm` `color.textMuted`; values `sm` `color.text`, comma-separated, right-aligned, wrap; omitted entirely for an empty day (see SCR-3b empty rules) |

- Trigger rules (fine pointer only — `pointer: fine` and `pointerType` mouse/pen):
  - Hover: opens 100 ms after `pointerenter` on a cell; closes on `pointerleave` (no close delay). Pointer events on touch (`pointerType: touch`) never open it (AC-2: hovering is not required on touch).
  - Keyboard focus: opens immediately when a cell receives focus by any means; moves to the newly focused cell when focus changes (AC-3).
  - `Escape` (while a cell holds focus): closes the preview; if a day is pinned, also unpins it (design-system §6).
  - While a day is pinned, hovering another cell still shows the hovered day's preview; the pinned cell keeps its outline and the panel keeps the pinned day.
- Only one preview is open at any time; opening it never moves focus or scrolls anything.

## Screen SCR-3b: pinned day-details panel
- Purpose: persistent full detail for one chosen day (tap, click or Enter/Space on a cell), the touch and review surface; content is identical to SCR-3a (design-system §6: the tooltip never holds anything the panel lacks).
- Position: region **R2**, a block inside the existing activity card, directly below the US-6 grid block. Margin-top 24 px (`spacing.6`) on md+, 16 px (`spacing.4`) below md.
- **Reserved geometry (AC-5):** R2 has a fixed height — **176 px fine pointer / 200 px coarse pointer** — in every non-loading state (prompt, pinned, empty-day pinned); its content is swapped in place, so nothing in or below the section ever shifts. If a pathological fixture overflows (lists longer than the 2 wrapped lines the height allows: ≤4 models and ≤4 task types fit on single lines at md+), R2 scrolls internally (`overflow-y: auto`); test fixtures are specified to fit without scroll.
- During the US-6 loading state R2 is an **empty height-reserving div**: no card, no text (keeps merged US-6 UI-1/UI-5 assertions true — the loading DOM stays heading + intro + hidden loading text + cells). Section reserved height becomes ≈ 390 + 24 + 176 ≈ **590 px** at md+ fine pointer (tests may assert `section ≥ 590px` at ≥768 px, fine pointer).
- Card (pinned and prompt states): `color.surfaceRaised` fill (design-system §2: raised surface is the pinned-panel colour), 1 px `color.border`, radius `radius.lg` (8 px), padding `spacing.4` (16 px).

| Region | Content | Style (tokens) |
|---|---|---|
| P1 Header row | P1a date title; P1b close control at the right end | P1a `font.heading` 600 `font.size.lg` (18 px) `color.text`, line-height `tight`; P1b icon button (see Components) |
| P2 Stat row | three columns, equal width, gap 16 px (`spacing.4`); margin 8 px (`spacing.2`) below header and below the row | label `font.size.sm` `color.textMuted`; value `font.size.xl` (22 px) 700 `font.heading` `color.text` (summary-tile language; rows match approved copy labels) |
| P3 List rows | `Models:` and `Task types:` label + comma-separated values, same line, wrap | label `font.size.sm` `color.textMuted`; values `font.size.sm` `color.text`; gap between rows 4 px (`spacing.1`) |

- Prompt state (no day pinned): P1–P3 are not rendered; centred in R2, `font.size.sm` `color.textMuted`: “Select a day to see its details.” (approved copy).
- Pin mechanics:
  - Pin triggers: `pointerup`/`click` on a cell (any pointer type — tap on coarse, click on fine) and `Enter`/`Space` on a focused cell (US-12 fires these from its key handler; US-7 implements the handler).
  - Pinning day X: X's cell gets a 2 px outline in `color.heat.pinnedOutline` (cell fill and size unchanged); R2 shows X's content in place; the grid container scrolls so X's cell is visible inside its **own** container (owner decision): a direct `scrollLeft` assignment, instant in every motion mode (US-6 no-smooth-scroll posture). The page itself never scrolls.
  - Replacing: pinning day Y replaces X's content and outline in the same instant; same replace on tap (AC-2).
  - Unpin: panel close control, `Escape`, or re-activating the already-pinned day (flows F-3). R2 returns to the prompt state; the outline is removed.
  - Touch never shows SCR-3a (AC-2: hovering not required at any point).
- Interaction with US-11/US-12 (out of scope here, recorded so the seam is clear): period change clears the pinned day (flows F-5) — US-11/US-12 own that call; roving tabindex and full arrow traversal are US-12 (see OQ-U7-3).

## Content and microcopy
All strings below are from the owner-approved OQ-6 copy set (design-system §9); US-7 adds **no visible copy** beyond it.

| Where | Text | Source |
|---|---|---|
| Tooltip/panel title | `Tue 12 Mar 2024` (day_local per static-table format) | approved |
| Panel rows | `Input tokens`, `Output tokens`, `Prompts`, `Models`, `Task types` | approved (the `Tools` row is US-20, omitted) |
| Prompt state | `Select a day to see its details.` | approved |
| Empty day | `No recorded activity on this day.` | approved |
| Numbers | full with comma separators (`18,240`) — details never use `18.2k` | design-system §9 |
| SR-only: close button name | `Close day details` | **proposed** — OQ-U7-1 |
| SR-only: panel region label | `Day details` | **proposed** — OQ-U7-1 |

Empty-day detail (AC-4, both surfaces): date title, the approved zero-usage statement, and the three numeric rows each showing `0`. The `Models` and `Task types` rows are **omitted** for an empty day — there are no payload values to display, and omission (a) keeps AC-6's "only the date, the three numeric totals and the models and taskTypes values" exact and (b) is not "blank": the statement plus three zeros is an explicit, complete answer. Never a blank area, never a missing panel.

## Components (from the approved inventory)
| Component | Use here | States used |
|---|---|---|
| Tooltip | SCR-3a preview | default (raised surface, arrow-free); opens/closes; no other states |
| Day details panel | SCR-3b | prompt, pinned, empty-day pinned |
| Card | panel surface (`surfaceRaised` variant per §2) | default, loading (empty reserved div) |
| Heat cell | pin/hover targets | levels 0–4; **hover**: 1 px `color.text` outline (design-system §5 heatmap row); **focus**: 2 px `color.focusRing` ring, 2 px offset (§8.4 — not clipped: the scroll container already carries 2 px inner padding); **pinned**: 2 px `color.heat.pinnedOutline` outline, fill unchanged |
| Button (secondary) | panel close control | default, hover (border/text `primaryHover`), focus ring, active |
| Skeleton | n/a in US-7 (loading surface unchanged from US-6) | — |

**Proposed new variant (flagged, not silently added):** the P1b close control is an icon-only button — the inventory's secondary Button reduced to an icon-only square: 24 px minimum target (`size.minTarget`), drawn 40 px fine / 44 px coarse (`size.controlHeight`/`controlHeightCoarse`), `XMarkIcon` (decorative, `aria-hidden`), accessible name `Close day details`, positioned top-right of P1 with 4 px (`spacing.1`) negative offset into the card padding. It reuses every secondary-button state; only the geometry is new.

Not used: notice, spinner, meter row, table, select, toggle, chip (US-8–US-12).

## States
### SCR-3a preview

| State | Trigger | What the user sees |
|---|---|---|
| loading | n/a — no preview during the grid skeleton | — |
| closed (default) | no hover, no cell focus, or after close/Escape | nothing; overlay layer empty |
| shown-populated | hover/focus a day with rows | T1 date, T2 three totals, T3 models + task types |
| shown-empty | hover/focus a gap day | T1 date, zero-usage statement, T2 rows all `0`, T3 omitted |
| error | n/a — details never fail independently (payload is already in memory); load errors are US-11's notices | — |
| disabled | n/a | — |
| success | = shown-populated | — |

### SCR-3b panel

| State | Trigger | What the user sees |
|---|---|---|
| loading | US-6 fetch pending | empty 176/200 px height-reserving div, no card, no text |
| prompt (default) | ready, nothing pinned | raised card, centred muted `Select a day to see its details.` |
| pinned-populated (success) | tap/click/Enter on a day with rows | P1 date + close, P2 three stat columns, P3 Models/Task types rows; cell outline on the pinned day |
| pinned-empty | activate a gap day | P1 date + close, P2 stat values `0`, P3 omitted, zero-usage statement between P1 and P2 |
| error | n/a (see above) | — |
| disabled | n/a (no control is disabled in US-7) | — |

## Interactions (event → result)
| Event | Result |
|---|---|
| `pointerenter` on a cell, fine pointer, mouse/pen | after 100 ms, preview opens for that day in the overlay layer; no focus change, no scroll |
| `pointerleave` cell | preview closes immediately |
| cell receives focus (any means) | preview opens for that day immediately; moving focus to another cell moves the preview (AC-3) |
| `Escape` with a cell focused | preview closes; if pinned, unpin (panel → prompt, outline removed) |
| `pointerType: touch` tap on a cell | preview never appears; the day becomes pinned (or the pin is replaced/unpinned); grid scrolls the cell into view in its own container |
| click (fine pointer) on an unpinned cell | same pin behaviour as tap |
| click/tap on the **pinned** cell | unpin; panel → prompt |
| `Enter`/`Space` on a focused cell | pin that day (US-12 wires the key handling; handler lives here) |
| click/tap the panel close control | unpin; focus stays where it was (the panel close keeps focus if it was activated by keyboard) |
| pin day X while day Y is pinned | content and outline swap in one paint; no intermediate prompt flash; grid scrolls X into view |
| any of the above | zero layout shift anywhere on the page (AC-5); zero network requests (US-5 posture) |
| `prefers-reduced-motion: reduce` | no open/close transitions (instant); into-view scroll is a direct assignment, instant in all modes |

## Navigation
| From | Action | To |
|---|---|---|
| SCR-2 grid cell | hover / focus | SCR-3a preview (overlay) |
| SCR-2 grid cell | tap / click / Enter / Space | SCR-3b panel pinned |
| SCR-3a | pointer leave / blur / Escape | SCR-2 (preview closed) |
| SCR-3b | close control / Escape / re-activate pinned day | SCR-2 (prompt state) |

No action changes the URL or leaves the home page (flows.md).

## Responsive behaviour
- <768 px: R2 margin-top 16 px; card padding 16 px; R2 height 200 px (coarse); P2 stays three equal columns (labels are two words max, values fit at 360 px: card inner ≈ 296 px → ≈ 88 px per column); tooltip 280 px max fits with 16 px viewport gutters.
- ≥768 px: R2 margin-top 24 px; height 176 px (fine pointer); everything token-fixed as above.
- Coarse pointer from any viewport width: coarse R2 height applies; hover surfaces (preview, cell hover outline) are absent on touch.
- 200 % text zoom: P3 rows wrap (still within the reserved height for fixture-level list sizes); P2 stat values do not shrink; if an extreme zoom makes P1–P3 exceed the reserved height, R2 scrolls internally — the page never shifts.
- Pinned-cell into-view scroll touches only the grid's own horizontal container (NFR-8; US-6's two-dimensional exception).

## Accessibility
- Focus order within the section (unchanged US-6 stops + new): … → grid scroll container (single Tab stop) → **panel close button (only while pinned)** → next page stop. Cells are not individual Tab stops in US-7 (US-12 owns roving tabindex — OQ-U7-3); the focus handler opens the preview whenever a cell gains focus by any means, which is also what the AC-3 RTL test drives.
- Preview: `role="tooltip"` with an `id`; the triggering cell carries `aria-describedby` pointing at it while open. Content change (focus moves to another cell) updates the describedby target — no `aria-live` on the tooltip (avoid chattering; US-12's cell names carry the per-day reading).
- Panel: `<section>`-level region `aria-label="Day details"` (proposed string, OQ-U7-1) with `aria-live="polite"`: pinning/repinning announces the new date and values; unpinning announces the prompt line. No announcement on hover preview.
- Close button: named `Close day details` (proposed, OQ-U7-1); icon `aria-hidden`; keyboard-operable (Enter/Space); visible 2 px `color.focusRing` ring, 2 px offset.
- Pinned cell outline (`color.heat.pinnedOutline`, #fafafa on any level: ≥3:1 against all five heat colours — decorative reinforcement of the announced panel, WCAG 1.4.11 not relied on).
- All values are text (never colour-only); numbers formatted en-SG with separators (design-system §8.13). Contrast: `text` on `surfaceRaised` 15.1:1; `textMuted` on `surfaceRaised` 6.0:1 (design-system §2) — both pass AA.
- Touch parity: everything hover can do, tap can do (WCAG 2.1.1 pointer gestures; design-system principle 3). Targets: close 40/44 px; cells keep US-6's covered exception until US-12's table.
- `prefers-reduced-motion`: instant preview open/close, instant into-view scroll, no transitions (design-system §7).

## UI criteria (Given/When/Then)
| ID | Criterion | Traces to | Verification |
|---|---|---|---|
| UI-1 | Given a populated day in the rendered grid (fine pointer), when `pointerenter` fires and 100 ms elapse, then a `role="tooltip"` overlay shows the day's `day_local` formatted `Tue 12 Mar 2024`, the summed `input_tokens`, `output_tokens`, `prompt_count`, and the distinct `model` and `task_type` values as comma-separated text. | US-7/AC-1 (FR-5) | RTL pointer test vs fixture sums |
| UI-2 | Given a touch tap on a cell, then no tooltip ever appears; the panel (prompt → pinned) shows the same six values; a second tap on another cell replaces them in place; the close control returns it to the prompt. | US-7/AC-2 (FR-5, NFR-9) | RTL touch simulation |
| UI-3 | Given `focus` on a cell, the tooltip shows that day's values immediately; `focus` on another cell moves it; `Escape` dismisses it and unpins if pinned. | US-7/AC-3 (FR-5, NFR-9) | RTL focus/keydown test |
| UI-4 | Given a gap day (absent from the payload), in each of hover/focus/pin modes, the detail shows the date, “No recorded activity on this day.” and `0` for all three totals, and no Models/Task types rows; never blank, never missing. | US-7/AC-4 (FR-3, FR-5) | RTL gap-day fixture test |
| UI-5 | Given any sequence of preview/pin/replace/close (including coarse pointer with the 200 px block), the bounding y-position of the card's bottom edge and of every element below the section is constant; R2 is exactly 176 px (fine) / 200 px (coarse) in all ready states. | US-7/AC-5 (NFR-8) | Playwright position check across states |
| UI-6 | Given the fixture day `2026-12-22`, the shown title equals `Tue 22 Dec 2026` derived from the `day_local` string via static tables; no `Date`/`toLocaleString` call formats a displayed date. | US-7/AC-5 (BR-4) | RTL title assertion (+ lint/review scan) |
| UI-7 | Given marker strings in unused payload fields (incl. prompt text), when details open via hover, tap and keyboard, then the tooltip and panel DOM contain only: date title, three numeric totals, payload `models` and `taskTypes` values, and approved labels — no marker. | US-7/AC-6 (NFR-5, BR-1) | RTL marker scan in all three modes |
| UI-8 | Given a cell in the first visible row (tooltip would collide with the card top) or the far-right column, the tooltip flips below / clamps inside the viewport with a 16 px gutter, renders in the overlay layer (`z-index` 30) and is never clipped by the grid container. | design-system §8.4, US-7/AC-5 | Playwright screenshot/geometry check |
| UI-9 | Given day X pinned, X's cell has a 2 px outline in `color.heat.pinnedOutline` read from the tokens module and unchanged fill; pinning Y moves the outline; unpinning removes it; no hex literal appears in source. | design-system §6, US-7/AC-2 | RTL style assertion + token-lint scan |
| UI-10 | Given a pin whose cell is outside the grid container's visible window, then the container's `scrollLeft` changes (direct assignment) so the cell is visible, `window.scrollX`/`scrollY` never change, and the assignment is instant under `prefers-reduced-motion`. | US-7/AC-5, NFR-8 (owner interview) | Playwright scroll-position test |
| UI-11 | Given the tooltip open, the focused/hovered cell's `aria-describedby` references it; given a panel pin, the panel region is `aria-live="polite"`, labelled “Day details”, and the close button is named “Close day details” and is the next Tab stop after the grid container while pinned. | US-7/AC-2, AC-3, NFR-9 (story note: a11y exposure) | RTL/axe test (axe run: Manual alongside Playwright) |
| UI-12 | Given the merged branch on the dev server, when the owner hovers, taps (touch emulation) and tabs-to a real day at `http://localhost:3000`, each shows values matching the same day's `GET /activity` rows, nothing shifts, and the panel/tooltip match this wireframe and `tokens.json`. | US-7/AC-7 | Manual (user) |

## Open questions
| ID | Question | Suggested default |
|---|---|---|
| OQ-U7-1 | Two screen-reader-only strings are outside the approved OQ-6 copy set: close-button name `Close day details` and panel region label `Day details`. Owner sign-off required before implementation (same pattern as OQ-U6-4). | Use as proposed. |
| OQ-U7-2 | design-system §2 says “the pinned day shows its level number” (not-colour-alone aid), but US-7/AC-6 limits displayed text to date + three totals + models + task types. Following the story, **US-7's panel shows no level number**; the §2 note needs reconciliation (suggested owner: US-12's cell accessible names and table). | US-7 omits the level number; owner reconciles §2 for US-12. |
| OQ-U7-3 | Between US-7 and US-12 merging, cells are not individually reachable by keyboard (grid container is the single Tab stop; roving tabindex is US-12). The focus→preview handler ships and is tested now, but a keyboard visitor cannot yet walk the grid. | Accept as interim (US-12 is scheduled in this sprint); US-12 wires arrows + Enter/Space pin. |
| OQ-U7-4 | Close-control geometry (40/44 px square icon button) is a new *variant* of the inventory's secondary Button, flagged above because the inventory has no icon-only button. | Approve the variant or replace with a text button “Close” (secondary, h 40 px). |

## Change log
| Change | Reason |
|---|---|
| Initial version | SCR-3 spec from approved baseline + owner interview 2026-12-24 (stat-row panel layout, plain-text value lists, into-view pin scroll) |
