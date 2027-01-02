# Design: US-37 Navigation and phone menu

Status: draft

## Story and traceability
Story: US-37 (`docs/product/stories/US-37-navigation-and-phone-menu.md`). Component: CMP-9 (site shell, header and menu); CMP-12 is listed by the story but no social-link code changes. Requirements: FR-26, FR-41, BR-13. NFRs: NFR-19, NFR-20. ADRs: none new (static export). UX: `docs/ux/screens/US-37-navigation-and-phone-menu.md` (approved), wireframe `docs/ux/wireframes/US-37-navigation-and-phone-menu.html`, tokens `color.primary`, `color.primaryHover`, `color.focusRing`.

## Analysis
Based on: main ee2e125 Merge pull request #108 from geriang/agent/us-28-site-shell-brand-accent-footer.
- Domain concepts and responsibilities: `NAV` (in `src/data/content.ts`) is the single list of header entries. `Layout.tsx` (CMP-9) renders the header, the wide inline list, the phone menu button and the panel, and owns the open or closed state.
- Existing code to reuse: the existing menu state, Escape listener, `aria-current` logic, `xl:` breakpoint classes, `Bars3Icon` and `XMarkIcon`, the global white focus rule from US-28 (`a:focus-visible, button:focus-visible` in `globals.css`), and `usePathname`.
- Impact analysis: `src/data/content.ts` (new `NavItem` type, new `NAV`); `src/components/Layout.tsx` (nav region only); `src/components/__tests__/Layout.test.tsx` (update: the "Resume" assertion goes); new tests `src/data/__tests__/nav.test.ts`, `src/components/__tests__/LayoutNav.test.tsx`; new `tests/e2e/navigation.spec.ts`. `NAV` is imported only by `Layout.tsx`. The four old pages stay but become unlinked (US-33 deletes them).
- Coupling and cohesion: the change stays inside the existing nav block of `Layout.tsx`; the footer, brand and floating controls changed by US-28 are not touched, so the merge surface is small. A `children` field is data only; no code reads it.
- Risks: (1) pathname matching. Current code uses `startsWith`, which is right for `/logs/...` but `/about` would also match `/about-x`; use an exact-or-segment rule. (2) Existing tests and any e2e that look for "Open menu" or "Close menu" break by design (fixed name "Menu"); grep found none in `tests/e2e` but the spec adds a task to re-check. (3) Focus ring on the panel links must not be clipped: the panel has 8 px padding and no `overflow-hidden`. (4) The closed list is `hidden` (display none), so it is neither focusable nor read by screen readers, as required. (5) `/about` and `/logs` show the not-found page until US-30 and US-31 merge; accepted in the story.

## Use case
| Field | Content |
|---|---|
| Actor | Visitor |
| Goal | Reach Home, About or Logs from any page on any device |
| Preconditions | Static export served; any page open |
| Main flow | 1. At 1280 px or wider the header shows Home, About, Logs, the current one marked. 2. Below 1280 px the header shows only the menu button. 3. Visitor activates the button; the panel opens with the three entries and the button shows `aria-expanded="true"`. 4. Visitor activates an entry; the page opens and the panel closes. |
| Alternative flows | Escape while open: panel closes, focus returns to the button. Button activated again: panel closes. Viewport grows to 1280 px while open: panel state resets to closed. Route changes (for example browser back): panel closed. Click outside: nothing (not specified, assumed no). |
| Postconditions | Panel closed after navigation; exactly one entry has `aria-current="page"` on the three known paths |
| Acceptance criteria | AC-1 to AC-9 |

```mermaid
flowchart LR
    visitor([Visitor])
    subgraph Shell["Site shell (CMP-9)"]
        uc1(["UC-1 Use header navigation (FR-26)"])
        uc2(["UC-2 Use phone menu (FR-41)"])
        uc3(["UC-3 See current page (FR-41)"])
    end
    visitor --- uc1
    visitor --- uc2
    visitor --- uc3
```

## Design
Components and responsibilities:
- `NavItem` type and `NAV` (existing file `src/data/content.ts`, changed): `NAV` is `NavItem[]` with exactly Home `/`, About `/about`, Logs `/logs`. The type is checked by `tsc`.
- `isCurrent(pathname, href)` (new, exported helper in `src/data/content.ts` or a small `src/components/navCurrent.ts`; the spec uses `src/components/navCurrent.ts` to keep data free of logic): pure function. `/` is current only when `pathname === '/'`; any other href is current when the pathname equals it or starts with it followed by `/`.
- `Layout` (existing, nav region changed): keeps `menuOpen` state and the `xl:` classes. Changes: button label fixed to "Menu"; `aria-controls="site-menu"` on the button and `id="site-menu"` on the `ul`; Escape handler also returns focus to the button through a `useRef`; a `useEffect` on `pathname` closes the panel; a `matchMedia('(min-width: 1280px)')` listener closes it when the viewport grows to `xl`; current entry on phone gets a 3 px left bar (`before:` pseudo element or a span, hidden at `xl:`) plus accent text. The nav `ul` does not render `children`.
- Closing on entry click stays (existing `onClick`).

Interfaces:
- `interface NavItem { href: string; label: string; children?: NavItem[] }`. `export const NAV: NavItem[]`. No runtime errors; a wrong shape fails compilation.
- `isCurrent(pathname: string | null, href: string): boolean`. A null pathname returns false.
- Menu button: `<button type="button" aria-label="Menu" aria-expanded={menuOpen} aria-controls="site-menu">`. Its name never changes.
- Escape: while open, `keydown` Escape sets `menuOpen` false and calls `buttonRef.current?.focus()`.

## Patterns
| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| No pattern needed for the menu | A three-entry disclosure with local state | `Layout.tsx` | Extract a `Header` component (a larger diff in a file US-28 just changed; rejected for now) | Minimal merge surface; the header stays inside `Layout` |
| Data-driven rendering (existing convention) | One list drives wide and phone navigation | `NAV.map` | Hard-coded links | Adding `children` later needs no data migration |
| Pure helper | Current-page rule testable without rendering | `navCurrent.ts` | Inline expression (as today, untested) | One more tiny file |

## Diagrams
```mermaid
sequenceDiagram
    actor Visitor
    participant Button as Menu button (existing)
    participant Layout as Layout (existing)
    participant Panel as Nav list (existing)
    Visitor->>Button: activate (click, Enter, Space)
    Button->>Layout: toggle menuOpen
    Layout->>Panel: show list, set aria-expanded true
    Visitor->>Panel: press Escape
    Panel->>Layout: keydown Escape
    Layout->>Button: close panel and focus button
    Visitor->>Panel: activate entry
    Panel->>Layout: route changes
    Layout->>Panel: pathname effect closes panel
```

```mermaid
classDiagram
    class NavItem {
        <<new>>
        +href string
        +label string
        +children NavItem[] optional
    }
    class NAV {
        <<existing>>
        +NavItem[] three entries
    }
    class isCurrent {
        <<new>>
        +isCurrent(pathname, href) boolean
    }
    class Layout {
        <<existing>>
        -menuOpen boolean
        -buttonRef
    }
    NAV --> NavItem : array of
    NavItem --> NavItem : children optional
    Layout --> NAV : reads
    Layout --> isCurrent : calls
```

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open : activate button
    Open --> Closed : activate button
    Open --> Closed : Escape (focus to button)
    Open --> Closed : entry chosen or route change
    Open --> Closed : viewport grows to 1280 px
```

## Data model
No schema change. Data delta: `NAV` goes from five entries to three; `NavItem` gains optional `children`. No ER diagram needed.

## Error handling and edge cases
- Unknown or null pathname: no entry is current.
- Home is never current on `/about`; Logs is current on `/logs/anything`.
- Missing `matchMedia` (jsdom): guard with `typeof window.matchMedia === 'function'`.
- Focus returns to the button only on Escape, not on entry activation (the page changes).
- 200 % text: the panel is `w-64 max-w-[calc(100vw-2rem)]`, entries wrap.
- `/about` and `/logs` lead to not-found until US-30 and US-31 merge; links stay enabled.
- Reduced motion: keep the underline transition behind `motion-reduce:transition-none`.

## Security and privacy
No personal data, no network calls, no new dependency. Static export unchanged (BR-13): no redirect, rewrite or server setting.

## Test strategy
- Jest data test (`nav.test.ts`): `NAV` labels and hrefs equal Home `/`, About `/about`, Logs `/logs` in order; none of the four old labels; an item with `children` compiles (type check through ts-jest) and a sample with and without `children` is accepted (AC-1, AC-6, AC-7).
- Jest helper test for `isCurrent` (AC-3).
- Testing Library `LayoutNav.test.tsx`, mocking `next/navigation` `usePathname`: wide list links in order (AC-1); button named "Menu" with `aria-expanded` false and entries hidden (jsdom does not apply Tailwind, so the closed check asserts the `hidden` class on the list and that the list is not exposed; the real visibility is checked in Playwright); click opens and click closes (AC-2); per path `/`, `/about`, `/logs` exactly one `aria-current="page"` on the matching link (AC-3); keyboard with `userEvent`: Tab reaches button, Enter and Space toggle, Escape closes and the button has focus, `aria-controls` matches the list id (AC-4); old four names absent closed and open (AC-7); `children` data renders nothing extra (AC-6).
- jest-axe on the header in both states (extra to Playwright, cheap).
- Playwright `navigation.spec.ts` (written; may not run in every environment): at 1280 px three visible links and no visible button; at 360 px list hidden, button toggles the list; `scrollWidth <= clientWidth` on `/` at both widths; axe (vendored `axe-core` via `addScriptTag`, as in `filters.spec.ts`) on `header` with zero violations in both states (AC-1, AC-2, AC-4, AC-5).
- `npm run build` and a diff review for AC-8. AC-9 is Manual (user).
- UI-8 (focus ring): style check that the `globals.css` focus rule uses `--color-focus` (already tested by US-28) plus Manual (user).
- Mocked: `usePathname` only.

## Deviations from architecture
None. No new component, dependency, store or deployment change.

## Open questions
- None blocking. The approved UX screen assumptions apply: breakpoint stays at 1280 px (OQ-1), fixed name "Menu" (OQ-2), no click-outside (OQ-3), white focus ring (OQ-4), new components NEW-3 and NEW-4 styling handled inline, not as separate components.

## Change log
| Change | Reason |
|---|---|
| Initial version | US-37 design |
