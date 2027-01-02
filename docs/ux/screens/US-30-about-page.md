# US-30 screen: About page

Status: approved

## Story and traceability
- Story: `docs/product/stories/US-30-about-page.md` (Status: approved)
- FRs: FR-31, FR-32, FR-33 (Could — deferred to US-32, see Decisions), FR-34, FR-40. BR-10, BR-11, BR-12. NFR-19, NFR-20. Components: CMP-11, CMP-12 (architecture).
- Flow: adds **F-8 Visitor reads the About page** (below). Screen ID: SCR-A1.
- Baseline: `docs/ux/design-system.md` and `tokens.json` (approved), wireframe `frontend/wireframes/site-wireframe.html` sections 3 (desktop) and 4 (phone), US-28 (shell) and US-37 (navigation).
- Interview: none (orchestrated run, no questions asked). The wireframe and story criteria are the answers. The owner answered every open question on 2027-01-02; see Decisions.

### F-8 Visitor reads the About page
```mermaid
flowchart TD
  A([Visitor opens /about]) --> B[Title About and intro line]
  B --> C[Read: Why this site exists]
  C --> D[Read: four topics]
  D --> E[Read: How Traverser works]
  E --> H[Side column boxes]
  H --> J[LinkedIn or GitHub link]
  H --> K[Read Setup box]
```
The optional "Latest" line branch (FR-33, Could) is deferred to US-32 and is not part of this flow in this story (OQ-6).

## Screens

### SCR-A1: About (`/about`)
- Purpose: let a visitor judge what the site offers: why it exists, what it explores, how it works, who is behind it and the setup used.
- Layout by region (1140 px max container, 16 px gutter):
  1. **Header** (US-28/US-37, unchanged). "About" is the active nav entry.
  2. **Page title block**: top border 1 px line, left aligned. Desktop padding 80 px top, 40 px bottom; phone 60 px and 24 px. H1 "About" (Raleway 700, 38 px; 30 px on phone). Intro line under it (14 px, max 640 px wide).
  3. **Body** (48 px vertical padding, 8 px top). Two columns from 1024 px (`lg`): essay column `minmax(0,1fr)` and side column 300 px, 48 px gap, top-aligned. Below 1024 px: one column, essay first, side boxes after it.
     - **Essay column** (reading width max 62ch): three sections, each with an eyebrow heading (13 px uppercase, 1.5 px letter spacing, 50 % white, followed by a 120 px x 1 px accent rule). Section gap 32 px (24 px phone).
       - "Why this site exists": one paragraph (17 px, line height 1.7; 15 px on phone).
       - "What Traverser is exploring": list of exactly four topics, each a bold name (Raleway 600, 16 px) and a question line (14 px muted) under a 1 px divider; 12 px vertical padding.
       - "How Traverser works": one paragraph.
       - "Latest" line (FR-33, Could): deferred to US-32 (OQ-6). Not built in this story; nothing renders where it would sit (20 px below the essay) and no gap remains.
     - **Side column** (sticky from `lg`: `position: sticky; top: 88px`, i.e. below the fixed header; OQ-3 confirmed; static below `lg`): contains the "Who's behind it" and "Setup" boxes only, 16 px apart.
       - "Who's behind it" box: surface `#1a1a1a`, 1 px border, 8 px radius, 16 px padding. H3 16 px, paragraph 14 px muted with "Traverser" in bold white, then the LinkedIn and GitHub icon links (row, 12 px above).
       - "Setup" box: same box style, H3 "Setup", definition list of exactly four label/value rows (13 px, labels muted).
  4. **Footer** (US-28, unchanged).
- The whole page must not scroll horizontally at 1280 px or 360 px; long values in the Setup box wrap.

## Content and microcopy
Final copy is taken from the wireframe and used as written. Bracketed text is placeholder.

| Where | Text |
|---|---|
| Tab title / description | OQ-4 confirmed: no About-specific tab title or description; the shell default applies |
| H1 | About |
| Intro | Notes, experiments, findings and perspectives from running open-source AI on a personal machine. |
| Heading 1 | Why this site exists |
| Paragraph 1 | Traverser believes frontier models are not needed for everything. The big labs push the edge of what AI can do, and Traverser follows that closely. The greater interest is in what open-source models can do where the benefit is data privacy, and in learning by building real applications on top of them. This site is where what is tried and what is found gets written down. |
| Heading 2 | What Traverser is exploring |
| Topic 1 | Agentic software development. Where do agents help, and where do they get in the way, when building software? |
| Topic 2 | Local open-source models. Which tasks can a local model handle well enough to replace a hosted one? |
| Topic 3 | Agentic workflows in general. What makes a good agentic workflow beyond coding? |
| Topic 4 | How models differ. Same prompt, different models: how do they answer, for example, a Myers-Briggs personality test? |
| Heading 3 | How Traverser works |
| Paragraph 2 | Different models are given the same prompts and the results are compared. Findings are written up in Logs as they come. These are observations, not benchmarks. This site is itself built and maintained through an agentic coding workflow. |
| Latest line (deferred to US-32) | Not built in this story (OQ-6). Text kept for US-32: "Latest: [Entry title] · [Entry title] · All logs →" |
| Box 1 title | Who's behind it |
| Box 1 text | **Traverser**: one who travels across or through something. Across psychology, business and technology, and now across models, tools and ideas. |
| Social links (accessible names) | LinkedIn, GitHub (same URLs as the footer, from CMP-12) |
| Box 2 title | Setup |
| Setup rows | Machine: Mac Studio, M5 Max, 128 GB RAM. Model serving: Ollama, MLX-serve. Containers: Rancher Desktop. Coding: opencode. |

Rules: third person or neutral only; no "I", "my"; no real personal name; the Setup box has exactly four rows and no address, hostname, credential or other equipment. The phone wireframe shows shortened labels ("Serving", "128 GB"); the story requires the labels Machine, Model serving, Containers, Coding, so the same four rows and text as desktop are used at every width (OQ-2 confirmed).

## Components
From the design-system inventory: none needed beyond plain text and links; the page uses existing shell pieces (CMP-9 layout, CMP-12 social links). Proposed new components (flagged, for owner decision; they need no states beyond those listed):
- **NEW-1 Section eyebrow heading**: an `h2` styled as described. States: none (static text).
- **NEW-2 Topic list**: `ul` of four items. No states.
- **NEW-3 Info box** (side column): surface card with H3 and content. No states. Resembles the design-system card.
- **NEW-4 Key/value list** (Setup): `dl` with four rows. No states.
- **NEW-5 Latest line** (Could — deferred, OQ-6): not built in US-30; the side column and essay carry no Latest line. It will be specified with the real Latest-from-Logs work (US-32). Style kept on record for US-32: inline text links, default accent `#ff5c5c`; hover underline and `primaryHover`; focus white 2 px ring, 2 px offset; disabled, error, loading: n/a (placeholder data, no network).
- Existing: social icon links keep the US-28 hero/footer icon style — the same 40 px round icons (OQ-7 confirmed): `rgba(255,255,255,0.1)` fill, hover accent fill with `#0a0a0a` glyph.

## States
| State | SCR-A1 |
|---|---|
| Loading | None visible: static page, content is bundled data, no request |
| Empty | n/a: all content is fixed. The Latest line is deferred to US-32 (OQ-6), so it is absent and no gap remains |
| Error | n/a: no network. If a social URL were missing the icon is not rendered (not expected) |
| Success | Full page as described |
| Disabled | n/a |
| Latest line | Deferred to US-32 (OQ-6): not rendered in this story. When built there, it shows two "[Entry title]" placeholder links and "All logs →" to `/logs` |

## Interactions
| Event | Result |
|---|---|
| Open `/about` | Page renders with "About" active in the nav |
| Scroll at 1024 px and wider | Side column stays in view (sticky at `top: 88px`, below the fixed header; OQ-3 confirmed) while the essay scrolls |
| Activate LinkedIn or GitHub | Opens the external profile (same target and rel as the footer) |
| Activate "All logs →" | Deferred with the Latest line to US-32 (OQ-6): no such link exists in this story |
| Activate a "[Entry title]" placeholder | Deferred with the Latest line to US-32 (OQ-6, resolving OQ-5): no such links exist in this story |
| Hover or focus a link | Hover colour `primaryHover`; focus white ring |

## Navigation
- From: header nav "About" (US-37), direct URL.
- To: LinkedIn and GitHub (external), other nav entries, footer. `/logs` is reachable through the header nav (US-31/US-37); a page-level `/logs` link comes with the Latest line in US-32 (OQ-6).

## Responsive behaviour
- 1280 px: two columns (essay, 300 px sticky side column), title block left aligned.
- 1024 to 1279 px: same two columns.
- Below 1024 px: one column; order: title, essay sections, "Who's behind it", "Setup". Side boxes are static, full width, 16 px apart. (The deferred Latest line, when built in US-32, will sit between the essay and the side boxes.)
- 360 px: prose 15 px, H1 30 px, 16 px gutters. No page-level horizontal scroll; the Setup values wrap onto their own lines if needed.

## Accessibility
- Landmarks and headings: one `h1` "About"; the three section eyebrows are `h2`; the side boxes are `h2` or `h3` inside an `aside` with an accessible name (e.g. "About the site owner and setup"); topic names are in a list (`ul`) and are not headings.
- Focus order: header, main (essay content; the Latest line is deferred to US-32), aside (LinkedIn, GitHub), footer. DOM order is essay first, then aside, so phone and desktop orders match.
- Setup is a description list (`dl`) so label/value pairs are announced together.
- Contrast: body text `#e5e5e5` and muted `#a3a3a3` on `#000` and `#1a1a1a` pass 4.5:1; accent text `#ff5c5c` on `#000` is 6.9:1 and on `#1a1a1a` 5.8:1; the 50 % white eyebrow (about `#7f7f7f`) is 5.3:1 on `#000` and is large-spacing uppercase text, so it passes 4.5:1; glyph `#0a0a0a` on accent fill is 6.5:1.
- Icon links keep accessible names LinkedIn and GitHub; icons are `aria-hidden`. Targets are at least 36 px.
- Keyboard: all links work with Enter; focus ring is never hidden behind the fixed header (scroll-padding top 80 px).
- Announcements: none (static page).
- Reduced motion: no animation is used on this page.

## UI criteria
- UI-1 (AC-1, FR-31): Given `/about`, when it renders, then it shows H1 "About", the intro line, and the three section headings with the paragraph text exactly as in Content, including the agentic coding workflow sentence. Test: Jest + Testing Library.
- UI-2 (AC-2, FR-31): Given the exploring section, when it renders, then it lists exactly four topics with their question lines, in the order shown. Test: Jest.
- UI-3 (AC-3, FR-32, BR-12): Given the side column, when it renders, then "Who's behind it" has LinkedIn and GitHub links, and "Setup" has exactly four rows (Machine, Model serving, Containers, Coding) with the values in Content and nothing else. Test: Jest; address scan of the data module.
- UI-4 (AC-4, BR-10): Given the page text, when scanned, then no first-person "I" or "my" appears and no real personal name appears. Test: Jest.
- UI-5 (AC-5, FR-34): Given 1280 px, when the page is scrolled, then the side column stays in the viewport; given 360 px, then it sits below the essay in one column. Test: Playwright at both widths; Jest class check.
- UI-6 (AC-6, FR-40, NFR-19): Given 1280 px and 360 px, when the page loads, then `document.documentElement.scrollWidth` does not exceed the viewport width. Test: Playwright.
- UI-7 (AC-7, NFR-20): Given the page, when axe and Lighthouse run, then axe has no violations, Lighthouse accessibility is at least 90 and text on accent fills is at least 4.5:1. Test: axe in Playwright; Lighthouse run.
- UI-8 (AC-8, FR-33 — Could): not built — deferred to US-32 (OQ-6). The side column contains the "Who's behind it" and "Setup" boxes only; no "Latest" line or "All logs →" link renders and no gap remains. AC-8 is a Could and must not block the story. When built in US-32: it shows "[Entry title]" twice and "All logs →" linking to `/logs`, from placeholder data with no network request. Test: n/a in this story (absence can be asserted in the UI-3 side-column test).
- UI-9 (AC-1, FR-40): Given "About" in the nav, when `/about` is open, then it is the active entry with `aria-current="page"`. Test: Jest / Playwright.
- UI-10 (AC-10): Manual (user): Given the dev server, when the owner opens `/about` at 1280 px and 360 px, then it looks as in `docs/ux/wireframes/US-30-about-page.html`.

## Decisions (resolved from open questions)
- OQ-1: Confirmed by the owner (2027-01-02). Story wins: the phone layout shows each topic's question line, as required by AC-2 (the phone wireframe frame omits them; the frame stays as reference only).
- OQ-2: Confirmed. Story wins: full Setup labels (Machine, Model serving, Containers, Coding) and values at all widths.
- OQ-3: Confirmed. The side column sticks below the fixed header at `top: 88px` (not the wireframe's 16 px).
- OQ-4: Confirmed. No About-specific tab title or description; the shell default applies.
- OQ-5: Resolved by the OQ-6 decision. The placeholder entry-title links are not built in this story, so no link target was needed.
- OQ-6: Decided. The owner chose to skip the optional "Latest" placeholder line in US-30; it comes with the real Latest-from-Logs work (US-32). The side column contains the "Who's behind it" and "Setup" boxes only. AC-8 is a Could and must not block the story.
- OQ-7: Confirmed. The side column social icons use the same 40 px hero-style icons as US-28.

## Open questions
None.

## Change log
| Date | Change |
|---|---|
| 2027-01-02 | Initial draft |
| 2027-01-02 | Owner answers applied: OQ-1 to OQ-7 resolved and moved to Decisions; the optional "Latest" line (FR-33, Could) is deferred to US-32, so the side column holds the two boxes only and the F-8 flow, states, interactions, navigation, responsive order, focus order and UI-8 were updated accordingly; no open questions remain. Wireframe unchanged. |
