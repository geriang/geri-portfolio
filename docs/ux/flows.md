# UX flows: AI Usage Activity Heatmap

Status: approved

Inputs: docs/requirements/requirements.md (approved), docs/architecture/architecture.md (approved), ADR-5, the existing Next.js front end (`frontend/src/app/page.tsx`, `globals.css`).

## Decisions and assumptions behind these flows
| ID | Decision or assumption | Source |
|---|---|---|
| A-1 | Accessibility target is WCAG 2.2 AA (a superset of the 2.1 AA in NFR-9). | User answer |
| A-2 | Visual direction: the GitHub contribution graph (week columns, Sunday to Saturday rows, month labels, Less/More legend) restyled on the site's dark theme. | User answer |
| A-3 | The user answered "Dark and I want to update the green accent to red". Read as: dark theme only, and the accent colour becomes red. No light theme is designed. See OQ-1 and OQ-2. | User answer, interpreted |
| A-4 | Devices: phones from 360 px wide up to desktop. Browsers: latest Chrome, Safari, Firefox and Edge. Language: English, left to right. | User answer |
| A-5 | The section is one block on the home page. There is no new route and no navigation entry (requirements, out of scope). | Requirements |
| A-6 | The default measure is Tokens (input plus output). Prompts is the other choice. Splits by model, task type and tool follow the chosen measure. | Assumption (FR-4 gives no default) |
| A-7 | Filters (model, task type, tool) apply to the heatmap, day details, totals, streaks and splits, as the architecture feedback assumes. Filters combine with AND. | Architecture, requirement feedback |
| A-8 | Weeks start on Sunday, as on GitHub. Days are in `Asia/Singapore` (BR-4); the section says so. | Assumption, BR-4 |
| A-9 | Period choice (FR-21) is a single select: "Last 12 months" (default) plus calendar years that contain data. | Architecture (FR-21 in first release) |
| A-10 | The tool name (FR-22) is a third filter, a third split and a line in the day details. | Architecture (FR-22 in first release) |
| A-11 | The site owner has no screen in this feature (no admin, no login). The owner only views the public page. | Requirements, out of scope |

## Users
### Visitor: recruiter on a phone (primary)
- Opens the portfolio from a link on a phone, scrolls past the hero, spends about 30 seconds.
- Wants: a quick sense that the owner uses AI steadily; one or two taps to see what a day looked like.
- Needs: no horizontal scroll of the page, tap (not hover) for details, readable numbers, a clear "last updated" date.

### Visitor: peer or client on a desktop
- Reads the section carefully, hovers days, switches between tokens and prompts, filters by model or task type.
- Wants: which models and kinds of task dominate; whether the data is current.

### Visitor using a keyboard or screen reader
- Moves through controls with Tab, through the heatmap with arrow keys, reads values as text.
- Needs: every day and control reachable and operable by keyboard; every value available as text and as a table; no reliance on colour.

### Site owner (no screen)
- Never operates this UI. May open the public page to check the last-updated date after the daily import.

## Task flows
Flow notes: "Section" means the activity section on the home page (SCR-2). Screen IDs are in the inventory below.

### F-1 View activity on page load
```mermaid
flowchart TD
    start(["Visitor opens home page"]) --> hero["Hero renders at once"]
    hero --> reserve["Section shows loading skeleton at reserved height"]
    reserve --> fetch{"Live data loads within 5 s?"}
    fetch -->|Yes| rows{"Any usage rows?"}
    rows -->|Yes| ready["Heatmap, totals, streaks, splits and last updated shown"]
    rows -->|No| empty["Empty grid and no-data message shown"]
    fetch -->|No| fallback["Go to F-2"]
    ready --> read["Visitor scrolls the grid to the latest week and reads"]
    read --> next(["Continue with F-3, F-4, F-5 or F-6"])
```

### F-2 Live data unavailable (degraded view)
```mermaid
flowchart TD
    fail(["Request fails, times out at 5 s or returns an error"]) --> copy{"Saved copy on this device?"}
    copy -->|Yes| stale["Show saved data with last-updated date"]
    stale --> notice["Show offline notice with Retry button"]
    notice --> retry{"Visitor selects Retry"}
    retry -->|Succeeds| live["Replace with live data, remove notice"]
    retry -->|Fails| keep["Keep saved data and notice"]
    copy -->|No| none["Show unavailable message with Retry button"]
    none --> retry2{"Visitor selects Retry"}
    retry2 -->|Succeeds| live
    retry2 -->|Fails| keepnone["Keep unavailable message"]
```

### F-3 Explore a single day (hover, tap or keyboard)
```mermaid
flowchart TD
    start(["Visitor wants details for a day"]) --> how{"Input method"}
    how -->|Mouse| hover["Hover a cell: preview tooltip opens"]
    how -->|Touch| tap["Tap a cell: day is pinned"]
    how -->|Keyboard| focus["Tab to grid, arrow keys move between days"]
    focus --> enter["Press Enter or Space: day is pinned"]
    hover --> click["Click the cell: day is pinned"]
    tap --> panel["Day details panel shows full values"]
    enter --> panel
    click --> panel
    panel --> change{"Next action"}
    change -->|Another day| panel
    change -->|"Escape or select same day again"| clear["Day is unpinned, panel shows prompt to pick a day"]
```

### F-4 Switch measure and filter
```mermaid
flowchart TD
    start(["Visitor wants a different view"]) --> pick{"Which control"}
    pick -->|"Tokens or Prompts"| measure["Shading, legend ranges and splits update"]
    pick -->|"Model, Task type or Tool"| filter["Heatmap, totals, streaks, splits and pinned day update"]
    filter --> any{"Any activity left?"}
    any -->|Yes| result["Updated view shown, filter chips show active filters"]
    any -->|No| none["No-match message with Clear filters button"]
    none --> clear["Visitor selects Clear filters"]
    clear --> result
    measure --> result
    result --> announce["Change announced to assistive technology"]
```

### F-5 Choose an earlier period
```mermaid
flowchart TD
    start(["Visitor opens Period select"]) --> choose["Chooses Last 12 months or a calendar year"]
    choose --> cached{"Saved copy for that period?"}
    cached -->|"Live request succeeds"| show["Grid, totals and splits show that period"]
    cached -->|"Request fails, copy exists"| offline["Show saved copy with offline notice"]
    cached -->|"Request fails, no copy"| err["Keep previous period, show inline error with Retry"]
    show --> reset["Pinned day cleared, invalid filters reset with announcement"]
    offline --> reset
```

### F-6 Read the data as a table (text alternative)
```mermaid
flowchart TD
    start(["Visitor prefers text to the grid"]) --> toggle["Selects Show data as table"]
    toggle --> table["Table lists each active day with tokens, prompts, models, task types and tools"]
    table --> scroll["Visitor scrolls or tabs through the table"]
    scroll --> hide["Selects Hide data table"]
    hide --> back(["Focus returns to the toggle button"])
```

## Screen inventory
| ID | Screen | Purpose | Notes |
|---|---|---|---|
| SCR-1 | Home page | Existing page: hero followed by the activity section (FR-1). | No change to the hero. The section sits directly below it. |
| SCR-2 | Activity section | Heading, intro, last-updated line, controls, summary tiles, heatmap, day details, splits, table toggle. | One block with these states: loading, ready, offline (saved copy), no data, unavailable (no saved copy), no filter match. |
| SCR-3 | Day details | Preview tooltip on hover or focus, and a pinned panel on click, tap or Enter. | Part of SCR-2, not a separate page. |
| SCR-4 | Data table | Text alternative listing every active day. | Part of SCR-2, expands under the heatmap. |

### Navigation
| From | Action | To |
|---|---|---|
| SCR-1 hero | Scroll down | SCR-2 |
| SCR-2 | Hover, focus, click, tap or Enter on a day | SCR-3 |
| SCR-3 | Escape, or select the same day again | SCR-2 (day unpinned) |
| SCR-2 | Select "Show data as table" | SCR-4 |
| SCR-4 | Select "Hide data table" | SCR-2 |
| SCR-2 | Period select | SCR-2 (reloaded for the chosen period) |
No action in the section changes the URL or leaves the home page.

## Requirement to flow and screen map
| ID | Requirement (short) | Flows | Screens |
|---|---|---|---|
| FR-1 | Section on home page below hero | F-1 | SCR-1, SCR-2 |
| FR-2 | Heatmap, one cell per day, shaded | F-1, F-4 | SCR-2 |
| FR-3 | Days without usage shown as empty cells | F-1, F-3 | SCR-2, SCR-3 |
| FR-4 | Choose tokens or prompts for shading | F-4 | SCR-2 |
| FR-5 | Day details on hover or tap | F-3 | SCR-3 |
| FR-6 | Totals of input tokens, output tokens, prompts | F-1, F-4, F-5 | SCR-2 |
| FR-7 | Current and longest streak | F-1, F-4, F-5 | SCR-2 |
| FR-8 | Split by model name | F-1, F-4 | SCR-2 |
| FR-9 | Split by task type | F-1, F-4 | SCR-2 |
| FR-10 | Filter by one model | F-4 | SCR-2 |
| FR-11 | Filter by one task type | F-4 | SCR-2 |
| FR-12 | Record each usage with its fields | None (back end) | None |
| FR-13 | Fixed task type list | F-4 (list shown in filter and split) | SCR-2 |
| FR-14 | "Uncategorised" task type | F-3, F-4 (shown as a normal task type) | SCR-2, SCR-3 |
| FR-15 | Several tools in one heatmap | F-1 | SCR-2 |
| FR-16 | Daily automatic import | None (back end) | None |
| FR-17 | No double counting | None (back end) | None |
| FR-18 | Show last-updated date | F-1, F-2 | SCR-2 |
| FR-19 | Keep showing last known data | F-2 | SCR-2 |
| FR-20 | Default view: most recent 12 months | F-1 | SCR-2 |
| FR-21 | View an earlier period | F-5 | SCR-2 |
| FR-22 | See which tool each usage came from | F-3, F-4 | SCR-2, SCR-3 |
| BR-1 | No prompt text shown | All (only counts, dates, model, task and tool names appear) | All |
| BR-2 | Public, no login | F-1 | SCR-1 |
| BR-4 | One fixed time zone | F-1, F-3 (time zone stated in the section) | SCR-2 |
| NFR-4 | Graceful degradation | F-2 | SCR-2 |
| NFR-8 | Phone usability | F-1, F-3 | SCR-2, SCR-3 |
| NFR-9 | Accessibility | F-3, F-6 | SCR-2, SCR-3, SCR-4 |

## Open questions
| ID | Question | Why it matters | Suggested default |
|---|---|---|---|
| OQ-1 | "Dark and ... update the green accent to red": is it dark only (assumed), or dark and light? | A light theme needs its own values; the existing site has no light mode. | Dark only. |
| OQ-2 | The accent change from green (#18d26e) to red affects the whole site (links, active nav, focus outline), not only this section. Which story or change covers the site-wide switch? | Without it the section would be red inside a green site. I do not edit code or stories. | Treat it as a separate story owned by the product owner. |
| OQ-3 | NFR-9 asks for at least 3:1 contrast for cell colours. Empty cells (no activity) cannot meet 3:1 against a dark card without looking like activity. Is it acceptable that empty cells are a low-contrast neutral, since they carry no data and the table and labels give the same facts? | Decides whether the architecture NFR wording needs a tweak. | Accept; levels 1 to 4 do meet 3:1. |
| OQ-4 | Which periods does the Period select offer? The metadata has no "earliest day". | The select needs the first year with data. | Metadata adds an earliest-day field, or the client lists "Last 12 months" and the current year only. For the tech lead. |
| OQ-5 | Current streak in a past period has no meaning. | FR-7 and FR-21 interact. | Hide the current-streak tile for past calendar years; show longest streak for the period. |
| OQ-6 | Heading and intro wording: the owner approves the proposal in design-system.md (microcopy section). | Architecture leaves the exact text to the UX designer. | Use the proposal. |
| OQ-7 | Default measure is Tokens. Is Prompts preferred? | FR-4 states no default. | Tokens. |

## Change log
| Change | Reason |
|---|---|
| Initial version | Created from approved requirements and architecture, and the interview answers |
| Copied verbatim into the quiet-panda worktree 2026-11-29 | Owner directed the sprint-3 UX to follow this approved baseline; Status: approved was set by the owner in the clever-cabin worktree (branch agent/us-23-backlog-story, then untracked) |
