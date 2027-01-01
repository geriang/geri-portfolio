# US-28: Site shell: brand, red accent, footer year and page metadata

Status: approved

## Story
As a visitor, I want every page to show the Traverser brand, a red accent, a current-year footer and matching tab title and description, so that the whole site presents one consistent identity.

## Requirements
FR: FR-23, FR-24, FR-25, FR-28, FR-39, FR-43. BR: BR-9, BR-13. NFR: NFR-20, NFR-22, NFR-23. Components: CMP-9, CMP-12.

## Acceptance criteria
- AC-1: Given any page, when it renders, then the header brand reads "Traverser" and the browser tab title is "Traverser". (FR-23, FR-43) (Verified by: Jest + Testing Library test on the layout and the page metadata export; the updated `Layout.test.tsx`)
- AC-2: Given any page, when its metadata is read, then the description is "A personal outlet for thinking out loud about open-source AI." (FR-43) (Verified by: Jest test on the metadata export)
- AC-3: Given any page, when it renders, then the footer reads "Copyright <year> Traverser", where <year> is the current calendar year, and the text "Personal All Rights Reserved" is absent. (FR-24) (Verified by: Jest test)
- AC-4: Given a faked clock at 31 December 23:59 and then 1 January 00:00, when the footer renders after load, then it shows the year that matches the date, and the test records 0 hydration or console warnings. (FR-24, NFR-22) (Verified by: Jest with fake timers; Playwright with a fixed clock)
- AC-5: Given the front-end source, when the accent is read, then the site accent is `#ff5c5c`, text on accent-filled elements is `#0a0a0a`, any hard-coded dark text on accent fills in the layout and social links uses the on-accent value, and the old green `#18d26e` no longer appears in the front-end source (status colours excluded). (FR-25, NFR-23) (Verified by: forbidden-literal scan added to `npm test`; review of the changed stylesheet)
- AC-6: Given the scan, when it runs over the front-end source, then "Tech Portfolio" and "Personal All Rights Reserved" do not appear outside tests that assert their absence. (BR-9, NFR-23) (Verified by: the same forbidden-literal scan)
- AC-7: Given the red accent, when contrast is computed, then `#0a0a0a` on `#ff5c5c` is at least 4.5:1 and accent text or the active-nav underline against the page background is at least 3:1; the figures are recorded in the story's PR. (NFR-20) (Verified by: contrast calculation script or test)
- AC-8: Given the hero and the footer, when they render, then the existing LinkedIn and GitHub links are still present in the existing hero and the footer and work as before. (FR-28) (Verified by: Jest test on the social links)
- AC-9: Given any page, when it renders, then the chat button and the scroll-to-top control are still present and behave as before, and the chat overlay suite passes unchanged. (FR-39) (Verified by: existing `ChatButton`, `ChatOverlay` and all-pages tests pass)
- AC-10: Given the change, when `npm run build` runs in `frontend/`, then the static export succeeds and no redirect or rewrite rule or server setting is added. (BR-13) (Verified by: build command; review of the diff)
- AC-11: Manual (user): Given the dev server, when the owner opens the home page at 1280 px and 360 px, then the red accent, brand and footer look as in the approved shell screen, and the heatmap still looks as before.

## Out of scope
- The navigation entries and the phone menu (US-37). The nav keeps its present entries in this story.
- The scan of the production export (US-36); this story scans the front-end source only.
- The hero wording and the sample name in the hero (US-29); the sample name is therefore not scanned here (US-36).
- The About, Logs and 404 pages, and removal of the old pages (US-30, US-31, US-33).
- The activity section's colours (they already follow the red design tokens) and its intro line (US-34).

## Dependencies
none. The `/ux` screens for the shell are approved before design starts (sprint start gate).

## Design needed
yes: it settles how the accent setting, the footer year (browser-computed) and the metadata are shared through CMP-9 and CMP-12 without a new component or dependency.

## Branch name
agent/us-28-site-shell-brand-accent-footer

## Notes
- Brand source is `SITE.title` in the site content data; the page title comes from `src/app/layout.tsx`.
- The footer year is computed in the browser after load (owner's answer), so render it after hydration to avoid a mismatch warning.
- The accent is `--color-accent` in the global stylesheet; the heatmap takes its colours from the UX tokens and must not change.
- ADR: none new. The build must stay a static export (BR-13).

## Type
frontend

## UX needed
yes: the shell (header, footer, accent) changes on every page.
