# US-8 spec: Totals and streaks

Status: approved (owner, 2026-12-25)

## Goal

US-8: above the US-6 day grid, render a summary block that names the served period and shows total `input_tokens`, total `output_tokens`, total `prompt_count`, and the owner's current and longest usage streaks — all derived purely in the client from the payload already in memory (the same single US-4 fetch; zero new requests, zero layout shift).

## Scope

- New pure module `summaryStats.ts` (`computeTotals`, `computeStreaks`, `formatCountShort`, `formatPeriodLabel`) with a table-driven unit suite.
- New component `SummaryTiles.tsx` + `activity.css` rules for the tiles block; new copy constants in `activityCopy.ts`.
- Wiring in `ActivitySection.tsx` (summary memo from the already-parsed payload; tiles block between the intro and the grid block, empty during loading).
- New suites: `__tests__/summaryStats.test.ts`, `__tests__/TotalsStreaks.test.tsx`, `frontend/tests/e2e/totals.spec.ts`; small additions to `__fixtures__/activityFixture.ts` and `__tests__/tokenPurity.test.ts`.
- Gate: implementation does not start until `docs/ux/screens/US-8-totals-and-streaks.md` exists with `Status: approved` (produced by `/ux`; the US-6/US-7 screens are the pattern).

## Acceptance criteria

(verbatim from `docs/product/stories/US-8-totals-and-streaks.md`; never added to, dropped or reworded)

- AC-1: Given the rendered 12-month section (mocked US-4 payload), when the totals block shows, then it displays total `input_tokens`, total `output_tokens` and total `prompt_count` summed over every row in the served range, matching totals the test computes independently from the same fixture, and it names the period as the payload's applied `from`/`to` (the metadata block, not wall-clock). (Verified by: RTL test comparing displayed figures to fixture sums; FR-6, ADR-5.)
- AC-2: Given a fixture with a known usage pattern (adjacent populated days, deliberate gaps, days at each end), when the streaks render, then the current streak equals the count of consecutive days with `prompt_count` > 0 ending at the last populated day at or before the payload's `asOfDate`, and the longest streak equals the longest such consecutive run inside the served range — both matching values the test precomputes from the fixture. (Verified by: table-driven RTL tests over at least four hand-designed patterns (all-populated, gap-terminated, mid-range gap, no usage); FR-7, BR-4.)
- AC-3: Given days in the fixture whose raw UTC timestamps straddle `Asia/Singapore` midnight, when totals and streaks compute, then grouping uses the payload's `day_local` values only — a test fixture whose UTC dates differ from `day_local` shows the `day_local`-based figures — so day membership never shifts by re-parsing timestamps (NFR-11, BR-4). (Verified by: RTL test with mismatched UTC vs `day_local` values asserting the `day_local`-derived result; FR-6, FR-7, BR-4, NFR-11.)
- AC-4: Given a payload with `rows: []`, when the section renders, then the totals block shows `0` for all three totals and the streaks show `0` / `0` (or the approved zero-state copy) — never blank, `NaN`, `undefined` or a hidden block. (Verified by: RTL test over an empty-rows payload; FR-6, FR-7, NFR-9.)
- AC-5: Given any number formatting in the totals (thousands separators or K/M abbreviation per the UX artifacts), when figures render, then the formatted value round-trips to the exact underlying sum within the format's stated precision, and numbers are exposed to assistive tech in full, unabbreviated form. (Verified by: unit tests on the formatter at boundary values (999, 1_000, 9_999, 10_000, 999_500) plus an accessible-name assertion; NFR-9.)
- AC-6: Manual (user): Given the merged branch with the dev server at `http://localhost:3000` and the API on a seeded scratch database, when the owner compares the three totals against `GET /activity` responses read in a second tab, then the sums match (numbers only, report agreement not values), and the streaks match what the owner sees in the grid. (FR-6, FR-7.)

UI criteria (appended at gate time from `docs/ux/screens/US-8-totals-and-streaks.md`, Status: approved):

| ID | Criterion | Traces to | Verification |
|---|---|---|---|
| UI-1 | Given the 12-month fixture payload, when the section renders, then the heading equals `{formatCount(prompts)} prompts from {from} to {to}` using the metadata's applied `from`/`to` strings, and the three totals tiles' hidden spans equal input/output/prompt sums **recomputed in-test** from the same fixture. | US-8/AC-1 (FR-6, ADR-5) | RTL text assertions vs fixture sums |
| UI-2 | Given each of four hand-designed streak fixtures (all-populated, gap-terminated before `asOfDate`, mid-range gap, no usage), when the tiles render, then Current streak and Longest streak equal the test's precomputed values, with `1 day` singular and `0 days` where applicable. | US-8/AC-2 (FR-7, BR-4) | table-driven RTL |
| UI-3 | Given a fixture whose `day_local` adjacency would break under any UTC-`new Date(string)` re-parsing, when totals/streaks render, then the `day_local`-derived figures show, and the aggregation module contains no `toLocaleString`, no `Intl.` and no `new Date(` applied to payload strings. | US-8/AC-3 (BR-4, NFR-11) | RTL behavioural test + source scan |
| UI-4 | Given `rows: []`, when the section renders, then the block is present at its reserved height showing heading `0 prompts …` and tiles `0`, `0`, `0`, `0 days`, `0 days` — never blank/`NaN`/`undefined`/hidden. | US-8/AC-4 (FR-6, FR-7, NFR-9) | RTL empty-rows test |
| UI-5 | Given 999, 1_000, 9_999, 10_000, 999_500 as totals, then the visible short forms are `999`, `1,000`, `9,999`, `10k`, `999.5k` (`18,240 → 18.2k`, `999,999 → 1M`), each round-tripping within the format's stated precision, and each tile's accessible text equals the full `formatCount` figure. | US-8/AC-5 (NFR-9) | unit table + RTL accessible-name assertion |
| UI-6 | Given loading, ready and empty-payload states at the same viewport width, then `.activity-totals-block` height is identical (92 px from 640 px; 240 px below 640 px) and the `footer` and card-bottom bounding y are identical (±0) across the three states at 1440 px and 360 px. | US-8/AC-1, AC-4 support; design-system §1.5, US-6/AC-1 no-shift convention | Playwright geometry suite |
| UI-7 | Given the fetch is pending, when the document is inspected, then the totals block contains no text (US-6's loading textContent = heading + intro + hidden loading string stays byte-equal). | owner answer 2026-12-25 (loading); US-6/AC-6 pin | RTL/Playwright textContent assertion |
| UI-8 | Given any component or stylesheet file touched by this story, then no hex/rgba literal appears; colours arrive via the existing token custom properties. | design-system §2; US-6/AC-4 convention | lint/review scan (`tokenPurity` additions) |
| UI-9 | Given the merged branch with the dev server at `http://localhost:3000` and a seeded scratch database, when the owner compares the three tiles against `GET /activity` read in a second tab and both streaks against the visible grid runs, then they agree, and the block matches this wireframe and `tokens.json`. | US-8/AC-6 | Manual (user) |

## Out of scope

Everything in the story's Out of scope: filter-aware totals/streaks (US-10 — the aggregation input stays a parameterised row set so US-10 can pass filtered rows), the measure switch and model/task splits (US-9), the earlier-period picker (US-19), tool-level totals (US-20). Also: an "Active days" tile (owner-confirmed: 5 tiles only — its §9 label stays unused until a story claims it), any change to `useActivity.ts` / fetch behaviour, any backend change, any edit to `docs/ux/**` (read-only for this story — `/ux` writes it), `dayDetails.ts`'s `formatCount`/`formatDayLabel` (reused unchanged), `package.json` / `jest.config.js` (no new dependencies), `page.tsx`, `ChatOverlay.test.tsx` (off-limits pre-existing red).

## Approach

Mirror the US-6/US-7 pattern exactly: pure import-light module → table-driven unit tests → copy constants → presentational component reading geometry/colours only via the `activityTokens` facade → wiring through the `ActivitySection` `model` memo → RTL suite asserting against sums recomputed in-test from the fixture → Playwright geometry suite → full gate.

Key rules the modules must hold:

- **Totals** (`computeTotals(rows)`): plain integer sums of `input_tokens`, `output_tokens`, `prompt_count` over every parsed row in the payload (the allow-list parser already guarantees non-negative integers). Returns `{ inputTokens, outputTokens, prompts }`.
- **Used days**: a `day_local` is "used" when the sum of `prompt_count` over its rows is `> 0` (aggregated across `tool`/`model`/`task_type` rows). Only `isValidYmd` `day_local` values participate; malformed ones never key a day.
- **Streaks** (`computeStreaks(rows, bounds)`): bounds are explicit parameters `{ from, to, asOf }` (story Notes: a definition change stays local; US-10 re-confirmation). `current` = count of consecutive used days ending at the last used day at or before `asOf` (`asOf = metadata.asOfDate ?? applied to`); `longest` = longest consecutive used run inside `[from, to]`. Consecutiveness is `YYYY-MM-DD` calendar arithmetic on parsed integer components via `Date.UTC` (the existing `dayGrid.ts` pattern) — never `new Date(payloadString)`, `toLocaleString` or `Intl` on payload values. Returns `{ current, longest }`; empty used-set → `{ current: 0, longest: 0 }`.
- **Formatter** (`formatCountShort(n)`): `n < 10_000` → `formatCount(n)` (full commas: 999 → `'999'`, 1_000 → `'1,000'`, 9_999 → `'9,999'`); `10_000 ≤ n < 1_000_000` → one-decimal k rounded half-up with trailing `.0` dropped (10_000 → `'10k'`, 18_240 → `'18.2k'`, 999_500 → `'999.5k'`, 999_950+ rounds up and promotes to `'1M'`); `n ≥ 1_000_000` → M with up to two decimals, trailing zeros dropped (1_234_567 → `'1.23M'`). Non-integer/negative → `RangeError`. Round-trip test: the short form re-parsed is within half a last-decimal unit of the exact sum. Full figure always reaches assistive tech unabbreviated (visible short value + `aria-label`/visually-hidden `formatCount(n)` per AC-5).
- **Period label** (`formatPeriodLabel(from, to)`): dates as `D Mon YYYY` (no weekday, §9 "in text" form) from static month tables — e.g. `'from 1 Dec 2025 to 30 Nov 2026'`. The heading is `` `${formatCount(prompts)} prompts ${formatPeriodLabel(from, to)}` `` — the §9 summary heading with the owner-chosen `from`/`to` naming instead of "in the last 12 months" (AC-1 names the payload's applied range, never wall-clock; when the payload omits `from`/`to`, the applied value is the one `resolveRange` already computed for the grid).
- **Layout block**: `.activity-totals-block` sits between `.activity-intro` and `.activity-grid-block` (SCR-2 order: … summary tiles, heatmap …), fixed height in every state via CSS so loading→ready shifts nothing; **empty during loading** (renders `null` inside the reserved div) so US-6's loading `textContent` assertion (`heading + intro + LOADING_TEXT`) stays byte-exact — same rule US-7's R2 block follows. Height value comes from the approved US-8 UX screen (owner interview: one heading line + one row of 5 tiles; geometry from tokens).
- Tiles per design-system §5 (Summary tile): label muted `font.size.sm`, value `font.size.xl` 700 heading font; streak values `'5 days'` / `'1 day'` / `'0 days'` (singular rule is a copy-module helper). No hex/rgba literals anywhere; new values flow through `SECTION_VARS`/`activityTokens` and the `tokenPurity` allow-set.

## Files likely touched

- `frontend/src/components/activity/` (new): `summaryStats.ts`, `SummaryTiles.tsx`
- `frontend/src/components/activity/` (edit): `ActivitySection.tsx`, `activityCopy.ts`, `activity.css`
- `frontend/src/components/activity/__fixtures__/activityFixture.ts` (edit: streak-pattern fixtures + empty-rows payload)
- `frontend/src/components/activity/__tests__/` (new): `summaryStats.test.ts`, `TotalsStreaks.test.tsx`; (edit): `tokenPurity.test.ts` (allow-set additions only)
- `frontend/tests/e2e/totals.spec.ts` (new)
- `docs/ux/screens/US-8-totals-and-streaks.md` + wireframe — written by `/ux`, **not** by this story (read-only here)
- this spec: Progress log appends only
- **Do not touch:** `docs/ux/**`, `useActivity.ts`, `activityTypes.ts`, `dayGrid.ts`, `intensity.ts`, `dayDetails.ts`, `overlayPlacement.ts`, `activityTokens.ts`, `ActivitySkeleton.tsx`, `ActivityGrid.tsx`, `DayPreview.tsx`, `DayDetailsPanel.tsx`, `page.tsx`, `package.json`, `jest.config.js`, `ChatOverlay.test.tsx` (off-limits), `.github/workflows/ci.yml`, anything under `backend/`

## Tasks

Ordered; each ends with its verification and the AC(s) it serves. Run `npm test` and `npm run lint` in `frontend/` after every code step. The two pre-existing `ChatOverlay.test.tsx` failures remain the sole permitted reds (US-6 Option A state).

1. [x] **UX gate + branch setup.** Confirm `docs/ux/screens/US-8-totals-and-streaks.md` exists with `Status: approved` and its tile geometry/copy; if absent, stop and run `/ux` (sprint-3 start gate) — do not invent geometry or copy. Confirm `agent/us-7-panel-list-fit` has merged (owner-confirmed dependency); `git switch main && git pull --ff-only && git fetch --prune`, then `git switch -c agent/us-8-totals-and-streaks`; `cd frontend && npm ci`. Append the screen's UI criteria to this spec. — Verify: screen file `Status: approved`; `git log --oneline origin/main -1` shows the panel-list-fit merge; branch name correct; `node_modules/.bin/next` exists. (gate for AC-1..AC-5 layout/copy)
2. [x] **Pure module** `summaryStats.ts`: `computeTotals`, `computeStreaks(rows, {from,to,asOf})`, `formatCountShort`, `formatPeriodLabel` per the Approach rules above. Then `__tests__/summaryStats.test.ts`: totals equal test-side fixture sums; streak table over ≥4 hand-designed patterns (all-populated, gap-terminated before `asOf`, mid-range gap, no usage) plus end-of-range days and `asOf` null cases; `formatCountShort` at 0, 999, 1_000, 9_999, 10_000, 18_240, 999_500, 999_999→`'1M'`, 1_234_567→`'1.23M'`, `RangeError` paths, round-trip within stated precision for a random-free sweep; `formatPeriodLabel('2025-12-01','2026-11-30') === 'from 1 Dec 2025 to 30 Nov 2026'`, leap-day `2028-02-29`; BR-4 source scan (module contains no `toLocaleString`, no `Intl.`; no `new Date(` applied to payload strings — UTC construction from parsed components allowed, matching `dayGrid.ts`). — Verify: `npx jest summaryStats` green; `npm run lint` exit 0. (AC-1, AC-2, AC-3, AC-4, AC-5)
3. [ ] **Fixtures + copy.** `activityFixture.ts`: export `streakPatternFixture(name, usedDays, bounds)` (deterministic — builds rows on a fixed seed's vocabulary with chosen used-day patterns, parseable by `parseActivityPayload`) and `emptyRowsFixture()` (valid metadata, `rows: []`). `activityCopy.ts`: append §9 strings byte-compared against `docs/ux/design-system.md` §9 and the US-8 screen — `TILE_INPUT = 'Input tokens'`, `TILE_OUTPUT = 'Output tokens'`, `TILE_PROMPTS = 'Prompts'`, `TILE_CURRENT_STREAK = 'Current streak'`, `TILE_LONGEST_STREAK = 'Longest streak'`, streak unit strings (`'days'`/`'day'`), plus the screen's approved zero-state/heading strings. — Verify: `parseActivityPayload(streakPatternFixture(...))` and `parseActivityPayload(emptyRowsFixture())` non-null (asserted in `summaryStats.test.ts`); two loads of the fixtures serialize byte-identically; `npx tsc --noEmit` stays at main's single recorded baseline error. (AC-2, AC-4 support)
4. [ ] **Component + stylesheet.** `SummaryTiles.tsx`: renders the period heading (`<p>` with the `formatCount(prompts)` + `formatPeriodLabel` composition) and the five tiles (label/value pairs; tile value visually short via `formatCountShort`, full figure via `formatCount` exposed to AT per the screen's ARIA choice). No copy literals in the component (all from `activityCopy`), no hex, no `Date`. `activity.css`: `.activity-totals-block` fixed height from the screen (fine/coarse media split as specced) + `.activity-tiles` row, tile label/value rules via existing `--a-*` vars (add `SECTION_VARS` entries only if the screen demands a colour not yet exposed). `tokenPurity.test.ts` allow-set gains the screen's named px/token derivations. — Verify: `npx tsc --noEmit` at baseline; `npm run lint` exit 0; grep: no hex literals in the new files. (AC-1, AC-4, AC-5 support; UI criteria)
5. [ ] **Section wiring.** `ActivitySection.tsx`: extend the `model` memo with `{ totals, streaks, range }` (`computeTotals(payload.rows)`, `computeStreaks(payload.rows, {from, to, asOf: asOfDate ?? to})` over the same `resolveRange` result the grid uses); render `<div className="activity-totals-block">{model === null ? null : <SummaryTiles …/>}</div>` between `.activity-intro` and `.activity-grid-block`. Loading renders `null` inside the reserved div. — Verify: `npx jest ActivitySection tokenPurity ActivityGrid` green with US-6's loading-state textContent and month-label pins byte-equal; full `npx jest` green except the two approved ChatOverlay reds. (AC-1..AC-5 support)
6. [ ] **RTL suite** `__tests__/TotalsStreaks.test.tsx` (render `ActivitySection`, `global.fetch` mocked): (a) fixture payload → displayed tile figures equal sums recomputed in-test from `fixturePayload().rows`, heading names the metadata `from`/`to` — never wall-clock (AC-1/UI); (b) each of the four streak patterns → displayed streak values equal the test's precomputed numbers, incl. singular `'1 day'` (AC-2); (c) fixture whose intended UTC-midnight interpretation differs from `day_local` adjacency → `day_local`-based figures shown + `summaryStats` never re-derives days from timestamps (AC-3); (d) `emptyRowsFixture()` → `'0'` ×3, `'0 days'` ×2, heading `'0 prompts …'`, block present (AC-4); (e) tile accessible names contain the full unabbreviated `formatCount` figure while visible text is the short form (AC-5); (f) displayed text ⊆ approved label/value set. — Verify: `npx jest TotalsStreaks` green; full `npx jest` green except the two approved reds. (AC-1..AC-5)
7. [ ] **Playwright suite** `tests/e2e/totals.spec.ts` (route-interception style of `activity.spec.ts`/`day-details.spec.ts`): with a delayed route, sample the tiles block height + `footer`/`.activity-card` boundingBox y during loading, after ready and for the empty-rows route — height constant, y identical (±0, `typeof number` guarded) across all three states; no page-level horizontal scroll at 360 px coarse; tile accessible names (real-browser `getByRole` names) equal the full fixture sums with separators; heading visible text equals the short-form + period composition. — Verify: backend API on the baked e2e origin, `npx playwright test tests/e2e/totals.spec.ts` green, then full `npm run test:e2e` green (US-6 + US-7 specs untouched and passing). (AC-1, AC-4, AC-5; no-shift support)
8. [ ] **Full gate.** In `frontend/`: `npm run lint` exit 0; `npx tsc --noEmit` at main's recorded baseline (single ChatOverlay error); `npx jest` — sole reds the two approved `ChatOverlay.test.tsx` failures (`git diff --name-only origin/main...HEAD` lists no ChatOverlay file); `npm run build` exit 0; `npm run size-report` within baseline + 30,000 B (stop, never re-baseline); full `npm run test:e2e` exit 0. Print the size delta in the commit body. (AC-1..AC-5)
9. [ ] **Manual observation report — Manual (user): AC-6.** Owner-run on the machine hosting the API: seed a scratch `activity.db` (US-4 seed), start the API on the baked e2e origin, start the dev server in `frontend/` bound for external access with output to a scratch log, open `http://localhost:3000`; in a second tab read `GET /activity` and compare the three totals; compare both streaks against the visible grid runs; check the block matches the US-8 wireframe and `tokens.json`. The check environment cannot see host resources; the owner runs this and reports agreement only — never values from real data. Attach redacted observations to the PR. (AC-6)
10. [ ] **Commit, push, PR.** `git status` + `git diff origin/main...HEAD` → only files from "Files likely touched" (plus this spec's Progress log); commit in small steps (module + tests → fixtures/copy → component/css → wiring → suites → gate), `git push -u origin HEAD`, `gh pr create --base main --head agent/us-8-totals-and-streaks` with body stating what/why/how-verified, the two pre-existing ChatOverlay reds listed as such, `Not tested` for AC-6 (Manual), public-repo hygiene confirmed. Run the repo's independent review pass before opening the PR. — Verify: PR exists; diff clean. (–)

## Test plan

- **Unit (jest):** `summaryStats.test.ts` — fixture-sum totals, ≥4 streak patterns table-driven + boundary cases (`asOf` null, used days at range ends), formatter boundary table (0/999/1_000/9_999/10_000/18_240/999_500/999_999/1_234_567) + round-trip + `RangeError`, `formatPeriodLabel` incl. leap day, BR-4 source scan.
- **Component (RTL):** `TotalsStreaks.test.tsx` — AC-1..AC-5 incl. UTC-vs-`day_local` fixture, empty payload, AT full-figure names, displayed-text allow-list.
- **E2E (Playwright):** `totals.spec.ts` — reserved height + zero page shift across loading/ready/empty, coarse 360 no h-scroll, real-browser accessible names; full e2e regression (US-6 `activity.spec.ts`, US-7 `day-details.spec.ts`, chat specs).
- **Regression locks:** US-6 loading `textContent` and month-label pins byte-equal; `tokenPurity.test.ts` (hex scan incl. new CSS; px allow-set additions only); `size-report` budget.
- **Mocking policy:** no new test dependencies — `global.fetch = jest.fn()` in jest, `page.route` in Playwright; the single fixtures module is the only payload source; generated data only.
- **Jest run note:** the two pre-existing `ChatOverlay.test.tsx` failures are the sole permitted reds.
- **Manual:** AC-6 (owner, on the API-hosting machine).

## Assumptions

- The approved US-8 UX screen (task 1) fixes tile geometry (block height, gaps, wrap behaviour on narrow viewports) and any copy beyond §9's approved set; this spec deliberately pins no px values. If `/ux` proposes an "Active days" tile, it is out of scope (owner-confirmed 5 tiles) and must be left to a claiming story.
- "Days whose raw UTC timestamps straddle midnight" (AC-3) has no timestamp in the payload shape (rows carry only `day_local`): the criterion is honoured as a grouping-authority test — a fixture whose `day_local` adjacency would break under any `new Date(string)`/UTC-midnight reinterpretation still yields `day_local`-derived figures, enforced by the BR-4 source scan plus behavioural cases.
- `asOfDate: null` (allowed by the parser) → current streak is measured to the last used day at or before the applied `to` (the range end the grid already shows); documented in the module and unit-tested.
- The period heading names the payload's applied `from`/`to`; when the payload omits them, the applied value is the client `resolveRange` fallback already used for the grid (US-6 behaviour) — no new wall-clock dependence.
- AC-4's zero state uses the literal `'0'` / `'0 days'` figures (not hidden, not `–`, which §5 reserves for "unavailable"); the US-8 screen may substitute approved copy at the gate.
- Streaks/totals aggregate the whole served payload (pre-filter) by design; US-10 passes a filtered row set into the same parameterised functions — no change needed then.
- The `agent/us-7-panel-list-fit` branch (tooltip paint + panel-fit CSS fixes) merges to main before task 1; US-8 branches from that updated main.
- jsdom has no layout: geometry assertions are Playwright-only; RTL asserts content/attributes/accessible names.

## Risks

- **Reserved-div vs US-6 loading assertion** — the totals block must render `null` inside the fixed-height div while `model === null`, or US-6's loading `textContent` test breaks; task 5's pin is the gate.
- **Fixed tile height vs wrap** — at 360 px the five tiles plus heading may need a wrapped/scrolling row; the UX screen must specify the coarse layout (task 1 gate) — a guessed height is the failure mode to avoid.
- **Formatter promotion edge** — rounding 999,950–999,999 k-values up to `'1M'` (or `'1000k'`) is the classic off-by-one; the task-2 table pins it explicitly.
- **Streak off-by-one at boundaries** — `asOf` exactly on a used day, used day exactly at `from`/`to`, single-day streaks; covered by the table-driven cases.
- **size-report creep** — the block adds only single-digit kB; any breach means a dependency crept in — stop, do not re-baseline.
- **activity.css conflicts** with the still-open `agent/us-7-panel-list-fit` — mitigated by branching after its merge (owner-confirmed).

## Proposed branch name

`agent/us-8-totals-and-streaks` (from the story; created at task 1)

## Deviations

- (none yet)

## Progress log

- (appends only)
- Task 1 (gate + setup): US-8 screen present with `Status: approved`; origin/main tip is the panel-list-fit merge (PR #37); branch `agent/us-8-totals-and-streaks` cut from origin/main 34ee9e4 (local `main` is locked in a stale worktree, so the branch was created from origin/main directly after `git fetch --prune`); UI criteria UI-1..UI-9 appended to the spec; `node_modules/.bin/next` exists. Commit: spec.
- Task 2 (pure module): `summaryStats.ts` + `__tests__/summaryStats.test.ts` — `npx jest summaryStats` 46/46 green; `npm run lint` exit 0. Baseline verified before starting: full jest had only the two approved ChatOverlay.test.tsx reds; `npx tsc --noEmit` at the single recorded ChatOverlay error.
