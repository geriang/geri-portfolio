# US-31 screen: Logs placeholder page

Status: draft

## Story and traceability
- Story: `docs/product/stories/US-31-logs-placeholder-page.md` (Status: approved)
- FRs: FR-35 (Logs page), FR-40 (no horizontal scroll). BR-10, BR-11. NFR-19, NFR-20. ADR-8. Component CMP-13.
- Flows: F-8 in `docs/ux/screens/US-37-navigation-and-phone-menu.md` (visitor chooses Logs). No new flow.
- Screen: SCR-L1 Logs page. Shell (header, footer, chat button, scroll-to-top, brand, accent) is defined in `US-28-site-shell-brand-accent-footer.md`; navigation in `US-37-navigation-and-phone-menu.md`. Not repeated here.
- Baseline: `docs/ux/design-system.md`, `docs/ux/tokens.json` (approved), final design `frontend/wireframes/site-wireframe.html` section 5.
- Interview: none (orchestrated run, no questions asked). The story and wireframe answer the layout; assumptions are in Open questions.

## Screens

### SCR-L1: Logs page (`/logs`)
- Purpose: give the Logs navigation entry a sensible destination until real entries exist.
- Layout by region, top to bottom, inside the shared shell:
  1. Header (shell). Logs is the current entry (`aria-current="page"`; accent text and underline on wide, accent text and left bar in the phone menu).
  2. Page title block: 1 px top border `rgba(255,255,255,0.1)`, centred text. Padding 90 px top and 50 px bottom at 1280 px (60 px and 32 px at 360 px, assumed). Contains the `h1` "Logs" (Raleway 700, 38 px; 30 px at 360 px) and the intro paragraph (Roboto 14 px, `color.text`, max width 760 px, 8 px above).
  3. Breadcrumb bar directly under the title block: full-width band `rgba(255,255,255,0.1)`, 14 px vertical padding, content in the page gutter. Text Roboto 15 px weight 600: "Home" (link to `/`), a separator "/" in `rgba(255,255,255,0.3)` (decorative), then "Logs" (current, not a link). 10 px gap.
  4. Body: 48 px vertical padding. One placeholder box: 1 px dashed `#666` border, 8 px radius (`radius.lg`), 40 px vertical and 16 px horizontal padding, centred text "Log entries to come", Roboto 14 px, `color.textMuted`.
  5. Footer, chat button, scroll-to-top (shell).
- Static content: no data fetch, no loading state.

## Content and microcopy
| Where | Text |
|---|---|
| Browser tab title | Logs (assumed, with the site suffix used by other pages) |
| Title (`h1`) | Logs |
| Intro | Notes, experiments, findings and perspectives from running open-source AI on a personal machine. |
| Breadcrumb | Home / Logs |
| Placeholder | Log entries to come |

## Components
- From the inventory: Card look is not used. The placeholder is a plain dashed box (no inventory item; it is static text).
- Reused from the story: page-title pattern (CMP-13 as named in the story) and the shell from US-28 / US-37.
- NEW-5 Breadcrumb (proposed, flagged for the owner): `nav aria-label="Breadcrumb"` with an ordered list; first item a link; last item plain text with `aria-current="page"`. States: D text `color.text`; H link text `color.primary`; F white focus ring 2 px, 2 px offset (`color.focusRing`); X, E, L n/a.
- NEW-6 Empty placeholder box (proposed): static dashed box with muted text; no states.

## States
| State | SCR-L1 |
|---|---|
| Loading | None; static page renders at once |
| Empty | This is the empty state: "Log entries to come" |
| Error | n/a (no request is made) |
| Success | Title, intro, breadcrumb and placeholder shown |
| Disabled | n/a |
| Link hover / focus | "Home" in breadcrumb: primary colour on hover; white focus ring on focus |

## Interactions
| Event | Result |
|---|---|
| Activate "Home" in breadcrumb | Navigates to `/` |
| Activate "Logs" in breadcrumb | Nothing (not a link) |
| Activate header Logs entry while on `/logs` | Stays on the page (shell behaviour) |

## Navigation
- From: header navigation Logs entry (wide and phone menu), direct URL. To: `/` through the breadcrumb, the brand, the Home entry; `/about` through the header.

## Responsive behaviour
- 1280 px: gutter as the shell (max width 1140 px inside 16 px padding), layout as above.
- 360 px: single column, 16 px gutters, smaller title padding and `h1` 30 px. Intro wraps; breadcrumb stays on one line; placeholder box full width within the gutters.
- No page-level horizontal scroll at either width (NFR-19). At 200 % text size, everything wraps and nothing clips.

## Accessibility
- Landmarks: header `banner`, shell `nav` "Main", `main` holding the title, breadcrumb nav and placeholder, footer `contentinfo`. Exactly one `h1` ("Logs").
- Breadcrumb: `nav aria-label="Breadcrumb"` (distinct from "Main"), `ol`; separators are decorative (CSS or `aria-hidden`), so screen readers hear "Home" then "Logs"; current item has `aria-current="page"`.
- Focus order: skip link if the shell has one, brand, header nav (or menu button), "Home" breadcrumb link, then shell floating controls and footer links. The placeholder is not focusable.
- Contrast: `#fafafa` on `#000` 19:1; muted `#a3a3a3` on `#000` 8.6:1; breadcrumb text on the translucent band (about `#1a1a1a`) `#fafafa` 16.7:1; separator is decorative. Breadcrumb link must be distinguishable from the current item by more than colour: the link is underlined (assumed, OQ-2).
- Keyboard: Tab and Enter on the breadcrumb link. No widgets, no traps.
- Announcements: none; no live regions.
- Reduced motion: no animation on this page.

## UI criteria
- UI-1 (AC-1, FR-35): Given `/logs`, when it renders, then the `h1` is "Logs", the intro is the exact sentence above, the breadcrumb reads "Home / Logs" with "Home" linking to `/` and "Logs" not a link, and "Log entries to come" is shown. Test: Jest + Testing Library.
- UI-2 (AC-2, FR-35): Given `/logs`, when it loads, then no network request is made. Test: Playwright request log.
- UI-3 (AC-3): Given `/logs`, when it renders, then header, footer, chat button and scroll-to-top show and exactly one header entry, Logs, has `aria-current="page"`. Test: Testing Library; Playwright.
- UI-4 (AC-4, FR-40): Given `/logs` at 1280 px and 360 px, when it loads, then scroll width equals client width. Test: Playwright.
- UI-5 (AC-5, NFR-20): Given `/logs`, when axe runs, then there are no violations; the breadcrumb nav has a label distinct from the main nav and the current item has `aria-current="page"`. Test: axe in Playwright; Testing Library.
- UI-6 (AC-1): Given the breadcrumb, when a visitor tabs, then "Home" shows a visible 2 px `#fafafa` focus ring and Enter opens `/`. Test: Playwright, or Manual (user).
- UI-7 (AC-7): Manual (user): Given the dev server, when the owner opens `/logs` at 1280 px and 360 px, then it matches `docs/ux/wireframes/US-31-logs-placeholder-page.html`.

## Open questions
- OQ-1: 360 px title paddings (60 px / 32 px) and `h1` 30 px are assumed, following the About phone frame in the wireframe; the Logs phone frame in the wireframe shows only the open menu. Owner to confirm.
- OQ-2: Breadcrumb "Home" underlined to avoid colour-only distinction is assumed; the source wireframe shows no underline. Owner to confirm.
- OQ-3: The wireframe shows the phone Logs frame with the menu open. This file adds a closed phone frame as the primary phone view and keeps the open-menu frame as the reference.
- OQ-4: NEW-5 Breadcrumb and NEW-6 Placeholder box are proposals for the inventory. Owner to approve.
- OQ-5: Tab title text "Logs" assumed; not stated in the story.

## Change log
| Date | Change |
|---|---|
| 2027-01-02 | Initial draft |
