# US-28 screen: Site shell (brand, red accent, footer, metadata)

Status: approved

## Story and traceability
- Story: `docs/product/stories/US-28-site-shell-brand-accent-footer.md` (Status: approved)
- FRs: FR-23 (brand), FR-24 (footer year), FR-25 (red accent), FR-28 (social links), FR-39 (chat button, scroll-to-top), FR-43 (tab title and description). BR-9, BR-13. NFR-20, NFR-22, NFR-23.
- Components: CMP-9, CMP-12 (architecture).
- Flows: no flow in `docs/ux/flows.md` covers the shell. This screen adds one: **F-7 Visitor opens any page and sees the shell** (below). The shell is part of every page, so it adds no SCR ID to the inventory other than SCR-S1 below.
- Baseline: `docs/ux/design-system.md` (approved), `docs/ux/tokens.json` (approved; `color.primary` is already `#ff5c5c`, `color.onPrimary` is `#0a0a0a`), the wireframe `frontend/wireframes/site-wireframe.html` (final design, sections 1 to 5), and the current `Layout.tsx`.
- Interview: none. The wireframe and the story answer layout and copy. Assumptions are in Open questions.

### F-7 Visitor opens any page
```mermaid
flowchart TD
  A([Visitor opens any page]) --> B[Tab title: Traverser]
  B --> C[Header: brand Traverser, nav as today]
  C --> D[Page content]
  D --> E[Footer: social links, Copyright year Traverser]
  E --> F{Scrolled past 100 px?}
  F -- Yes --> G[Scroll-to-top button shown]
  F -- No --> H[Button hidden]
  G --> I[Visitor activates it: page scrolls to top]
```

## Screens

### SCR-S1: Site shell (header, footer, floating controls)
- Purpose: one consistent identity on every page. Changes versus today: brand text, accent colour, footer text, tab title and description. Layout and positions are unchanged.
- Layout by region (top to bottom, 1140 px max container, 16 px gutter):
  1. **Header** (fixed to the top, 15 px vertical padding). Left: brand "Traverser" as a link to `/`, heading font, 700, 30 px (24 px below `md`, as in the wireframe phone frame). Right: the navigation exactly as today (five entries, xl and up; menu button below xl). Entries change in US-37, not here. Background is transparent at the top of the page and `rgba(0,0,0,0.8)` with a soft shadow once scrolled past 100 px (as today).
  2. **Main**: page content (not part of this screen).
  3. **Footer** (hero surface, 30 px vertical padding, centred). Row 1: social icon buttons (LinkedIn, GitHub), 36 px round, accent fill, glyph `#0a0a0a`. Row 2, under a 1 px `rgba(255,255,255,0.1)` divider with 25 px padding: "Copyright {year} **Traverser**" (small text, 14 px; "Traverser" bold).
  4. **Floating controls** (unchanged positions): chat button, and scroll-to-top button fixed bottom-right (15 px from edges), 44 px round, accent fill, arrow `#0a0a0a`. It fades in after 100 px of scrolling.
- Hero social links (home page, existing hero): 40 px round, `rgba(255,255,255,0.1)` fill, white glyph; on hover the fill becomes accent and the glyph becomes `#0a0a0a`.
- Accent use in the shell: active nav text and the 25 px x 2 px underline, footer and scroll-to-top fills, hover fill of hero social buttons, text hover colour of nav links, hover colours. Focus is not an accent use: it is the white design-system ring (OQ-1). The heatmap keeps its own colours from tokens and does not change.

## Content and microcopy
| Where | Text |
|---|---|
| Header brand | Traverser |
| Browser tab title | Traverser |
| Page description (meta) | A personal outlet for thinking out loud about open-source AI. |
| Footer | Copyright {current year} Traverser |
| Footer (removed) | "Personal All Rights Reserved" must not appear |
| Social links (accessible names, unchanged) | LinkedIn, GitHub |
| Scroll-to-top (accessible name, unchanged) | Scroll to top |
| Brand link accessible name | Traverser (the visible text; no extra label) |

Rules: the year is a number with no separators. No "©" symbol (the copy is the approved words).

## Components
From `docs/ux/design-system.md` inventory: none of its components appear in the shell. The shell uses the existing site pieces (CMP-9 layout, CMP-12 social links, chat button). The accent and on-accent values come from tokens `color.primary` and `color.onPrimary`.

Proposed additions to the inventory (flagged, not silently added; owner decides):
- **NEW-1 Footer text line**: a plain text row, no states. Listed only so it is named; it needs no component code beyond markup.
- **NEW-2 Accent-filled icon button** (footer social buttons, scroll-to-top): states D accent fill with `onPrimary` glyph; H `primaryHover` fill; F focus ring; X n/a; E n/a; L n/a. The design system has no icon-only button today.

## States
| State | Header | Footer | Floating controls |
|---|---|---|---|
| Loading | Renders at once (static export) | Year area reserves its width with a hidden placeholder until the browser sets the year; the rest of the line shows at once | Hidden/visible by scroll only |
| Empty | n/a | n/a | n/a |
| Error | n/a | If the browser year cannot be read, the footer shows "Copyright Traverser" (no year) rather than a wrong year | n/a |
| Success | Brand and nav | "Copyright 2027 Traverser" (example) | Chat button always; scroll-to-top after 100 px |
| Disabled | n/a | n/a | n/a |

## Interactions
| Event | Result |
|---|---|
| Activate brand link | Navigate to `/` |
| Scroll past 100 px | Header gets dark translucent background; scroll-to-top fades in (500 ms) |
| Activate scroll-to-top | Smooth scroll to the top (instant under reduced motion) |
| Hover or focus a social button | Fill changes to `primaryHover` (footer) or accent (hero); glyph stays `#0a0a0a` on accent |
| Year changes at midnight on 1 January while the page is open | No live update. The year is read once after load; a reload shows the new year. |
| Footer renders after load | Year appears without a layout shift and without console warnings |

## Navigation
- From: every page. To: `/` (brand link), LinkedIn and GitHub (external, as today), top of page (scroll-to-top). Nav entries are unchanged here and change in US-37.

## Responsive behaviour
- 1280 px: header with brand left and the existing nav right; footer centred with social row then copyright.
- 360 px: brand 24 px, menu button on the right (existing behaviour); footer shows the social row and the copyright line, centred. No page-level horizontal scroll. The wireframe phone frame omits the social row in the footer; this design keeps it because FR-28 requires the links in the footer on every device (see OQ-2).
- Scroll-to-top and chat button do not overlap the footer text at 360 px (footer has 30 px bottom padding; the button is 44 px and fixed, so it may overlap the footer's empty margin but not the copyright text, which is centred).

## Accessibility
- Focus ring: every shell control shows a 2 px `#fafafa` ring with a 2 px offset (about 17:1 on the page and visible on red fills).
- Focus order: brand link, nav (or menu button), main content, footer social links, chat button, scroll-to-top (when visible), as in DOM order today.
- Contrast (computed with the WCAG formula): `#0a0a0a` on `#ff5c5c` 6.5:1; `#ff5c5c` on page `#000000` 6.9:1 and on surface `#1a1a1a` 5.8:1 (active nav text and underline pass 3:1 and 4.5:1); `#ff5c5c` text on the hero surface (about 15 to 16 % lightness, `rgba(15,15,15,0.975)`) is above 6:1. White glyph on accent in hero hover would be 3.0:1, so hover uses `#0a0a0a`.
- Labels: icon-only controls keep their accessible names (LinkedIn, GitHub, Scroll to top). Icons are `aria-hidden`.
- Keyboard: all shell controls are links or buttons and work with Enter and Space. Focus is never hidden behind the fixed header (scroll-padding top of 80 px recommended).
- Announcements: none. The year and brand are static text. Tab title is read by the browser.
- Colour is not the only cue for the active nav item: the underline and `aria-current="page"` remain.
- Reduced motion: no fade or smooth scroll.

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

## Open questions
- OQ-1 (answered 2027-01-02, owner): focus uses the design-system ring (`color.focusRing` `#fafafa`, 2 px, 2 px offset) instead of the accent outline in `globals.css`, because red outlines are hard to see on red-filled controls. The shell's focus outline in `globals.css` changes accordingly. This is a visual change beyond the colour swap; US-28's design step should include it.
- OQ-2: The wireframe's phone footer omits the social icons; FR-28 says the footer keeps them. Assumed: show them on all widths.
- OQ-3 (answered 2027-01-02, owner: ok): footer hover for the accent fill is `color.primaryHover` (`#ff7a7a`, glyph `#0a0a0a`) instead of today's 80 % opacity accent.
- OQ-4 (answered 2027-01-02, owner: ok): the year is read in the browser after load; its width is reserved and it is shown once set.

## Change log
| Date | Change |
|---|---|
| 2027-01-02 | Initial draft |
| 2027-01-02 | Owner answers: OQ-1 white focus ring, OQ-3 and OQ-4 confirmed. Accent section and Accessibility updated. |
