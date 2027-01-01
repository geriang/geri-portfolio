# sprint-8

Status: approved

## Goal
Lay the foundation of the Traverser redesign: the shell (brand, red accent, footer year, metadata) and the three-entry navigation with phone menu, plus the two small wording changes that do not depend on them (activity intro line, chat starter prompts).

## Stories
1. US-28 Site shell: brand, red accent, footer year and page metadata (frontend) — one branch, one PR; `/ux` and design gates first. Merges first.
2. US-37 Navigation and phone menu (frontend) — one branch, one PR; **merge after US-28** (both edit the shared layout and its tests).
3. US-34 Activity section intro line in third person (frontend) — one branch, one PR; independent; no design pass.
4. US-35 Reword the chat starter prompts (backend) — one branch, one PR; independent; no design pass.

## Precondition (start gates)
- **UX gate.** `/ux` produces the shell, navigation and phone menu screens (and tokens as needed) for the redesign before US-28 and US-37 are designed. The heatmap UX files do not cover them.
- **Design gate.** `/design` documents and specs for US-28 and US-37 merge before their implementation (design needed: yes). US-34 and US-35 need no design pass, only a spec.
- US-34 and US-35 may start at once; they do not wait for the UX gate.

## Exit condition
All of the following, verified by review of the merged diffs and the recorded manual checks:
- US-28 is merged with: brand "Traverser" in header and tab title, the page description, the browser-computed footer year (fake-clock tests at 31 December and 1 January, 0 hydration warnings), the red accent with contrast at least 4.5:1 on accent fills, the forbidden-literal scan green for "Tech Portfolio", "Personal All Rights Reserved" and the green accent, and the chat and scroll-to-top suites unchanged.
- US-37 is merged after US-28 with: exactly Home, About and Logs at 1280 px, a phone menu at 360 px with the current page highlighted, keyboard and state checks, no horizontal scroll at both widths, and the four old entries gone from the navigation.
- US-34 is merged with the new third-person intro text asserted and no other activity change.
- US-35 is merged with reworded starter prompts free of removed-page and person-name words, unchanged endpoint shapes and no change to scraper, database or deployment files.
- `npm test` and lint pass in `frontend/` and `backend/`; each pull request states its backend impact.
- The owner's manual check of the shell and navigation at 1280 px and 360 px against the approved screens is recorded (US-28/AC-11, US-37/AC-9).
- A review of every merged diff finds no real personal data, hostnames, account-bearing paths, secrets or real tool names outside the approved About-page content.

## Out of scope
- US-29 to US-33 and US-36 (hero, About, Logs, Latest strip, page removal, acceptance checks): planned for the following sprint. Until then, links to /about and /logs lead to the not-found page and the release is not deployed.
- Real Logs entries and a Logs sub menu; final pronunciation wording.
- Rewriting the chat's stored content (BR-14).
- US-19 and US-20 (Could, unscheduled).

## Risks
- US-28 and US-37 edit the same layout and test files; merged out of order they would collide. Mitigation: strict merge order US-28 → US-37.
- The UX files cover only the heatmap; without the UX gate the shell would be built from the wireframe alone. Mitigation: the gate above.
- The red accent reaches every page, so a missed hard-coded colour would leave green or low-contrast text. Mitigation: the forbidden-literal scan and the contrast check in US-28.
- After US-37 the navigation links to pages that do not exist yet. Mitigation: no deployment until the whole redesign set has merged.
- Sprint-7's owner host-record gates (for example the US-18 and US-16 manual records) remain owed in `docs/product/sprints/sprint-7.md`; they are not carried into this sprint.

## Carried-over stories
none. Sprint-7's stories (US-15, US-16, US-18, US-21) are all merged; their owner gate records stay in sprint-7.

## Retrospective notes
