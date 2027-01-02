# US-30: About page

Status: approved

## Story
As a visitor, I want an About page that explains why Traverser exists, what it explores and how it works, with a box about who is behind it and the setup used, so that I can judge what the site offers.

## Requirements
FR: FR-31, FR-32, FR-33, FR-34, FR-40. BR: BR-10, BR-11, BR-12. NFR: NFR-19, NFR-20. Component: CMP-11.

## Acceptance criteria
- AC-1: Given `/about`, when it renders, then it shows the title "About", the intro line "Notes, experiments, findings and perspectives from running open-source AI on a personal machine." and the three section headings "Why this site exists", "What Traverser is exploring" and "How Traverser works", each with the wireframe copy exactly as written, including the sentence that the site is built and maintained through an agentic coding workflow. (FR-31, BR-12) (Verified by: Jest + Testing Library test on the page and the content data)
- AC-2: Given the "What Traverser is exploring" section, when it renders, then it lists exactly four topics: "Agentic software development", "Local open-source models", "Agentic workflows in general" and "How models differ", each with its question line as in the wireframe. (FR-31) (Verified by: Jest test)
- AC-3: Given the side column, when it renders, then it shows a "Who's behind it" box with the LinkedIn and GitHub links and a "Setup" box listing exactly four lines: Machine, Model serving, Containers, Coding, with the wireframe values, and no address, hostname, credential or other equipment line. (FR-32, BR-12) (Verified by: Jest test on the four lines and a scan for addresses in the page data; diff review)
- AC-4: Given the About copy, when it is read, then it is third person or neutral, and no real personal name appears. (BR-10) (Verified by: Jest test asserting the absence of first-person "I"/"my" copy and the sample name; review of the diff)
- AC-5: Given a 1280 px viewport, when the page scrolls, then the side column stays visible (sticky) from 1024 px up; given 360 px, then it sits below the essay in one column. (FR-34) (Verified by: Playwright at 1280 px and 360 px; class check in a Jest test)
- AC-6: Given `/about` at 1280 px and at 360 px, when the page loads, then there is no page-level horizontal scroll. (FR-40, NFR-19) (Verified by: Playwright `scrollWidth` check at both widths)
- AC-7: Given the page, when an axe check and a Lighthouse run are made on it, then axe reports no violations, Lighthouse accessibility is at least 90, and the text on accent fills keeps at least 4.5:1 contrast. (NFR-20) (Verified by: axe in Playwright; Lighthouse run recorded in the PR)
- AC-8: Could (FR-33), must not block the story: given the page, when the optional "Latest" line is built, then it shows placeholder links "[Entry title]" twice and "All logs →" linking to `/logs`, from placeholder data with no network request. If it is not built, the story is still complete. (FR-33) (Verified by: Jest test when built)
- AC-9: Given the change, when `npm test`, lint and `npm run build` run in `frontend/`, then all pass, the export contains `/about`, and no redirect or server setting is added. (FR-31) (Verified by: commands; review of the diff)
- AC-10: Manual (user): Given the dev server, when the owner opens `/about` at 1280 px and 360 px, then it matches the approved About screen.

## Out of scope
- Real Logs entries, Logs sub menu (later; ADR-8).
- Header, navigation, footer (US-28, US-37 already merged).
- Removing old pages (US-33) and the cross-page acceptance checks (US-36).

## Dependencies
US-28 and US-37 merged (both are, as of sprint-9 planning).

## Design needed
yes: it adds a new page component with a two-column layout, sticky side column and new content data.

## Branch name
agent/us-30-about-page

## Notes
- Copy source: wireframe sections 3 and 4 (`frontend/wireframes/site-wireframe.html`); bracketed text is placeholder, all other text is final and used as written.
- The Setup box publishes the owner's equipment on purpose (BR-12, owner waiver); keep it to the four listed lines.
- Content belongs in the site content data module (CMP-12).
- Backend impact: none.

## Type
frontend

## UX needed
yes: a new page; the approved About screen from `/ux` is the visual reference.
