# US-11: Offline fallback and empty states

Status: approved

## Story
As a visitor to the portfolio, I want the activity section to keep showing the last known activity when the owner's backend cannot be reached, and to show a friendly empty state when there is no data at all, so that the home page always renders a complete, honest section instead of a blank hole or an error.

## Requirements
FR: FR-18, FR-19. BR: BR-1. NFR: NFR-4, NFR-5. ADR: ADR-5.

## Acceptance criteria
- AC-1: Given a successful `GET /activity` response, when the payload renders, then the exact payload JSON is written to `localStorage` under the documented activity key, and the "last updated" line shows the payload's last-updated metadata in both the live and later cached renders. (Verified by: RTL test asserting the stored JSON equals the fetched payload and the last-updated line matches its metadata; FR-18, ADR-5.)
- AC-2: Given a previously cached payload, when the API is unreachable, times out (5 s), returns 5xx or 429, then the section renders the cached heatmap, totals and splits with their original last-updated date plus the approved offline notice within 6 s of the failed attempt; every other home-page section renders; the console has no uncaught errors. (Verified by: Playwright with the API route aborted, delayed past 5 s, and stubbed to 500/429, with a pre-seeded cache; FR-19, NFR-4, ADR-5. Closes the interim "reserved placeholder with no message" state recorded in the sprint-3 Risks.)
- AC-3: Given no cached payload and a failed API attempt, when the section settles, then it shows the approved first-visit empty state inside its reserved blocks — other sections unaffected, no layout shift, no uncaught console errors — and never renders `NaN`, blank tiles or a spinner that outlives the 6 s bound. (Verified by: Playwright with storage cleared and the route aborted; FR-19, NFR-4.)
- AC-4: Given a valid response with `rows: []` (tracked but no usage), when the section settles, then the zero-data state is visibly the approved empty-state variant distinct from the offline notice, with the payload's last-updated date still shown. (Verified by: RTL test over an empty-rows payload asserting the distinct state and the last-updated line; FR-18, FR-19.)
- AC-5: Given `localStorage` is unavailable or its write throws (quota exceeded, disabled storage), when a fetch succeeds, then the section still renders live data, the failure is swallowed without an uncaught error, and no prompt- or response-like content ever appears in what is cached — a marker-text payload fails the cache-content assertion. (Verified by: RTL tests stubbing `Storage.prototype.setItem` to throw, plus a cached-value marker scan; NFR-4, NFR-5, BR-1.)
- AC-6: Given a cached payload from a previous day, when the owner reloads with the API blocked, then the offline notice states the cache's own last-updated date, not today's date, and a subsequent successful fetch replaces the cache and clears the notice. (Verified by: RTL test with a stale seeded cache, blocked then unblocked route; FR-18, FR-19.)
- AC-7: Given the offline notice (cached render) or the first-visit unavailable message, when the visitor activates its Retry control, then exactly one new `GET /activity` request is issued (no automatic or background retry exists), a success replaces the notice with live data and updates the cache (AC-1 behaviour), and a further failure returns to the same notice state within the 6 s bound with no uncaught errors. (Verified by: RTL test with a fetch spy counting one request per activation and stubbed success/failure outcomes; FR-19, NFR-4, ADR-5; the control follows the Retry affordance in UX flows F-2, its final form settled at the sprint start gate.)
- AC-8: Manual (user): Given the merged branch and the dev server at `http://localhost:3000`, when the owner (a) loads once with the API up, then blocks the API port in DevTools and reloads, and (b) clears site storage, blocks the API and reloads, then observation (a) shows cached data with the offline notice (and working Retry) and (b) shows the empty state, both matching the approved wireframes; the owner reports agreement only, never values. (FR-19, NFR-4.)

## Out of scope
- Any change to what the API serves or when imports run (US-4, US-14); this story is client-side only.
- Per-period cache keys for the earlier-period picker (US-19) — but the cache key scheme here must include the served `from`/`to` so US-19 can extend it without a breaking migration.
- Full keyboard grid navigation and the table alternative (US-12); measure switch and splits (US-9) — merge after US-9 so its blocks reuse this story's notice/empty components.
- Automatic retry loops or background refresh (NFR-3 freshness is the importer's concern); the only retry is the visitor-activated Retry control in AC-7.

## Dependencies
US-6, US-7, US-8 merged (the section whose states this story completes); US-9 merged first among sprint-4 stories (the notice and empty-state components wrap the switch and split blocks too). `docs/ux/` offline-notice and empty-state copy approved before implementation starts (sprint start gate); the approved OQ-6 microcopy in `docs/ux/design-system.md` is the style anchor.

## Design needed
yes: introduces the browser-cache read/write module, failure classification (unreachable vs timeout vs HTTP error) and the notice/empty-state component pattern the later period picker will reuse.

## Branch name
agent/us-11-offline-fallback-empty-states

## Notes
Cache per ADR-5: `localStorage` holds the last successful payload under a key derived from the requested range (e.g. including `from`/`to`) so future periods cache separately (US-19). The 5 s fetch timeout and 6 s settle bound are NFR-4 numbers; implement them as named constants. A 429 response must not trigger any retry — one request per page load stays the rule (US-5 rate limit). Only allow-listed payload JSON is cached (NFR-5): the cache write stores exactly the response body, whose shape the backend already restricts. The 12-month payload observed at sprint-3 closeout was ~12 KB gzip, well inside the localStorage budget.

## Type
frontend

## UX needed
yes: adds the offline notice and empty/zero-data states; their copy and layout must exist in `docs/ux/` before implementation starts.
