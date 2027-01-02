# US-31: Logs placeholder page

Status: approved

## Story
As a visitor, I want a Logs page with a title, intro and a clear note that entries are coming, so that the Logs link in the navigation leads somewhere sensible.

## Requirements
FR: FR-35, FR-40. BR: BR-10, BR-11. NFR: NFR-19, NFR-20. ADR: ADR-8. Component: CMP-13.

## Acceptance criteria
- AC-1: Given `/logs`, when it renders, then it shows the title "Logs", the intro line "Notes, experiments, findings and perspectives from running open-source AI on a personal machine.", a breadcrumb "Home / Logs" with "Home" linking to `/`, and the placeholder text "Log entries to come". (FR-35) (Verified by: Jest + Testing Library test)
- AC-2: Given the page, when it loads, then it makes no network request and reads no backend data; content is static. (FR-35, ADR-8) (Verified by: Playwright request log on `/logs`; review of the diff)
- AC-3: Given the page, when it renders, then the shared header, footer, chat button and scroll-to-top appear as on other pages and the Logs entry is highlighted as current in the navigation. (FR-35) (Verified by: Jest test; Playwright)
- AC-4: Given `/logs` at 1280 px and at 360 px, when the page loads, then there is no page-level horizontal scroll. (FR-40, NFR-19) (Verified by: Playwright `scrollWidth` check at both widths)
- AC-5: Given the page, when an axe check and a Lighthouse run are made, then axe reports no violations, including the breadcrumb, and Lighthouse accessibility is at least 90. (NFR-20) (Verified by: axe in Playwright; Lighthouse run recorded in the PR)
- AC-6: Given the change, when `npm test`, lint and `npm run build` run in `frontend/`, then all pass, the export contains `/logs`, and no redirect or server setting is added. (FR-35) (Verified by: commands; review of the diff)
- AC-7: Manual (user): Given the dev server, when the owner opens `/logs` at 1280 px and 360 px, then it matches the approved Logs screen.

## Out of scope
- Real entries, the build-time Markdown reader and a Logs sub menu (ADR-8, later story).
- The Latest from Logs strip on Home (US-32).
- The branded 404 page (US-33).

## Dependencies
US-28 and US-37 merged (both are, as of sprint-9 planning).

## Design needed
no: a static page using the existing layout and a page-title pattern, with no new data model or interface.

## Branch name
agent/us-31-logs-placeholder-page

## Notes
- Wireframe change 7 and section 5 give the layout; "Log entries to come" is the required placeholder text.
- Backend impact: none.

## Type
frontend

## UX needed
yes: a new page; the approved Logs screen from `/ux` is the visual reference.
