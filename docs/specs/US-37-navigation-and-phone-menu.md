# Spec: US-37 Navigation and phone menu

Status: draft

## Goal
US-37: the header shows exactly Home, About and Logs and the phone menu shows the same three with the current page highlighted (FR-26, FR-41; CMP-9, CMP-12).

## Design
`docs/design/US-37-navigation-and-phone-menu.md`

## Scope
- `NAV` becomes Home `/`, About `/about`, Logs `/logs`, typed as `NavItem[]` with optional `children` that renders nothing.
- Menu button: fixed accessible name "Menu", `aria-expanded`, `aria-controls`; icon swaps bars and x.
- Escape closes the panel and returns focus to the button; panel closes on route change and when the viewport grows to 1280 px (`xl`); no click-outside close.
- Current entry on phone: accent text, 3 px left bar, `aria-current="page"`; wide keeps the underline.
- Update `Layout.test.tsx`; add Jest and Playwright tests.
- Minimal edits in `Layout.tsx`: nav region only.

## Out of scope
- About and Logs pages (US-30, US-31); no-horizontal-scroll on `/about` and `/logs` (US-36); Logs sub menu; deleting the four old pages (US-33); brand, accent, footer (US-28); changing the 1280 px breakpoint.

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

## UI criteria
- UI-1 (AC-1, FR-26): Given any page at 1280 px, when the header renders, then it shows exactly three links, Home, About and Logs, with hrefs `/`, `/about` and `/logs` in that order, and no menu button is visible. Test: Testing Library on the navigation data and header; Playwright at 1280 px.
- UI-2 (AC-2, FR-41): Given a 360 px viewport, when the page loads, then the three entries are not visible or focusable and a menu button is shown; when the button is activated, then a list of exactly Home, About and Logs opens; when it is activated again, then the list closes. Test: Testing Library; Playwright at 360 px.
- UI-3 (AC-3, FR-41): Given the open menu on `/`, `/about` or `/logs`, when it renders, then exactly one entry has `aria-current="page"` and it is the one for that path, and it shows the primary colour and the left bar. Test: Testing Library per path.
- UI-4 (AC-4, NFR-20): Given the menu, when a visitor uses the keyboard, then the button and each entry are reachable with Tab and operable with Enter or Space, the button's `aria-expanded` is "false" when closed and "true" when open, and Escape closes the menu and returns focus to the button. Test: Testing Library keyboard test; axe in Playwright reports no violations in the header.
- UI-5 (AC-5, NFR-19): Given `/` at 1280 px and at 360 px, when the page loads, then the page's scroll width equals its client width. Test: Playwright.
- UI-6 (AC-6, FR-26): Given the navigation data, when it is read, then an entry may carry optional `children`, and nothing is rendered for them. Test: Jest on the data shape; build type check.
- UI-7 (AC-7, FR-26): Given the header and the open menu, when they render, then the text "Technical Skill", "Framework", "Resume" and "Portfolio" is absent. Test: Jest; `Layout.test.tsx` updated.
- UI-8 (AC-4, NFR-20): Given keyboard focus on the button or an entry, when it is focused, then a visible 2 px `#fafafa` ring shows. Test: Manual (user), or a style check of the focus rule.
- UI-9 (AC-9): Manual (user): Given the dev server, when the owner opens the header at 1280 px and the menu at 360 px, then they match `docs/ux/wireframes/US-37-navigation-and-phone-menu.html`.

## Files likely touched
- `frontend/src/data/content.ts`, `frontend/src/components/Layout.tsx`, new `frontend/src/components/navCurrent.ts`
- Tests: `frontend/src/components/__tests__/Layout.test.tsx` (update), new `frontend/src/data/__tests__/nav.test.ts`, `frontend/src/components/__tests__/navCurrent.test.ts`, `frontend/src/components/__tests__/LayoutNav.test.tsx`, new `frontend/tests/e2e/navigation.spec.ts`

## Tasks
- [x] 1. In `content.ts` add `export interface NavItem { href: string; label: string; children?: NavItem[] }` and set `NAV: NavItem[]` to Home, About, Logs. Add `nav.test.ts`: labels and hrefs in order, none of Technical Skill, Framework, Resume, Portfolio, and a sample item with `children` compiles. Verify: `npx jest nav` and `npx tsc --noEmit` pass. (AC-1, AC-6, AC-7, UI-1, UI-6, UI-7)
- [x] 2. Create `navCurrent.ts` with `isCurrent(pathname: string | null, href: string): boolean` (`/` exact; others exact or followed by `/`; null gives false) and `navCurrent.test.ts` (`/about` not current on `/about-x`; Logs current on `/logs/x`). Verify: the test passes. (AC-3, UI-3)
- [x] 3. In `Layout.tsx` nav region only: use `isCurrent`; set button `aria-label="Menu"`, `aria-controls="site-menu"`, `ref`; `id="site-menu"` on the list; Escape handler also focuses the button; close on pathname change; close on `matchMedia('(min-width: 1280px)')` change (guard for missing `matchMedia`); add the 3 px left bar on the phone current entry (hidden at `xl`); panel `max-w-[calc(100vw-2rem)]`; 44 px button target; `motion-reduce:transition-none`. Do not render `children`. Verify: `git diff` shows changes only in the nav region; `npm run build` compiles. (AC-2, AC-3, AC-4, AC-6, UI-2, UI-3, UI-4, UI-8)
- [x] 4. Update `Layout.test.tsx`: remove the "Resume" assertion, assert Home, About, Logs links and that the four old names are absent; mock `next/navigation` if needed. Verify: the suite passes. (AC-1, AC-7, UI-1, UI-7)
- [x] 5. Add `LayoutNav.test.tsx` (mock `usePathname`): button named "Menu" with `aria-expanded` false then true then false on clicks; list toggles; per path `/`, `/about`, `/logs` exactly one `aria-current="page"` on the right link; keyboard: Tab reaches button, Enter and Space toggle, Tab reaches each entry, Escape closes and focus is on the button; `aria-controls` equals list id; old four names absent in both states; jest-axe on the header in both states. Verify: the suite passes. (AC-2, AC-3, AC-4, AC-7, UI-2, UI-3, UI-4, UI-7)
- [x] 6. Search the repo for "Open menu" and "Close menu" (`src`, `tests`) and update any hit to the name "Menu". Verify: grep returns nothing. (AC-4)
- [x] 7. Write `tests/e2e/navigation.spec.ts`: at 1280 px three visible links with the hrefs and no visible menu button; at 360 px the links are hidden, the button opens and closes the list; `document.documentElement.scrollWidth <= clientWidth` on `/` at both widths; axe (vendored `axe-core` via `addScriptTag`) on `header` reports no violations closed and open. Verify: `npx playwright test tests/e2e/navigation.spec.ts` if a browser is available, otherwise `npx tsc --noEmit` on the file and record "not run". (AC-1, AC-2, AC-4, AC-5, UI-1, UI-2, UI-4, UI-5)
- [x] 8. Run `npm test`, `npm run lint`, `npm run build` in `frontend/`; confirm the build has no redirect, rewrite or server setting and the diff lists only the files above. Verify: all green. (AC-8)
- [ ] 9. Manual (user): with the dev server, open the header at 1280 px and the menu at 360 px and compare with `docs/ux/wireframes/US-37-navigation-and-phone-menu.html`; check the white focus ring on the button and entries with Tab. Verify: owner confirms. (AC-9, UI-8, UI-9)

## Test plan
Jest for data and helper; Testing Library for header, menu, keyboard, per-path current entry, with `usePathname` mocked; jest-axe on the header; Playwright for widths, scrollWidth and axe (written, may not run in every environment); build for the static export; manual visual check.

## Assumptions
- Menu breakpoint stays 1280 px (`xl`); no `md` change.
- Button name is fixed "Menu"; earlier tests using "Open menu" or "Close menu" are updated.
- No click-outside close; Escape returns focus to the button; no focus trap.
- Panel resets on route change and when the viewport reaches 1280 px.
- The four old pages remain but are unlinked.
- jsdom applies no Tailwind CSS, so visibility is asserted in Playwright and class or attribute checks in Jest.
- Focus ring comes from the US-28 global rule.

## Risks
- `Layout.tsx` was just changed by US-28; keep edits inside the nav region.
- `/about` and `/logs` show not-found until US-30 and US-31 merge.
- Playwright may not run here; the spec is then checked by type check only.

## Branch name
agent/us-37-navigation-and-phone-menu

## Progress log
- Task 1 done: nav.test.ts passes; tsc shows only pre-existing errors in ChatOverlay and UnavailableNotice tests. Commit: see git log (task 1).
- Task 2 done: navCurrent.test.ts passes.
- Task 3 done: nav-region-only edits in Layout.tsx; build compiles.
- Task 4 done: Layout.test.tsx updated; suite passes.
- Task 5 done: LayoutNav.test.tsx (7 cases incl. jest-axe) passes.
- Task 6 done: grep for "Open menu" and "Close menu" in src and tests returns nothing.
- Task 7 written: navigation.spec.ts type-checks; Playwright not run (browser binaries may not be installed).
- Task 8 done: npm test 593 passed, 2 failed (the known ChatOverlay tests); lint clean; build succeeds, no redirect, rewrite or server setting added.
- Task 9 pending: Manual (user).

### Acceptance criteria evidence
| Criterion | Status | Evidence |
|---|---|---|
| AC-1 | Met (Jest); Playwright not run | nav.test.ts, Layout.test.tsx pass |
| AC-2 | Met (Jest); Playwright not run | LayoutNav.test.tsx toggle test |
| AC-3 | Met | LayoutNav.test.tsx per-path test |
| AC-4 | Met (Jest); Playwright axe not run | keyboard test, jest-axe closed and open |
| AC-5 | Not tested | Playwright scrollWidth check written, browser binaries may not be installed |
| AC-6 | Met | nav.test.ts and tsc |
| AC-7 | Met | nav.test.ts, Layout.test.tsx, LayoutNav.test.tsx |
| AC-8 | Met | npm run build succeeds; diff adds no redirect, rewrite or server setting |
| AC-9 | Manual (user) | Compare header at 1280 px and menu at 360 px with the wireframe |
- Review fixes: R1 known deviation, kept: navigation.spec.ts loads axe-core via require.resolve exactly like keyboard-table.spec.ts and filters.spec.ts (axe-core resolves via hoisting, no dependency added). R3 fixed: environment wording made neutral in spec and design.
- CI fix: navigation.spec.ts closed-state checks now use includeHidden and assert the links exist before asserting hidden; lint passes, Playwright not run here (no browser installed).
