# Spec: US-12 Keyboard access and table alternative

Status: approved (owner, 2026-12-28)

## Goal

US-12 (`docs/product/stories/US-12-keyboard-table-alternative.md`, Status: approved): make every day and every control of the activity section operable by keyboard alone and expose the same data as a colour-independent text table with a value-range legend.

## Design

`docs/design/US-12-keyboard-table-alternative.md` (Status: approved, owner 2026-12-28 — the story's "Design needed: yes" gate is met).

UX baseline (approved 2026-12-26, owner): `docs/ux/screens/US-12-keyboard-table-alternative.md` — keyboard model §6 verbatim, R-L legend/toggle row, SCR-4 disclosure-gated table, all seven screen OQs approved as proposed.

## Scope

- Roving-tabindex keyboard navigation of the heatmap grid (§6 key map, cell accessible names, Enter/Space pin via the US-7 seam, keep-in-view by direct `scrollLeft` assignment) and removal of the US-6 scroll-container tab stop (OQ-U6-1 absorbed; post-Retry focus → grid active cell per screen OQ-U12-2).
- The ARIA grid shape: `role="grid"` named `AI usage activity calendar grid`, `role="row"` wrappers (row-major, `display: contents`, explicit per-cell placement), `role="gridcell"`.
- The R-L legend + table-toggle row (reserved-but-empty in loading/unavailable) with per-level value-range lines rendered from `levelFor`'s own buckets, measure-synced, `–` when not computable.
- The disclosure-gated SCR-4 table block (7 columns incl. Tools per screen OQ-U12-5), newest first, populated days only, stacked pair-lines below 768 px, focus-return to the toggle on collapse.
- The AC-4 verification legs: Playwright axe (axe-core injected via `page.addScriptTag` — no package.json change), token-contrast unit test, tokenPurity registrations for the new fixed heights.

## Out of scope

(from the story) Filters and their keyboard behaviour (US-10); period picker (US-19); tool split (US-20); offline/empty-state behaviour (US-11, merged); any backend or API change; screen-reader product certification beyond the axe run, token contrast test and owner manual pass.

## Acceptance criteria

(copied verbatim from the story; never edited here)

- AC-1: Given the rendered section, when a keyboard-only user tabs into the grid, then the grid exposes the traversal the approved UX keyboard spec fixes (a single tab stop with arrow-key navigation, or the spec's documented alternative), reaching all day cells in `day_local` order, and pressing Enter or Space on a day opens the same pinned details US-7's tap shows, with the day's date, input tokens, output tokens, prompt count, models and task types announced. (Verified by: RTL keyboard-event tests plus a Playwright keyboard-only walkthrough script; FR-5, FR-2, NFR-9.)
- AC-2: Given every interactive control in the section (measure switch from US-9, day cells, the table toggle, and any sprint-merged control), when a user navigates by Tab, Shift-Tab and arrows only, then each control is reachable and operable with a visible focus indicator and accessible name, with no keyboard trap; a Playwright script completes the full walkthrough without a pointer event. (Verified by: Playwright keyboard-only test asserting focus and no pointer use; NFR-9.)
- AC-3: Given any loaded payload, when the visitor opens the table alternative (or it is exposed to assistive tech by default per the UX spec), then a text table lists one row per populated day with date, input tokens, output tokens, prompt count, models and task types equal to the payload rows grouped by `day_local` — and days with no usage are absent from the table but present as labelled empty cells in the grid. (Verified by: RTL test comparing table rows to fixture-derived values, plus an empty-day assertion; FR-2, FR-3, FR-5, NFR-9, BR-4, ADR-5 — the table renders the same single ADR-5 payload as the grid.)
- AC-4: Given the section, when axe runs over it in Playwright with splits, totals and the table rendered, then it reports 0 violations of severity critical or serious, and each shading level's colour has at least 3:1 contrast against its background — checked against `docs/ux/tokens.json` values with an empty cell exempted as the low-contrast neutral assumed by flows OQ-3 (owner to confirm at the sprint start gate) because it carries no data and the table/labels give the same facts. (Verified by: Playwright axe scan + a unit contrast test over token values; NFR-9.)
- AC-5: Given the legend, when it renders, then it names the value ranges each of the shading levels stands for as visible text (the measure's unit included), so shading is never the sole carrier of meaning, and the legend text updates when the US-9 measure switch changes tokens ↔ prompts. (Verified by: RTL assertions on legend text for both measures; NFR-9, FR-2.)
- AC-6: Manual (user): Given the merged branch and the dev server at `http://localhost:3000` on a seeded scratch database, when the owner performs the whole section flow using keyboard only (into the grid, navigate a month, pin a day, switch measure, open the table) at desktop width and at 360 px, then every step works and focus order follows the visual order; when the owner runs the Lighthouse accessibility audit on the home route, then the score is at least 90. (Owner reports agreement and the score only; NFR-9.)

## UI criteria

(copied verbatim from `docs/ux/screens/US-12-keyboard-table-alternative.md`; never edited here)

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

## Files likely touched

(design Impact analysis — full table)

New: `gridKeyboard.ts`, `legendModel.ts`, `dayTable.ts`, `ActivityLegendRow.tsx`, `ActivityDataTable.tsx`; tests `gridKeyboard.test.ts`, `legendModel.test.ts`, `dayTable.test.ts`, `KeyboardGrid.test.tsx`, `ActivityLegendRow.test.tsx`, `ActivityDataTable.test.tsx`, `contrastTokens.test.ts`, `tests/e2e/keyboard-table.spec.ts`.
Modified: `ActivityGrid.tsx`, `ActivitySection.tsx`, `activityCopy.ts` (adds 10 constants + 3 composers; deletes `GRID_LABEL` in task 6), `activity.css`; tests `ActivityGrid.test.tsx`, `ActivitySection.test.tsx`, `OfflineFallback.test.tsx`, `activityCopy.test.ts`, `tokenPurity.test.ts`.
Never touched: backend, API contract, `useActivity`, `activityCache`, `dayDetails.ts`, `useDayDetails.ts`, `DayDetailsPanel`, `DayPreview`, `MeasureToolbar`, `SplitsBlock`, `StatusBand`/`bandModel`/`UnavailableNotice`/`ActivityRetryButton`, `intensity.ts`, `dayGrid.ts`, `summaryStats.ts`, `overlayPlacement.ts`, `activityTokens.ts`, `docs/ux/*`, `frontend/package.json`/lockfile.

## Tasks

(ordered; each ends with its verification and the criteria it serves; tests alongside every module)

- [ ] 1. Baseline re-confirm: on a fresh branch off latest main, `git status` clean; run `npm test` and `npm run test:e2e` in `frontend/` — everything green; `grep -rn "gridKeyboard\|legendModel\|buildTableRows\|GRID_NAME\|TABLE_CAPTION" frontend/src` is empty; `node -e "require.resolve('axe-core/axe.min.js')"` succeeds. — Verify: shipped suites green (regression baseline for AC-1…AC-6).
- [ ] 2. `gridKeyboard.ts` + `gridKeyboard.test.ts`: pure `nextCellIndex`/`weekColumnOf`/key sets per the design contract; test table covers both columns of partial first/last weeks, every weekday row, Home/End from each position, PageUp/PageDown clamps (2026-03-31 → 2026-02-28 family, range-edge clamps), `RangeError` on out-of-range index. — Verify: `npm test gridKeyboard`. Serves AC-1, AC-2 (UI-1, UI-2).
- [ ] 3. `legendModel.ts` + `legendModel.test.ts`: `legendRanges` partitions cells through `levelFor`; test cross-checks ranges against independently recomputed quartiles, single-day levels → equal endpoints, fewer-than-four active days (rank buckets), `rows: []` → all-null for both measures. — Verify: `npm test legendModel`. Serves AC-5 (UI-5).
- [ ] 4. `dayTable.ts` + `dayTable.test.ts`: `buildTableRows` via `dayIndex` (newest first, sums, unique first-occurrence `models`/`taskTypes`/`tools`, `dateText`); test diffs rows against `fixturePayload()` sums, asserts empty days absent, malformed `day_local` dropped, `[]` → `[]`. — Verify: `npm test dayTable`. Serves AC-3 (UI-3).
- [ ] 5. `activityCopy.ts`: add `GRID_NAME`, `TABLE_CAPTION`, `SHOW_TABLE`, `HIDE_TABLE`, `LEGEND_LESS`, `LEGEND_MORE`, `LEGEND_NONE`, `LEGEND_NO_RANGE`, `COL_DATE`, `ROW_TOOLS` (the shipped file has `ROW_INPUT`…`ROW_TASK_TYPES`; `ROW_TOOLS` is the one "Panel rows" string not yet exported) + composers `cellName`/`cellNameEmpty`/`legendRangeLine`. Extend `activityCopy.test.ts`: §9/§6 verbatim checks for the shipped-set strings; `GRID_NAME`/`TABLE_CAPTION`/`COL_DATE` checked verbatim against the approved US-12 screen file. — Verify: `npm test activityCopy`. Serves AC-1, AC-3, AC-5 (UI-3, UI-5).
- [ ] 6. `ActivityGrid.tsx` restructure: `role="grid"` + `GRID_NAME`; weekday `role="row"` wrappers (`display: contents`, emitted only when non-empty); per-cell explicit `gridRowStart`/`gridColumnStart` + `role="gridcell"` + §6 `aria-label` + roving `tabIndex` from `activeDay` state (initially last drawn day); scroll container loses `tabIndex`/`role`/`aria-label`; delegated keydown (nav keys → `preventDefault` + `nextCellIndex` + focus + `scrollForPin` keep-in-view; Enter/Space → `preventDefault` + `controls.activate`); export `focusActiveGridCell`; delete `GRID_LABEL` and its now-unused import (moved here from task 5 so every task ends with a green suite). Update the `ActivityGrid.test.tsx` lent-ref focus case. New `KeyboardGrid.test.tsx` (RTL): one `tabindex="0"` initially = last drawn day, arrow keydown swaps the pair and moves focus, Enter pins (panel shows date, input/output tokens, prompts, models, task types; announcement present), Escape unpins, §6 names byte-exact incl. `… : no activity`, container has no `tabindex`, measure switch preserves the active cell, fetch spy proves 0 requests. — Verify: `npm test ActivityGrid KeyboardGrid`. Serves AC-1, AC-2 (UI-1, UI-7).
- [ ] 7. `ActivityDataTable.tsx` + `ActivityLegendRow.tsx` with their RTL tests: table = real `<table>` (caption, 7 `th scope="col"` from the approved constants, `th scope="row"` dates, `formatCount` values, `join(', ')` lists, `DATA_TABLE_ID` region container `tabIndex 0` while expanded); legend = `Less`/five swatch+range groups/`More` + §5 toggle (`aria-expanded` always, `aria-controls` only while open, `toggleRef` lent per the design's `ActivityLegendRowProps`). Tests: rows-vs-fixture diff + empty-day absence (UI-3), legend text both measures + `rows: []` → `–` + toggle present (UI-5), toggle pair contract + collapse focus-return with focus on the container (UI-6), jest-axe zero violations on both components. — Verify: `npm test ActivityDataTable ActivityLegendRow`. Serves AC-3, AC-5 (UI-3, UI-5, UI-6).
- [ ] 8. `ActivitySection.tsx` wiring: memo gains `tableRows: buildTableRows(state.payload.rows)`; `tableOpen` state + `tableToggleRef` + `toggleTable` (collapse always focuses the toggle); R-L + SCR-4 render between `.activity-grid-block` and `.activity-details-block`, reserved-empty while `model === null`; post-Retry effect calls `focusActiveGridCell(gridScrollRef.current)` in place of the container focus. Update `OfflineFallback.test.tsx` AC-7 focus case → grid active cell; keep/extend the `ActivitySection.test.tsx` "first ready paint steals no focus" pin (now against the active cell too). — Verify: `npm test ActivitySection OfflineFallback MeasureSplits TotalsStreaks DayDetails`. Serves AC-1, AC-2, AC-3 (UI-6, UI-7).
- [ ] 9. `activity.css` per the design Geometry table: `.activity-cell-row { display: contents }`; `.activity-legend-row` heights 44/48 (≥ 768, fine/coarse) and 123/127 (below, fine/coarse) + margins; legend swatch/range/`Less`/`More` styles; `.activity-table-toggle` (§5 secondary + focus ring); `.activity-table-scroll` (ring, padding, ≥ 768 horizontal scroll) and `.activity-table` (min-width 728, 37 px row rhythm via 21 + 8 + 8, row separators, sticky Date, nowrap) with the < 768 stacked pair-line reflow and visually hidden header; delete the dead `.activity-grid-scroll:focus-visible` rule. Register 123, 127 and 728 (plus anything the scan flags) in `tokenPurity.test.ts` with their named derivations. — Verify: `npm test tokenPurity` green; `npm run test:e2e` — the five shipped activity e2e specs (activity, day-details, totals, measure-splits, offline-fallback) still pass (geometry regression gate). Serves AC-2, AC-4 (UI-9).
- [ ] 10. `contrastTokens.test.ts`: WCAG relative-luminance ratio computed from `docs/ux/tokens.json` — assert `heat.level1…4` vs `color.surface` ≥ 3.0 each, and pin level 0's documented exemption (its ratio asserted < 3 with the flows OQ-3 comment; owner confirmed per the approved screen). — Verify: `npm test contrastTokens`. Serves AC-4 (UI-4 token leg).
- [ ] 11. `tests/e2e/keyboard-table.spec.ts`: (a) Tab/Shift-Tab/arrows-only walkthrough of the full control set — each control focused once per cycle with non-empty accessible name and visible focus indicator, Enter/Space activates each, focus exits, zero `page.mouse`/`tap` calls, `window.scrollY` pinned (UI-2, UI-8); (b) arrow sweep visits every drawn cell in `day_local` order and Enter pins the §6 facts (UI-1); (c) opened-table rows diffed against test-side fixture sums + empty-day absence (UI-3); (d) axe over `.activity-section` with splits+totals+table expanded via `page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })` — 0 critical/serious (UI-4); (e) R-L heights 44/48/123/127 across the six states at 1440/700/360 (UI-9). — Verify: `npm run test:e2e -- keyboard-table`. Serves AC-1…AC-5.
- [ ] 12. Full gate: `npm test`, `npm run lint`, `npm run test:e2e` (all specs incl. the shipped geometry suites) green; `npm run size-report` — record the section's client-JS figure in the Progress log and confirm the section stays inside NFR-1's +30 KB gzip home-route budget. — Verify: commands' exit codes + recorded figure. Serves AC-6 preconditions, NFR-1.
- [ ] 13. Manual (user): owner performs the keyboard-only walkthrough (into the grid, navigate a month, pin a day, switch measure, open the table) at desktop width and at 360 px on the dev server (`http://localhost:3000`, seeded scratch database) and runs the Lighthouse accessibility audit on the home route (the repo's `npm run lighthouse` is a stub — the audit runs in the owner's browser); owner reports agreement and the score only (≥ 90). — Verify: owner-reported agreement + score. Serves AC-6 (UI-10).

## Test plan

- **Pure units (no DOM):** `gridKeyboard` (exhaustive key-map tables incl. partial weeks and month-end clamps), `legendModel` (bucket identity with `levelFor`; both measures; zero rows), `dayTable` (rows-equal-payload, ordering, malformed-day gate).
- **Component (RTL + jest-axe):** `KeyboardGrid.test.tsx` (roving pair, names, Enter-pin via real `useDayDetails`, focus preview), `ActivityLegendRow` / `ActivityDataTable` (legend both measures + `–`, toggle contract, focus-return, table-vs-fixture diff); fetch spy on every navigation test proves the ADR-5 zero-request rule.
- **Token/copy scans:** `contrastTokens` (3:1 levels 1–4, level-0 exemption pinned), extended `tokenPurity` (123/127/728 registered), extended `activityCopy` purity (§9/§6 + the owner-approved US-12 screen file for `GRID_NAME`/`TABLE_CAPTION`).
- **E2E (Playwright, route-intercepted fixtures):** `keyboard-table.spec.ts` — keyboard-only walkthrough (no pointer API touched), axe via injected vendored `axe-core`, R-L geometry at 1440/700/360; the shipped e2e specs re-run as the geometry regression gate for the CSS restructure.
- **Manual (user):** AC-6 owner walkthrough + Lighthouse ≥ 90 (owner-run; repo stub carries no audit).
- Fixtures: generated only (`fixturePayload`, `splitsFixture`, `emptyRowsFixture`, `FIXTURE_TOOLS`); `FIXTURE_MARKER` scans keep proving no prompt-like content renders.

## Assumptions

- The `git diff` between the design base and `origin/main` was empty (base = US-11 merge content, `ddc884c`); all cited seams exist at their post-US-11 state.
- Screen OQs 1–7 stay as owner-approved on 2026-12-26: grid name, caption, retry-focus → active cell, reserved-but-empty legend loading, Tools column ships, level-0 contrast exemption, R-L toggle placement supersedes US-9's stale card-bottom sentence.
- `axe-core` stays resolvable through the `jest-axe` tree; if a future dependency change breaks `require.resolve('axe-core/axe.min.js')`, the e2e spec fails loudly at task 1/11 — adding a pinned devDependency is the fallback (needs owner sign-off, package.json change).
- Spans never synthesize `click` from Enter/Space, so the delegated keydown + click pair cannot double-activate.
- `display: contents` keeps row wrappers in the accessibility tree on evergreen engines (axe-in-Chromium + the owner's manual pass are the NFR-9 bar).

## Risks

(from the design Risks table — carried, mitigated as written)

- CSS auto-flow → explicit placement could shift US-6/7/8/9/11 geometry pins — mitigated by identical coordinate maths and the full-e2e regression gate (task 9/12).
- Empty trailing `role="row"` would trip axe — mitigated by omitting empty rows (task 6).
- Focus dropping to `body` on table collapse or post-Retry — mitigated by always-focus-toggle on collapse and the no-op-safe `focusActiveGridCell` (tasks 6/8, asserted tasks 7/8/11).
- Page scroll hijacked by nav keys — mitigated by `preventDefault` on exactly the handled keys + the `scrollY` pin in e2e (tasks 2/6/11).
- Legend drifting from shading — structurally impossible: `legendRanges` partitions with `levelFor` (task 3).
- The +30 KB NFR-1 budget — measured at task 12, small pure modules + two presentational components.

## Branch name

`agent/us-12-keyboard-table-alternative`

## Progress log

(empty)
