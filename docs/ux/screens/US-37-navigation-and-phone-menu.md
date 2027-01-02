# US-37 screen: Navigation and phone menu

Status: approved

## Story and traceability
- Story: `docs/product/stories/US-37-navigation-and-phone-menu.md` (Status: approved)
- FRs: FR-26 (three entries, data open to later `children`), FR-41 (phone menu with current page highlighted). BR-13. NFR-19 (no page-level horizontal scroll), NFR-20 (accessibility).
- Components: CMP-9 (layout and header), CMP-12.
- Flows: F-8 below (new; `docs/ux/flows.md` is approved and not edited). Screens: SCR-N1 (header navigation, wide) and SCR-N2 (phone menu). Both are regions of the shell in `docs/ux/screens/US-28-site-shell-brand-accent-footer.md` (SCR-S1); the brand, colours, footer and floating controls are defined there and are not repeated.
- Baseline: `docs/ux/design-system.md` and `docs/ux/tokens.json` (approved), the final design in `frontend/wireframes/site-wireframe.html` (sections 1 and 5), and the current `Layout.tsx` (menu button below `xl`, Escape closes, current item has `aria-current`).
- Interview: none. The story and wireframe answer the layout; assumptions are in Open questions.

### F-8 Visitor moves between pages
```mermaid
flowchart TD
  A([Visitor on any page]) --> B{Viewport 1280 px or wider?}
  B -- Yes --> C[Header shows Home, About, Logs]
  B -- No --> D[Header shows menu button]
  D --> E[Activate button: menu opens]
  E --> F{Next action}
  F -- Choose an entry --> G[Menu closes, page opens]
  F -- Press Escape --> H[Menu closes, focus on button]
  F -- Activate button --> H
  C --> G
```

## Screens

### SCR-N1: Header navigation (1280 px and wider)
- Purpose: let the visitor reach Home, About and Logs from any page.
- Layout: inside the header (brand left, as in SCR-S1), at the right: a list of exactly three text links in this order: **Home**, **About**, **Logs**. Gap between entries 28 px. Nav font (Poppins) 15 px, weight 400, colour `color.text`.
- Current page: text in `color.primary` and a 25 px by 2 px underline in `color.primary`, 6 px under the text, with `aria-current="page"`. Only one entry is current.
- Hover: text `color.primary`; the 25 px underline grows in (200 ms) on non-current entries.
- Current-page rule: Home is current only on `/`; About on `/about`; Logs on `/logs` (and any path under it).
- No sub menu and no caret. The data shape may allow `children` later; nothing is drawn for it.
- No menu button is visible and the button is not in the tab order.

### SCR-N2: Phone menu (below 1280 px)
- Purpose: the same three entries on narrow screens.
- Closed: the entries are not rendered visibly and are not reachable by Tab or by screen reader. Only the menu button shows at the right of the header: a 32 px "three bars" icon inside a 44 px by 44 px target, colour `color.text`.
- Open: the button icon becomes a close (x) icon. A panel opens below the header, right-aligned to the gutter, 256 px wide (at 360 px: gutter 16 px each side, so the panel is at most the viewport width minus 32 px), surface `color.surface`, 1 px `rgba(255,255,255,0.1)` border, 6 px radius, 8 px vertical padding. It holds a vertical list of three entries: Home, About, Logs. Each entry is a full-width link, 44 px high, 20 px left padding, Poppins 17 px weight 500, `color.text`.
- Current page: the entry's text is `color.primary` **and** a 3 px bar in `color.primary` on its left edge, plus `aria-current="page"`. Only one entry is highlighted (colour alone is not the cue).
- Hover (pointer): text `color.primary`.
- Panel is on top of page content (above the header's translucent background) and does not move the page.

## Content and microcopy
| Where | Text |
|---|---|
| Entry 1 | Home (`/`) |
| Entry 2 | About (`/about`) |
| Entry 3 | Logs (`/logs`) |
| Navigation landmark name | Main |
| Menu button accessible name | Menu (see OQ-2) |
| Removed entries | Technical Skill, Framework, Resume, Portfolio must not appear in the header or the menu |

## Components
From the design-system inventory: none apply directly (no inventory item is a navigation link or a disclosure). Proposed, flagged for the owner:
- **NEW-3 Nav link**: states D text colour; H primary colour (+ underline on wide); F white focus ring (`color.focusRing`, 2 px, 2 px offset, as decided in US-28 OQ-1); X n/a; E n/a; L n/a; plus "current" (primary colour plus underline or left bar, `aria-current`).
- **NEW-4 Menu button**: icon-only button, 44 px target; D icon in text colour; H icon in `color.primaryHover`; F white focus ring; X n/a; E n/a; L n/a; "open" shows the close icon and `aria-expanded="true"`.
- The panel reuses the Card look (surface fill, border, radius) from the inventory; it is not a modal.
Icons: Heroicons outline `Bars3Icon` and `XMarkIcon` (already in the project), `aria-hidden`.

## States
| State | SCR-N1 (wide) | SCR-N2 (phone) |
|---|---|---|
| Loading | Renders at once (static export) | Renders at once, closed |
| Empty | n/a | n/a |
| Error | n/a | n/a |
| Success | Three entries, current one marked | Closed by default; open shows three entries, current one marked |
| Open / closed | n/a | Closed: bars icon, `aria-expanded="false"`. Open: x icon, `aria-expanded="true"` |
| Disabled | n/a | n/a |
| Link target missing | `/about` and `/logs` show the not-found page until US-30 and US-31 merge; the links themselves stay enabled | same |

## Interactions
| Event | Result |
|---|---|
| Activate menu button (click, tap, Enter, Space) | Toggles the panel open or closed; the icon and `aria-expanded` follow |
| Activate an entry | Navigates to its path; the panel closes |
| Press Escape while the panel is open | Panel closes and focus returns to the menu button |
| Viewport grows to 1280 px or wider while the panel is open | Panel state resets to closed and the wide navigation shows |
| Route changes by any other means (browser back) | Panel closed |
| Click or tap outside the panel | Not specified by the story; see OQ-3 |

## Navigation
- From: every page (the header is shared). To: `/`, `/about`, `/logs`. The brand link to `/` is defined in SCR-S1. The four old pages (`/skill`, `/framework`, `/resume`, `/portfolio`) are no longer linked (they are deleted in US-33).

## Responsive behaviour
- 1280 px and wider: SCR-N1 (inline entries). 360 px to 1279 px: SCR-N2 (button and panel). Assumed breakpoint is the existing one (`xl`, 1280 px); see OQ-1.
- At 360 px: brand 24 px on the left, 44 px menu button on the right, panel within the 16 px gutters. No page-level horizontal scroll at 360 px or 1280 px (NFR-19); the panel never exceeds the viewport width.
- Text enlarged to 200 %: entries wrap inside the panel without clipping; the panel grows downward.

## Accessibility
- Structure: `<nav aria-label="Main">` around the list and the button, as today. The list is a real `ul` of links.
- Focus order: brand, then on wide: Home, About, Logs; on phone: menu button, then (when open) Home, About, Logs. Closed entries are not focusable.
- Keyboard: Enter or Space on the button toggles; Tab moves through the entries; Enter follows a link; Escape closes and returns focus to the button. No focus trap (the panel is not modal).
- Button: has an accessible name and `aria-expanded` (and `aria-controls` pointing to the list). Its name stays the same whether open or closed so the state is announced once (OQ-2).
- Current page: `aria-current="page"` on exactly one entry, with a visual cue that is not colour only (underline on wide, left bar on phone).
- Focus ring: 2 px `#fafafa`, 2 px offset, not clipped by the panel (the panel has 8 px padding) and not hidden behind the fixed header.
- Contrast: `#ff5c5c` on the panel surface `#1a1a1a` 5.8:1; on page black 6.9:1; `#fafafa` text on surface 16.7:1. The underline and the bar meet 3:1.
- Targets: phone entries and the button are 44 px; wide entries are text links with at least 24 px clickable height (15 px text plus padding).
- Announcements: none beyond the native name, state and link semantics; no live region.
- Reduced motion: the underline and the panel appear without animation.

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

## Open questions
- OQ-1: Breakpoint. The story keeps the existing breakpoint (menu button below 1280 px). With only three entries the inline navigation would also fit from 768 px (`md`). Assumed: keep 1280 px as the story says. Owner may choose 768 px, which would need a one-line change in the story.
- OQ-2: The button currently says "Open menu" or "Close menu" and also sets `aria-expanded`, so a screen reader hears the state twice. Proposed: one fixed name "Menu" with `aria-expanded`. Existing tests that look for "Open menu" would change. Owner to confirm.
- OQ-3: Click or tap outside the panel to close it is not in the story. Assumed: not included (the button and Escape close it). Owner to confirm.
- OQ-4: The focus ring follows the US-28 decision (white ring). The dropdown panel still relies on US-28 being merged first (dependency already in the story).
- OQ-5: The inventory gets two new components (NEW-3 Nav link, NEW-4 Menu button). Owner to approve them as proposals.

## Change log
| Date | Change |
|---|---|
| 2027-01-02 | Initial draft |
