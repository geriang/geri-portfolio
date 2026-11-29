# US-8: Totals and streaks

Status: approved

## Story
As a visitor to the portfolio, I want the activity section to show the totals for the period being viewed — input tokens, output tokens and prompts — plus the owner's current and longest usage streaks, so that I can judge the period's overall volume and consistency without counting cells.

## Requirements
FR: FR-6, FR-7. BR: BR-4. NFR: NFR-9, NFR-11. ADR: ADR-5.

## Acceptance criteria
- AC-1: Given the rendered 12-month section (mocked US-4 payload), when the totals block shows, then it displays total `input_tokens`, total `output_tokens` and total `prompt_count` summed over every row in the served range, matching totals the test computes independently from the same fixture, and it names the period as the payload's applied `from`/`to` (the metadata block, not wall-clock). (Verified by: RTL test comparing displayed figures to fixture sums; FR-6, ADR-5.)
- AC-2: Given a fixture with a known usage pattern (adjacent populated days, deliberate gaps, days at each end), when the streaks render, then the current streak equals the count of consecutive days with `prompt_count` > 0 ending at the last populated day at or before the payload's `asOfDate`, and the longest streak equals the longest such consecutive run inside the served range — both matching values the test precomputes from the fixture. (Verified by: table-driven RTL tests over at least four hand-designed patterns (all-populated, gap-terminated, mid-range gap, no usage); FR-7, BR-4.)
- AC-3: Given days in the fixture whose raw UTC timestamps straddle `Asia/Singapore` midnight, when totals and streaks compute, then grouping uses the payload's `day_local` values only — a test fixture whose UTC dates differ from `day_local` shows the `day_local`-based figures — so day membership never shifts by re-parsing timestamps (NFR-11, BR-4). (Verified by: RTL test with mismatched UTC vs `day_local` values asserting the `day_local`-derived result; FR-6, FR-7, BR-4, NFR-11.)
- AC-4: Given a payload with `rows: []`, when the section renders, then the totals block shows `0` for all three totals and the streaks show `0` / `0` (or the approved zero-state copy) — never blank, `NaN`, `undefined` or a hidden block. (Verified by: RTL test over an empty-rows payload; FR-6, FR-7, NFR-9.)
- AC-5: Given any number formatting in the totals (thousands separators or K/M abbreviation per the UX artifacts), when figures render, then the formatted value round-trips to the exact underlying sum within the format's stated precision, and numbers are exposed to assistive tech in full, unabbreviated form. (Verified by: unit tests on the formatter at boundary values (999, 1_000, 9_999, 10_000, 999_500) plus an accessible-name assertion; NFR-9.)
- AC-6: Manual (user): Given the merged branch with the dev server at `http://localhost:3000` and the API on a seeded scratch database, when the owner compares the three totals against `GET /activity` responses read in a second tab, then the sums match (numbers only, report agreement not values), and the streaks match what the owner sees in the grid. (FR-6, FR-7.)

## Out of scope
- Filter-aware totals/streaks (US-10 introduces filters; this story computes over the whole served period). The open question in the backlog — whether filters apply to streaks (UX flows A-7) — stays open and is re-confirmed at US-10 planning; the totals component keeps its aggregation input parameterised so US-10 can pass a filtered row set.
- The measure switch and model/task splits (US-9); totals here are fixed: tokens in, tokens out, prompts.
- The earlier-period picker (US-19); the period shown is whatever the payload covers (12-month default).
- Tool-level totals (US-20).

## Dependencies
US-6 (scheduled in this sprint — its PR must merge before US-8's is taken). US-7 may merge before or after; no ordering between the two. `docs/ux/` artifacts (merged sprint gate): totals/streak layout and number-formatting rules.

## Design needed
no: pure derivation and presentation addition inside the component tree US-6 establishes; aggregation is a testable module with no new interface, data model or endpoint.

## Branch name
agent/us-8-totals-and-streaks

## Notes
- Source data is the same in-memory US-4 payload as US-6/US-7; no additional fetches (US-5 rate limit). Totals are sums over `rows`; a day counts as "used" for streaks when its aggregated `prompt_count` > 0.
- FR-7 wording ("current and longest streak") has an unresolved requirements open question (backlog Open questions): this story implements current = run ending at the last used day at or before `asOfDate`; longest = max run in the period. The owner re-confirms this definition at the sprint review; the streak module takes the period bounds as parameters so a change is local.
- Day grouping is by `day_local` string only (BR-4); consecutive means consecutive `Asia/Singapore` calendar days (parse as `YYYY-MM-DD` date arithmetic, not `new Date()` UTC parsing, which is off by the zone offset).
- Number formatting, placement relative to the grid and the streaks' visual (e.g. flame icon count) come from `docs/ux/tokens.json` and the mockup; zero states use approved copy.
- Tests use generated fixtures only; no real personal data or log content anywhere in fixtures, tests or commits.

## Type
frontend

## UX needed
yes: adds the totals and streaks display and its number-formatting and zero-state rules; the design must exist in `docs/ux/` before implementation starts.
