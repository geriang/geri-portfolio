# Spec: US-29 Home hero wording

Status: draft

## Goal
US-29: the home hero introduces "Traverser" with its pronunciation, definition and a typed "Traversing" line, keeps the social links and drops the sample name (FR-27, FR-28, FR-40; BR-10, BR-11; CMP-10, CMP-12).

Component: CMP-10 (home page). The content data module (CMP-12) is edited as its data owner dependency; no component is added and no dependency between components changes.

Based on: main e839c4f (synced with origin/main).

## Design
none (story "Design needed: no"). Checked: the story reuses the existing `Typed` (unchanged, UX OQ-2/OQ-4) and `SocialLinks` (unchanged) components and only extends the shape of the existing `SITE` object in the content data module; no new component, interface, data store or pattern is introduced, so no design document is required.

## UI criteria
Copied verbatim from `docs/ux/screens/US-29-home-hero-wording.md` (Status: approved):

- UI-1 (AC-1, FR-27): Given `/`, when the hero renders, then it shows "Traverser" as the h1, the line "/trəˈvəːsə/ · noun · one who travels across, over or through something", the text "Traversing" followed by a typed word, and the note "A personal outlet for thinking out loud about open-source AI." Test: Jest + Testing Library (`home.test.tsx`).
- UI-2 (AC-2, FR-27): Given the typed words, when the `Typed` component is rendered, then its items are exactly domains, roles, environments and `Typed` is still used. Test: Jest on the `items` prop.
- UI-3 (AC-3, FR-27, BR-11): Given the source, when it is read, then the pronunciation line, the typed lead and the typed words are defined in the content data module only. Test: Jest reading values from the data module; diff review.
- UI-4 (AC-4, FR-28): Given the hero, when it renders, then links named LinkedIn and GitHub exist with the same targets as before. Test: Testing Library.
- UI-5 (AC-5, BR-10): Given the hero, when it renders, then "Alex Morgan", "Data & Product" and "Sample portfolio generated" are absent. Test: Jest absence assertions.
- UI-6 (AC-6, FR-40, NFR-19): Given `/` at 1280 px and at 360 px, when loaded, then `document.documentElement.scrollWidth` does not exceed the viewport width and the four text lines are fully visible (each bounding box is inside the viewport). Test: Playwright at both widths.
- UI-7 (AC-6, FR-27): Given `/` at 360 px, when the typed word is longest ("environments"), then the typed line stays inside the viewport. Test: Playwright after the word completes.
- UI-8 (AC-7, NFR-18): Given `/`, when loaded, then the hero makes no network request of its own. Test: Playwright request log.
- UI-9 (AC-9): Manual (user): Given the dev server, when the owner opens `/` at 1280 px and 360 px, then the hero looks as in `docs/ux/wireframes/US-29-home-hero-wording.html`; the pronunciation line and typed words are draft copy the owner may change.

## Scope
- `SITE` in `frontend/src/data/content.ts`: replace the hero copy — add `heroPronunciation`, `typedLead` and `typedWords`; set `note` to the FR-27 note; remove `roleLead` and `roles` (their only reader is the hero). The hero h1 renders `SITE.title` ("Traverser"), which already exists.
- The hero `<section>` in `frontend/src/app/page.tsx`: new text lines and the wireframe hero box (min-heights 320 px / 380 px replacing `min-h-screen`, paddings, sizes per the approved screen).
- One new theme entry in `frontend/src/app/globals.css`: `--color-muted: #a3a3a3` (the value of `color.textMuted` in `docs/ux/tokens.json`) for the pronunciation line.
- Updated `home.test.tsx`; new `Typed.test.tsx`, `heroScan.test.ts` and `tests/e2e/home-hero.spec.ts`.
- NFR-18 bookkeeping on the PR: home-route gzip size report before/after the redesign and the Lighthouse delta (owner run).

## Out of scope
- The Latest from Logs strip (US-32); header, nav, footer, accent (US-28, US-37, merged); the activity section and its intro (US-34, merged).
- Any change to `Typed.tsx` (kept as is: timing, markup, caret, underline) and to `SocialLinks.tsx`.
- `layout.tsx` metadata (the note string there is the page description, pinned by `metadata.test.ts`; it is not scanned for single-sourcing — the note is not part of UI-3).
- Deleting the sample resume content: `SITE.name` ("Alex Morgan") stays in the data module because `RESUME.summary.name` reads it; the old resume page and the site-wide sample-name scan are US-33 and US-36 work. AC-5 is a hero-scope criterion.
- The `/about` and `/logs` pages (US-30, US-31) and their no-scroll checks (US-36).
- The ChatOverlay snapshot failures that exist at base (see Assumptions) — not fixed here.

## Acceptance criteria
Copied verbatim from `docs/product/stories/US-29-home-hero-wording.md`:

- AC-1: Given `/`, when the hero renders, then it shows the name "Traverser", the line "/trəˈvəːsə/ · noun · one who travels across, over or through something", the line "Traversing" followed by a typed word, and the note "A personal outlet for thinking out loud about open-source AI." (FR-27) (Verified by: Jest + Testing Library test on the hero and the content data; updated `home.test.tsx`)
- AC-2: Given the typed words, when the animation cycles, then the words are domains, roles and environments, in that set, and the existing `Typed` component is kept. (FR-27) (Verified by: Jest test on the words array passed to `Typed`)
- AC-3: Given the hero wording, when the source is read, then the pronunciation line and the typed words live in the site content data module only, so a later wording edit touches one file. (FR-27, BR-11) (Verified by: review of the diff; test that reads the values from the data module)
- AC-4: Given the hero, when it renders, then the existing LinkedIn and GitHub links are still present and work as before. (FR-28) (Verified by: Jest test on the social links in the hero)
- AC-5: Given the hero copy, when it is read, then the sample name ("Alex Morgan") and its role line no longer appear in the hero, and no real personal name is present. (BR-10) (Verified by: Jest test asserting absence; review of the diff)
- AC-6: Given `/` at 1280 px and at 360 px, when the page loads, then there is no page-level horizontal scroll and the hero shows name, pronunciation line, typed line and note without clipping. (FR-40, NFR-19) (Verified by: Playwright `scrollWidth` check at both widths)
- AC-7: Given the change, when the home route is built before and after, then the home route's client JavaScript grows by at most 10 KB gzip in total for the redesign and no new network request is made by the hero, and the Lighthouse performance score is at most 3 points below the same build without the activity section. (NFR-18) (Verified by: build size report in the PR; Playwright request log on `/`; Lighthouse run recorded in the PR)
- AC-8: Given the change, when `npm test`, lint and `npm run build` run in `frontend/`, then all pass and the activity section suites pass unchanged. (FR-27) (Verified by: commands)
- AC-9: Manual (user): Given the dev server, when the owner opens `/` at 1280 px and 360 px, then the hero matches the approved home screen; the pronunciation line and typed words are draft copy the owner may change.

## Target design (from the approved screen and wireframe)

Hero block in `frontend/src/app/page.tsx` (server component; `Layout`, `ActivitySection`, `SocialLinks` imports unchanged):

- `<section>`: `flex min-h-[320px] md:min-h-[380px] items-center bg-hero px-4 pt-20 pb-10 md:pb-20 text-white` — replaces `min-h-screen` and `py-20` (wireframe: `min-height:380px` desktop / `320px` phone, `padding:80px 0` / `80px 0 40px`; UX OQ-1 decision). Keep `justify-center` or drop it — the inner `mx-auto w-full max-w-[1140px]` div already fixes the horizontal box; text is left-aligned either way.
- Name: `<h1 className="m-0 text-[32px] font-bold md:text-[64px]">{SITE.title}</h1>` (heading font and white come from the existing globals `h1` rule; Raleway 700).
- Pronunciation line (new): `<p className="mt-1 mb-0 text-[16px] text-muted [overflow-wrap:anywhere]">{SITE.heroPronunciation}</p>` — 4 px above, 16 px at both widths, `color.textMuted` from tokens (7.6:1 on the hero surface per the approved screen), wraps never clips.
- Typed line: `<p className="mt-[5px] mb-0 text-[20px] md:text-[26px] [overflow-wrap:anywhere]">{SITE.typedLead} <Typed items={SITE.typedWords} /></p>` — 5 px above; the 2 px accent underline and caret stay inside the untouched `Typed` component. The line height is constant because the lead "Traversing" is static text; between words only the (aria-hidden) word span is empty.
- Note: `<p className="mt-5 mb-0 text-[15px] md:text-[18px]">{SITE.note}</p>` — 20 px above.
- `<SocialLinks variant="hero" />` unchanged (its own `mt-[25px]` wrapper, 40 px round buttons, `hover:bg-accent hover:text-on-accent` from US-28).

`SITE` shape in `frontend/src/data/content.ts` (CMP-12; draft-copy fields per the approved screen's content table):

```ts
export const SITE = {
  title: 'Traverser',                    // unchanged; hero h1 and brand
  name: 'Alex Morgan',                   // sample resume content only (RESUME.summary.name); never rendered in the hero
  heroPronunciation: '/trəˈvəːsə/ · noun · one who travels across, over or through something', // draft copy
  typedLead: 'Traversing',               // draft copy
  typedWords: ['domains', 'roles', 'environments'], // draft copy, this set and order
  note: 'A personal outlet for thinking out loud about open-source AI.',
  github: 'https://github.com/example',
  linkedin: 'https://www.linkedin.com/in/example',
};
```

`roleLead` and the old `roles` are removed (only reader: the hero). The middle dot `·` keeps a space either side; no dictionary is named; nothing real about a person.

## Files likely touched
- `frontend/src/data/content.ts` (`SITE` only — `NAV`, skills, resume, projects untouched; US-30/US-31 rebase note: keep edits inside the `SITE` block)
- `frontend/src/app/page.tsx` (hero `<section>` only; `<ActivitySection />` placement untouched)
- `frontend/src/app/globals.css` (one `@theme` line: `--color-muted: #a3a3a3`)
- Tests: `frontend/src/app/__tests__/home.test.tsx` (update — it currently asserts the old name), new `frontend/src/components/__tests__/Typed.test.tsx`, new `frontend/src/app/__tests__/heroScan.test.ts`, new `frontend/tests/e2e/home-hero.spec.ts`

## Tasks
All commands run in `frontend/` unless noted. The e2e spec lives under `tests/e2e/` (outside `src`), so the source scans — which walk `src` and skip `__tests__` — never see the literals inside test files.

- [x] 1. In `src/data/content.ts`, change the `SITE` object only: add `heroPronunciation`, `typedLead` and `typedWords` with the exact draft-copy values above; set `note` to the FR-27 note; delete `roleLead` and `roles`; keep `title`, `name` (with a comment that only the sample resume uses it), `github` and `linkedin`. Touch nothing else in the file. Verify: `npx jest data metadata` passes (the data-module and metadata suites do not read the removed keys); `grep -rn "roleLead\|SITE.roles" src/` returns only the still-pending `page.tsx` hit that task 3 removes. (AC-3; serves UI-3)
- [x] 2. In `src/app/globals.css`, add `--color-muted: #a3a3a3;` inside the existing `@theme` block (value copied from `color.textMuted` in `docs/ux/tokens.json`; no other stylesheet change). Verify: `grep -n -- "--color-muted: #a3a3a3" src/app/globals.css` finds it and the value equals `color.textMuted` in `docs/ux/tokens.json`; `npm run build` still compiles. (supports AC-1)
- [x] 3. In `src/app/page.tsx`, rewrite the hero `<section>` to the Target design above (new classes, the new pronunciation `<p>`, `SITE.title` h1, `SITE.typedLead` + `<Typed items={SITE.typedWords} />`, `SITE.note`; keep the `Layout`/`ActivitySection`/`SocialLinks` usage and the 1140 px container). Do not touch `src/components/Typed.tsx` or `src/components/SocialLinks.tsx`. Verify: `npm run build` compiles; `git diff -- src/components/` is empty (Typed and SocialLinks kept — AC-2 "the existing `Typed` component is kept"); structure matches `docs/ux/wireframes/US-29-home-hero-wording.html`. (AC-1, AC-2, AC-5, AC-6; serves UI-1, UI-5, UI-6)
- [x] 4. Rewrite `src/app/__tests__/home.test.tsx` (it currently expects "Alex Morgan"):
  - h1: `getByRole('heading', { level: 1, name: 'Traverser' })` and it is the page's only h1.
  - Pronunciation: `getByText(SITE.heroPronunciation)` (exact) — and, to pin it independently of the data module, the literal FR-27 string from the story (reads the value from `SITE`, satisfying "a test that reads the values from the data module" — AC-3).
  - Typed line: `container.textContent` contains the lead `SITE.typedLead` on first render (word still empty — the line never collapses); the `Typed` sr-only span shows `SITE.typedWords.join(', ')`, and `expect([...SITE.typedWords]).toEqual(['domains', 'roles', 'environments'])` pins the set and order (AC-2).
  - Note: `getByText(SITE.note)` (exact).
  - Social links (hero variant): exactly one link named "LinkedIn" with `href` equal to `SITE.linkedin` and one named "GitHub" with `href` equal to `SITE.github`, rendered inside the hero `<section>`.
  - Absence: `queryByText` finds no "Alex Morgan", "Data & Product", "Explorer, Designer, Maker, Mentor" or "Sample portfolio generated" (AC-5 — hero scope: the string may still exist in `content.ts` for the sample resume, which is not rendered by `page.tsx`).
  - Accessibility (fits the project's setup — `jest-axe` is already used in `LayoutNav.test.tsx`): `await axe(heroSection)` reports no violations.
  Verify: `npx jest home` passes; temporarily reverting any one hero string in `content.ts` makes a test fail, then restore. (AC-1, AC-2, AC-4, AC-5; serves UI-1, UI-2, UI-4, UI-5)
- [x] 5. Add `src/components/__tests__/Typed.test.tsx` (new, the component had none; `Typed.tsx` itself is not edited): with `jest.useFakeTimers()` and `act`, render `<Typed items={[...SITE.typedWords]} />` and advance timers (100 ms per character, 2 s hold, 50 ms per character delete, 500 ms pause) to show the word cycles domains → roles → environments in that order; assert the sr-only span holds the comma-joined words and the caret span (class `typed-cursor`) exists. Verify: `npx jest Typed` passes; `git diff -- src/components/Typed.tsx` is empty. (AC-2; serves UI-2)
- [x] 6. Add `src/app/__tests__/heroScan.test.ts` (new; follow the `siteShellScan.test.ts` walk pattern over `src`, skipping `__tests__`):
  - the full pronunciation-line literal appears in exactly one file: `src/data/content.ts`;
  - the typed-lead literal `"Traversing"` appears in exactly one non-test source file: `src/data/content.ts`;
  - the three typed words as an array literal (e.g. `['domains', 'roles', 'environments']` with flexible spacing) appear only in `src/data/content.ts`, and `page.tsx` passes the words to `Typed` solely as `<Typed items={SITE.typedWords} />`.
  Do not scan single words as bare substrings: the comment in `src/components/activity/overlayPlacement.ts` contains "environments" and would false-positive. Do not scan the note string (it also legitimately lives in `layout.tsx` metadata, pinned by `metadata.test.ts`). Verify: `npx jest heroScan` passes, and copying the pronunciation literal into `page.tsx` temporarily makes it fail, then remove the copy. (AC-3; serves UI-3)
- [x] 7. Add `tests/e2e/home-hero.spec.ts` (Playwright; follow the `navigation.spec.ts` patterns; the export is served at the URL `npm run test:e2e` uses):
  - at 1280×800 and at 360×740 (`test.use({ viewport })`): `document.documentElement.scrollWidth <= clientWidth` (reuse the local `noHorizontalScroll` helper style); the bounding boxes of the h1, the pronunciation `<p>`, the typed `<p>` and the note `<p>` are fully inside the viewport (`x >= 0`, `x + width <= viewport width`, `y >= 0`).
  - at 360 px: `page.waitForFunction` until a `<p>` textContent equals the lead plus the longest word ("Traversing environments" — first cycle reaches it in about 9 s at the existing timing; the default 30 s timeout suffices), then check that `<p>`'s bounding box stays inside the viewport (UI-7).
  - request log (UI-8): collect `page.on('request')` from navigation until the activity request settles; assert every request URL matches the pre-existing set — the document itself, `/_next/static/` scripts and stylesheets on the same origin, the `fonts.googleapis.com` / `fonts.gstatic.com` preconnect, stylesheet and font files (existing `layout.tsx` behaviour), and the activity API GET (`${NEXT_PUBLIC_API_URL}/activity`, existing US-6 behaviour). Any other request fails the test — the hero adds none. Also assert the hero `<section>` contains no `img` element.
  Verify: `npm run test:e2e` (builds, serves `out/`, runs Playwright) — if browser binaries are unavailable, `npx tsc --noEmit` over the new spec against the `tsc --noEmit` baseline of this branch (pre-existing errors only; diff the output), and record "Playwright not run" in the PR for the owner to run. (AC-6, AC-7 request-log limb; serves UI-6, UI-7, UI-8)
- [x] 8. NFR-18 size bookkeeping (cumulative, recorded in the US-29 PR):
  - on this branch run `npm run size-report` (builds with the API-url env and sums the home-route gzip via `scripts/sizeReport.js`; the existing +30 KB NFR-1 gate must PASS — expected total ≈ 112.6 KB at base, this story adds no script tags, no dependency and no component, so the expected growth from US-29 alone is 0 B).
  - identify the last main commit before the redesign began (the parent of the earliest sprint-8 redesign merge of US-28/US-34/US-35/US-37) from `git log --oneline --grep='pull request'` on main; add a temporary worktree outside the repo (`git worktree add ../us29-pre-redesign <sha>`, removed afterwards), run `npm ci` and `npm run size-report` there and record that total.
  - put both totals, the delta and the commit ids in the PR description; the cumulative redesign delta must be at most 10 KB (10 240 B) gzip. If it is larger, STOP and report to the owner before opening the PR — do not exceed the budget silently and do not adjust any budget.
  Verify: report output present in the PR body; delta figure recorded with the two commit ids. (AC-7 size limb)
- [x] 9. Run the gates: `npm test`, `npm run lint`, `npm run build`. Baseline at e839c4f is 593 passed / 2 failed (both in `src/components/__tests__/ChatOverlay.test.tsx`, pre-existing and unrelated) and clean lint; success is no new failures and the activity section suites (`npx jest activity` — all `components/activity/__tests__`) byte-identical in pass count to base. Confirm `git diff origin/main...HEAD --stat` lists only the files under "Files likely touched" plus this spec. Verify: all three commands behave as stated and the file list is exact. (AC-8; also re-verifies AC-2/AC-3/AC-5 by diff review)
- [ ] 10. Manual (user) — Lighthouse (AC-7 Lighthouse limb; `npm run lighthouse` is a placeholder in this repo): from the served static export (the same URL task 7 uses) the owner runs Lighthouse twice — the build as-is, and the same build with the `<ActivitySection />` line in `src/app/page.tsx` temporarily removed (or reuses the owner's recorded NFR-1 baseline run) — and records both performance scores in the PR; the delta is at most 3 points. The container has no browser binaries; do not install them. Verify: owner records the two scores in the PR. (AC-7 Lighthouse limb)
- [ ] 11. Manual (user) — owner opens `/` on the dev server at 1280 px and 360 px and compares the hero with `docs/ux/wireframes/US-29-home-hero-wording.html` and `docs/ux/screens/US-29-home-hero-wording.md`: the four text lines, sizes, min-heights (380/320), accent underline and caret, social buttons; confirms the pronunciation line and typed words are draft copy they may change. Verify: owner confirms. (AC-9; serves UI-9)

## Test plan
- Jest + Testing Library (jsdom): rendered hero text pinned against both `SITE` values and the FR-27 literals (AC-1, AC-3), the typed words array and its order (AC-2), social links with names and hrefs (AC-4), absence assertions for the four sample strings (AC-5), jest-axe on the hero section (accessibility check matching the existing suite style). Mocks: none beyond `jest.useFakeTimers()` in the Typed cycle test.
- Source scans (`heroScan.test.ts`, plus task 3's empty `git diff` for the components directory): wording lives only in the data module; `Typed` and `SocialLinks` untouched (AC-2, AC-3, BR-11).
- Playwright (`tests/e2e/home-hero.spec.ts`, written following the navigation spec): `scrollWidth` and per-line bounding boxes at 1280 and 360 px (AC-6), longest-word state at 360 px (UI-7), hero request allow-list (UI-8). May not run in this container (no browser binaries) — then type-check and hand to the owner.
- Build: `npm run build` static export (AC-8); `npm run size-report` totals for the NFR-18 cumulative budget (AC-7).
- Manual (user): Lighthouse delta (AC-7) and the visual check against the approved screen (AC-9).
- Known baseline: 2 pre-existing ChatOverlay failures at e839c4f (confirmed by running `npx jest` on the clean tree before any change); AC-8 is judged as "no new failures" against that baseline.

## Assumptions
- Base state verified on this checkout at e839c4f: `npx jest` 593 passed / 2 failed (both `ChatOverlay.test.tsx`, pre-existing — the same pair noted in the US-28/US-34/US-37 specs), `npm run lint` clean, `npm run build` and `node scripts/sizeReport.js` run (home route 112 620 B gzip vs `scripts/size-baseline.json` 98 636 B @ 8b920b1, NFR-1 gate PASS), Playwright runner present but no browser binaries installed.
- `size-baseline.json` is the pre-activity NFR-1 baseline, not the pre-redesign reference for NFR-18; task 8 measures the real pre-redesign total from git history and records the cumulative delta in this PR (the sprint-9 exit condition assigns that recording duty to US-29).
- "Alex Morgan" stays in `content.ts` solely for the sample `RESUME` content (the resume page still exists until US-33); AC-5 is scoped to the rendered hero, and the site-wide sample-name scan belongs to US-36 (BR-9). The hero and all fixtures use only the fictional/placeholder values already in the repo.
- The pronunciation line needs no `lang` attribute (UX OQ-3); the caret and underline are existing `Typed` behaviour (UX OQ-4); reduced-motion follow-up is deferred by the owner (UX OQ-2).
- The e2e spec may not run in this container; the project convention (US-28/US-37) is to write it, type-check it and mark it "Not run" for the owner.
- This repo pins Next 14.2.0 with `output: 'export'`; no Next API beyond what `page.tsx` already uses is introduced (the auto-generated repo AGENTS.md block points at a bundled docs folder that the installed package does not contain; nothing in this story depends on Next APIs).
- The hero surface stays `bg-hero` (the existing theme variable ≈ #0f0f0f on the black page); US-28 owns it and the approved screen's contrast figures were computed against it.
- jsdom applies no Tailwind CSS, so px sizes, min-heights and no-clip geometry are verified in Playwright and the owner's manual check, not in Jest.

## Risks
- The cumulative NFR-18 budget (10 KB gzip for the whole redesign) may already be close to or over budget because sprint-8 stories added client components (FooterYear, the phone menu, chat starter prompts); task 8 makes this visible and stops rather than absorbing it. Growth caused by US-29 itself is expected to be 0 B (wording and class edits, no new scripts).
- The pronunciation line is ~72 characters; at 1280 px it should fit one line, and at 360 px it wraps inside the 328 px content width — `overflow-wrap: anywhere` plus the Playwright bounding-box checks guard against clipping on font-load variance.
- `content.ts` is edited concurrently by US-30/US-31 branches (sprint-9 risk note): keep all edits inside the `SITE` block and rebase on main before the PR.
- The e2e request allow-list can drift (e.g. a later story adds a font); it is scoped to this spec file and will be superseded by US-36's broader checks.
- The `home.test.tsx` h1 name "Traverser" also matches the header brand text; the test targets the unique h1 role, and the brand is a span inside a link, so there is no ambiguity.

## Branch name
agent/us-29-home-hero-wording

## Progress log
- Task 1 done: `SITE` rewritten in `src/data/content.ts`; `npx jest data metadata` 3 suites / 11 tests pass; `grep -rn "roleLead\|SITE.roles" src/` shows only the pending `page.tsx` hit. Pronunciation literal byte-checked against the story (U+00B7 middle dots, IPA code points U+0259/U+02C8/U+02D0). Commit 32a2682 (with this spec).
- Task 2 done: `--color-muted: #a3a3a3` added inside the existing `@theme` block; grep finds it and it equals `color.textMuted` in `docs/ux/tokens.json`. Commit ae6b3eb.
- Task 3 done: hero `<section>` rewritten to the target design (min-h 320/380, four text lines from `SITE`, `SocialLinks variant="hero"` kept); `npm run build` compiles the static export; `git diff -- src/components/` empty. Commit 7466acd.
- Task 4 done: `home.test.tsx` rewritten (h1 unique, pronunciation/lead/note pinned to the FR-27 literals read through `SITE`, typed words set and order, hero social links and hrefs, four absence assertions, jest-axe on the hero section); `npx jest home` 8/8 pass; mutation check: reverting `SITE.note` to the old string fails 3 tests, restore returns 8/8 with an empty data-module diff.
- Task 5 done: new `components/__tests__/Typed.test.tsx` (fake timers: words cycle domains → roles → environments in order, empty between words with the sr-only list kept, caret span present); `npx jest Typed` 3/3 pass; `git diff -- src/components/Typed.tsx` empty.
- Task 6 done: new `app/__tests__/heroScan.test.ts` (walk pattern from `siteShellScan.test.ts`; pronunciation, quoted typed lead and the words array literal each pin to `data/content.ts`; `page.tsx` passes words solely as `SITE.typedWords`); `npx jest heroScan` 4/4 pass; mutation check: copying the pronunciation literal into `page.tsx` fails 1 test, removing it returns 4/4 with an empty diff.
- Task 7 done: new `tests/e2e/home-hero.spec.ts` (1280×800 and 360×740 scrollWidth + per-line bounding boxes; longest-word wait at 360 px via in-page visible-text match excluding `.sr-only`/`.typed-cursor`; request allow-list until the intercepted activity response settles; hero contains no `img`). `npx tsc --noEmit` output identical to the branch baseline (2 pre-existing errors only) — an initial `ElementHandle`/`Locator` mismatch was caught this way and fixed; `npx eslint` clean. Playwright NOT RUN: no browser binaries in this container (`browserType.launch: Executable doesn't exist`), per the US-28/US-37 convention the owner runs `npm run test:e2e`.
- Task 8 done: `npm run size-report` on this branch: home route 112 702 B gzipped over 7 scripts — NFR-1 gate PASS (baseline 98 636 B @ 8b920b1, delta +14 066 B vs +30 000 B budget). Pre-redesign reference: `9a5dcc4` (first parent of merge `9127e12` = PR #104 `us-34-activity-intro-third-person`, the earliest sprint-8 redesign merge of US-28/US-34/US-35/US-37) measured in a temporary worktree (`git worktree add`, `npm ci`, `npm run size-report`, then removed): 112 316 B gzipped over 7 scripts. Cumulative redesign delta +386 B gzip ≤ 10 240 B budget — within budget; US-29 itself adds no script tag, dependency or component (7 scripts before and after). Both totals and commit ids go into the PR description.
- Task 9 done: `npm test` 607 passed / 2 failed — the same two pre-existing `ChatOverlay.test.tsx` failures as the base (confirmed on the clean tree at e839c4f: 593 passed / 2 failed; +14 tests are exactly this story's new/updated suites); `npm run lint` exit 0 (clean); `npm run build` compiles the static export; `npx jest activity` 546 passed / 546 — byte-identical pass count to base (31 suites); `git diff origin/main...HEAD --stat` lists exactly: this spec, `src/data/content.ts`, `src/app/page.tsx`, `src/app/globals.css`, `src/app/__tests__/home.test.tsx`, `src/app/__tests__/heroScan.test.ts`, `src/components/__tests__/Typed.test.tsx`, `tests/e2e/home-hero.spec.ts`.
- Tasks 10 and 11 are Manual (user): Lighthouse delta (AC-7 limb) and the owner visual check of `/` at 1280 px / 360 px against the approved screen and wireframe (AC-9); the container has no browser binaries and `npm run lighthouse` is a placeholder here.

## Acceptance criteria evidence
| AC | Status | Evidence |
|---|---|---|
| AC-1 | Met | `npx jest home` 8/8: unique h1 "Traverser" in the hero, exact pronunciation line, typed lead on first render, exact note (pinned to the FR-27 literals via `SITE`). |
| AC-2 | Met | `npx jest Typed` 3/3 (fake timers cycle domains → roles → environments in order, empty between words, caret present) and `npx jest home` pins the words array set and order; `git diff -- src/components/Typed.tsx` empty (component kept). |
| AC-3 | Met | `npx jest heroScan` 4/4 pins pronunciation, quoted typed lead and words-array literal to `src/data/content.ts` only, plus `page.tsx` passes words solely as `SITE.typedWords`; mutation check (literal copied into `page.tsx`) fails the scan; diff review shows no other wording copies. |
| AC-4 | Met | `npx jest home`: exactly two links in the hero section, LinkedIn → `SITE.linkedin`, GitHub → `SITE.github` (same targets as before; `SocialLinks.tsx` untouched). |
| AC-5 | Met | `npx jest home`: `queryByText` finds no "Alex Morgan", "Data & Product", "Explorer, Designer, Maker, Mentor" or "Sample portfolio generated" in the hero; the fictional sample name stays only as `RESUME` data (not rendered by the hero); no real personal name in the diff. |
| AC-6 | Not tested | Playwright spec `tests/e2e/home-hero.spec.ts` written and type-checked (tsc output identical to branch baseline, eslint clean) but NOT RUN — no Playwright browser binaries in this container (owner runs `npm run test:e2e`). |
| AC-7 | Met (size limb); request-log limb Not tested; Lighthouse limb Manual (user) | Size limb: pre-redesign `9a5dcc4` 112 316 B vs branch 112 702 B gzip → cumulative redesign delta +386 B ≤ 10 240 B (NFR-1 gate PASS). Request-log limb: allow-list test written, not run (no browser binaries). Lighthouse limb: owner records the two scores in the PR (`npm run lighthouse` is a placeholder). |
| AC-8 | Met | `npm test` 607 passed / 2 failed (the two pre-existing ChatOverlay failures, same as base 593/2 — no new failures); `npm run lint` clean; `npm run build` compiles; `npx jest activity` 546/546, byte-identical to base; changed-file list exact. |
| AC-9 | Manual (user) | Owner opens `/` on the dev server at 1280 px and 360 px and compares with `docs/ux/wireframes/US-29-home-hero-wording.html` and the approved screen; confirms draft copy is theirs to change. |

## Deviations
- Task 2's `npm run build` check ran together with task 3's (single build covering both): after task 1 removes `roleLead`/`roles` the hero in `page.tsx` only type-checks again once task 3 lands, so the stylesheet-only task 2 cannot build-check alone. The stated verifications both ran and passed; no scope change.
