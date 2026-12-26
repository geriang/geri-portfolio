# US-8 screen: Totals and streaks

Status: approved (owner, 2026-12-25)

## Story and traceability
- Story: `docs/product/stories/US-8-totals-and-streaks.md` (Status: approved)
- FRs: FR-6 (totals of input tokens, output tokens, prompts), FR-7 (current and longest streak)
- BRs/NFRs: BR-4 (`day_local`-only grouping, `Asia/Singapore`), NFR-9 (accessible figures, contrast), NFR-11 (no timezone re-derivation)
- Flows: F-1 (view activity on load), F-4/F-5 legs where SCR-2 shows totals and streaks; FR→flow/screen table rows FR-6 and FR-7 (flows.md)
- Screens: extends **SCR-2** (activity section) with the "summary tiles" element of its inventory, placed above the heatmap per the SCR-2 order (heading, intro, … summary tiles, heatmap …). Not a separate screen; no navigation, no URL change.
- Baseline: `docs/ux/design-system.md` (approved) §5 Summary tile, §3 type scale, §8, §9; `docs/ux/tokens.json` (approved owner set). Approved US-6/US-7 screens are the geometry and loading-state conventions.
- Owner interview for this screen (2026-12-25): wrap tiles 2-column below 640 px; full figures via visually hidden spans; block reserved-but-empty during loading (§5 skeleton-bar deviation, matching US-7's R2 rule).
- Story-level spec decisions (owner, 2026-12-25): short form from 10,000 (`18.2k`), period named by the payload's applied `from`/`to` in the heading, exactly 5 tiles (no "Active days" tile — its §9 label stays unused until a story claims it).

## Screen: SCR-2 — totals block region (R0, new)
- ID: SCR-2 (totals block region "R0"). Purpose: state the viewed period's whole-range volume and consistency in one sentence plus five figures, so a visitor never counts cells.
- Position in page: inside the existing single section card (`frontend/src/components/activity/ActivitySection.tsx`), inserted between `.activity-intro` and `.activity-grid-block`. The card itself, heading, intro, grid and details block are unchanged.
- Static presentation only: no controls, no hover/focus/disabled states, nothing focusable, nothing tappable.

### Structure

```
div.activity-totals-block          (fixed height, reserved in every state)
  p.activity-totals-heading        ("18,240 prompts from 1 Dec 2025 to 30 Nov 2026")
  ul.activity-tiles                (list of 5)
    li.activity-tile               ×5 — Input tokens, Output tokens, Prompts,
                                     Current streak, Longest streak
      span.activity-tile-label     (muted, sm)
      span.activity-tile-value     (xl, bold, heading font)
        span[aria-hidden]          short figure, e.g. "18.2k"
        span.visually-hidden       full figure, e.g. "18,240"  (AC-5)
```

### Geometry (all values derived from tokens; tests pin with ±1 px)

| Thing | Rule | Derivation |
|---|---|---|
| Heading | `font.body` 400, `font.size.base` (16 px), line-height 1.5, `color.text`; max-width 65ch | 1 line = 24 px from 640 px; up to 2 lines (48 px) below 640 px |
| Heading margin-bottom | `spacing.3` (12 px) below 640 px; `spacing.4` (16 px) from 640 px | — |
| Tile label | `font.body` 400, `font.size.sm` (14 px), line-height 1.5, `color.textMuted` | 21 px |
| Tile value | `font.heading` 700, `font.size.xl` (22 px), line-height `tight` 1.2, `color.text`, `margin-top: spacing.1` (4 px) | 27 px (26.4 rounded up; pin ±1) |
| Tile height | label + 4 px + value | 52 px |
| Tile row ≥640 px | flex, column-gap `spacing.4` (16 px), one row | block: 24 + 16 + 52 = **92 px** |
| Tile grid <640 px | 2-column grid, column-gap `spacing.4` (16 px), row-gap `spacing.3` (12 px); DOM order fills pairs (in/out, prompts/current, longest) | block: 48 + 12 + 3×52 + 2×12 = **240 px** |
| Block margin-bottom | `spacing.4` (16 px) below md; `spacing.6` (24 px) from md | separates the grid block; constant across states |
| Tile background | none — plain area of the section card | US-6 owner decision "single surface card" overrides §5's per-tile Card wrapper; tiles are borderless label/value pairs inside the one card |

Fixed heights are **per width band, in every state** (loading, ready, empty) — width may change the height; state never does. Layout bands are width-driven (not pointer-driven) so the reserved height is identical for touch and mouse at the same width.

## Content and microcopy (approved §9 set + owner-chosen composition; no new strings)
| Where | Text | Rule |
|---|---|---|
| Totals heading | `18,240 prompts from 1 Dec 2025 to 30 Nov 2026` | `{formatCount(prompts)} prompts from {from} to {to}`; dates as `D Mon YYYY` (no weekday) from static month tables; `from`/`to` are the payload's **applied** metadata values (never wall-clock; when the payload omits them, the applied `resolveRange` values the grid already uses). Singular: `1 prompt from…`; same-day period: `… on 5 Mar 2026`. Full figure in text — headings are never abbreviated. |
| Tile labels | Input tokens · Output tokens · Prompts · Current streak · Longest streak | §9 approved strings, verbatim |
| Token/prompt tile value (visible) | `18.2k` | `< 10,000` full with separators (`9,999`); `10,000–999,999` one-decimal k, trailing `.0` dropped (`10k`, `18.2k`, `999.5k`, `999,999 → 1M`); `≥1,000,000` M with up to two decimals (`1.23M`) |
| Token/prompt tile value (AT) | `18,240` | visually hidden span with the exact `formatCount` figure; the visible span is `aria-hidden="true"` (owner answer 2026-12-25) |
| Streak tile value | `5 days` / `1 day` / `0 days` | never abbreviated; singular `1 day`; no hidden span needed (visible = full) |
| Zero state (AC-4) | heading `0 prompts from … to …`; tiles `0`, `0`, `0`, `0 days`, `0 days` | the literal zero — never blank, `–`, `NaN`, `undefined`, and the block is never hidden ("–" is §5's *unavailable* state, which is US-11's failure UX, not this zero state) |
| Anything else | **Nothing.** No "Active days" tile, no help text (the §5 optional help slot is unused here), no legend, no last-updated line (US-6 OQ-U6-2). |

## Components (from the approved inventory)
| Component | Use here | States used |
|---|---|---|
| Summary tile (§5) | the 5 tiles | default, zero (= data `0`). Loading: reserved-but-empty (owner-approved deviation from §5's grey skeleton bar — same rule US-7's details block follows; see OQ-U8-2). "–" (unavailable): **not used in US-8** — §7 hides the tiles when no data is available (US-11), see OQ-U8-3 |
| Card (§5) | none new — tiles sit borderless inside the US-6 section card | default |

Not used: skeleton (the block renders nothing while pending), notice, button, select, toggle, chip, tooltip, meter row, table, legend.

## States (SCR-2 totals block region)
| State | Trigger | What the user sees |
|---|---|---|
| loading | fetch pending | block occupies its fixed band height (92/240 px) **empty** — no text, no skeleton bars (owner answer; keeps US-6's loading textContent pin byte-exact); content below the block never moves |
| ready (data) | response arrived, ≥1 row | heading + 5 tiles per the rules above |
| ready (empty payload) | response OK, `rows: []` | block fully rendered with the zero state — heading `0 prompts …`, three `0`s, two `0 days` |
| success | = ready (data) | as above |
| error | n/a in US-8 — failure UX is US-11 (offline notice / unavailable-with-no-copy hides the tiles per §7) | — |
| disabled | n/a — nothing focusable here | — |

## Interactions (event → result)
| Event | Result |
|---|---|
| Response arrives | heading + tiles render in place inside the reserved block; zero geometry change; scroll park and all US-6/US-7 behaviour unaffected |
| Any pointer/keyboard event over the block | nothing happens (static text; not a link, not focusable, no tooltip) |
| Data reload (US-11 retry) | totals/streaks recompute from the newly served payload with the same rules; no intermediate state owned here |
| Filter change (US-10) | same block recomputes over the filtered row set (aggregation is parameterised per the story Notes); behaviour and copy unchanged — announcements are US-10/US-12's live-region scope |

## Navigation
| From | Action | To |
|---|---|---|
| — | none | nothing here navigates or changes the URL (flows.md: SCR-2 adds no routes) |

## Responsive behaviour
- 360–639 px: 2-column tile grid (3 rows), heading up to 2 lines, block height **240 px**; block margin-bottom 16 px.
- 640–767 px: single tile row, heading 1 line, block height **92 px**; margin-bottom 16 px.
- ≥768 px (md): as 640 px (92 px); margin-bottom 24 px. Card inner width ≈ 1060 px fits the row with generous gap.
- No page-level horizontal scroll at any width ≥360 px (NFR-8): the row's widest natural content (5 × ≈ 95 px label + gaps) fits 640 px+; below that the grid wraps, never scrolls.
- Geometry is width-driven: fine and coarse pointers see identical layout at the same width.
- 200 % text zoom: values are short strings on fixed baselines; the token-fixed-height convention (as US-6's grid block) applies — see OQ-U8-4.

## Accessibility (US-8 slice of the 2.2 AA commitment)
- Focus order is **unchanged**: … page content → (nothing new in totals block) → grid scroll container (`tabindex="0"`) → cells (US-12) … The block adds zero tab stops and no reading-order traps; DOM order (heading → tiles in story order) matches visual order.
- Tiles are a `ul`/`li` list; AT announces "list, 5 items"; each tile reads label + figure.
- Full figures reach AT as visually hidden text inside the value (`18,240`); the abbreviated visible span is `aria-hidden="true"` — screen readers never hear "eighteen point two k" (AC-5).
- Streak figures are spoken in full by design (`41 days`).
- Contrast: labels `color.textMuted` 6.9:1 on surface; heading/values `color.text` 16.7:1 (design-system §2). Colour carries no meaning here (all information is text).
- The heading sentence is plain paragraph text — no heading level added, so §8.2 heading hierarchy stays as shipped.
- No motion belongs to this region; `prefers-reduced-motion` therefore has nothing to suppress here.
- Announcements: none added here (US-6's hidden "Loading activity…" already marks the state change); §8.7's "data loaded" summary announcement is proposed for US-12's live region — OQ-U8-1.

## UI criteria (Given/When/Then; each traced and verifiable)
| ID | Criterion | Traces to | Verification |
|---|---|---|---|
| UI-1 | Given the 12-month fixture payload, when the section renders, then the heading equals `{formatCount(prompts)} prompts from {from} to {to}` using the metadata's applied `from`/`to` strings, and the three totals tiles' hidden spans equal input/output/prompt sums **recomputed in-test** from the same fixture. | US-8/AC-1 (FR-6, ADR-5) | RTL text assertions vs fixture sums |
| UI-2 | Given each of four hand-designed streak fixtures (all-populated, gap-terminated before `asOfDate`, mid-range gap, no usage), when the tiles render, then Current streak and Longest streak equal the test's precomputed values, with `1 day` singular and `0 days` where applicable. | US-8/AC-2 (FR-7, BR-4) | table-driven RTL |
| UI-3 | Given a fixture whose `day_local` adjacency would break under any UTC-`new Date(string)` re-parsing, when totals/streaks render, then the `day_local`-derived figures show, and the aggregation module contains no `toLocaleString`, no `Intl.` and no `new Date(` applied to payload strings. | US-8/AC-3 (BR-4, NFR-11) | RTL behavioural test + source scan |
| UI-4 | Given `rows: []`, when the section renders, then the block is present at its reserved height showing heading `0 prompts …` and tiles `0`, `0`, `0`, `0 days`, `0 days` — never blank/`NaN`/`undefined`/hidden. | US-8/AC-4 (FR-6, FR-7, NFR-9) | RTL empty-rows test |
| UI-5 | Given 999, 1_000, 9_999, 10_000, 999_500 as totals, then the visible short forms are `999`, `1,000`, `9,999`, `10k`, `999.5k` (`18,240 → 18.2k`, `999,999 → 1M`), each round-tripping within the format's stated precision, and each tile's accessible text equals the full `formatCount` figure. | US-8/AC-5 (NFR-9) | unit table + RTL accessible-name assertion |
| UI-6 | Given loading, ready and empty-payload states at the same viewport width, then `.activity-totals-block` height is identical (92 px from 640 px; 240 px below 640 px) and the `footer` and card-bottom bounding y are identical (±0) across the three states at 1440 px and 360 px. | US-8/AC-1, AC-4 support; design-system §1.5, US-6/AC-1 no-shift convention | Playwright geometry suite |
| UI-7 | Given the fetch is pending, when the document is inspected, then the totals block contains no text (US-6's loading textContent = heading + intro + hidden loading string stays byte-equal). | owner answer 2026-12-25 (loading); US-6/AC-6 pin | RTL/Playwright textContent assertion |
| UI-8 | Given any component or stylesheet file touched by this story, then no hex/rgba literal appears; colours arrive via the existing token custom properties. | design-system §2; US-6/AC-4 convention | lint/review scan (`tokenPurity` additions) |
| UI-9 | Given the merged branch with the dev server at `http://localhost:3000` and a seeded scratch database, when the owner compares the three tiles against `GET /activity` read in a second tab and both streaks against the visible grid runs, then they agree, and the block matches this wireframe and `tokens.json`. | US-8/AC-6 | Manual (user) |

## Open questions
| ID | Question | Suggested default |
|---|---|---|
| OQ-U8-1 | design-system §8.7 asks for a polite "data loaded" announcement with summary figures; US-6/US-7 shipped none. Who owns it? | US-12's live region announces it (alongside filter changes); nothing added in US-8. |
| OQ-U8-2 | Loading deviation: §5 gives the Summary tile a grey skeleton-bar loading state; the owner chose reserved-but-empty here (required by US-6's approved loading textContent assertion). Baseline files are owner-owned, so this screen cannot self-approve the deviation. | Owner approves the deviation (mirrors US-7's accepted R2 rule). **Owner approved 2026-12-26: reserved-but-empty loading accepted as a §5 deviation (mirrors US-7's accepted R2 rule).** |
| OQ-U8-3 | §5 says a tile value shows "–" when unavailable, but §7 says totals tiles are **hidden** when the API fails with no saved copy. US-11 must pick one; hidden keeps reserved-height and the no-shift rule. | US-11 hides the block's content inside the reserved height; "–" is unused. |
| OQ-U8-4 | Fixed px block heights follow US-6/US-7's token-fixed convention; at 200 % text zoom below 640 px the 240 px band may clip a 3-line heading. Accept the convention (owner visual check at sprint gate) or spec a zoom-conditional `height: auto`? | Accept the convention; owner includes a 200 % zoom glance in the UI-9 manual pass. |

## Change log
| Change | Reason |
|---|---|
| Initial version | Screen spec for the US-8 totals block from the approved baseline + owner answers (2-col wrap below 640 px, hidden full figures, reserved-empty loading) |
| 2026-12-26: recorded owner approval of the OQ-U8-2 loading deviation (owner-dictated text, verbatim) | Owner performed the UI-9 manual pass and approved the reserved-but-empty loading deviation |
