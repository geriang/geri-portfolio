# US-10: Filter by model and by task type

Status: draft

## Story
As a visitor to the portfolio, I want to filter the activity section by a single model or a single task type (both together at most one of each, combined with AND), so that I can see how much of the owner's recorded usage — heatmap shading, day details, totals, streaks and splits — belongs to one model or one kind of work.

## Requirements
FR: FR-7, FR-10, FR-11, FR-14. BR: BR-1, BR-4, BR-5, BR-6. NFR: NFR-1, NFR-9. ADR: ADR-5.

## Acceptance criteria
- AC-1: Given the rendered section with a mocked multi-model payload, when the visitor activates the model filter for one model M (control as specified by the approved UX screens — dropdown, clickable split rows or another affordance is the designer's choice, not pre-empted here), then the heatmap shading, totals tiles, both splits, the hover/tap preview and the pinned day panel recompute from rows with `model` equal to M only, the model filter's options are exactly the payload metadata `models` entries plus an "All" option, and each model name displays exactly as the payload serves it (US-23-normalised `provider/id`, unchanged). (Verified by: RTL test with a generated multi-model fixture comparing every rendered figure against values the test computes independently from the same rows; FR-10, BR-5, ADR-5.)
- AC-2: Given the same section, when the visitor activates the task-type filter for one task type T, then the same components recompute from rows with `task_type` equal to T only, the task filter's options are exactly the payload task-type list plus an "All" option — including "Uncategorised" whenever the payload contains it — and labels render exactly as served with no client-side re-mapping. (Verified by: RTL test with a fixture that includes "Uncategorised" rows, asserting option list, figures and label text against fixture-derived values; FR-11, FR-14, BR-6, ADR-5.)
- AC-3: Given both filters active (model M and task type T), when the view renders, then every figure equals the value the test computes from rows matching both M and T (AND semantics), and **no component anywhere in the section shows an unfiltered figure**: not a heatmap cell, a totals tile, a streak, a split entry, the day preview, the pinned panel, nor a US-12 table row. The fixture makes every dimension (heatmap cell level, each total, each streak, each split figure, day-detail fields, table rows) differ between filtered and unfiltered views, so a component that forgot to filter cannot pass. (Verified by: RTL test over the hostile fixture, asserting all listed surfaces against independently computed filtered values and additionally that none equals the unfiltered value; FR-10, FR-11, flows A-7.)
- AC-4: Given a fixture whose UTC timestamps straddle `Asia/Singapore` midnight and whose overall current and longest streaks differ from both the model-filtered and the task-type-filtered streaks, when each single filter is active, then the streak tiles show the filtered streaks computed over `day_local` values only, per the owner-confirmed semantics (streaks follow active filters — UX flows A-7, owner decision 2026-12-28). (Verified by: RTL test pinning overall vs filtered streak values on a fixture with UTC-vs-local date crossovers, reusing the US-8 streak fixture helper and the US-9 `day_local`-only grouping pattern; FR-7 + FR-10/FR-11 combined, BR-4.)
- AC-5: Given the section is rendered, when the visitor activates, changes or clears either filter, then the network request count for the page load stays exactly one — filtering never re-fetches (client-side over the loaded payload per ADR-5) — and when the home route is built, the build size report shows the section's added client JavaScript still within the +30 KB gzip budget over the pre-US-6 baseline, with the report artifact attached to this story's PR. (Verified by: RTL test with a fetch spy asserting 0 extra requests across a filter session; `frontend/` build size report in CI; NFR-1, ADR-5.)
- AC-6: Given a filter combination that matches zero rows, when it is applied, then the section shows the approved no-match message and a Clear filters control (flows F-4 "no-match message with Clear filters button"), activating Clear restores the unfiltered figures (asserted against fixture values), the change is announced in the section's status region, and the Clear control is reachable and operable by keyboard. (Verified by: RTL test on a no-match combination plus axe assertions on the no-match state; FR-10, FR-11, NFR-9.)
- AC-7: Given any active filter state, when the section renders, then each filter control and the active-filter chips are reachable by Tab and operable by keyboard (Enter/Space to set and clear), focus is visible, every filter change is announced in the same status region US-12 established, the table alternative lists exactly the filtered rows (US-12's table-diff helper), an axe scan with filters active reports 0 critical/serious violations, and a DOM marker scan of the filtered render finds no prompt- or response-like text (filter labels come only from allow-listed payload metadata). (Verified by: RTL keyboard walkthrough, US-12 table-diff helper, axe assertions, DOM marker scan; NFR-9, BR-1.)
- AC-8: Manual (user): Given this story merged and the dev server at `http://localhost:3000` with the local API on a seeded or fresh scratch database, when the owner applies one model filter and one task-type filter and reads heatmap, totals, streaks, splits and the table against `GET /activity` sums in a second tab (report agreement, never values), then all figures agree, the controls, chips and no-match view match the approved wireframes, and the whole filter session completes with keyboard only. (FR-10, FR-11, NFR-9.)

## Out of scope
- Filtering by AI tool (US-20) and any earlier-period behaviour under filters (US-19); the tool is not a filter dimension in this story.
- Multi-select or OR filters: FR-10/FR-11 specify one model and one task type at most, combined with AND (flows A-7).
- Any server-side filtering or new query parameters: `GET /activity` stays exactly as US-4 serves it (US-4's story already ruled filters client-side; ADR-5).
- Persisting filter state to the URL, storage or across reloads — no requirement asks for it.
- Any change to the ADR-4 classifier rules, the task-type list or the served payload shape (US-2/US-4 territory).
- Re-styling the legend, table or splits beyond what filtering requires (delivered by US-9/US-12).

## Dependencies
US-4, US-23, US-6, US-7, US-8, US-9, US-11, US-12 all merged (the payload with `models`/task-type metadata, the section, day details, the parameterised totals/streaks aggregation input US-8 left for this story, the splits and bucketing US-9 built as the filter affordance base, the cache path US-11 wraps, and the keyboard pattern, status region and table builder US-12 established — this story's controls inherit that keyboard model per US-12's own Out of scope note). Filters operate on whatever payload is rendered, live or US-11's cached copy, with identical results. Start gate: `docs/ux/` screens, wireframes and `tokens.json` entries for the filter controls, chips and no-match view, plus the merged design update, before implementation starts. No files overlap with US-24 (backend); the two sprint-5 PRs may merge in either order.

## Design needed
yes: introduces the filter control pair, an active-filter state module that every figure component (grid, totals, streaks, splits, day details, table) consumes, and the no-match branch — no existing component provides any of these.

## Branch name
agent/us-10-filter-by-model-and-task-type

## Notes
- Single data source: the in-memory payload from US-6 (or US-11's cached copy); all filtered figures derive from its `rows` and metadata client-side per ADR-5. No API change.
- Two decisions belong to the start gate, not to this story's implementer: (1) the affordance — clickable US-9 split rows (sprint-4 planning suggested "US-10 reuses US-9's splits as filter affordances"), dropdowns, or chips-only; (2) the bucketing basis under an active filter — whether shading levels rescale to the filtered maximum or keep the unfiltered scale with the legend stating the basis. Precedent: sprint-4 review fixes deliberately left traversal and default decisions to the UX designer.
- Filter labels and copy ("All" option text, no-match message, Clear button, announcement strings) come from the UX copy modules only (US-6/AC-4 precedent, checked at review, no hardcoded strings).
- "Uncategorised" is expected to dominate real data (3 distinct task types on real opencode data; the Agent-tool's task column unproven until US-24/AC-7) — AC-2's inclusion of "Uncategorised" is what keeps the filter honest when most rows are uncategorised; a filter that could not select it would make every figure look wrong (backlog Risk).
- The filter is a display-only transformation: it must not mutate the stored payload (the US-11 cache is written from the unfiltered response only — US-11's cache-write equality test stays green).
- The pinned day (US-7) stays pinned across a filter change and re-renders from filtered rows (AC-3 covers the figures); what the pinned panel shows when the pinned day has zero matching rows is UX-settled at the start gate — no stale unfiltered numbers may appear (AC-3 invariant).

## Type
frontend

## UX needed
yes: new filter controls, active-filter chips, the no-match view and its announcement copy must exist as approved screens and `tokens.json` entries in `docs/ux/` before implementation starts (sprint-5 start gate).
