# US-6 screen: Activity section with heatmap below the hero

Status: approved

## Story and traceability
- Story: `docs/product/stories/US-6-activity-heatmap-section.md` (Status: approved)
- FRs: FR-1 (section below hero), FR-2 (one cell per day, shaded), FR-3 (empty days visible as empty cells), FR-20 (12-month default)
- NFRs touched by this screen: NFR-1 (size budget — no visual impact), NFR-8 (phone layout, reserved height, no page-level horizontal scroll), NFR-9 (partial; full grid a11y is US-12)
- Flows: F-1 (view activity on page load) — states `ready` and the loading leg of F-1. The failure legs of F-1/F-2 are US-11.
- Screens: SCR-2 (activity section) from `docs/ux/flows.md`, US-6 scope only: heading, intro, day grid. SCR-3 (day details), totals, splits, legend and table (SCR-4) are **not** in this story (US-7/8/9/10/12).
- Baseline: `docs/ux/design-system.md` (approved), `docs/ux/tokens.json` (approved owner set). Copy is the approved OQ-6 set.
- Owner interview for this screen (2026-11-29): single surface card; grid-shaped loading skeleton; early-data note deferred to US-11.

## Screen: SCR-2 (US-6 scope)
- ID: SCR-2. Purpose: show the last 12 months of the owner's AI usage as a day grid, directly below the hero, before/without any interaction.
- Position in page: `frontend/src/app/page.tsx` — inserted as the next sibling after the existing hero `<section>`, above the footer. The hero itself is unchanged.
- Regions (top to bottom), all inside the page gutter (16 px) and the site container (max 1140 px). Section outer padding: 48 px top/bottom on md and up, 32 px below md.

| Region | Content | Geometry (from tokens) |
|---|---|---|
| R1 Card | The only region wrapper: one card, `color.surface` fill, 1 px `color.border`, radius `radius.lg` (8 px) | Card padding: 24 px (`spacing.6`) on md+, 16 px (`spacing.4`) below md |
| R1a Heading | `h2` "AI usage activity" | `font.heading` 700, size `font.size.2xl` (28 px), `3xl` (36 px) from md; line-height `tight` 1.2; colour `color.text`; margin-bottom `spacing.2` (8 px) |
| R1b Intro | Approved OQ-6 intro line (see microcopy) | `font.body` 400 `font.size.base` (16 px), line-height `normal` 1.5, colour `color.text`; max-width 65ch (readability measure, not a spacing token — outside AC-4's colour lint scope); margin-bottom 16 px below md, `spacing.6` (24 px) from md |
| R1c Grid block | Weekday labels + horizontal scroll container holding the day grid | See "Grid geometry" below; fixed height in both states |

### Grid geometry (fine pointer: desktop/tablet mouse)
- Cell 12 px, gap 3 px (`size.heatCellFine` / `size.heatGapFine`), radius `radius.cell` (2 px).
- Layout: columns = weeks, rows = days Sunday→Saturday (A-8). Cell pitch 15 px.
- 7 rows: 7×12 + 6×3 = **102 px**. Month label row above the grid: 16 px band, `font.size.xs` (12 px) caption in `color.textMuted`, gap below 4 px (`spacing.1`).
- **Grid block height is fixed: 16 + 4 + 102 = 122 px** in every state (skeleton and ready). This is the reserved height AC-1/AC-2 assert.
- Weekday labels ("Mon", "Wed", "Fri") sit left of the scroll container in a 32 px column (`spacing.8`) + 4 px gap (`spacing.1`), `font.size.xs` in `color.textMuted`, vertically aligned to rows 2/4/6. They do not scroll.
- Grid content width at 12 months: 53 week columns → 53×15 − 3 = **792 px**; with labels the block needs 32+4+792 ≈ 828 px. At md+ (card inner ≈ 1060 px) it fits with **no inner scroll**; at narrower widths it exceeds the viewport and the container scrolls horizontally (initial position **far right**, most recent week). The page itself never scrolls horizontally (NFR-8). Future days in the last week are not drawn.
- Card inner height at md+ ≈ 44 + 8 + 48 (intro, 2 lines) + 24 + 122 + 48 (padding) = **294 px**; with section padding 96 px, the whole section reserves ≈ **390 px**. Tests may assert `section ≥ 390px` at ≥768 px wide, fine pointer.

### Grid geometry (coarse pointer: touch, from 360 px viewport up)
- Cell 20 px, gap 4 px (`size.heatCellCoarse` / `size.heatGapCoarse`); pitch 24 px; 7 rows = 164 px; grid block height **fixed at 184 px** (16 + 4 + 164).
- At 360 px viewport: gutter 16×2, card padding 16×2, labels 32+4 → scroll viewport ≈ 260 px ≈ 10 columns visible; initial scroll far right. No page-level horizontal scroll (NFR-8).
- Cells are not yet tappable targets in US-6 (tap-to-pin arrives in US-7); the 20 px sizing ships with US-6 so geometry never changes.

## Content and microcopy (approved OQ-6 set — no additions)
| Where | Text |
|---|---|
| Heading (h2) | AI usage activity |
| Intro | A daily record of how much I work with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time. |
| Loading (visually hidden) | Loading activity… |
| Anything else | **Nothing.** No legend (US-12), no totals (US-8), no last-updated line (see OQ-U6-2), no early-data note (US-11), no per-day text (US-7). |
| Container label (proposed) | AI usage activity calendar grid, scroll horizontally — pending owner approval (OQ-U6-4) |

Numbers, dates or names must never be rendered in US-6; cells carry no visible text (AC-6).

## Components (all from the approved inventory — no new components)
| Component | Use here | States used in US-6 |
|---|---|---|
| Card (R1) | Section wrapper | default, loading (holds skeleton) |
| Heatmap grid | Day grid | loading (skeleton), ready |
| Heat cell | One day | levels 0–4; no hover/focus states yet (US-7/US-12) |
| Skeleton | Month bars + placeholder cells while pending | loading (pulse unless reduced motion) |

Not used in US-6 (later stories): tooltip, day panel, legend, meter row, table, notice, button, select, toggle, chip, spinner.

### Intensity mapping (visual contract)
- Shade = quartiles of non-zero days (input+output tokens) in view; tokens `color.heat.level0…level4`; same bucket ⇒ same hex, read only from the tokens module (AC-4, no hardcoded hex).
- Level 0 (`#2e2e2e`) for days with no rows — the client fills absent days (FR-3).
- Fewer than 4 active days ⇒ rank assignment so every active day is ≥ level 1 (design-system §6).
- Month and weekday labels: `color.textMuted`, `font.size.xs`. Grid area sits on the card `color.surface`; cells have no borders (design-system §2).
- Skeleton cells: `color.surfaceRaised` blocks at exact cell size and pitch, 200 ms opacity pulse (`motion`), none under `prefers-reduced-motion`.

## States (SCR-2, US-6 slice)
| State | Trigger | What the user sees |
|---|---|---|
| loading | From first paint until the single `/activity` response arrives | R1a heading, R1b intro visible; grid block (122/184 px) holds skeleton: muted month bars + full rows of `surfaceRaised` cells; visually hidden "Loading activity…"; no layout shift |
| ready (data) | Response arrived, ≥1 row | Real cells at levels 0–4; month/weekday labels; scroll parked at the most recent week |
| ready (all-empty payload) | Response OK, zero rows | Grid renders all level-0 cells. No message yet — empty-state copy ships with US-11 |
| pending-failed (interim) | Request failed/timed out (US-11 not merged) | Section stays exactly as loading with no notice and no retry — accepted interim state (sprint-3 exit notes); replaced by US-11 notices |
| error | n/a in US-6 (no user-triggerable error; US-11) | — |
| disabled | n/a (no controls in US-6) | — |
| success | = ready (data) | as above |

## Interactions (event → result)
| Event | Result |
|---|---|
| Page load | One `GET {NEXT_PUBLIC_API_URL}/activity` (no client-sent `from`/`to`, no polling, no retry loop — AC-5); skeleton painted before the fetch resolves (AC-2) |
| Response arrives | Skeleton is replaced in place; zero geometry change (AC-1); labels render; container scrolls to far right once |
| Horizontal wheel/trackpad or touch drag over the grid block | Grid scrolls within its own container; page itself never scrolls sideways (NFR-8) |
| Tab reaches the grid block | The scroll container is focusable (`tabindex="0"`; proposed label "AI usage activity calendar grid, scroll horizontally" — pending owner approval, OQ-U6-4). Wheel/trackpad and touch drag scroll it. Arrow-key scrolling is **not** native on a focused overflow container in all browsers; a key handler ships with US-12's roving grid (do not claim WCAG 2.1.1 at container level before then) |
| Hover, tap, click on a cell | **Nothing in US-6** (US-7 adds preview/pin; US-6 must not show anything per-cell) |
| Response never fails-processed | Section remains in placeholder silently until US-11 (no console errors, NFR-4 posture) |

## Navigation
| From | Action | To |
|---|---|---|
| SCR-1 hero | Scroll down | SCR-2 (this screen) |
| SCR-2 | — | No outbound navigation; nothing changes the URL (flows.md) |

## Responsive behaviour
- <768 px (incl. 360 px): section padding 32 px, card padding 16 px, heading 28 px; coarse-pointer sizing applies on touch devices from any width; grid block fixed at 184 px.
- ≥768 px: heading 36 px, card padding 24 px, grid block 122 px (fine pointer) — content fits the 1108 px container without inner scroll; scroll container still present and starts at far right for consistency.
- 200 % text zoom: intro wraps; grid geometry is token-fixed and does not grow; no page-level horizontal scroll (design-system §8.12 two-dimensional exception applies to the grid container only).

## Accessibility (US-6 slice of the 2.2 AA commitment)
- `<section aria-labelledby="activity-heading">` + the `h2`; no heading-level skips; landmarks unchanged elsewhere.
- Loading text is visually hidden but announced once via `role="status"` on the loading wrapper.
- Scroll container: `tabindex="0"` + proposed label (OQ-U6-4) so it is reachable by keyboard; wheel/touch scroll natively, arrow-key scroll ships with US-12's key handler (WCAG 2.1.1 container-level parity is claimed only from US-12). Cell-level arrow-key navigation, cell names and the table alternative are US-12 (declared out of scope by the story).
- Colour-only risk is accepted for US-6 (cells carry no meaning beyond "more/less", legend and text values arrive in US-7/US-12); heat levels 1–4 hold ≥3:1 against `color.surface`; level 0 exemption per flows OQ-3.
- Focus ring for the scroll container: 2 px `color.focusRing`, 2 px offset (design-system §8.4).
- `prefers-reduced-motion`: no skeleton pulse, instant final scroll.

## UI criteria (Given/When/Then; each traced and verifiable)
| ID | Criterion | Traces to | Verification |
|---|---|---|---|
| UI-1 | Given the home page renders and the fetch is still pending, when the document is inspected, then the section exists after the hero with heading, intro and the skeleton at the fixed grid-block height (122 px fine / 184 px coarse), and content below the section holds its y-position. | US-6/AC-1, AC-2 (FR-1, NFR-8) | RTL/Playwright (deferred fetch + hero footer y-compare) |
| UI-2 | Given the 12-month fixture payload, when the response arrives, then exactly one cell per calendar day of the served range renders in week columns Sunday→Saturday, `data-day="YYYY-MM-DD"` attributes equal the payload's `day_local` set in order, absent days render as level 0. | US-6/AC-3 (FR-2, FR-3, FR-20, BR-4) | RTL cell-count + attribute test |
| UI-3 | Given the same payload, when cells paint, then every cell's background is one of the five `color.heat.*` values read from the tokens module, equal-bucket days share the exact value, and no component contains a hex literal. | US-6/AC-4 (FR-2, NFR-9) | Unit bucket-mapping test + lint/review scan |
| UI-4 | Given `NEXT_PUBLIC_API_URL` set, when the page loads, then exactly one `GET {origin}/activity` fires with no client `from`/`to`, no timers, no retry; home client JS stays within +30 KB gzipped of baseline. | US-6/AC-5 (NFR-1) | fetch-mock count + size report |
| UI-5 | Given marker strings in unexpected payload fields, when the section paints, then the DOM contains only the heading, intro, hidden loading text and day cells — no markers, no per-day text, no other copy. | US-6/AC-6 (FR-1, NFR-9, BR-1) | RTL marker scan of container HTML |
| UI-6 | Given a 360 px viewport with touch emulation, when the section is shown, then the page has no horizontal scroll, the grid container starts scrolled to the far right, and its height is the fixed coarse value. | US-6/AC-1, AC-3 (NFR-8) | Playwright 360 px |
| UI-7 | Given `prefers-reduced-motion: reduce`, when the section loads, then the skeleton cells never pulse and the final scroll to the right edge is instant. | design-system §7 (Motion) | Playwright emulation |
| UI-8 | Given the story branch running with a seeded scratch DB, when the owner opens `http://localhost:3000` and compares with the wireframe, then the section appears under the hero, recent usage is shaded and older months are empty, matching this mockup. | US-6/AC-7 | Manual (user) |

## Open questions
| ID | Question | Suggested default |
|---|---|---|
| OQ-U6-1 | The focusable scroll container ships `tabindex="0"` now; US-12 replaces plain container scrolling with roving-grid keyboard navigation (incl. the arrow-key handler). Confirm US-12 owns removing/absorbing this container behaviour. | US-12 absorbs it. |
| OQ-U6-2 | The "Last updated …" line (FR-18) belongs on this section per the copy set, but US-6's AC-6 limits content to heading + intro. Which story renders it? Not named in US-6/7/8; backlog lists FR-18 under US-4/US-11/US-14. | Ship with US-11 (notices); owner to pin. |
| OQ-U6-3 | Skeleton month bars: placeholder bars are drawn above the months the final grid will use once known; before the response, a uniform bar every 4 columns. Confirm placeholder detail is acceptable (cosmetic only). | Accept. |
| OQ-U6-4 | Proposed screen-reader label for the scroll container: "AI usage activity calendar grid, scroll horizontally". It is outside the approved OQ-6 copy set — owner sign-off required before implementation (UI-5's marker scan compares against it). | Use as proposed. |
| OQ-U6-5 | Two deviations from the design-system §5 inventory states, chosen for US-6's reserved-height requirement and agreed in the owner interview: (a) loading shows grid-shaped skeleton (month bars + raised cells) instead of "level-0 cells with slow pulse"; (b) the scroll container carries its own focus ring until US-12's roving focus. The baseline files are owner-owned, so this spec cannot self-approve. | Owner approves (a) and (b), or the implementer reverts to inventory states. |

## Change log
| Change | Reason |
|---|---|
| Initial version | Screen spec for US-6 from the approved baseline + owner answers (single card, grid-shaped skeleton, note deferred) |
| Review round 1 | Reviewer FIX verdict: arrow-key-scroll claim corrected (key handler is US-12), container label moved to proposed copy pending owner sign-off (OQ-U6-4), label column snapped to `spacing.8` (32 px, was non-token 28 px), md+ no-inner-scroll wording fixed, OQ-U6-2 default now US-11 per backlog FR-18 coverage, baseline-state deviations surfaced as OQ-U6-5 |
| Round 2 | Owner set Status: approved (2026-11-30); OQ-U6-1..5 stand as recorded — approval read as accepting the suggested defaults. |
