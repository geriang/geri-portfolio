# Design: US-28 Site shell: brand, red accent, footer year and page metadata

Status: draft

## Story and traceability
Story: US-28 (`docs/product/stories/US-28-site-shell-brand-accent-footer.md`). Component: CMP-9 (site shell); also touches CMP-12 (social links). Requirements: FR-23, FR-24, FR-25, FR-28, FR-39, FR-43, BR-9, BR-13. NFRs: NFR-20, NFR-22, NFR-23. ADRs: none new (static export, BR-13). UX: `docs/ux/screens/US-28-site-shell-brand-accent-footer.md` (approved), tokens `color.primary`, `color.primaryHover`, `color.onPrimary`, `color.focusRing`.

## Analysis
Based on: main d3bb890 Merge pull request #107 from geriang/agent/us-37-ux-screens.
- Domain concepts and responsibilities: the shell (CMP-9, `Layout.tsx`) owns brand, nav, footer and floating controls. Brand text comes from `SITE.title` (`src/data/content.ts`). Page metadata lives in `src/app/layout.tsx`. The accent is one theme variable `--color-accent` in `globals.css`. Social links (CMP-12) are `SocialLinks.tsx` with `hero` and `footer` variants.
- Existing code to reuse: `SITE`, `SocialLinks`, Tailwind theme tokens (`bg-accent`, `text-accent`), the forbidden-literal scan pattern in `src/components/activity/__tests__/tokenPurity.test.ts` (walks `src` excluding `__tests__`).
- Impact analysis: `src/app/globals.css` (accent value, new `--color-on-accent`, `--color-accent-hover`, `--color-focus` theme entries, focus rule); `src/app/layout.tsx` (metadata); `src/data/content.ts` (`SITE.title`); `src/components/Layout.tsx` (footer text, `text-black` to `text-on-accent`); `src/components/SocialLinks.tsx` (on-accent, hover); new `src/components/FooterYear.tsx`; tests `Layout.test.tsx` (update), new `FooterYear.test.tsx`, `SocialLinks.test.tsx`, `siteShellScan.test.ts`, `metadata.test.ts`, `contrast.test.ts`; optional Playwright `tests/e2e/site-shell.spec.ts`.
- Coupling and cohesion: the year logic is isolated in one small client component so `Layout` stays unchanged in structure. Nav entries are not touched, so US-37 can edit `Layout.tsx` later with a small merge surface (the footer block and the nav `NAV.map` are separate regions). Other pages use `text-black` on accent fills in `framework/page.tsx` (out of this story's scope: AC-5 names "layout and social links" only); they keep working because `text-black` is not scanned outside those two files.
- Risks: (1) `text-white` on `bg-accent` in `portfolio/page.tsx` (h4 label) becomes lower contrast on the new red (white on #ff5c5c about 2.9:1); it is outside this story's acceptance criteria, so it is recorded as an open question. (2) Hydration warning if the year is rendered on the server with a different value; avoided by design. (3) The global `a { color: accent }` rule now renders red links; intended.

## Use case
| Field | Content |
|---|---|
| Actor | Visitor |
| Goal | See one consistent identity on every page |
| Preconditions | Static export served; JavaScript enabled (without it the footer shows "Copyright Traverser") |
| Main flow | 1. Visitor opens any page. 2. The tab shows title "Traverser". 3. The header shows brand "Traverser" linking to `/`. 4. The footer shows social links and "Copyright Traverser" with a reserved year slot. 5. After hydration the browser sets the current year. 6. Scroll past 100 px shows the scroll-to-top control. |
| Alternative flows | Year unavailable: text stays "Copyright Traverser". Keyboard user tabs: white focus ring. |
| Postconditions | Footer reads "Copyright {year} Traverser"; no "Personal All Rights Reserved" |
| Acceptance criteria | AC-1 to AC-11 |

```mermaid
flowchart LR
    visitor([Visitor])
    subgraph Shell["Site shell (CMP-9)"]
        uc1(["UC-1 See brand and title (FR-23, FR-43)"])
        uc2(["UC-2 See footer year (FR-24)"])
        uc3(["UC-3 Use social links (FR-28)"])
        uc4(["UC-4 Use chat and scroll-to-top (FR-39)"])
    end
    visitor --- uc1
    visitor --- uc2
    visitor --- uc3
    visitor --- uc4
```

## Design
Components and responsibilities:
- `FooterYear` (new, `src/components/FooterYear.tsx`, client): renders the year slot. Initial render (server and first client render) is identical: an inline-block span with `min-w-[4ch]`, `aria-hidden` not needed, containing nothing visible. After mount a `useEffect` reads the year and sets state. The slot is reserved so no layout shift occurs.
- `Layout` (existing): footer line becomes `Copyright <FooterYear /> <strong>Traverser</strong>` using `SITE.title`; `text-black` on the scroll-to-top becomes `text-on-accent`.
- `SocialLinks` (existing): footer variant `bg-accent text-on-accent hover:bg-accent-hover`; hero variant `hover:bg-accent hover:text-on-accent`.
- `globals.css` (existing): `--color-accent: #ff5c5c`; new `--color-accent-hover: #ff7a7a`, `--color-on-accent: #0a0a0a`, `--color-focus: #fafafa`; focus rule `outline: 2px solid var(--color-focus); outline-offset: 2px`; `html { scroll-padding-top: 80px }`.
- `layout.tsx` (existing): `metadata = { title: "Traverser", description: "A personal outlet for thinking out loud about open-source AI." }`.
- `SITE.title` becomes `'Traverser'`.

Interfaces:
- `FooterYear(): JSX.Element`. Input none. Output a span. Error handling: `getCurrentYear(now?: Date): number | null` (exported from `FooterYear.tsx`) returns `new Date().getFullYear()` or `null` if the result is not a finite number or the call throws; the year slot stays empty on `null`.
- Footer text: to keep "Copyright Traverser" as the fallback without a double space, the year slot renders `{year} ` (year then a trailing space) only when known; the slot keeps its reserved width via `min-w` only while the year is unknown, and the whitespace collapses. Text content check: `footer.textContent` normalised to single spaces equals `Copyright 2027 Traverser` or `Copyright Traverser`.

## Patterns
| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Post-mount state (client-only value after hydration) | Year must come from the browser without a hydration mismatch | `FooterYear` | Static year at build (stale, rejected by owner); `suppressHydrationWarning` (hides warnings, rejected by AC-4) | One extra render after load; year absent with JavaScript off (fallback text) |
| Design tokens as theme variables | One accent source for all components | `globals.css` `@theme` | Hard-coded hex per component (rejected by AC-5) | Colour change is one edit |
| Source scan test | Keep forbidden literals out | `siteShellScan.test.ts`, following `tokenPurity.test.ts` | Lint rule (no existing custom rules) | Runs with `npm test` |

## Diagrams
```mermaid
sequenceDiagram
    actor Visitor
    participant Browser
    participant Layout as Layout (existing)
    participant FooterYear as FooterYear (new)
    Visitor->>Browser: open any page
    Browser->>Layout: render static HTML (title Traverser)
    Layout->>FooterYear: render empty year slot
    Browser->>FooterYear: hydrate (same markup, no warning)
    FooterYear->>FooterYear: useEffect reads getCurrentYear()
    FooterYear-->>Visitor: Copyright 2027 Traverser
```

```mermaid
classDiagram
    class Layout {
        <<existing>>
        +Layout(children) JSX
    }
    class FooterYear {
        <<new>>
        +FooterYear() JSX
    }
    class getCurrentYear {
        <<new>>
        +getCurrentYear() number_or_null
    }
    class SocialLinks {
        <<existing>>
        +SocialLinks(variant) JSX
    }
    Layout --> FooterYear : renders
    Layout --> SocialLinks : renders
    FooterYear --> getCurrentYear : calls
```

```mermaid
flowchart TD
    s0([Footer mounts]) --> a1["Render empty reserved year slot"]
    a1 --> a2["Effect runs after hydration"]
    a2 --> d1{"Year readable?"}
    d1 -- Yes --> a3["Show year"]
    d1 -- No --> a4["Keep Copyright Traverser"]
    a3 --> fin([End])
    a4 --> fin
```

## Data model
No schema change. No ER diagram needed. The only data is the constant `SITE.title`.

## Error handling and edge cases
- Year unreadable: fallback text, no wrong year.
- Midnight during an open page: no live update (UX decision).
- Fake clocks at 31 December 23:59 and 1 January 00:00: read once after mount.
- The owner-requested white focus ring replaces the accent outline, see Open questions for scope.

## Security and privacy
No personal data, no network calls, no new dependency. The static export is unchanged (BR-13): no redirect, rewrite or server setting.

## Test strategy
- Jest + Testing Library (jsdom), `jest.useFakeTimers().setSystemTime(...)`, with `console.error` and `console.warn` spied: zero calls, using `hydrateRoot` on server-rendered markup (`renderToString`) to prove no hydration warning (AC-4).
- Metadata test imports `metadata` from `src/app/layout.tsx` (AC-1, AC-2).
- Source scan: walks `src` excluding `__tests__`; forbids `#18d26e`, `Tech Portfolio`, `Personal All Rights Reserved`, and `text-black` in `Layout.tsx` and `SocialLinks.tsx`; asserts `globals.css` contains `--color-accent: #ff5c5c` and `--color-on-accent: #0a0a0a` (AC-5, AC-6).
- Contrast test: WCAG formula over `#0a0a0a`/`#ff5c5c` (at least 4.5) and `#ff5c5c`/`#000000` (at least 3); it prints figures for the PR (AC-7).
- Existing suites (`ChatButton`, `ChatOverlay`, all-pages) run unchanged (AC-9). `npm run build` for AC-10. AC-11 is Manual (user) at 1280 px and 360 px with the dev server.
- Playwright (optional, with a fixed clock via `page.clock`) confirms the footer year in a browser.
- Focus ring: a test reads `globals.css` and asserts the focus rule uses `--color-focus` and not `--color-accent`.

## Deviations from architecture
None. No new component, dependency, store or deployment change.

## Open questions
- OQ-A (scope note for the owner): the white focus ring (UX OQ-1) is not covered by any story acceptance criterion. The spec includes it as its own task and test; the product owner can add an acceptance criterion to the story.
- OQ-B: `portfolio/page.tsx` uses white text on an accent fill and `framework/page.tsx` uses `text-black` on accent fills; both are outside AC-5's "layout and social links" and belong to later page stories (US-30, US-31, US-33). Contrast of white on the new red is about 2.9:1. Not changed here.
- OQ-C: footer social links shown on all widths (UX OQ-2), assumed yes, matches current code.

## Change log
| Change | Reason |
|---|---|
| Initial version | US-28 design |
