# US-29: Home hero wording

Status: approved

## Story
As a visitor, I want the home hero to introduce "Traverser" with its pronunciation, definition and a typed "Traversing" line, so that I understand at once what the site is.

## Requirements
FR: FR-27, FR-28, FR-40. BR: BR-10, BR-11. NFR: NFR-18, NFR-19. Components: CMP-10, CMP-12.

## Acceptance criteria
- AC-1: Given `/`, when the hero renders, then it shows the name "Traverser", the line "/trəˈvəːsə/ · noun · one who travels across, over or through something", the line "Traversing" followed by a typed word, and the note "A personal outlet for thinking out loud about open-source AI." (FR-27) (Verified by: Jest + Testing Library test on the hero and the content data; updated `home.test.tsx`)
- AC-2: Given the typed words, when the animation cycles, then the words are domains, roles and environments, in that set, and the existing `Typed` component is kept. (FR-27) (Verified by: Jest test on the words array passed to `Typed`)
- AC-3: Given the hero wording, when the source is read, then the pronunciation line and the typed words live in the site content data module only, so a later wording edit touches one file. (FR-27, BR-11) (Verified by: review of the diff; test that reads the values from the data module)
- AC-4: Given the hero, when it renders, then the existing LinkedIn and GitHub links are still present and work as before. (FR-28) (Verified by: Jest test on the social links in the hero)
- AC-5: Given the hero copy, when it is read, then the sample name ("Alex Morgan") and its role line no longer appear in the hero, and no real personal name is present. (BR-10) (Verified by: Jest test asserting absence; review of the diff)
- AC-6: Given `/` at 1280 px and at 360 px, when the page loads, then there is no page-level horizontal scroll and the hero shows name, pronunciation line, typed line and note without clipping. (FR-40, NFR-19) (Verified by: Playwright `scrollWidth` check at both widths)
- AC-7: Given the change, when the home route is built before and after, then the home route's client JavaScript grows by at most 10 KB gzip in total for the redesign and no new network request is made by the hero, and the Lighthouse performance score is at most 3 points below the same build without the activity section. (NFR-18) (Verified by: build size report in the PR; Playwright request log on `/`; Lighthouse run recorded in the PR)
- AC-8: Given the change, when `npm test`, lint and `npm run build` run in `frontend/`, then all pass and the activity section suites pass unchanged. (FR-27) (Verified by: commands)
- AC-9: Manual (user): Given the dev server, when the owner opens `/` at 1280 px and 360 px, then the hero matches the approved home screen; the pronunciation line and typed words are draft copy the owner may change.

## Out of scope
- The Latest from Logs strip (US-32).
- Header, navigation, footer, accent (US-28, US-37 already merged).
- The activity section and its intro line (US-34 already merged).
- The final pronunciation and typed-word wording (draft copy by agreement).

## Dependencies
US-28 and US-37 merged (both are, as of sprint-9 planning).

## Design needed
no: it replaces wording and the hero block inside the existing home page and content data.

## Branch name
agent/us-29-home-hero-wording

## Notes
- Wireframe change 4 (`frontend/wireframes/site-wireframe.html`) gives the layout; text in square brackets there is placeholder, the rest is final except the draft pronunciation line and typed words (requirements open question).
- The wordings above come from the approved requirements FR-27 and the wireframe.
- Backend impact: none.

## Type
frontend

## UX needed
yes: the hero block changes; the approved home screen from `/ux` is the visual reference.
