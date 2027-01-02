# US-29 screen: Home hero wording

Status: approved

## Story and traceability
- Story: `docs/product/stories/US-29-home-hero-wording.md` (Status: approved)
- FRs: FR-27 (hero wording), FR-28 (social links kept), FR-40 (no horizontal scroll at 1280 and 360 px). BR-10 (no real personal name), BR-11 (wording in one data module). NFR-18, NFR-19.
- Components: CMP-10, CMP-12 (architecture). The existing `Typed` component is kept.
- Flows: no new flow. The hero is the first block of the home page (SCR-1 in `docs/ux/flows.md` terms: visitor opens `/`).
- Baseline: `docs/ux/design-system.md` (approved), `docs/ux/tokens.json`, `frontend/wireframes/site-wireframe.html` (final design, Home, desktop and phone frames, change 4), and the current hero in `frontend/src/app/page.tsx`.
- Interview: none (not allowed in this run). The wireframe and the story criteria answer layout and copy. The owner answered every open question on 2027-01-02; see Decisions.

## Screens

### SCR-H1: Home hero (1280 px and 360 px)
- Purpose: tell the visitor at once what the site is: the name, how it is said, what it means, what it does, and a short note.
- Scope: only the hero block changes (text lines and one new line). Header, Latest from Logs strip (US-32), activity section and footer are not part of this story.
- Layout by region (top to bottom, centred block inside the 1140 px container, 16 px gutter; hero surface `#0f0f0f`, left-aligned text):
  1. **Name**: h1 "Traverser", heading font (Raleway), 700, 64 px at 768 px and up, 32 px below.
  2. **Pronunciation line**: one paragraph, 4 px above it, body font 400, 16 px, `color.textMuted` (`#a3a3a3`), both widths. Text: "/trəˈvəːsə/ · noun · one who travels across, over or through something". It wraps at 360 px onto two or three lines and is never truncated or scrolled.
  3. **Typed line**: "Traversing " followed by the typed word, 5 px above, 26 px at 768 px and up, 20 px below. The typed word has a 2 px `color.primary` underline (as in the wireframe) and a caret "|" while typing (existing `Typed` behaviour, kept as is; OQ-4 confirmed). Space for one line is reserved so the block does not jump when the word is empty between words.
  4. **Note**: "A personal outlet for thinking out loud about open-source AI." 20 px above, 18 px at 768 px and up, 15 px below.
  5. **Social links** (existing, unchanged): LinkedIn and GitHub round buttons, 40 px, 20 px gap, 25 px above; hover fill accent with `#0a0a0a` glyph (US-28).
- Hero height (OQ-1 confirmed): `min-height` 380 px (desktop) and 320 px (phone) with vertical centring and 80 px top padding (40 px bottom on phone), following the wireframe and replacing the current full-screen (`min-h-screen`) behaviour, so the Latest from Logs strip (US-32) and the activity section below the hero are reachable sooner.

## Content and microcopy
| Where | Text | Source |
|---|---|---|
| Name (h1) | Traverser | content data module |
| Pronunciation line | /trəˈvəːsə/ · noun · one who travels across, over or through something | content data module (draft copy) |
| Typed lead | Traversing | content data module |
| Typed words (in this set, in this order) | domains, roles, environments | content data module (draft copy) |
| Note | A personal outlet for thinking out loud about open-source AI. | content data module |
| Social links (accessible names, unchanged) | LinkedIn, GitHub | existing |
| Removed | "Alex Morgan", "Data & Product", "Explorer, Designer, Maker, Mentor", "Sample portfolio generated for demonstration purposes." | must not appear in the hero |

Rules: the separator is a middle dot with a space either side. No dictionary is named. No real personal name anywhere. The pronunciation line and the typed words are draft copy the owner may change; they live only in the content data module (AC-3). The wireframe's grey note "Typed words cycle: ..." is a design note, not page text.

## Components
From `docs/ux/design-system.md` inventory: none are needed. The hero uses the existing site pieces: `Typed` (CMP-10, unchanged) and the hero social links (CMP-12, unchanged). Colours and sizes come from `tokens.json`: `color.text`, `color.textMuted`, `color.primary`, `font.family.heading`, `font.family.body`.

No new component is proposed. One plain text row (the pronunciation line) is markup only.

## States
| State | Hero behaviour |
|---|---|
| Loading | Static text (name, pronunciation, "Traversing", note, links) renders at once in the static export. The typed word starts empty; its line height is reserved so nothing shifts. No network request is made by the hero. |
| Empty | n/a. If the typed words array were empty the lead "Traversing" must still show and the page must not throw (the data module always holds three words). |
| Error | n/a. The hero has no network or form. |
| Success | Name, pronunciation line, "Traversing" + cycling word, note and links visible. |
| Disabled | n/a. |
| Reduced motion | OQ-2 confirmed: the `Typed` component stays unchanged in this story (AC-2 keeps the animation); a reduced-motion follow-up may be raised later by the owner. The screen reader reads a stable text (Accessibility). |

## Interactions
| Event | Result |
|---|---|
| Page load | The typed word types out "domains", holds, deletes, then "roles", then "environments", then repeats (existing timing: 100 ms per character typing, 50 ms deleting, 2 s hold, 0.5 s pause). |
| Hover or focus LinkedIn or GitHub | Fill becomes accent, glyph `#0a0a0a` (as in US-28); focus shows the white 2 px ring. |
| Activate LinkedIn or GitHub | Opens the existing external link, as before. |
| Select or copy text | Normal browser behaviour; the pronunciation line is plain text. |

## Navigation
- From: any page via the brand link or the Home nav entry (US-28, US-37). To: LinkedIn and GitHub (external, unchanged). The hero adds no other link.

## Responsive behaviour
- 1280 px: block as described, h1 64 px, typed line 26 px, note 18 px, centred vertically in a 380 px minimum hero. The pronunciation line fits on one line (about 72 characters at 16 px is under 600 px).
- 360 px: h1 32 px, typed line 20 px, note 15 px; the pronunciation line wraps to two or three lines inside the 328 px content width; the longest typed state "Traversing environments" fits on one line at 20 px (about 230 px). Long words may wrap with `overflow-wrap: anywhere` rather than clip.
- No page-level horizontal scroll at either width (`scrollWidth` equals `clientWidth`). Nothing in the hero has a fixed width.

## Accessibility
- Heading: one h1 "Traverser" on the page; the pronunciation line, typed line and note are paragraphs, not headings.
- Contrast (WCAG formula): `#a3a3a3` on `#0f0f0f` about 7.6:1 (AA for 16 px text); `#fafafa` on `#0f0f0f` about 17:1; the `#ff5c5c` underline on the hero surface is a non-text cue above 3:1.
- The typing animation must not flood screen readers: the typed word is not an ARIA live region (no announcements). OQ-2 confirmed: `Typed` is left unchanged in this story, including its markup; the owner may raise a reduced-motion / screen-reader follow-up later.
- Focus order: (header), hero LinkedIn link, hero GitHub link, then the rest of the page. The hero text is not focusable.
- Labels: social buttons keep names LinkedIn and GitHub; glyphs are `aria-hidden`.
- Language: the pronunciation line contains IPA; OQ-3 confirmed: no `lang` attribute or extra markup is needed.
- Keyboard: links work with Enter; nothing else in the hero is interactive.

## UI criteria
- UI-1 (AC-1, FR-27): Given `/`, when the hero renders, then it shows "Traverser" as the h1, the line "/trəˈvəːsə/ · noun · one who travels across, over or through something", the text "Traversing" followed by a typed word, and the note "A personal outlet for thinking out loud about open-source AI." Test: Jest + Testing Library (`home.test.tsx`).
- UI-2 (AC-2, FR-27): Given the typed words, when the `Typed` component is rendered, then its items are exactly domains, roles, environments and `Typed` is still used. Test: Jest on the `items` prop.
- UI-3 (AC-3, FR-27, BR-11): Given the source, when it is read, then the pronunciation line, the typed lead and the typed words are defined in the content data module only. Test: Jest reading values from the data module; diff review.
- UI-4 (AC-4, FR-28): Given the hero, when it renders, then links named LinkedIn and GitHub exist with the same targets as before. Test: Testing Library.
- UI-5 (AC-5, BR-10): Given the hero, when it renders, then "Alex Morgan", "Data & Product" and "Sample portfolio generated" are absent. Test: Jest absence assertions.
- UI-6 (AC-6, FR-40, NFR-19): Given `/` at 1280 px and at 360 px, when loaded, then `document.documentElement.scrollWidth` does not exceed the viewport width and the four text lines are fully visible (each bounding box is inside the viewport). Test: Playwright at both widths.
- UI-7 (AC-6, FR-27): Given `/` at 360 px, when the typed word is longest ("environments"), then the typed line stays inside the viewport. Test: Playwright after the word completes.
- UI-8 (AC-7, NFR-18): Given `/`, when loaded, then the hero makes no network request of its own. Test: Playwright request log.
- UI-9 (AC-9): Manual (user): Given the dev server, when the owner opens `/` at 1280 px and 360 px, then the hero looks as in `docs/ux/wireframes/US-29-home-hero-wording.html`; the pronunciation line and typed words are draft copy the owner may change.

## Decisions (resolved from open questions)
- OQ-1: Confirmed by the owner (2027-01-02). The hero follows the wireframe `min-height`s — 380 px desktop, 320 px phone — replacing the current `min-h-screen` behaviour. Reason kept: the Latest from Logs strip (US-32) sits below the hero.
- OQ-2: Confirmed. The `Typed` component stays unchanged in this story; a reduced-motion follow-up may be raised later by the owner.
- OQ-3: Confirmed. The pronunciation line needs no `lang` attribute or extra markup.
- OQ-4: Confirmed. The caret "|" is existing `Typed` behaviour and is not redesigned here.

## Open questions
None.

## Change log
| Date | Change |
|---|---|
| 2027-01-02 | Initial draft |
| 2027-01-02 | Owner answers applied: OQ-1 to OQ-4 confirmed and moved to Decisions; no open questions remain. Wireframe unchanged. |
