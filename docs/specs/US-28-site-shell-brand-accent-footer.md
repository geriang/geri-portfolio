# Spec: US-28 Site shell: brand, red accent, footer year and page metadata

Status: draft

## Goal
US-28: every page shows the Traverser brand, a red accent, a current-year footer and matching tab title and description (FR-23, FR-24, FR-25, FR-28, FR-39, FR-43; CMP-9, CMP-12).

## Design
`docs/design/US-28-site-shell-brand-accent-footer.md`

## Scope
- Brand `SITE.title` = "Traverser"; metadata title and description in `src/app/layout.tsx`.
- Accent `#ff5c5c`, on-accent `#0a0a0a`, footer hover `#ff7a7a` as theme variables; replace `text-black` on accent fills in `Layout.tsx` and `SocialLinks.tsx`.
- New `FooterYear` client component: year set after mount, width reserved, fallback "Copyright Traverser".
- Footer text "Copyright <year> Traverser"; remove "Personal All Rights Reserved".
- Focus ring: white 2 px ring with 2 px offset replaces the accent outline (UX OQ-1). Scope note for the owner: no story acceptance criterion covers this; the product owner can add one to the story. It is included here as its own task and test.
- Forbidden-literal scan, contrast test, updated `Layout.test.tsx`.
- Nav entries unchanged (US-37 edits them later).

## Out of scope
- Nav entries and phone menu (US-37); production export scan (US-36); hero wording and sample name (US-29); About, Logs, 404 and old pages (US-30, US-31, US-33); activity section colours and intro (US-34); white or black text on accent fills in page files other than the layout and social links.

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

## UI criteria
- UI-1 (AC-1, FR-23): Given any page, when it renders, then the header brand text is "Traverser", it links to `/`, and the document title is "Traverser". Test: Testing Library on Layout; metadata export.
- UI-2 (AC-2, FR-43): Given any page, when metadata is read, then the description equals "A personal outlet for thinking out loud about open-source AI." Test: Jest on metadata.
- UI-3 (AC-3, FR-24): Given any page, when the footer renders after load, then its text content is "Copyright {current year} Traverser" and "Personal All Rights Reserved" is absent. Test: Jest.
- UI-4 (AC-4, FR-24, NFR-22): Given a clock fixed at 31 December 23:59 and another at 1 January 00:00, when the footer renders after load, then the year matches each date and there are no hydration or console warnings. Test: Jest fake timers; Playwright fixed clock.
- UI-5 (AC-5, FR-25): Given the front-end source, when scanned, then the accent is `#ff5c5c`, the layout and social-link fills use `#0a0a0a` glyph or text, and `#18d26e` and `text-black` on accent fills do not appear. Test: forbidden-literal scan; stylesheet review.
- UI-6 (AC-7, NFR-20): Given the accent colours, when contrast is computed, then `#0a0a0a` on `#ff5c5c` is at least 4.5:1 and `#ff5c5c` on `#000000` is at least 3:1. Test: calculation script.
- UI-7 (AC-8, FR-28): Given the hero and the footer, when they render, then LinkedIn and GitHub links exist in both with their accessible names. Test: Testing Library.
- UI-8 (AC-9, FR-39): Given any page, when it renders, then the chat button and the scroll-to-top control are present, the latter hidden until 100 px of scrolling. Test: existing suites.
- UI-9 (AC-11): Manual (user): Given the dev server, when the owner opens the home page at 1280 px and 360 px, then the brand, red accent and footer look as in `docs/ux/wireframes/US-28-site-shell-brand-accent-footer.html`, and the heatmap is unchanged.

## Files likely touched
- `frontend/src/app/globals.css`, `frontend/src/app/layout.tsx`, `frontend/src/data/content.ts`
- `frontend/src/components/Layout.tsx`, `frontend/src/components/SocialLinks.tsx`, new `frontend/src/components/FooterYear.tsx`
- Tests: `frontend/src/components/__tests__/Layout.test.tsx` (update), new `FooterYear.test.tsx`, `SocialLinks.test.tsx`, `frontend/src/app/__tests__/metadata.test.ts`, `frontend/src/app/__tests__/siteShellScan.test.ts`, `frontend/src/app/__tests__/contrast.test.ts`; optional `frontend/tests/e2e/site-shell.spec.ts`

## Tasks
- [x] 1. In `globals.css` set `--color-accent: #ff5c5c` and add `--color-accent-hover: #ff7a7a`, `--color-on-accent: #0a0a0a`, `--color-focus: #fafafa`. Verify: stylesheet review; `npm run build` compiles. (AC-5, AC-10)
- [x] 2. In `globals.css` change the focus rule to `outline: 2px solid var(--color-focus); outline-offset: 2px`, and add `html { scroll-padding-top: 80px }`. Add a Jest test that reads the file and asserts the focus rule uses `--color-focus` and not `--color-accent`. Verify: the test passes and fails if reverted. (UI scope note: owner decision OQ-1; no AC; supports UI-5)
- [x] 3. Set `SITE.title` to `'Traverser'`; set metadata title "Traverser" and the AC-2 description in `layout.tsx`. Add `metadata.test.ts` asserting both. Verify: test passes. (AC-1, AC-2)
- [x] 4. Create `FooterYear.tsx` with exported `getCurrentYear()` and the post-mount year slot with reserved width; fallback shows no year. Add `FooterYear.test.tsx`: fake timers at 31 Dec 23:59 and 1 Jan 00:00, server markup from `renderToString` hydrated with `hydrateRoot`, `console.error` and `console.warn` spies with 0 calls; fallback case when `getCurrentYear` returns null. Verify: tests pass. (AC-3, AC-4)
- [x] 5. In `Layout.tsx` replace the footer copy with "Copyright <FooterYear /> <strong>{SITE.title}</strong>", remove "Personal All Rights Reserved", and replace `text-black` with `text-on-accent` on the scroll-to-top. Leave `NAV` and nav markup untouched. Verify: diff shows nav region unchanged. (AC-3, AC-5)
- [x] 6. In `SocialLinks.tsx` use `bg-accent text-on-accent hover:bg-accent-hover` (footer) and `hover:bg-accent hover:text-on-accent` (hero). Add `SocialLinks.test.tsx`: LinkedIn and GitHub links with accessible names and hrefs in both variants. Verify: tests pass. (AC-5, AC-8)
- [x] 7. Update `Layout.test.tsx`: brand link named "Traverser" with href `/`, Resume link still present, footer text matches "Copyright <current year> Traverser" after load, "Personal All Rights Reserved" absent, scroll-to-top and chat button present. Verify: suite passes. (AC-1, AC-3, AC-8, AC-9)
- [x] 8. Add `siteShellScan.test.ts` walking `src` (excluding `__tests__`): no `#18d26e`, no "Tech Portfolio", no "Personal All Rights Reserved"; no `text-black` in `Layout.tsx` and `SocialLinks.tsx`; `globals.css` has the accent `#ff5c5c` and on-accent `#0a0a0a`. Verify: passes, and fails when a literal is temporarily restored. (AC-5, AC-6)
- [x] 9. Add `contrast.test.ts` using the WCAG formula: `#0a0a0a` on `#ff5c5c` at least 4.5, `#ff5c5c` on `#000000` at least 3; log the ratios. Record the figures in the PR. Verify: passes. (AC-7)
- [x] 10. Optional Playwright `site-shell.spec.ts` with `page.clock` fixed at 31 Dec 23:59 and 1 Jan: footer shows the matching year and no console errors. Verify: `npm run test:e2e` for this spec. (AC-4)
- [x] 11. Run `npm test`, `npm run lint`, `npm run build` in `frontend/`; confirm `ChatButton`, `ChatOverlay` and all-pages suites are unchanged and pass; review that the diff adds no redirect, rewrite or server setting, and that `git diff` shows only the files listed. Verify: all green. (AC-9, AC-10)
- [ ] 12. Manual (user): start the dev server, open the home page at 1280 px and 360 px and compare with the wireframe; confirm the heatmap is unchanged. Verify: owner confirms. (AC-11)

## Test plan
Jest and Testing Library for components, metadata and scans; fake timers plus hydration with console spies for the year; a calculation test for contrast; existing suites for the chat controls; build for the static export; Playwright with a fixed clock (optional); manual visual check by the owner. Mocked: system clock only.

## Assumptions
- The footer year is set in a `useEffect`; with JavaScript off the footer reads "Copyright Traverser".
- Footer social links show on all widths (UX OQ-2).
- Only `Layout.tsx` and `SocialLinks.tsx` must drop `text-black`; other pages are later stories.
- `portfolio` page white text on the accent fill is left for its story (design OQ-B).
- The existing two ChatOverlay failures noted at base in other specs, if they still occur, are unrelated.

## Risks
- US-37 edits `Layout.tsx`; the nav block is left untouched to limit conflicts.
- Hydration mismatch if the year slot differs between server and first client render; covered by the hydration test.
- White on red contrast on pages outside this story.

## Branch name
agent/us-28-site-shell-brand-accent-footer

## Progress log
- Task 1: done; accent, hover, on-accent, focus variables set; build compiles.
- Task 2: done; focusRing.test.ts passes; scroll padding added.
- Task 3: done; metadata.test.ts passes.
- Task 4: done; FooterYear.test.tsx (fake timers, hydrateRoot, console spies) passes.
- Task 5: done; Layout footer and scroll-to-top updated; nav region unchanged in the diff.
- Task 6: done; SocialLinks.test.tsx passes.
- Task 7: done; Layout.test.tsx passes.
- Task 8: done; siteShellScan.test.ts passes and fails when the old accent literal is restored.
- Task 9: done; contrast.test.ts passes: #0a0a0a on #ff5c5c = 6.54:1; #ff5c5c on #000000 = 6.94:1.
- Task 10: spec written and listed by Playwright; Not run: browser binaries are not installed in this container.
- Task 11: lint clean, build succeeds; npm test 579 passed, 2 failed (ChatOverlay snapshot and ProjectCard, which also fail on the clean base before any change).
- Task 12: Manual (user), pending.

### Acceptance criteria evidence
| Criterion | Status | Evidence |
|---|---|---|
| AC-1 | Met | Layout.test.tsx, metadata.test.ts pass |
| AC-2 | Met | metadata.test.ts passes |
| AC-3 | Met | Layout.test.tsx and FooterYear.test.tsx pass |
| AC-4 | Met (Jest); Not tested (Playwright) | FooterYear.test.tsx with fake timers and hydrateRoot, 0 console calls; e2e spec cannot run here (no browser) |
| AC-5 | Met | siteShellScan.test.ts passes; globals.css reviewed |
| AC-6 | Met | siteShellScan.test.ts passes |
| AC-7 | Met | contrast.test.ts: 6.54:1 and 6.94:1 |
| AC-8 | Met | SocialLinks.test.tsx, Layout.test.tsx |
| AC-9 | Not met in part | Chat button and scroll-to-top tests pass; ChatOverlay suite has 2 failures that also fail on clean base (snapshot, ProjectCard) |
| AC-10 | Met | `npm run build` succeeds; no redirect, rewrite or server setting added |
| AC-11 | Manual (user) | Open / at 1280 px and 360 px |
