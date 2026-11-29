# Design system: AI Usage Activity Heatmap

Status: approved

Inputs: docs/ux/flows.md, docs/ux/tokens.json, approved requirements and architecture. Values live in tokens.json; this file explains how to use them.
Target: WCAG 2.2 AA. Dark theme only (see flows.md A-3, OQ-1). Accent colour is red, as the user asked (OQ-2).

## 1. Principles
1. Look like GitHub's contribution graph, on the site's dark surface and fonts.
2. Colour is never the only carrier of meaning. Every value is also text, and a table shows the same data.
3. Touch, mouse and keyboard are equals. Hover is never the only way to see details.
4. Degrade quietly. A failed load shows a calm notice, never an error screen, and the rest of the page is untouched.
5. Reserve space. The section keeps its height while loading so the page does not jump.
6. Show only counts, dates and names (BR-1). No UI element has a place for prompt text.

## 2. Colour roles
All values are in tokens.json under `color`. Contrast figures were computed with the WCAG relative luminance formula.

| Role | Token | Value | Contrast and use |
|---|---|---|---|
| Page | color.page | #000000 | Page background |
| Surface | color.surface | #1a1a1a | Section card background |
| Raised surface | color.surfaceRaised | #262626 | Tooltip, pinned panel, select menus |
| Text | color.text | #fafafa | 16.7:1 on surface |
| Muted text | color.textMuted | #a3a3a3 | 6.9:1 on surface, 6.0:1 on raised. Labels and help text |
| Disabled text | color.textDisabled | #6b6b6b | 3.3:1. Disabled controls only (exempt from contrast rules) |
| Border | color.border | #3d3d3d | Decorative card and divider lines only |
| Control border | color.borderStrong | #8a8a8a | 5.0:1 on surface. Inputs, selects, buttons (non-text contrast of 3:1 met) |
| Primary | color.primary | #ff5c5c | 5.8:1 on surface. Links, active toggle, bars, focus accents |
| Primary hover | color.primaryHover | #ff7a7a | 6.9:1 on surface |
| Primary pressed | color.primaryPressed | #e84a4a | Button pressed state |
| On primary | color.onPrimary | #0a0a0a | 6.5:1 on primary. Text on filled primary buttons or toggles |
| Focus ring | color.focusRing | #fafafa | 17.4:1 on surface. 2 px ring, 2 px offset |
| Success, warning, error, info | color.status.* | #4ade80, #fbbf24, #ff8a80, #60a5fa | Each at least 6:1 on surface. Always paired with an icon and words |
| Status surfaces | color.statusSurface.* | #2a2210, #2a1517, #121f33 | Notice backgrounds; text #fafafa has at least 15:1 |

### Heatmap ramp (five levels)
| Level | Token | Value | Contrast on surface | Meaning |
|---|---|---|---|---|
| 0 | color.heat.level0 | #2e2e2e | 1.3:1 | No recorded usage (FR-3) |
| 1 | color.heat.level1 | #b83b43 | 3.1:1 | Lowest quartile of active days |
| 2 | color.heat.level2 | #d44a52 | 4.1:1 | Second quartile |
| 3 | color.heat.level3 | #ee5a60 | 5.2:1 | Third quartile |
| 4 | color.heat.level4 | #ffb3b3 | 10.2:1 | Highest quartile |

Notes:
- Levels 1 to 4 meet 3:1 against the surface (NFR-9). Level 0 does not by design: it marks absence. See flows.md OQ-3.
- Neighbouring levels differ by only 1.3 to 1.4:1, so colour alone cannot separate them. The legend shows value ranges per level, each cell has a text alternative, and the pinned day shows its level number. Level 4 is a pale pink so the top of the ramp stands out by lightness as well as hue.
- Level 0 cells are drawn with no border. Level 1 to 4 cells have no border. The pinned cell gets a 2 px outline in color.heat.pinnedOutline.
- Red is also used for "error" in many UIs. Here, error messages use color.status.error text plus an icon and the word "Error" or "problem", and never use the heat ramp.

## 3. Type scale
Families (tokens `font.family`): body Roboto, headings Raleway, nav Poppins; these are already loaded by the site.
| Style | Token size | Weight | Family | Use |
|---|---|---|---|---|
| Section title | 2xl (28 px), 3xl (36 px) from md | 700 | heading | Section heading (h2) |
| Subheading | lg (18 px) | 600 to 700 | heading | Card titles (h3) |
| Summary value | xl (22 px) | 700 | heading | Totals in summary tiles |
| Body | base (16 px) | 400 | body | Intro, details |
| Small | sm (14 px) | 400 | body | Labels, legend, table cells, notices |
| Caption | xs (12 px) | 400 | body | Month and weekday labels on the grid only |
Line height: 1.5 for text, 1.2 for headings. Text must still work when the user enlarges text to 200%.

## 4. Spacing, radius, breakpoints
- Spacing scale (px): 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 (tokens `spacing.1` to `spacing.16`). Use only these.
- Section padding: 48 px top and bottom on md and above, 32 px below md. Gap between cards: 16 px below md, 24 px above. Page gutter 16 px, container max width 1140 px (matches the existing site).
- Radius: heat cell 2 px, small 4 px, controls 6 px, cards 8 px, pills 9999 px (filter chips).
- Heat cell size: 12 px with 3 px gap with a fine pointer; 20 px with 4 px gap with a coarse (touch) pointer. Cells are drawn at that size and the grid scrolls inside its own container.
- Breakpoints (min width): sm 640, md 768, lg 1024, xl 1280. The design is built from 360 px up, so there are no styles for narrower widths other than "must not scroll the page".
- Minimum target size for any control: 24 px (WCAG 2.2 target size). Controls are 40 px high, 44 px with a coarse pointer. Heat cells (12 px) are covered by the WCAG exception for equivalent controls: the table and the arrow-key grid give the same function, and the coarse-pointer size is 20 px with 4 px spacing.

## 5. Component inventory
States: D default, H hover, F focus, X disabled, E error, L loading. "n/a" means the state does not apply.

| Component | Used for | D | H | F | X | E | L |
|---|---|---|---|---|---|---|---|
| Button (secondary) | Retry, Clear filters, Show data as table | Transparent, 1 px control border, text colour | Border and text primary hover | 2 px focus ring, 2 px offset | Muted text, border colour, no pointer | n/a | Label stays, text "Retrying…", `aria-busy`, ignores clicks |
| Segmented toggle | Measure: Tokens / Prompts | Two buttons in one pill; selected one filled primary with on-primary text | Unselected: text primary hover | Ring on the button | n/a | n/a | n/a |
| Select | Model, Task type, Tool, Period | Native `select`, surface fill, control border, label above | Border primary hover | Ring | Muted, border colour; used when a list has no options | Error border and message below (period load failed) | Disabled while the period loads, with a small spinner beside the label |
| Filter chip | Active filter with a remove button | Pill, raised surface, text plus x button | x highlights | Ring on the x button | n/a | n/a | n/a |
| Card | Summary tiles, splits, details, notices | Surface fill, 1 px border, 8 px radius | n/a | n/a | n/a | n/a | Skeleton blocks |
| Summary tile | Totals and streaks | Label (muted, sm), value (xl, bold), optional help text | n/a | n/a | n/a | Value shows "–" when unavailable | Grey skeleton bar |
| Heatmap grid | Calendar of days | See section 6 | Hovered cell shows 1 px text-colour outline and a tooltip | Roving focus: one cell in the Tab order, ring on it | n/a | n/a | Level 0 cells with a slow pulse (no pulse under reduced motion) |
| Heat cell | One day | Level 0 to 4 | Outline | Ring | n/a | n/a | Level 0 |
| Legend | Less / More with value ranges | Five swatches with the range text beneath each | n/a | n/a | n/a | n/a | Hidden |
| Tooltip | Day preview on hover or focus | Raised surface, 280 px max, arrow-free | n/a | n/a | n/a | n/a | n/a |
| Day details panel | Pinned day full values | Card with date, values and lists | n/a | n/a | n/a | n/a | n/a |
| Meter row | Split by model, task type, tool | Name, value, share, thin bar | n/a | n/a | n/a | n/a | Skeleton rows |
| Data table | Text alternative | Table with header row, sticky first column | Row highlight | Ring on the scroll container | n/a | n/a | n/a |
| Notice | Offline, unavailable, no match, no data | Status surface, icon, text, optional button | n/a | n/a | n/a | n/a | n/a |
| Skeleton | Loading | Raised surface block, pulse | n/a | n/a | n/a | n/a | Yes |
| Spinner | Retry and period load | 16 px ring, text beside it | n/a | n/a | n/a | n/a | Yes |

Proposed new components: none beyond this list. Modal and toast are not needed: details are inline, and messages are inline notices (a toast would vanish before a screen reader finishes it).

Icons: Heroicons outline (already in the project): `ExclamationTriangleIcon` for offline and problems, `InformationCircleIcon` for info, `XMarkIcon` for chip removal, `ArrowPathIcon` for retry, `TableCellsIcon` for the table toggle. Icons are decorative (`aria-hidden`); the text carries the meaning.

## 6. Heatmap grid specification
- Layout: columns are weeks (Sunday first), rows are days Sunday to Saturday, as on GitHub. Weekday labels "Mon", "Wed", "Fri" sit on the left; month labels sit above the first week of each month.
- Scroll: the grid scrolls horizontally inside its own container. On load it scrolls to the most recent week at the right edge (NFR-8). The weekday labels stay fixed on the left.
- Future days in the last week are not drawn.
- Levels: 0 for no usage, 1 to 4 by quartiles of the non-zero days in view for the chosen measure (ADR-5). When there are fewer than 4 active days, levels are assigned by rank so every active day is at least level 1.
- Legend: "Less", five swatches, "More". Under levels 1 to 4 a range line such as "1–4k", always showing the measure's unit; level 0 reads "None". Ranges recompute when the measure or filters change.
- Keyboard: the grid is a single Tab stop. Arrow keys move one day (Left and Right: previous or next week; Up and Down: previous or next day). Home and End go to the first and last day of the week; Page Up and Page Down move by month. Enter or Space pins the day. Escape unpins.
- Every cell has an accessible name like "Tue 12 Mar 2024: 18,240 tokens, 12 prompts" or "Tue 12 Mar 2024: no activity".
- Because 365 cells should not each be an announced tab stop, the grid uses `role="grid"` with roving tabindex.
- Hover preview opens after 100 ms and closes on leave. On touch, a tap pins; no preview is shown. The tooltip never contains anything not also in the pinned panel.
- Pinned cell: 2 px outline in `heat.pinnedOutline` plus the details panel under the grid.

## 7. Interaction patterns
### Forms and controls
- Controls are a toolbar: Measure toggle, then Period, Model, Task type, Tool selects. Each select has a visible label and an "All" first option. The choice applies at once; there is no Apply button.
- Selecting a filter adds a chip row below the toolbar ("Model: Example-Model-A x"). Chips can be removed one by one. "Clear filters" appears when any filter is active.
- Filters are single choice per dimension (FR-10, FR-11). Options show only values present in the period.
- Changing the period clears the pinned day and resets any filter whose value is absent in the new period, with the announcement "Filters reset: Model not present in 2024."
### Validation
There is no free text input, so there is no field validation. Invalid combinations are impossible by construction, except that a filter combination can match nothing; this shows the no-match notice, not an error.
### Errors
- Live data failure with a saved copy: show the data and an offline notice (warning style) with Retry. Notice text includes the last updated date.
- Failure with no saved copy: unavailable notice (info style) with Retry, in place of the grid. Totals tiles are hidden.
- Period load failure: keep the previous period shown, show an inline error under the Period select with Retry.
- Never show status codes, URLs or stack text.
### Loading
- First load: a skeleton at the section's final height (reserved on all breakpoints) so there is no layout shift. After 5 s without a response the failure path applies (NFR-4).
- Retry: the button shows "Retrying…" and is disabled; the rest stays visible.
- Switching measure or filters is instant (no loading state, ADR-5). Changing the period shows a spinner beside the Period label while the grid dims to 60% opacity.
### Empty states
- No usage at all (no rows, API reachable): empty grid, summary values 0, message in microcopy section.
- Filters match nothing: grid shows all level 0, the no-match notice and Clear filters button; totals show 0.
- A day without usage in the details panel reads "No recorded activity on this day."
### Motion
Transitions of 120 to 200 ms (tokens `motion`). With `prefers-reduced-motion: reduce`, there are no transitions and no pulsing skeleton.

## 8. Accessibility rules
1. Target WCAG 2.2 AA; Lighthouse accessibility at least 90; axe has no violations in the section.
2. Landmark: the section is `<section aria-labelledby>` with an `h2`. Sub-blocks use `h3`. No skipped heading levels.
3. Contrast: text 4.5:1, large text and UI components 3:1 (see section 2). Level 0 is the only exception and it is informational.
4. Focus: always visible, 2 px #fafafa ring with 2 px offset, never clipped by `overflow` (add padding inside scroll containers). Focus is not hidden behind the sticky site header.
5. Keyboard: every control and every day is reachable. The grid uses one Tab stop plus arrow keys. The tooltip appears on keyboard focus too. Escape unpins or closes. No keyboard trap.
6. Names and values: every day has a text name; every select has a visible label; chips' remove buttons are named "Remove filter Model: X".
7. Announcements: a polite live region (`role="status"`) announces: data loaded or updated, measure switched ("Showing prompts"), filters changed with the new total ("Model filter on: 3 active days, 412 prompts"), offline notice, retry result. The pinned details panel is announced when a day is pinned. Do not announce on each arrow key; the focused cell's name is read by the grid itself.
8. Not colour alone: values are in text (tooltip, panel, table), the legend lists ranges, status notices carry icon and words, the selected toggle also gets a visible check mark.
9. Table alternative: "Show data as table" is a disclosure button with `aria-expanded` and `aria-controls`. The table has a caption, `th scope` headers and lists active days only, newest first, with columns Date, Input tokens, Output tokens, Prompts, Models, Task types, Tools.
10. Dragging is not required for anything; no gesture is the only way to act (WCAG 2.2 dragging movements). The grid also scrolls by keyboard and by focusing a day.
11. Touch: pointer target spacing at least 4 px; no hover-only content; no double-tap needed.
12. Zoom and reflow: content reflows at 320 px width and 400% zoom without two-direction scrolling, except the heatmap's own horizontal scroll container (a two-dimensional exception: the grid needs it).
13. Language: `lang="en"` set by the site. Numbers are formatted as in en-SG (thousands separator comma, short form "18.2k" only in the legend and tiles; full numbers in details and the table).
14. Reduced motion respected (section 7).
15. Consistent help: the intro text and the legend are always in the same place.

## 9. Microcopy rules
- Plain English, sentence case, no jargon. Say "AI usage", "prompts", "tokens". Avoid "tokens" without the help line "Tokens are the units of text a model reads and writes."
- Say what happened and what to do next. No blame, no exclamation marks, no emoji.
- Never show raw errors, status codes or URLs.
- Dates: "12 Mar 2024" in text; "Tue 12 Mar 2024" in names. Last-updated line: "Last updated 12 Mar 2024, 00:15 (Singapore time)". The time zone is stated once under the heading and in the last-updated line.
- Numbers: full with separators in details ("18,240"); short ("18.2k") in tiles and legend ranges only.
- Never show prompt text, file or project names. Only counts, dates, model names, task type names and tool names (BR-1).

### Proposed copy (the owner approves the wording, flows.md OQ-6)
| Where | Text |
|---|---|
| Heading (h2) | AI usage activity |
| Intro | A daily record of how much I work with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time. |
| Tokens help | Tokens are the units of text a model reads (input) and writes (output). |
| Last updated | Last updated 12 Mar 2024, 00:15 (Singapore time) |
| Summary heading (12 months) | 18,240 prompts in the last 12 months (example) |
| Summary labels | Input tokens, Output tokens, Prompts, Current streak, Longest streak, Active days |
| Streak value | 5 days / 1 day |
| Legend | Less … More |
| Pinned panel, none selected | Select a day to see its details. |
| Tooltip and panel title | Tue 12 Mar 2024 |
| Panel rows | Input tokens, Output tokens, Prompts, Models, Task types, Tools |
| No activity day | No recorded activity on this day. |
| Split headings | Models, Task types, Tools |
| Table toggle | Show data as table / Hide data table |
| Loading | Loading activity… (visually hidden; skeleton shown) |
| Offline notice | Showing the last saved data. The latest figures could not be loaded right now. Last updated 12 Mar 2024. [Retry] |
| Unavailable | Activity data is not available right now. Please try again later. [Retry] |
| No data yet | No activity recorded yet. Tracking started recently, so this graph fills in day by day. |
| No match | No activity matches these filters. [Clear filters] |
| Filters reset | Filters reset: Model not present in 2024. |
| Period error | Could not load 2024. Showing the previous period. [Retry] |
| Retry in progress | Retrying… |
| Early data note | Tracking started recently, so earlier months are empty. (shown in the intro area when the first active day is under 60 days before the as-of date) |

## 10. Change log
| Change | Reason |
|---|---|
| Initial version | Created from approved requirements and architecture, and the interview answers |
| Copied verbatim into the quiet-panda worktree 2026-11-29 | Owner directed the sprint-3 UX to follow this approved baseline; Status: approved was set by the owner in the clever-cabin worktree (branch agent/us-23-backlog-story, then untracked) |
