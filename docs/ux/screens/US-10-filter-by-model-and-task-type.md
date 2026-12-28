# US-10 screen: Filter by model and by task type

Status: approved (owner, 2026-12-28)

## Story and traceability
- Story: `docs/product/stories/US-10-filter-by-model-and-task-type.md` (Status: approved)
- FRs: FR-10 (filter by one model), FR-11 (filter by one task type), FR-7 (streaks follow the filter), FR-14 ("Uncategorised" selectable as an ordinary value). FR-8/FR-9 (the splits) and FR-2/FR-3/FR-5/FR-6 are re-rendered under the filter rather than newly delivered.
- BRs/NFRs: BR-1 (option and chip text only from allow-listed payload metadata — DOM marker scan), BR-4 (filtered streaks grouped by `day_local` only), BR-5 (model names verbatim), BR-6 (task labels as configured), NFR-1 (+30 KB gzip budget), NFR-9 (keyboard, announcements, contrast, axe).
- ADRs: ADR-5 (filtering is a client-side transformation of the one loaded payload — zero added requests; the cache keeps holding the **unfiltered** response).
- Flows: **F-4** (switch measure and filter — the filter leg, the "any activity left?" branch and the no-match/clear loop) and the FR-10, FR-11, FR-7, FR-14 rows of the flows.md map. SCR-2 (activity section) — this story adds the **filter toolbar region (R-F, new)** and the **active-filter chip band (R-C, new)** to SCR-2, plus the **no-match notice (R-M, new)** inside the grid block. No new screen, no route, no URL change.
- Baseline: `docs/ux/design-system.md` (approved) §5 Select, Filter chip, Button (secondary), Notice, Heat cell, Meter row; §6 (levels, cell names); §7 (toolbar composition, chip row, "no Apply button", empty states incl. "Filters match nothing"); §8.4/8.5/8.6/8.7/8.8/8.12/8.13; §9 (No match, Filters reset strings). `docs/ux/tokens.json` (approved).
- Approved sibling screens are the geometry, reserved-block and loading conventions: US-6 (grid block 122/184 px, single card, loading byte-pin), US-7 (R2 panel 176/200 px, zero-day state, panel live region), US-8 (R0 tiles 92/240 px, zero state, parameterised aggregation), US-9 (R-T toolbar block 44/48 px incl. 2 px ring-room padding, R-S splits 255/526 px, the one polite `[role="status"]` region), US-11 (status band, offline/unavailable notices, cache written from the unfiltered payload), US-12 (R-L legend row 44/48 and 123/127 px, `–` for a non-computable range, tab-stop list pattern, `–` glyph reuse).
- Story-level decisions settled here (the four the story leaves to the start gate), owner interview 2026-12-28:
  1. **Affordance** — native `<select>` per dimension with an "All" first option, plus the chip row and a Clear filters button. Split rows stay non-interactive `li` as US-9 shipped them (design-system §7 prescribes exactly this toolbar).
  2. **Shading basis under an active filter** — quartiles **rescale to the filtered rows**; §6's legend range lines already print the real min–max per level, so the basis is self-disclosing and no legend note is added.
  3. **Pinned day whose rows the filter does not match** — the pin **persists** and the panel shows US-7's approved zero state.
  4. **Announcements** — one polite region (§8.7), the one US-9 shipped, reused; the mechanism is `design`'s, the strings are here.
- Owner also decided (2026-12-28): the Clear filters control appears **once** — the no-match notice owns it while a no-match is showing (resolves §7's unconditional chip-row rule against §9's message-embedded button, see R-C/R-M and OQ-U10-3); the no-match notice uses the **info** status style; `docs/ux/tokens.json` is **not** edited by this pass — the needed values are all existing tokens (see § Tokens).

## Filter state (display-only contract)
Client-side only. Never persisted, never in the URL, never written to storage (story Out of scope; ADR-5's response cache stays the only stored value, written from the **unfiltered** payload — US-11's cache-write equality test stays green).

```
FilterState = { model: string | null, taskType: string | null }   // ≤ 1 value per dimension (FR-10, FR-11)
```

- "All" is the `null` state of a dimension. It is **not** a payload string: the option carries `value=""`, every other option carries the raw metadata string (no sentinel can collide with a payload value, and no label is ever re-mapped — BR-5, BR-6).
- Single derivation point, mirroring the shipped `useMemo`: served rows → **filtered rows** (`model === state.model` when set, `taskType === state.taskType` when set, AND-combined, flows A-7) → every consumer takes the filtered set: grid cells and quartiles, totals, streaks, both splits, day preview, pinned panel, table rows. The payload's own rows are never mutated (display-only transformation).
- Option **lists** come from `metadata.models` and `metadata.taskTypes` verbatim, **not** from the row intersection — AC-1/AC-2 say "the payload metadata entries plus an 'All' option". A metadata value with no rows is therefore selectable and produces the no-match view. This is a deliberate asymmetry with US-9's splits, which enumerate rows ∩ metadata (OQ-U10-6).
- Comparison is byte-equal on the payload strings; no trimming, casing or normalisation anywhere in the path (BR-4/BR-5/BR-6, and the US-8/US-9 no-`new Date(`/no-`Intl.` posture extends to filter values).
- Streak bounds stay the **period's** `from`/`to`/`asOf` from metadata under any filter — only the row set narrows. `day_local` remains the sole grouping authority (AC-4, BR-4).

## Screens

### R-F: filter toolbar (new region of SCR-2)
- ID: SCR-2 region **R-F**. Purpose: choose at most one model and at most one task type, applying at once with no Apply button (§7), over the already-loaded payload.
- Position: inside the single section card, **directly after `.activity-measure-block` (US-9's R-T) and before US-11's status band** — the shipped DOM order is heading → intro → measure block → status band → totals → grid, and US-9's own spec forward-references "US-10's filter selects … will extend this same toolbar row". Reading and tab order becomes measure → Model → Task type, matching §7's control order (Measure, Period, Model, Task type, Tool; Period is US-19, Tool is US-20).
- It is a **separate block** from `.activity-measure-block`, not new content inside it: US-9's 44/48 px block height is pinned by the merged geometry tests, and this story must not move it. Both blocks are plain areas of the one card — no card, no background, no border, no new landmark.

```
div.activity-filter-block              (fixed height, reserved in every state)
  div.activity-filter-field            ×2 — Model, then Task type
    label.activity-filter-label        "Model" / "Task type" (sm, muted) — visible (§8.6), for=<id>
    select.activity-filter-select      native <select>; value "" = All
      option value=""                  "All"            (always first)
      option value=<metadata string>   ×N, metadata order, text byte-equal
```

| Thing | Rule | Derivation |
|---|---|---|
| Block padding | **2 px all round** | ring-room convention from US-9's toolbar and US-12's R-L row, so the 2 px focus ring + 2 px offset is never clipped (§8.4) |
| Field label | `font.body` 400 `font.size.sm` (14 px), line-height 1.5, `color.textMuted`; `margin-bottom: spacing.1` (4 px) | 21 px; label above the control, per §5 Select |
| Select | `size.controlHeight` **40 px** fine / **44 px** coarse (`size.controlHeightCoarse`); fill `color.surface`; 1 px `color.borderStrong`; radius `radius.md` (6 px, §4 "controls 6 px"); text `font.size.sm` `color.text`; padding-inline `spacing.3` (12 px); native arrow kept (no icon to add, no external asset) | §5 Select states; border `borderStrong` 5.0:1 → non-text 3:1 met |
| Field width ≥ 640 px | two fields in one flex row, `flex: 1 1 0` (equal columns), column-gap `spacing.4` (16 px), `min-width: 0` so the native control ellipsises instead of pushing width | card inner at 640 px ≈ 576 px → 2 × ≈ 280 px |
| Field stack < 640 px | one field per row, full width, row-gap `spacing.4` (16 px) | 360 px card inner ≈ 296 px (360 − 2×16 gutter − 2×16 card padding, US-6) |
| **Block height (fine pointer)** | **69 px** from 640 px; **150 px** below 640 px | 21 + 4 + 40 + 2×2 = 69; 2 × 65 + 16 + 4 = 150 |
| **Block height (coarse pointer)** | **73 px** from 640 px; **158 px** below 640 px | 21 + 4 + 44 + 2×2 = 73; 2 × 69 + 16 + 4 = 158 |
| Block margin-bottom | `spacing.4` (16 px) below md; `spacing.6` (24 px) from md | mirrors US-9's toolbar and US-8's totals block |
| Native popup | `color-scheme: dark` on the select, so the browser's option list renders dark on this dark section | usability rule, no token involved |

Heights are constant per (width band, pointer mode) across **loading, ready-unfiltered, one filter, both filters, no-match and zero-payload** states — state never changes geometry (US-6/7/8/9/11/12 no-shift rule); width and pointer mode may.

### R-C: active-filter chip band (new region of SCR-2)
- ID: SCR-2 region **R-C**. Purpose: name the active filters in words, offer one-click removal per dimension, and offer Clear filters (§7 "Selecting a filter adds a chip row below the toolbar … 'Clear filters' appears when any filter is active").
- Position: directly after `.activity-filter-block`, before US-11's status band. At most **two** chips exist (one per dimension), so no inner scroll, no "Show all", no disclosure is needed here — unlike US-9's split viewport.

```
div.activity-chip-band                       (fixed height, reserved in every state)
  ul.activity-chip-list  aria-label="Active filters"   (2 px ring-room padding lives on the band)
    li.activity-chip                       ×0–2 — Model first, then Task type
      span.activity-chip-label aria-hidden   "Model: example/Model-A"   (one line, ellipsis)
      span.visually-hidden                   full "Model: example/Model-A" (AT text, never truncated)
      button.activity-chip-remove            aria-label="Remove filter Model: example/Model-A"
                                             XMarkIcon, aria-hidden, decorative
    button.activity-clear-filters            "Clear filters"  — suppressed while R-M is showing (OQ-U10-3)
```

| Thing | Rule | Derivation |
|---|---|---|
| Band padding | **2 px all round** | same ring-room convention as R-F and US-12's R-L row |
| Chip | height **24 px** fine (`size.minTarget`) / **44 px** coarse (`size.controlHeightCoarse`); fill `color.surfaceRaised`; radius `radius.pill` (§4 "pills 9999 px (filter chips)"); padding-inline `spacing.3` (12 px); text `font.size.sm` `color.text`, one line, ellipsis; no border (§5 chip = "Pill, raised surface, text plus x button") | 24 px meets WCAG 2.2 target size (24 px min); chip-to-chip gap `spacing.2` (8 px) ≥ the 4 px spacing rule |
| Chip remove button | square: **24 × 24 px** fine / **44 × 44 px** coarse, transparent, no border; icon 16 px fine (`spacing.4`) / 20 px coarse (`spacing.5`); `color.text`; hover `color.primaryHover` (both text and icon); focus ring on the button | §5 Filter chip states ("x highlights", "Ring on the x button") |
| Chips row layout ≥ 768 px | chips and Clear filters share one row: chips left (row start), Clear filters at the row end; column-gap `spacing.2` (8 px) | card inner at 768 px ≈ 688 px fits two fixture chips + Clear; below that they would not |
| Chips row layout < 768 px | chips on their own line (each chip `max-width: calc(50% - 4px)`, label ellipsises to one line), Clear filters on a second line at the row start; row-gap `spacing.2` (8 px) | card inner at 360 px ≈ 296 px — two full "Task type: Coding/implementation" chips cannot fit (OQ-U10-2) |
| **Band height (fine pointer)** | **44 px** from 768 px; **76 px** below 768 px | 40 (Clear) + 2×2 = 44; 24 (chip) + 8 + 40 (Clear) + 2×2 = 76 |
| **Band height (coarse pointer)** | **48 px** from 768 px; **100 px** below 768 px | 44 + 4 = 48; 44 + 8 + 44 + 4 = 100 |
| Band margin-bottom | `spacing.4` (16 px) below md; `spacing.6` (24 px) from md | mirrors the shipped blocks |
| Empty (no filter active) | the band renders at its reserved height **with no text and no button** — it is not removed from the DOM | keeps the card bottom still when the first filter is set; the same reserved-but-empty rule US-9's disclosure row and US-12's legend row follow |

### R-M: no-match notice (new region of SCR-2)
- ID: SCR-2 region **R-M**. Purpose: say that nothing matches, and give the way out, without an error tone (§7 "Filters match nothing: grid shows all level 0, the no-match notice and Clear filters button; totals show 0").
- Position: **directly beneath the day grid**, as the sibling after `.activity-grid-block` and before US-12's R-L legend row — it explains the grid, so it sits with it. The all-level-0 grid stays visible above it (§7's literal reading; the alternative of replacing the grid, as US-11's unavailable notice does, is OQ-U10-7).
- **Not height-reserved**: it mounts only when a filter combination matches zero rows, i.e. on a deliberate control change. This is the same class of growth US-12 accepted for the table ("user-initiated growth, not an automatic layout shift"). Every other new block in this story is reserved.

```
div.activity-notice.activity-notice--info     role="status"  (announces itself)
  span (InformationCircleIcon, aria-hidden, 16 px fine / 20 px coarse, color.status.info)
  p "No activity matches these filters."      sm, color.text
  button.activity-clear-filters "Clear filters"   §5 Button (secondary) — 40/44 px, 1 px borderStrong, radius.md
```

| Thing | Rule | Derivation |
|---|---|---|
| Notice box | fill `color.statusSurface.info`; 1 px `color.border`; radius `radius.lg` (8 px); padding `spacing.3` (12 px); margin-top `spacing.4` (16 px) from the grid | §5 Notice = "Status surface, icon, text, optional button"; info chosen because nothing went wrong (§2 warns against red-as-error) |
| Text | `font.size.sm` `color.text`, one line at fixture lengths | `color.text` on `statusSurface.info` ≥ 15:1 (§2 status-surface note) |
| Icon | 16 px fine / 20 px coarse, `color.status.info`, `aria-hidden` — the words carry the meaning (§8.8) | `spacing.4` / `spacing.5` |
| Clear filters button | `size.controlHeight` 40 px fine / 44 coarse; 1 px `color.borderStrong`; `radius.md`; text `color.text` `font.size.sm`; padding-inline `spacing.3`; ≥ 640 px it sits on the text line at the box end; below 640 px it sits on its own line under the text, row-gap `spacing.2` | §5 Button (secondary) — the stock button, no new variant needed |
| **Growth when shown (fine)** | **+80 px** from 640 px; **+109 px** below 640 px | max(21, 40) + 2×12 = 64, + 16 margin = 80; 21 + 8 + 40 + 24 + 16 = 109 |
| **Growth when shown (coarse)** | **+84 px** from 640 px; **+113 px** below 640 px | max(21, 44) + 24 + 16 = 84; 21 + 8 + 44 + 24 + 16 = 113 |

Trigger boundary: R-M shows **only** when the payload has rows and the filter combination matches none of them. A payload with `rows: []` is US-11's "No data yet" territory, **not** a filter no-match, and must not raise R-M.

## Content and microcopy
Baseline-approved strings (§5/§7/§9) are used verbatim where they exist; the rest are **new strings proposed here** and, per the US-6/AC-4 precedent, they enter the code through `frontend/src/components/activity/activityCopy.ts` only — this file is their byte-exact source, so `__tests__/activityCopy.test.ts` can scan them here the way US-12's `GRID_NAME` / `TABLE_CAPTION` / `COL_DATE` are scanned in the US-12 screen doc (OQ-U10-4). No component inlines a string.

| Where | Text | Rule |
|---|---|---|
| Field labels | `Model` · `Task type` | **new** (sm, muted, visible). Associated by `<label for>` (§8.6). Distinct from §9's split headings `Models` / `Task types`, which stay plural and unchanged |
| "All" option | `All` | §5/§7 "an 'All' first option". Same word in both selects — the visible label above disambiguates ("Model: All"); `value=""` |
| Option labels | `example/Model-A` · `Coding/implementation` · `Uncategorised` | payload metadata **verbatim** (BR-5, BR-6, FR-14): never re-mapped, trimmed, cased, sorted or translated; native select ellipsises an over-long value, the full string stays the option's own text; a value containing `{` or `}` is a US-23-class defect, not something the UI sanitises |
| Option order | `All` first, then metadata order, never by share | deterministic and keyboard-stable; AC-1/AC-2 constrain membership, not order (US-9's share-desc order is for splits, where the row *is* the data) |
| Chip text | `Model: example/Model-A` · `Task type: Coding/implementation` | §7's chip pattern verbatim shape; dimension word + `: ` + value. Visible span `aria-hidden` (may ellipsize); a visually-hidden sibling carries the **untruncated** full string, so AT never hears a clipped model name (US-8/US-9 owner pattern) |
| Chip remove name | `Remove filter Model: example/Model-A` | §8.6 rule verbatim ("chips' remove buttons are named 'Remove filter Model: X'"); icon is `aria-hidden` |
| Clear filters | `Clear filters` | §5, §7, §9 (no-match row) — the one string for both placements |
| No-match message | `No activity matches these filters.` | §9 "No match" row, **verbatim including the full stop**; the `[Clear filters]` in that row is the button beside it |
| Filter announcement | `Model filter on: 12 active days, 4,210 tokens` · `… , 620 prompts` · `Task type filter on: …` · `Model filter cleared: …` · `Task type filter cleared: …` | **new**, composed on §8.7's approved example ("Model filter on: 3 active days, 412 prompts"). `{n} active days` = days with ≥ 1 matching row, singular `1 active day`; the figure is the current measure's sum, **full with separators** (§8.13 — AT never hears "4.2k"); unit word `tokens`/`prompts` follows the measure |
| Clear announcement | `Filters cleared: 41 active days, 31,910 tokens` | **new**, same composition; one announcement for a both-dimensions clear |
| Filtered pin announcement | none of its own | the panel's zero state is US-7's, and R-F's single announcement is the only one (see OQ-U10-5 for the live-region mechanics) |
| Filter reset (value gone after a successful US-11 Retry) | `Filters reset: example/Model-A is not in the latest data.` | **new**, composed on §9's "Filters reset:" line; only fires on the US-11 Retry path, never on a filter action (OQ-U10-8) |
| Chip list name | `Active filters` | **new**, the `aria-label` on the chips `ul`; it makes AT say "list, 2 items" and gives the band a name without adding a heading (§8.2 keeps the heading tree as shipped) |
| Anything else | **Nothing.** No "Filters" heading, no result-count line, no "Apply", no filter state in the legend, no help text. Legend, intro, heading, last-updated line and the table caption are owned by US-6/8/11/12 and are not touched |

Cell names under an active filter keep §6's two approved forms (`Tue 12 Mar 2024: 18,240 tokens, 12 prompts` / `… : no activity`). A day with no matching rows reads `no activity`; the active chips and the no-match notice carry the filter context, so no new filter-scoped cell-name string is introduced (US-12's cell-name pin stays byte-equal).

## Components (from the approved inventory — no new component, no new variant)
| Component | Use here | States used |
|---|---|---|
| Select (§5) | Model, Task type | **default** (surface fill, 1 px `borderStrong`, visible label above, "All" first); **hover** (border `color.primaryHover`); **focus** (2 px `color.focusRing` ring, 2 px offset, not clipped — the 2 px block padding carries it); **disabled** (`color.textDisabled` text and border) — used when that dimension's metadata list is empty, per §5's "used when a list has no options" (OQ-U10-9); **error** n/a (there is no free text and no invalid combination, §7); **loading** = the block is reserved-but-empty, so no per-control loading state renders (US-6 byte-pin; §5's "disabled while the period loads" belongs to US-19's Period select) |
| Filter chip (§5) | the two active filters | **default** (raised-surface pill, text + x button); **hover** (x highlights); **focus** (ring on the x button); disabled n/a, error n/a, loading n/a (band reserved-but-empty) |
| Button (secondary) (§5) | Clear filters (chip band) and Clear filters (no-match notice) | default, hover (border + text `primaryHover`), focus ring, active; **loading** n/a (client-side, instant, never disabled — unlike Retry) |
| Notice (§5) | R-M no-match | default only (info status surface, icon, text, button); loading hidden entirely; error n/a |
| Heat cell / Heatmap grid (§5, §6) | the all-level-0 no-match grid | levels 0–4 recomputed over filtered rows; level 0 for every drawn day when nothing matches |
| Legend (§5, US-12) | range lines follow the filtered quartiles | default; zero matching days → four `–` lines (US-12's non-computable glyph, no new copy) |
| Summary tile (§5, US-8) | totals and streaks under a filter | default, and US-8's **zero state** during a no-match (`0`, `0`, `0`, `0 days`, `0 days`) |
| Meter row (§5, US-9) | both splits under a filter | default; shares renormalise against the filtered total; empty at no-match (headings stay, per US-9's zero-payload rule) |
| Tooltip / Day details panel (§5, US-7) | preview and pinned panel under a filter | default, pinned, and US-7's **zero-day** state when the pinned day has no matching rows |
| Data table (§5, US-12) | rows filtered to the matching set | expanded only; zero body rows at no-match (caption + header stay, US-12's zero-data rule) |
| Skeleton, Spinner | not used by this story | loading is reserved-but-empty in R-F and R-C (US-7 R2 / US-8 OQ-U8-2 / US-9 OQ-U9-3 precedent); nothing here ever makes a request, so no spinner |

## States (US-10 regions)
| State | Trigger | What the user sees |
|---|---|---|
| loading | first fetch pending | R-F and R-C render as **empty height-reserving divs** — no `Model` / `Task type` labels, no `All`, no chips, no Clear filters — so US-6's `section.textContent === heading + intro + "Loading activity…"` pin stays byte-equal (the rule `ActivitySection.test.tsx` and `MeasureSplits.test.tsx` enforce). Heights as in ready |
| ready, unfiltered | payload rendered, `FilterState` empty | both selects present, each showing `All`; chip band empty at its reserved height; every surface shows the full payload (US-6/7/8/9/11/12 unchanged) |
| ready, one filter | model **or** task type set | that select shows the value; the other still `All`; one chip; Clear filters visible in the band; grid, legend ranges, totals, streaks, splits, preview, panel and table all show filtered figures |
| ready, both filters | model **and** task type set | two chips (Model first); AND-combined filtered figures everywhere; **no component anywhere shows an unfiltered figure** (AC-3's invariant) |
| no-match | active combination matches zero rows (payload has rows) | grid: every drawn day at `color.heat.level0`; R-M info notice with Clear filters; band's own Clear filters **suppressed** (one Clear at a time, owner decision); totals block shows US-8's zero state; legend four `–` lines; splits empty under their headings; table (if open) caption + header, no body rows |
| pinned + zero matching rows | a day is pinned and the combination matches nothing on it | pin and `color.heat.pinnedOutline` persist; panel shows US-7's zero state (date, `No recorded activity on this day.`, three `0`s, Models and Task types rows omitted); R-M is also showing (owner decision 2026-12-28) |
| ready, zero payload | response OK, `rows: []` | selects **disabled** with only their `All` option (metadata lists are empty) — §5's disabled rule; chip band empty; **no R-M** (that is US-11's "No data yet"); everything else follows US-8/9/11/12's zero-data rules |
| offline (US-11 cached copy) | live fetch failed, cache present | filters work identically over the cached payload (ADR-5's one payload); US-11's band and Retry untouched and outside this story's fetch-spy window |
| success | = ready (one/both filters) | as above, plus exactly one announcement in the section's single polite region |
| error | n/a — a filter cannot fail (§7: no free text, no request); load failures are US-11's notices | — |
| disabled | selects at an empty metadata list (see above); chips and Clear filters are never disabled | — |

## Interactions (event → result)
| Event | Result |
|---|---|
| Select a model in the Model select (option click, or arrows then Enter) | `FilterState.model = M`; rows where `model === M` byte-equal become the single input to cells, quartiles, levels, legend ranges, totals, streaks, both splits, preview, panel and table; chip appears; the other select is untouched; **0 requests**; one announcement `Model filter on: …`. No Apply button, applies at once (§7) |
| Select a task type | identical, on `task_type === T`; chip second; `Task type filter on: …`. When a model filter is already active the two combine with **AND** (flows A-7) |
| Select `All` in a select | that dimension's filter is removed (`null`); its chip is removed; the other filter, if any, stays active; **0 requests**; announcement `Model filter cleared: …` / `Task type filter cleared: …` |
| Re-select the value already shown | no-op: nothing recomputes, nothing announces, no chip is duplicated (state unchanged; US-9's no-op rule) |
| Activate a chip's x (click, tap, Enter or Space) | clears **only** that dimension — same effect as choosing `All` in its select; focus moves to that dimension's **select** (never destroyed, never `body`); one announcement |
| Activate Clear filters (band or notice) | both dimensions cleared at once; chips removed; R-M unmounts if it was showing; **0 requests**; one announcement `Filters cleared: …`; focus lands on the **Model select** (the band's own button unmounts when the last filter goes, so focus must move deliberately — US-12's "focus is never destroyed by the unmount" rule) |
| Change the measure (US-9) while a filter is active | filtered rows re-level by the new measure's field; legend ranges, split figures and the next filter announcement follow; US-9's `Showing tokens` / `Showing prompts` announcement unchanged and still the only one for that action |
| Filter change while a day is pinned | the pin **persists** (story Notes): the outline stays and the panel recomputes from filtered rows; with no matching rows on that day it renders US-7's zero state; no pin announcement, the filter announcement is the only one (OQ-U10-5) |
| Filter change while the day preview is open | the preview recomputes from filtered rows for the same day, or shows US-7's zero rows; no new request; no announcement (previews never announce, US-7) |
| Filter change while the table (US-12) is open | the table re-renders to exactly the filtered days, newest first; the scroll container keeps its tab stop; if focus sits inside the table it is preserved (rows are replaced, not the container) |
| Filter change while focus sits in the grid | focus stays on the active cell (§6 roving pair intact); cells re-colour under it; nothing scrolls |
| Tab through the section (fine pointer, filters active) | … measure radio → **Model select** → **Task type select** → **chip remove (Model)** → **chip remove (Task type)** → **Clear filters** → US-11 band Retry (when present) → grid active cell → table toggle → table container (when open) → panel close (when pinned) → split viewports/disclosures …; Shift-Tab mirrors it; Tab always exits the card (US-12's pinned tab-stop list gains exactly these five entries — see UI-11) |
| Keyboard on a select | native behaviour, unmodified: type-ahead, Up/Down/Home/End move the highlighted option, Enter commits and closes, Escape closes without changing the value; focus ring 2 px `focusRing` + 2 px offset. (Do not claim arrow-only committing: whether arrows commit before Enter is browser-dependent — UI-11 asserts Enter commits) |
| Keyboard on chip x / Clear filters | Enter or Space activates; focus visible throughout |
| US-11 Retry succeeds while filters are active | filters are **kept** where the new payload still lists the value; a value no longer in `metadata` is cleared and `Filters reset: … is not in the latest data.` is announced (OQ-U10-8); focus follows US-12 OQ-U12-2 (grid active cell), not the filter block |
| Page reload | `FilterState` resets to unfiltered — no persisted filters, no URL or storage write (story Out of scope; ADR-5's cache is the only stored value) |
| Any of the above | the stored payload and the US-11 cache are never mutated (display-only), the card bottom does not move, `window.scrollX`/`scrollY` never change, and 0 requests fire |
| `prefers-reduced-motion: reduce` | chips, notice and re-colours are instant; no transitions (§7 motion posture) |

## Navigation
| From | Action | To |
|---|---|---|
| SCR-2 R-F select | choose a value or `All` | SCR-2 (re-filtered) |
| SCR-2 R-C chip x | remove one filter | SCR-2 (re-filtered, focus on that dimension's select) |
| SCR-2 R-C or R-M Clear filters | remove both filters | SCR-2 (unfiltered, focus on the Model select) |
| SCR-2 R-M | — | nowhere: no route, no URL change (flows.md: SCR-2 adds no routes) |

## Responsive behaviour
- **≥ 768 px (md)**: R-F one row (69/73 px), R-C one row (44/48 px), R-M inline (+80/+84 px); card padding 24 px, inner ≈ 688 px at 768 px and ≈ 1060 px at md+.
- **640–767 px**: R-F stays one row (69/73 px — two selects fit the ≈ 576 px inner); R-C stacks chips above Clear filters (76/100 px), because two full chips plus Clear do not fit 576 px; R-M stays inline.
- **< 640 px (incl. 360 px)**: R-F stacks the two selects full width (150/158 px); R-C stays stacked (76/100 px); R-M stacks its text over its button (+109/+113 px). Card inner ≈ 296 px.
- No page-level horizontal scroll at any width ≥ 360 px (NFR-8, §8.12): selects and chip labels ellipsise on one line; nothing here adds a second horizontal scroll container — the heatmap's own container stays the single two-dimensional exception.
- Geometry is per (width band, pointer mode), never per state: fine and coarse pointers see different heights at the same width (US-6/US-9 pointer-media precedent), and state never changes a height.
- 200 % text zoom: labels and chip text stay on fixed baselines and ellipsize rather than wrap (US-8 OQ-U8-4 / US-9 convention); native selects keep their intrinsic popup. Owner glances at 200 % in UI-16.
- `prefers-reduced-motion`: no transitions on chip or notice mount, nothing pulses (this story owns no skeleton).

## Accessibility
- **Labels and names**: each select is a native `<select>` with a visible `<label for>` (`Model`, `Task type`) — §8.6, never placeholder-only. The chips `ul` is named `Active filters`; each remove button is named `Remove filter Model: X` / `Remove filter Task type: X` (§8.6); both Clear buttons are named by their own visible text. `XMarkIcon` and `InformationCircleIcon` are `aria-hidden` decorative (§5).
- **Focus order = DOM order = visual order**, single pass, no traps: measure radio → Model select → Task type select → chip x (Model) → chip x (Task type) → Clear filters → (band Retry) → grid cell → table toggle → …. Focus is never destroyed: chip removal moves focus to that dimension's select; Clear filters moves focus to the Model select because its own button unmounts.
- **Focus visible**: 2 px `color.focusRing` ring with 2 px offset on selects, chip x and Clear filters (§8.4), carried by the 2 px padded block so it is never clipped; never hidden behind the sticky site header.
- **Keyboard operable without a pointer** (AC-7): selects use native type-ahead/arrows/Enter; chip x and Clear filters use Enter/Space; each is a real `select`/`button`, never a `div` with a handler.
- **Announcements (AC-7, §8.7)**: exactly **one** polite region — the `role="status"` element US-9 shipped — carries the filter strings, and its `Showing tokens` / `Showing prompts` pins keep passing. One announcement per user action: never one per dimension, never one per re-rendered component, none for movement inside a closed select, none for opening or closing the native popup, none for the preview. Strings and composition rules are the microcopy table above; keeping US-7's panel live region quiet during a filter re-render is the tech lead's mechanism (OQ-U10-5).
- **Not colour alone (§8.8)**: the active filter is carried in words — select value, chip text, the untruncated visually-hidden chip string, the announcement — never by a highlight alone; `Uncategorised` is an ordinary option and chip, never styled away (FR-14); the no-match notice pairs an icon with words; the all-level-0 grid is additionally explained in text and by the zeroed tiles.
- **Contrast (NFR-9)**: `color.text` on `color.surface` 16.7:1; `color.textMuted` label on surface 6.9:1; `color.borderStrong` border 5.0:1 (non-text ≥ 3:1); `color.text` on the `color.surfaceRaised` chip 15.1:1 (US-7's measurement); `color.text` on `color.statusSurface.info` ≥ 15:1 (§2); `color.primaryHover` hover text 6.9:1; `color.textDisabled` 3.3:1 (disabled controls are exempt); focus ring 17.4:1. Heat levels 1–4 keep ≥ 3:1 (§2); level 0's exemption is flows OQ-3, confirmed by US-12's OQ-U12-6.
- **Target sizes (WCAG 2.2)**: selects 40 px fine / 44 coarse; chip and its remove button 24 px fine (≥ the 24 px minimum) / 44 coarse; Clear filters 40/44; chip-to-chip spacing 8 px ≥ the 4 px requirement.
- **Headings (§8.2)**: no new heading — the chip list is named by `aria-label`, not a new `h3`; the heading tree stays exactly as US-6/8/9/12 shipped it.
- **Zoom and reflow (§8.12)**: all new content reflows in one direction at 320 px width and 400 % zoom; the heatmap's container remains the only two-dimensional scroll container.
- **Data exposure (BR-1)**: option, chip and announcement text comes only from `metadata.models` / `metadata.taskTypes` and payload-derived sums; a DOM marker scan of a filtered render must find no prompt- or response-like text (AC-7).

## Tokens
No new `docs/ux/tokens.json` entry is required — every colour, size and spacing value this screen needs already exists, so leaving the file unedited costs nothing. Values used, by token path:

| Need | Token path (existing) | Value |
|---|---|---|
| Select fill, card context | `color.surface` | #1a1a1a |
| Select border, Clear filters border | `color.borderStrong` | #8a8a8a |
| Hover border and text | `color.primaryHover` | #ff7a7a |
| Control text | `color.text` | #fafafa |
| Field labels | `color.textMuted` | #a3a3a3 |
| Disabled select | `color.textDisabled` | #6b6b6b |
| Focus ring | `color.focusRing` | #fafafa |
| Chip fill | `color.surfaceRaised` | #262626 |
| Notice fill and border | `color.statusSurface.info`, `color.border` | #121f33 / #3d3d3d |
| Notice icon | `color.status.info` | #60a5fa |
| Control heights, min target | `size.controlHeight`, `size.controlHeightCoarse`, `size.minTarget` | 40px / 44px / 24px |
| Chip and button radius | `radius.pill`, `radius.md`, `radius.lg` | 9999px / 6px / 8px |
| Paddings and gaps | `spacing.1`, `spacing.2`, `spacing.3`, `spacing.4`, `spacing.5`, `spacing.6` | 4/8/12/16/20/24px |
| No-match grid | `color.heat.level0` | #2e2e2e |

The only non-token numbers are the **2 px ring-room block padding** (the derivation US-9's toolbar and US-12's R-L row already register) and the `1 px` borders §5 prescribes; `__tests__/tokenPurity.test.ts` needs those allowed for the new classes, not new tokens (OQ-U10-10).

## Display fixture (wireframe only)
Seven rows over 21–27 Dec 2026, `asOfDate` 27 Dec 2026, `from`/`to` the 12-month period. Values are generated, not real usage; names follow the US-9 convention (`example/Model-*`). Every filtered figure below was computed by hand from these rows, so UI-3 to UI-7 and the announcement strings are all derivable.

| day_local | model | task_type | input | output | prompts |
|---|---|---|---|---|---|
| 2026-12-21 | example/Model-A | Coding/implementation | 4,000 | 6,000 | 60 |
| 2026-12-21 | example/Model-B | Debugging/fixing | 1,000 | 400 | 20 |
| 2026-12-22 | example/Model-A | Coding/implementation | 2,000 | 3,000 | 40 |
| 2026-12-22 | example/Model-A | Uncategorised | 500 | 500 | 10 |
| 2026-12-23 | example/Model-C | Coding/implementation | 900 | 300 | 8 |
| 2026-12-24 | example/Model-B | Uncategorised | 300 | 100 | 5 |
| 2026-12-27 | example/Model-A | Coding/implementation | 1,500 | 900 | 15 |

`metadata.models` = `example/Model-A`, `example/Model-B`, `example/Model-C`; `metadata.taskTypes` = `Coding/implementation`, `Debugging/fixing`, `Uncategorised`. 25 and 26 Dec have no rows (gap days, level 0).

| Filter | Active days | Input | Output | Tokens (in+out) | Prompts | Current streak | Longest streak |
|---|---|---|---|---|---|---|---|
| none | 5 | 10,200 | 11,200 | 21,400 | 158 | 1 day | 4 days |
| model = A | 3 | 8,000 | 10,400 | 18,400 | 125 | 1 day | 2 days |
| model = B | 2 | 1,300 | 500 | 1,800 | 25 | 0 days | 1 day |
| task = Coding/implementation | 4 | 8,400 | 10,200 | 18,600 | 123 | 1 day | 3 days |
| task = Uncategorised | 2 | 800 | 600 | 1,400 | 15 | 0 days | 1 day |
| model = B **and** task = Coding/implementation | **0** | 0 | 0 | 0 | 0 | 0 days | 0 days |

Every filter changes every column, so a component that forgot to filter cannot pass (AC-3's requirement). Splits, tokens measure: unfiltered Models 86 / 8 / 6 percent; under model A the task split is Coding 95, Uncategorised 5; under Coding the model split is A 94, C 6. Resulting announcements, verbatim: `Model filter on: 3 active days, 18,400 tokens` · `Task type filter on: 2 active days, 1,400 tokens` · `Filters cleared: 5 active days, 21,400 tokens`. Visible tile short forms follow US-8 (`10.2k`, `8,000`, `158`, `0 days`). Grid **levels** are the tech lead's module output (nearest-rank quartiles, rank assignment under four active days — US-9/US-12 precedent): the wireframe's shading is illustrative, and the tests recompute it in-test rather than pinning it here.

## UI criteria (Given/When/Then; each traced and verifiable)
| ID | Criterion | Traces to | Verification |
|---|---|---|---|
| UI-1 | Given the first fetch is still pending, when the document is inspected, then `.activity-filter-block` and `.activity-chip-band` occupy their reserved heights for the current (width, pointer) band and contain **no text at all** — no `Model`, `Task type`, `All`, no chip, no `Clear filters` — and `section.textContent` is byte-equal to heading + intro + the hidden loading string. | US-10/AC-1 support; US-6/AC-6 pin (NFR-8) | RTL + Playwright textContent pin |
| UI-2 | Given a payload whose `metadata.models` = [A, B, C] and `metadata.taskTypes` = [Coding/implementation, Debugging/fixing, Uncategorised], when the section is ready, then the Model select's options are exactly `All`, A, B, C in metadata order and the task select's are exactly `All` and the three task labels **byte-equal to the metadata strings**, each select's `value` is `""` (All) and the `Uncategorised` option is selectable; nothing is re-mapped, sorted or cased. | US-10/AC-1, AC-2 (FR-10, FR-11, FR-14, BR-5, BR-6) | RTL option-list diff against the fixture |
| UI-3 | Given model A is selected, then every heatmap cell level, the three totals tiles, both streak tiles, both splits, the hover preview and the pinned panel equal the values recomputed in-test over rows with `model === "example/Model-A"` (the fixture row above: 3 active days, 8,000 / 10,400 / 125), and the fetch spy records **0** requests for the action. | US-10/AC-1 (FR-10, ADR-5, NFR-1) | RTL table-driven + fetch spy |
| UI-4 | Given the story's hostile fixture with model M **and** task type T active, then every listed surface — cell level, each total, each streak, each split figure, day-preview field, pinned-panel field, each US-12 table row — equals the independently computed AND-filtered value **and** none equals its unfiltered value. | US-10/AC-3 (FR-10, FR-11, flows A-7) | RTL assertion over the hostile fixture |
| UI-5 | Given the `day_local`-adjacency fixture where overall, model-filtered and task-filtered current/longest streaks all differ, then with each single filter active the streak tiles show the fixture's filtered values, singular `1 day` where applicable, with no timestamp re-parsing of any payload string. | US-10/AC-4 (FR-7 + FR-10/FR-11, BR-4) | RTL fixture values + source scan on the aggregation path (US-8's grouping-authority pattern) |
| UI-6 | Given an active filter, then cell levels equal quartiles recomputed in-test over the **filtered** active-day totals for the current measure, and US-12's legend range lines equal the min–max of those same buckets with the measure's unit; given a filter combination that matches no day, the four range lines render `–` and level 0's line renders `None`. | Owner decision 2 (shading basis); US-10/AC-1, AC-3; FR-2 (US-12 legend) | RTL legend + level diff against fixture recomputation |
| UI-7 | Given the combination model B + Coding/implementation (zero matching rows, payload non-empty), then the grid draws every drawn day in `color.heat.level0`, the info notice reads exactly `No activity matches these filters.` with one working `Clear filters` button while the chip band shows **no** second Clear button, the tiles show US-8's zero state, both splits show their headings with no rows, the open table shows caption and header with no body rows, and activating Clear restores every figure to the unfiltered fixture values. | US-10/AC-6 (FR-10, FR-11, NFR-9; §7 empty state) | RTL no-match test + axe on that state |
| UI-8 | Given model A and Coding/implementation active, then the band shows exactly two chips in order Model then Task type, visible text `Model: example/Model-A` and `Task type: Coding/implementation`, remove buttons named `Remove filter Model: example/Model-A` and `Remove filter Task type: Coding/implementation`, each carrying the untruncated full string for AT; activating a chip's x clears **only** that dimension and leaves the other filter and its chip in place. | US-10/AC-7; design-system §7, §8.6 | RTL accessible-name + state assertions |
| UI-9 | Given each filter action (set model, set task, clear one dimension by select, clear one by chip x, Clear filters), then exactly **one** announcement appears in the section's single polite `[role="status"]` region, matching this screen's strings and figure format (full numbers, `1 active day` singular), US-9's `Showing tokens` / `Showing prompts` still pass unchanged, and no action produces a second announcement from the day-details panel. | US-10/AC-7 (NFR-9, §8.7) | RTL announcement-count + string assertions |
| UI-10 | Given day X pinned, when a filter with no matching rows on X is applied, then X keeps its `color.heat.pinnedOutline` and the panel shows US-7's zero state (`No recorded activity on this day.` + three `0`s, Models and Task types rows omitted), never a stale unfiltered number; given any clear action, then `document.activeElement` afterwards is the Model select — never `body` or `null`. | Owner decision 3 (pinned day); US-10/AC-3, AC-7; US-7/AC-4 | RTL pin-persistence + focus assertion |
| UI-11 | Given filters active, then Tab reaches, in order, the Model select, the Task type select, each chip remove button and Clear filters, each with a visible 2 px `color.focusRing` ring; Enter commits a select change; Enter or Space activates a chip x and Clear filters; focus exits the section in both directions with no pointer event. | US-10/AC-7 (NFR-9, §8.5) | Playwright keyboard walkthrough, extending US-12's pinned tab-stop array with these five entries |
| UI-12 | Given any active filter state, an axe scan reports 0 critical and 0 serious violations, and a DOM marker scan of the filtered render finds no prompt- or response-like text — option, chip and announcement text comes only from the allow-listed metadata strings and payload sums. | US-10/AC-7 (BR-1, NFR-9) | Playwright axe + RTL marker scan |
| UI-13 | Given loading, ready-unfiltered, one filter, both filters, no-match and zero-payload states at one (width, pointer) band, then `.activity-filter-block` is 69/73 px (≥ 640 px) or 150/158 px (< 640 px) and `.activity-chip-band` is 44/48 px (≥ 768 px) or 76/100 px (< 768 px) in **every** state, and the card's bottom edge holds its bounding y (±0) across all states except the no-match state, which adds exactly the notice's stated growth (+80/+84 px ≥ 640 px, +109/+113 px < 640 px) on a user action — the US-12 table-open precedent. | design-system §1.5; US-6/7/8/9/11/12 no-shift convention | Playwright geometry suite (1440, 700, 360; fine and coarse) |
| UI-14 | Given a filter session (set, change, clear, clear all), then the fetch spy records 0 added requests, and the payload written to the US-11 cache is byte-identical to the unfiltered response — filtering mutates nothing stored. | US-10/AC-5 (NFR-1, ADR-5) | RTL fetch spy + cache-write equality (US-11's test stays green) |
| UI-15 | Given the files this story touches, then no hex, rgba or hsl literal appears in any component or stylesheet (all colours arrive from the token paths in § Tokens) and no UI string is inlined in JSX (all arrive through `activityCopy.ts`, whose new constants match this screen doc byte-for-byte); given the home route build, then the size report shows the section within +30 KB gzip of the pre-US-6 baseline, artifact attached to the PR. | US-10/AC-5 (NFR-1); US-6/AC-4 precedent; sprint-5 review bullet | lint/`tokenPurity` + `activityCopy` scan + CI size report |
| UI-16 | Manual (user): Given this story merged and the dev server at `http://localhost:3000` with the local API on a seeded or fresh scratch database, when the owner applies one model filter and one task-type filter and reads heatmap, totals, streaks, splits and the table against `GET /activity` sums in a second tab, then all figures agree, the controls, chips and no-match view match this wireframe and `tokens.json`, and the whole session — including 200 % text zoom and 360 px — completes with keyboard only. The owner reports agreement and wireframe match only, never values. | US-10/AC-8 (FR-10, FR-11, NFR-9) | Manual (user) |

## Open questions
| ID | Question | Suggested default |
|---|---|---|
| OQ-U10-1 | R-F is a **separate block** below `.activity-measure-block`, not new content inside it, so US-9's pinned 44/48 px toolbar height never moves. §7's "controls are a toolbar" is then satisfied by two stacked blocks in one visual group. Accept, or merge into one block (which forces US-9's geometry tests to be re-baselined)? | Two blocks; US-9's merged geometry stays byte-exact and US-19's Period select joins the same group later. |
| OQ-U10-2 | The chip band is **reserved-but-empty** when no filter is active (44/48 px from 768 px, 76/100 px below), costing permanent blank space so setting the first filter shifts nothing. US-12 set the opposite precedent for the table (user-initiated growth is allowed). Reserve, or let the band mount on demand? | Reserve — filters are toggled repeatedly within a session, unlike a one-off table open, and every other block here is reserved. |
| OQ-U10-3 | Owner decision recorded: the Clear filters button appears **once** — the no-match notice owns it while a no-match shows, and the chip band's is suppressed. That deviates from §7's unconditional "'Clear filters' appears when any filter is active". §7 and §9 are owner-owned baseline files: confirm this reading, or edit the baseline line. | Confirm the one-at-a-time rule as written here; §7's sentence stays true for every non-no-match state. |
| OQ-U10-4 | Eleven strings are new: the two field labels (`Model`, `Task type`), the chip text and remove-name compositions, the five announcement compositions (`Model filter on`, `Task type filter on`, `Model filter cleared`, `Task type filter cleared`, `Filters cleared`), the chip list name `Active filters`, and the retry reset line. `Clear filters` and `No activity matches these filters.` are **not** new — §5/§7/§9 carry them verbatim. §9 has none of them. This screen doc is their byte-exact source and `activityCopy.test.ts` is extended to scan them here, as it already does for US-12's `GRID_NAME` and `TABLE_CAPTION`. Approve the wording, or amend it here first? | Approve as composed on §7/§8.6/§8.7's existing patterns. |
| OQ-U10-5 | AC-7 asks whether US-9's polite region is reused or extended, but names the design start gate for the mechanism. UX position: **reuse the one region** (§8.7 expects one polite region covering measure and filter announcements) and keep US-7's panel live region quiet during a filter-driven re-render, so a filter change never announces twice. A second case for the same decision: R-M carries `role="status"`, so a filter action that produces a no-match can announce twice — once from the filter region, once from the notice mounting. Decide whether the notice renders `role="status"` only when it appears without a filter action (after a Retry, say), or stays `aria-hidden` while the filter region already carries the news. The mechanism is `design`'s. Confirm the one-region, one-announcement-per-action rule is enough from the UX side? | Confirmed: one region, one announcement per action; mechanism and suppression flag are the tech lead's decision. |
| OQ-U10-6 | Option lists come from `metadata.models` / `metadata.taskTypes` **verbatim** (AC-1/AC-2), so a listed value with no rows is selectable and yields the no-match view — while US-9's splits enumerate rows ∩ metadata and never show that value. It also cuts against §7's "Options show only values present in the period", which is the baseline line needing the owner's confirmation here (the same handling OQ-U10-3 gives §7's Clear-filters sentence). A visitor can therefore select an option that has no matching split row. Confirm AC-1's literal reading, or filter the options to values present in rows? | Literal reading: metadata verbatim; the no-match view is the honest answer and the asymmetry is invisible in practice. |
| OQ-U10-7 | §7's "Filters match nothing: grid shows all level 0, the no-match notice and Clear filters button" keeps the empty grid visible above the notice; US-11's unavailable notice instead **replaces** the grid. This spec follows §7 literally, which costs 122/184 px of level-0 grid above the notice on every no-match. Confirm, or let the notice replace the grid? | Follow §7; the calendar shape still shows which days exist. |
| OQ-U10-8 | After a successful US-11 Retry, filters are **kept** where the new payload still lists the value, and a vanished value is cleared with `Filters reset: … is not in the latest data.` — a new string composed on §9's period-reset line, which names a period and cannot be reused verbatim. Confirm the keep-and-clear behaviour and the new line? | Keep and clear as proposed; the reset string joins `activityCopy.ts` with owner sign-off. |
| OQ-U10-9 | At `rows: []` both selects are **disabled** with only their `All` option, following §5's "Disabled … used when a list has no options". An alternative is to keep them enabled showing only `All`, as US-9 kept the measure radios live at zero rows. Which reading of §5 applies here? | Disabled (the literal §5 rule); nothing is filterable in an empty payload, and a dead-looking control is honest. |
| OQ-U10-10 | No new `tokens.json` entry is needed (§ Tokens); the new classes need the **2 px** ring-room padding and `1 px` borders registered as derivations in `tokenPurity.test.ts`, exactly as US-9's toolbar and US-12's R-L row already are. The sprint-5 start gate asks for "tokens.json entries" for these controls — accept "existing entries, listed by path" as satisfying it? | Accept; adding duplicate tokens would only create two sources of truth. |

## Change log
| Change | Reason |
|---|---|
| Initial version | Screen spec for R-F (Model and Task type selects), R-C (active-filter chips and Clear filters) and R-M (no-match notice) from the approved baseline (§5 Select/Filter chip/Notice/Button, §6, §7, §8, §9) + the four start-gate decisions settled by owner interview 2026-12-28 (affordance = selects + chips; shading = rescale to filtered rows; pinned day persists with US-7's zero state; one reused polite region), plus the shipped-code constraints from the code map: the loading text byte-pin, the pinned tab-stop array, the reserved-block heights and the `activityCopy.ts` / `tokenPurity` gating of new strings and values |
| Owner set Status: approved (2026-12-28) | Owner approved the screen and its wireframe as submitted; the ten open questions above stand as recorded, approval read as accepting each suggested default (US-6 round-2 precedent). The `design` start gate still owes OQ-U10-5's live-region mechanism, and the sprint-5 owner pass still owes UI-16 |
