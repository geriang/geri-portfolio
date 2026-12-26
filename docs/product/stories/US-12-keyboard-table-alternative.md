# US-12: Keyboard access and table alternative

Status: approved

## Story
As a visitor who uses a keyboard or a screen reader, I want every day and every control of the activity section operable without a mouse, and the same data available as a text table with a legend that does not rely on colour, so that I can read the owner's AI activity to the same depth a sighted mouse user can.

## Requirements
FR: FR-2, FR-3, FR-5. BR: BR-4. NFR: NFR-9. ADR: ADR-5.

## Acceptance criteria
- AC-1: Given the rendered section, when a keyboard-only user tabs into the grid, then the grid exposes the traversal the approved UX keyboard spec fixes (a single tab stop with arrow-key navigation, or the spec's documented alternative), reaching all day cells in `day_local` order, and pressing Enter or Space on a day opens the same pinned details US-7's tap shows, with the day's date, input tokens, output tokens, prompt count, models and task types announced. (Verified by: RTL keyboard-event tests plus a Playwright keyboard-only walkthrough script; FR-5, FR-2, NFR-9.)
- AC-2: Given every interactive control in the section (measure switch from US-9, day cells, the table toggle, and any sprint-merged control), when a user navigates by Tab, Shift-Tab and arrows only, then each control is reachable and operable with a visible focus indicator and accessible name, with no keyboard trap; a Playwright script completes the full walkthrough without a pointer event. (Verified by: Playwright keyboard-only test asserting focus and no pointer use; NFR-9.)
- AC-3: Given any loaded payload, when the visitor opens the table alternative (or it is exposed to assistive tech by default per the UX spec), then a text table lists one row per populated day with date, input tokens, output tokens, prompt count, models and task types equal to the payload rows grouped by `day_local` — and days with no usage are absent from the table but present as labelled empty cells in the grid. (Verified by: RTL test comparing table rows to fixture-derived values, plus an empty-day assertion; FR-2, FR-3, FR-5, NFR-9, BR-4, ADR-5 — the table renders the same single ADR-5 payload as the grid.)
- AC-4: Given the section, when axe runs over it in Playwright with splits, totals and the table rendered, then it reports 0 violations of severity critical or serious, and each shading level's colour has at least 3:1 contrast against its background — checked against `docs/ux/tokens.json` values with an empty cell exempted as the low-contrast neutral assumed by flows OQ-3 (owner to confirm at the sprint start gate) because it carries no data and the table/labels give the same facts. (Verified by: Playwright axe scan + a unit contrast test over token values; NFR-9.)
- AC-5: Given the legend, when it renders, then it names the value ranges each of the shading levels stands for as visible text (the measure's unit included), so shading is never the sole carrier of meaning, and the legend text updates when the US-9 measure switch changes tokens ↔ prompts. (Verified by: RTL assertions on legend text for both measures; NFR-9, FR-2.)
- AC-6: Manual (user): Given the merged branch and the dev server at `http://localhost:3000` on a seeded scratch database, when the owner performs the whole section flow using keyboard only (into the grid, navigate a month, pin a day, switch measure, open the table) at desktop width and at 360 px, then every step works and focus order follows the visual order; when the owner runs the Lighthouse accessibility audit on the home route, then the score is at least 90. (Owner reports agreement and the score only; NFR-9.)

## Out of scope
- Filters and their keyboard behaviour (US-10); period picker (US-19); tool split (US-20) — their controls inherit this story's keyboard pattern when scheduled.
- Offline/empty-state behaviour (US-11) — merged before this story.
- Any backend or API change; the table renders from the already-loaded payload.
- Screen-reader product certification; the bar is the automated axe run, the token contrast test and the owner's manual pass, per NFR-9's verification column.

## Dependencies
US-6, US-7, US-8 merged (grid, day details, totals); US-9 merged (the measure switch this story must make keyboard-operable and legend-synced); US-11 merged (states the table must coexist with). Last frontend merge of sprint-4. `docs/ux/` keyboard-interaction spec, table alternative layout and legend copy approved before implementation starts (sprint start gate).

## Design needed
yes: introduces the grid keyboard-navigation pattern, the table-alternative component and the legend model — all new interaction patterns for the section.

## Branch name
agent/us-12-keyboard-table-alternative

## Notes
Follow NFR-9's verification: axe in Playwright, Lighthouse (owner-run; the repo's `npm run lighthouse` is a stub, so the manual gate carries it), and the manual keyboard pass. Day cells derive from `day_local` only (BR-4, NFR-11 discipline from US-8). Roving-tabindex vs full-tab grid is the UX designer's call; the AC fixes behaviour (one tab stop in or a documented traversal order), not mechanism. The table alternative may be visually hidden until toggled — the UX spec decides presentation; assistive-tech availability is mandatory either way. Tests use generated fixtures only; no real data in any DOM snapshot.

## Type
frontend

## UX needed
yes: adds keyboard navigation, the table alternative and the value-range legend; their spec and copy must exist in `docs/ux/` before implementation starts.
