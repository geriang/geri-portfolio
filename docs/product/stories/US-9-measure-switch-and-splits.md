# US-9: Measure switch and model / task splits

Status: approved

## Story
As a visitor to the portfolio, I want to switch the heatmap shading between tokens and prompts and see how the viewed period splits across models and task types, so that I can understand not just how much the owner used AI but with which models and on what kinds of work.

## Requirements
FR: FR-4, FR-8, FR-9. BR: BR-1, BR-4, BR-5, BR-6. NFR: NFR-1, NFR-9, NFR-11. ADR: ADR-4, ADR-5.

## Acceptance criteria
- AC-1: Given the rendered section (mocked US-4 payload), when it first paints, then a measure control offers exactly the two options Tokens and Prompts with Tokens selected (the default proposed in flows OQ-7, to be settled at the sprint start gate), and the control plus the two split blocks render inside the section's reserved blocks with zero page-level layout shift, asserted with the same shift-detection helper US-6 introduced. (Verified by: RTL test on initial render; FR-4, ADR-5; NFR-1 shift rule.)
- AC-2: Given the section is rendered, when the visitor selects Prompts, then cell shading and any intensity legend recompute from the already-loaded payload's per-day aggregated `prompt_count` instead of token totals, and the network request count for the page load stays exactly one — no re-fetch on switch. (Verified by: RTL test with a fetch spy asserting bucket changes and 0 extra requests; FR-4, ADR-5.)
- AC-3: Given a fixture with at least three models and two task types, when the splits render, then the model split lists each payload `models` entry and the task-type split lists each payload task-type entry, each with the share (percentage and absolute figure) that the test computes independently from the same fixture's rows, summed over the whole served range; model names display exactly as the payload serves them (US-23-normalised `provider/id`). (Verified by: RTL test comparing rendered split entries and figures to fixture-derived values; FR-8, FR-9, BR-5, BR-6, ADR-4, ADR-5.)
- AC-4: Given rows whose UTC timestamps straddle `Asia/Singapore` midnight, when the splits and shading compute, then any day-level grouping uses the payload's `day_local` values only — a fixture whose UTC dates differ from `day_local` renders the `day_local`-consistent figures. (Verified by: RTL test with mismatched UTC vs `day_local`; BR-4 via NFR-11 pattern established by US-8.)
- AC-5: Given the split blocks, when the home route is built, then the build size report shows the section's added client JavaScript is within the +30 KB gzip budget over the pre-US-6 baseline (the NFR-1 planning stand-in the owner confirmed), and the report artifact is attached to the PR. (Verified by: `frontend/` build size report in CI; NFR-1.)
- AC-6: Given fixture payloads whose model/task fields carry only allow-listed metadata, when the section renders with splits, then no DOM marker scan finds prompt- or response-like text in the section, and every split figure is exposed as text (not shading alone) with the switch and split rows reachable by keyboard Tab and announced with accessible names. (Verified by: RTL DOM marker scan plus axe keyboard/name assertions; BR-1, NFR-9, FR-4.)
- AC-7: Manual (user): Given the merged branch, the dev server at `http://localhost:3000` and the API on a seeded or fresh scratch database, when the owner toggles the measure and reads both splits against `GET /activity` sums in a second tab, then the splits and the switched shading agree with the served data (report agreement, never values), and the control and blocks match the approved wireframes. (FR-4, FR-8, FR-9.)

## Out of scope
- Filtering the heatmap, totals or splits by model or task type (US-10) — splits here are display-only, not clickable filters.
- The earlier-period picker (US-19); splits always cover the served range.
- Tool-name splits (US-20).
- Offline notice and empty-state copy (US-11); full grid keyboard navigation and the table alternative (US-12).
- Any change to the ADR-4 classifier rules or the task-type list — this story renders the labels the importer already assigned.

## Dependencies
US-4 and US-23 merged (payload metadata carries the `models` and task-type lists). US-6, US-7, US-8 merged (the section, day details and totals blocks this story extends). First frontend merge of this sprint: US-11 and US-12 build on this story's components, so their PRs are taken after this one. `docs/ux/` screens, wireframes and `tokens.json` entries for the switch and both splits approved before implementation starts (sprint start gate).

## Design needed
yes: introduces a measure-switch control, an intensity bucketing module and two split components with a new aggregation interface over the US-6 payload store.

## Branch name
agent/us-9-measure-switch-and-splits

## Notes
Single in-memory payload from US-6 is the only data source; every figure derives from `rows` and payload metadata client-side per ADR-5. Shading level buckets are computed client-side per ADR-5 (five levels); the bucket boundaries and legend copy come from the UX artifacts. Task-type labels shown are the ADR-4 classifier's output including "Uncategorised" (FR-14 fallback already implemented in US-2 — this story must not re-map labels). Splits sum over the whole served period, not the visible grid. Real opencode data currently shows only 3 distinct task types, mostly "Uncategorised" (backlog Risk) — expect a thin task split at launch; this is data, not a defect.

## Type
frontend

## UX needed
yes: adds the measure switch and the two split blocks; their layout, number formatting, bucket legend and microcopy must exist in `docs/ux/` before implementation starts.
