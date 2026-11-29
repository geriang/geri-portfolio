# US-6: Activity section with heatmap below the hero

Status: approved

## Story
As a visitor to the portfolio, I want an activity section on the home page, below the hero, that draws the owner's AI usage of the last 12 months as a GitHub-style heatmap of daily cells shaded by activity, so that the owner's usage is visible at a glance the moment the page loads, without the browser ever touching the owner's databases.

## Requirements
FR: FR-1, FR-2, FR-3, FR-20. NFR: NFR-1, NFR-8, NFR-9. ADR: ADR-1, ADR-5.

## Acceptance criteria
- AC-1: Given the home page, when it renders, then an activity section is present below the hero containing a day grid with a reserved minimum height and width from the moment it is inserted, so that later data arrival causes no layout shift of the content below it (NFR-8). (Verified by: component/DOM test asserting section position after the hero and a reserved-height container present before data arrives; plus a Playwright check comparing the hero footer's y-position before and after the grid fills.) (FR-1, NFR-8)
- AC-2: Given the page's initial HTML and JavaScript, when the initial render completes, then the activity section's placeholder is already painted while the `/activity` fetch is still pending (test holds the mocked response open), so the fetch never blocks first paint (NFR-8). (Verified by: RTL/Playwright test with a deferred mocked fetch asserting the section shell is in the document before the response resolves.) (FR-1, NFR-8)
- AC-3: Given a mocked payload served from the generated 12-month fixture (at least 300 days including days with no rows), when the response arrives, then the grid renders exactly one cell per calendar day in the served range — including empty days rendered as unfilled cells (FR-3) — laid out in the weekly-column arrangement defined by the UX artifacts, and the day attributes match the payload's `day_local` values in order. (Verified by: RTL test counting cells against the fixture and asserting day attributes and order; FR-2, FR-3, FR-20, ADR-5.)
- AC-4: Given the same mocked payload, when cells render, then each non-empty cell's shade comes from the token-count intensity scale in `docs/ux/tokens.json` (no hardcoded colors in components), and cells whose values fall in the same intensity bucket receive the same color value. (Verified by: unit test mapping fixture buckets to token values and a lint/review check that the component reads colors only from the tokens module; FR-2, NFR-9.)
- AC-5: Given `NEXT_PUBLIC_API_URL` set to the API origin, when the section fetches, then it issues exactly one `GET {NEXT_PUBLIC_API_URL}/activity` request per page load with no client-sent `from`/`to` (the 12-month default applies, US-4/AC-6), no polling and no retry loop (NFR-1 budget and the US-5 60/min rate limit). (Verified by: fetch-mock test asserting a single request with the expected URL and no timers; plus a build-time size report showing the home page's added client JS is within +30 KB gzipped over the pre-story baseline. The 30 KB figure is a planning stand-in — the requirements file is not tracked in this repository, so the owner must confirm the NFR-1 target against its wording at the sprint exit; the confirmation, not the number, is the gate.) (FR-2, NFR-1, ADR-1)
- AC-6: Given the mocked payload contains marker strings standing in for free text in unexpected fields, when the section renders, then the rendered DOM contains none of the markers and shows only day cells and the approved static copy (heading and intro from the approved UX OQ-6 copy) — no per-day detail appears in this story (that is US-7). (Verified by: RTL marker scan of `container.innerHTML`; component review.) (FR-1, NFR-9)
- AC-7: Manual (user): Given the story branch is running with `npm run dev` inside the container and a seeded scratch `activity.db` behind the API, when the owner opens `http://localhost:3000` in a browser and takes a screenshot, then the section appears under the hero, the last 12 months are drawn with the owner's real recent usage shaded (older months empty), and the section matches the approved UX mockup. Report observations only, never values from real data. (FR-1, FR-2, FR-3, NFR-9)

## Out of scope
- Day details on hover/tap/keyboard (US-7), totals and streaks (US-8), measure switch and model/task splits (US-9), filters (US-10).
- Offline fallback, `localStorage` caching and the empty state for a failed or empty API (US-11). US-6 only needs a neutral reserved placeholder while loading.
- Full keyboard operability of every day and the table alternative (US-12); US-6 renders the grid without claiming keyboard parity.
- The legend and its no-colour-reliance treatment (US-12).
- Earlier-period picker (US-19); site-wide accent change (US-22).

## Dependencies
US-4 (merged, PR #29) and US-23 (merged) provide the data; US-5 (merged) is the hardened surface it will hit in production. Hard gate before implementation starts: `docs/ux/` artifacts exist — `tokens.json`, the heatmap mockup and the owner-approved OQ-6 copy (heading, intro, loading placeholder) — per the owner's sprint-3 planning decision. US-7 and US-8 build on this story and merge after it.

## Design needed
yes: new client component tree (section shell, grid layout, intensity mapping, fetch hook) with a new data-flow pattern (client-side fetch of the US-4 contract) and a new configuration surface (`NEXT_PUBLIC_API_URL` consumption in the frontend).

## Branch name
agent/us-6-activity-heatmap-section

## Notes
- API contract (merged in US-4, fixed by ADR-1/ADR-5): `GET {NEXT_PUBLIC_API_URL}/activity?from=&to=` returns a metadata block (`timeZone` = `Asia/Singapore`, `asOfDate`, `lastUpdated`, `taskTypes`, `models`, `tools`, applied `from`/`to`) plus `rows` grouped by `(day_local, tool, model, task_type)` with summed `input_tokens`, `output_tokens`, `prompt_count`; days with no usage are absent and the client fills them (FR-3). Days are `Asia/Singapore` calendar days (BR-4); the client treats `day_local` strings as authoritative and never re-derives days from timestamps.
- This story shades by total tokens (input + output) per day; the prompts alternative arrives with the measure switch in US-9. The intensity bucket count and scale (linear/log) follow the UX artifacts; the tech lead fixes the exact mapping in the design.
- Rate limit: `/activity` answers `429` past 60 requests/min per client IP (US-5/AC-4). One fetch per page load per period, no polling, no retry-on-failure loop — retries in this story would burn the visitor's quota. Failure handling itself is US-11.
- NFR-1 numeric target: like NFR-2 in US-4/AC-8, the requirements document is not tracked here (backlog Assumptions), so AC-5's +30 KB gzipped home-page delta is a planning stand-in. The owner confirms the real target at sprint exit; the tech lead picks the measurement method (e.g. `next build` output or a size-limit check) and records the pre-story baseline in the design.
- Colors, sizes and spacing come from `docs/ux/tokens.json` only (environment rule for frontend code); components must not hardcode hex values. The reserved height and grid geometry also come from the UX artifacts.
- Tests use the generated 12-month fixture pattern from `backend/tests/fixtures/` (or a frontend-side equivalent); no real personal data, prompts or logs in fixtures, tests or commits (repository alias note).
- Legacy frontend routes (`/portfolio`, `/resume`, `/skill`, chat overlay) must keep passing their existing tests; the section is additive to `src/app/page.tsx`'s hero flow.

## Type
frontend

## UX needed
yes: adds the entire activity section — mockup, intensity palette and `tokens.json` entries, plus the approved OQ-6 copy — must exist under `docs/ux/` before implementation starts.
