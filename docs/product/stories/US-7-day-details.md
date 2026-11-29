# US-7: Day details on hover, tap and keyboard

Status: approved

## Story
As a visitor to the portfolio, I want to see a day's usage detail — input tokens, output tokens, prompt count, models used and task types — when I hover, tap or keyboard-focus its cell, so that I can understand a single day of the owner's AI activity without leaving the page.

## Requirements
FR: FR-5. BR: BR-4. NFR: NFR-5, NFR-8, NFR-9. ADR: ADR-5.

## Acceptance criteria
- AC-1: Given a populated day in the rendered grid (mocked US-4 payload), when the pointer hovers its cell, then a preview appears showing that day's `day_local` date, total `input_tokens`, total `output_tokens`, total `prompt_count` summed across the day's `(tool, model, task_type)` rows, and the distinct `model` and `task_type` values of that day. (Verified by: RTL test firing pointer events and asserting the preview contents against fixture sums; FR-5, ADR-5.)
- AC-2: Given a touch-capable viewport, when a day cell is tapped, then a pinned details panel opens with the same content as the preview and stays open until the visitor taps the panel's close control or another cell (which replaces the content); hovering is not required at any point. (Verified by: RTL test simulating taps, asserting open/replace/close transitions; FR-5, NFR-9.)
- AC-3: Given keyboard focus moved onto a day cell, when the cell receives focus, then the preview appears with the same content as on hover, and pressing `Escape` dismisses it; focusing another cell moves the preview to that day. (Verified by: RTL `focus`/`keydown` tests; FR-5, NFR-9.) Full grid navigation and the table alternative are US-12's scope.
- AC-4: Given an empty day (no rows for that `day_local` in the payload), when it is hovered, tapped or focused, then the detail shows the date and an explicit zero-usage statement from the approved UX copy — prompt count `0`, tokens `0` — never a blank or a missing panel. (Verified by: RTL test over a fixture gap day; FR-5, FR-3 context, NFR-9.)
- AC-5: Given any detail state (preview open, panel pinned, switching days), when details open and close, then no surrounding content shifts position (details render in an overlay/popover layer with reserved geometry per the UX artifacts), and the date label shown is the payload's `day_local` string (a `Asia/Singapore` calendar day, BR-4) rendered per the UX date format — the client never re-derives the day from timestamps. (Verified by: Playwright position check across open/close plus RTL assertion that the shown date equals `day_local`; FR-5, BR-4, NFR-8.)
- AC-6: Given the mocked payload carries marker strings standing in for free text, when any day's details are shown, then the rendered preview and panel DOM contain none of the markers, and the only text fields displayed are the date, the three numeric totals and the payload's `models` and `taskTypes` values. (Verified by: RTL marker scan of the overlay DOM in each of the three interaction modes; NFR-5 posture from the backlog privacy rules, NFR-9.)
- AC-7: Manual (user): Given the merged branch running with the dev server inside the container, when the owner hovers a populated day, taps one in a touch-emulated viewport, and tabs to one at `http://localhost:3000`, then all three show the correct detail for their real day (checked against `GET /activity` numbers on screen), with no layout shift and the panel styled per the UX mockup. (FR-5, NFR-8, NFR-9.)

## Out of scope
- Per-tool line in the details (US-20, Could) and filtering by model/task type (US-10).
- Keyboard navigation of the whole grid, roving tabindex and the text-table alternative (US-12).
- The measure switch that changes shading (US-9); details show both token totals and prompt count regardless of the active measure.
- Offline caching behaviour (US-11); details read only from the payload already in memory.

## Dependencies
US-6 (scheduled in this sprint — its PR must merge before US-7's is taken). `docs/ux/` artifacts (merged gate for the sprint): the preview/panel design and copy for populated, empty and error-free states.

## Design needed
no: small addition inside the component tree US-6 establishes (an overlay component and derived per-day aggregation); no new data source, endpoint or pattern. If the tech lead finds the overlay needs its own state architecture, they raise it as a design note rather than expanding the story.

## Branch name
agent/us-7-day-details

## Notes
- Data source is the in-memory payload from US-6's single fetch; aggregate `(day_local, tool, model, task_type)` rows to per-day totals and distinct `model`/`task_type` lists client-side. No new requests on hover/tap/focus — that would burn the US-5 60/min rate limit.
- Detail content is fixed by FR-5: input tokens, output tokens, prompt count, models, task types. Showing tool names is US-20; omit them here.
- Models/task types come from the US-23-normalised `model` values; if any displayed value contains `{` or `}`, report it as a US-23-class defect, do not paper over it.
- Styling (popover surface, type scale, spacing) from `docs/ux/tokens.json` only; the empty-day wording is the owner-approved OQ-6 copy set.
- Accessibility: the preview and panel content must be exposed to assistive tech (e.g. `aria-live`/`aria-describedby` per the design) even though full keyboard parity is US-12.
- Tests use generated fixtures only; no real personal data or log content in fixtures, tests or commits.

## Type
frontend

## UX needed
yes: adds the day-details preview and pinned-panel designs and their copy; these must exist in `docs/ux/` before implementation starts.
