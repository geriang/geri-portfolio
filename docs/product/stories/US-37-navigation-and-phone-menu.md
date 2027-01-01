# US-37: Navigation and phone menu

Status: approved

## Story
As a visitor, I want a header with exactly Home, About and Logs, and a phone menu that shows the same three with the current page highlighted, so that I can find the pages on any device.

## Requirements
FR: FR-26, FR-41. BR: BR-13. NFR: NFR-19, NFR-20. Components: CMP-9, CMP-12.

## Acceptance criteria
- AC-1: Given any page at 1280 px, when the header renders, then it shows exactly three navigation entries, Home, About and Logs, linking to `/`, `/about` and `/logs`. (FR-26) (Verified by: Jest test on the navigation data and header; Playwright at 1280 px)
- AC-2: Given a 360 px viewport, when the page loads, then the entries are hidden behind a menu button; when the button is activated, then a list of exactly Home, About and Logs opens and activating the button again closes it. (FR-41) (Verified by: Testing Library test; Playwright at 360 px)
- AC-3: Given the open phone menu on `/`, `/about` or `/logs`, when it renders, then the entry for the current page is highlighted and exposed as the current page, and only that one. (FR-41) (Verified by: Testing Library test per path)
- AC-4: Given the phone menu, when a visitor uses the keyboard, then the button and each entry are reachable and operable, the button exposes its open or closed state, and Escape closes the menu. (NFR-20) (Verified by: Testing Library keyboard test; axe check in Playwright reports no violations in the header)
- AC-5: Given `/` at 1280 px and at 360 px, when the page loads, then there is no page-level horizontal scroll. (NFR-19) (Verified by: Playwright `scrollWidth` check at both widths)
- AC-6: Given the navigation data, when it is read, then each entry may optionally carry `children`, no sub menu is rendered, and the type is checked by the compiler. (FR-26) (Verified by: `tsc` build and a Jest test on the data shape)
- AC-7: Given the navigation data, when it is read, then the entries for Technical Skill, Framework, Resume and Portfolio no longer appear in the header or in the menu. (FR-26) (Verified by: Jest test; `Layout.test.tsx` updated)
- AC-8: Given the change, when `npm run build` runs in `frontend/`, then the static export succeeds and no redirect, rewrite or server setting is added. (BR-13) (Verified by: build command; review of the diff)
- AC-9: Manual (user): Given the dev server, when the owner opens the header at 1280 px and the menu at 360 px, then they match the approved navigation and phone menu screens.

## Out of scope
- The About and Logs pages themselves (US-30, US-31): until they merge the two links lead to the not-found page; the release is planned as one set, so nothing ships before all are merged.
- The no-horizontal-scroll check on `/about` and `/logs`: those pages do not exist yet, so US-36 covers them.
- A Logs sub menu (later; the data shape only allows it).
- Deleting the four old pages (US-33); they become unlinked here.
- Brand, accent and footer (US-28).

## Dependencies
US-28 merged first (both edit the shared layout and its tests).

## Design needed
yes: it reshapes the navigation data and the header and menu behaviour inside CMP-9, including the optional `children` field.

## Branch name
agent/us-37-navigation-and-phone-menu

## Notes
- Navigation data is `NAV` in the site content data; the header is in the shared layout component, which already has a menu button below the wide breakpoint; the design decides what to keep.
- The breakpoint for the menu button is the existing one unless the UX screens say otherwise.

## Type
frontend

## UX needed
yes: the header navigation and the phone menu change.
