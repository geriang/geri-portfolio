# US-9 screen: Measure switch and model / task splits

Status: draft

## Story and traceability
- Story: `docs/product/stories/US-9-measure-switch-and-splits.md` (Status: approved)
- FRs: FR-4 (measure choice), FR-8 (model split), FR-9 (task-type split)
- BRs/NFRs: BR-1 (DOM marker scan — no prompt-like text), BR-4 (day_local-only grouping), BR-5 (model names shown verbatim), BR-6 (task labels as configured), NFR-1 (size budget, +30 KB gzip), NFR-9 (accessible control and figures), NFR-11 (no timezone re-derivation)
- ADRs: ADR-4 (split labels are the classifier's output), ADR-5 (one pre-grouped payload; measure switch is client-side, zero requests)
- Flows: F-4 (switch measure leg) and the FR-4/FR-8/FR-9 rows of the flows.md map; SCR-2 (activity section) — this story adds the "controls" toolbar row (measure only) and the "splits" region to SCR-2. No new screen, no URL change.
- Baseline: `docs/ux/design-system.md` (approved) §5 Segmented toggle and Meter row, §3 type scale, §6 legend rules (ranges by measure), §7 toolbar/loading, §8.6/8.7/8.8; `docs/ux/tokens.json` (approved). Approved US-6/7/8 screens are the geometry, reserved-block and loading conventions.
- Owner interview for this screen (2026-12-26): default measure **Tokens** (settles flows OQ-7 for the section default); split lists **top 5 + "Show all N" with inner scroll** (fixed block height, keyboard-focusable scroll container); splits **side by side at ≥ 768 px, stacked below**.
- Story-level decisions settled here: measure default = Tokens (flows OQ-7), as the story's AC-1 deferred to this gate.

## Screen: SCR-2 — toolbar row (R-T, new) and splits region (R-S, new)

### R-T: measure toolbar
- ID: SCR-2 toolbar region "R-T". Purpose: choose whether shading (and, downstream, the legend ranges and split values) expresses tokens or prompts, per ADR-5 instantly and without a request.
- Position in page: inside the existing single section card, inserted **between `.activity-intro` and `.activity-totals-block`** — SCR-2's canonical order puts controls before summary tiles ("heading, intro, … controls, summary tiles, heatmap, …"). US-10's filter selects and US-19's period select will extend this same toolbar row; US-9 contributes the measure control only.
- The card, heading, intro, totals block, grid block and day-details block are otherwise unchanged.

```
div.activity-measure-block            (fixed height, reserved in every state)
  span.activity-measure-label         "Measure" (sm, muted, visible — §8.6)
  div[role=radiogroup][aria-labelledby=<label>]   pill: 1px borderStrong, radius pill
    button[role=radio] "Tokens"       selected at first paint (owner answer)
    button[role=radio] "Prompts"
      span[aria-hidden] visible label + Check icon when selected
```

### R-S: splits region
- ID: SCR-2 splits region "R-S". Purpose: show how the served period divides across model names and task types for the chosen measure, so a visitor sees which tools and kinds of work dominate without opening day panels.
- Position: inside the same card, inserted **after the US-7 day-details block**, before the card bottom. The US-12 table toggle will follow it.
- Two sub-blocks: Models and Task types. Side by side at ≥ 768 px (one grid row, column-gap `spacing.6` 24 px, equal columns); stacked below 768 px (row-gap `spacing.4` 16 px). DOM order is Models then Task types at all widths (reading order matches visual order).

```
div.activity-splits-block                       (grid: 1 col <768, 2 cols ≥768)
  section.activity-split-block                  ×2 — "Models", "Task types"
    h3.activity-split-heading                   §9 approved strings, verbatim
    div.activity-split-rows[role=list]          fixed 5-row viewport; overflow-y auto
                                                when expanded: tabindex 0, ring
      div.activity-meter-row[role=listitem]     name (left) + value · share (right)
        span.activity-meter-name                sm, text; ellipsis 1 line
        span.activity-meter-figure              sm, textMuted; "12.3k · 43%"
          span[aria-hidden]  short value + share; span.visually-hidden full value
        div.activity-meter-bar                  6 px track (meter.track), fill meter.fill
    button.activity-split-more                  "Show all 9 models" / "Show first 5 models"
```

### Geometry (all values derived from tokens; tests pin ±1 px, per US-8 convention)

| Thing | Rule | Derivation |
|---|---|---|
| Toolbar block height | **44 px in every state and width** (`size.controlHeightCoarse`; coarse-pointer 44 px controls fit without shifting, layout stays width-driven) | block padding 2 px (focus-ring room, US-7 convention) + 40 px controls (`size.controlHeight`) |
| Toolbar margin-bottom | `spacing.4` (16 px) below md; `spacing.6` (24 px) from md | mirrors the US-8 totals block spacing |
| Split heading | `font.heading` 700, `font.size.lg` (18 px), line-height `tight` 1.2, `color.text`; margin-bottom `spacing.2` (8 px) | 22 px (21.6 rounded; pin ±1) |
| Meter row | name/value line 21 px (`font.body` 400 `font.size.sm`, line-height 1.5) + bar 6 px (`margin-top: spacing.1` 4 px) | 31 px |
| Row gap | `spacing.2` (8 px) | — |
| Rows viewport | 5 × 31 + 4 × 8 = **187 px fixed**; when expanded with > 5 rows it scrolls inside this viewport (never grows) | — |
| Disclosure row | height **24 px** (`size.minTarget`), `font.size.sm`, `color.primary`, transparent, no border; margin-top `spacing.1` (4 px) | hidden when the dimension has ≤ 5 values (height still reserved — constant across states) |
| Sub-block height | 22 + 8 + 187 + 4 + 24 = **241 px**, constant in every state and value count | — |
| Splits region margin-top | `spacing.6` (24 px) from the day-details block | — |
| Block background | none — plain area of the single section card (US-6 owner decision "single surface card"; US-8 precedent: no per-block Card wrappers) | see OQ-U9-2 |

Fixed heights are **per width band, identical across loading, ready and empty-payload states** — state never changes geometry (US-6/7/8 no-shift rule). Expansion via "Show all" does not change any outer height (inner scroll), so even user-triggered disclosure keeps the footer still.

## Content and microcopy (§9 approved strings where they exist; composition rules otherwise)
All strings — approved §9 ones and the new ones composed here (`Measure`, `Show all N models`, `Show first 5 models`, `All models`, `All task types`, `Showing tokens`, `Showing prompts`) — enter the code through the existing `activityCopy.ts` module only (US-6/7/8 convention; the sprint exit condition's review-only token/copy-sourcing check).
| Where | Text | Rule |
|---|---|---|
| Toolbar label | `Measure` | visible label (§8.6), sm, `color.textMuted`; labels the radiogroup via `aria-labelledby` |
| Radio labels | `Tokens` · `Prompts` | §5 component strings; selected one also carries a decorative Heroicons Check icon (`aria-hidden`, §8.8 not-colour-alone) |
| Split headings | `Models` · `Task types` | §9 approved strings, verbatim; `h3` (section h2 already exists — no level skip) |
| Model name | `example/llama-4-8b` (fixture) | payload `models` string **verbatim** (BR-5, US-23-normalised `provider/id`); never re-mapped, trimmed or cased; ellipsis at one line, full string in the row's accessible name; 0 values may contain `{` or `}` (AC-3) |
| Task-type label | `Coding/implementation` … `Uncategorised` | classifier output verbatim (ADR-4, FR-14); "Uncategorised" is an ordinary row, never styled away |
| Meter figure (tokens measure) | `12.3k · 43%` | value = that model's/task type's `input+output` summed over the served range; short form exactly per US-8 rules (< 10,000 full with separators; 10,000–999,999 one-decimal k; ≥ 1M M); share = integer % |
| Meter figure (prompts measure) | `940 · 46%` | value = summed `prompt_count`; same formatting |
| Meter figure (AT) | `12,410 tokens, 43 percent` / `940 prompts, 46 percent` | visually-hidden span, full `formatCount` figure (US-8 owner pattern); visible span `aria-hidden="true"` |
| Disclosure | `Show all 9 models` / `Show first 5 models`; `Show all 6 task types` / `Show first 5 task types` | §9 "Show data as table / Hide data table" composition pattern; count = total values in the dimension; `aria-expanded` + `aria-controls` |
| Scroll container name | `All models` / `All task types` | `role="region"` accessible name on the expanded row viewport |
| Order | highest share first; ties alphabetical by name | deterministic, testable |
| Share rounding | whole percents, largest remainder so the visible+hidden rows sum to 100 | no 99%/101% columns |
| Zero payload (`rows: []`) | headings `Models` / `Task types` shown, row area and disclosure empty — **no new string** | the section-level §9 "No data yet" message (US-11) carries the explanation; a bare empty list is honest and adds no unapproved copy |
| Anything else | **Nothing.** No legend (US-12 — see OQ-U9-1), no last-updated line (US-6 OQ-U6-2), no totals here (US-8), no tool split (US-20) |

## Components (from the approved inventory — no new components)
| Component | Use here | States used |
|---|---|---|
| Segmented toggle (§5) | Tokens / Prompts | default (unselected: text; selected: filled primary + onPrimary + check), hover (text/border primaryHover), focus (2 px ring 2 px offset), disabled n/a, error n/a, loading n/a (block reserved-but-empty) |
| Meter row (§5) | both splits | default; loading = reserved-but-empty (owner-approved deviation pattern per US-7 R2 / US-8 OQ-U8-2 — see OQ-U9-3, §5's skeleton rows superseded for this region); error n/a |
| Button (secondary, §5) | "Show all" disclosure, restyled as xs text button | default (primary text), hover (primaryHover), focus (ring), disabled n/a |
| Card (§5) | none new — US-6 single-surface-card decision stands (US-8 precedent; OQ-U9-2) | — |
| Notice, chip, select, tooltip, table, skeleton, spinner | not used in US-9 | — |

## States (US-9 regions)
| State | Trigger | What the user sees |
|---|---|---|
| loading | fetch pending | R-T and R-S occupy 44 px and 241 px×2 (stacked 498 px incl. gap) **empty** — no text, no skeleton (keeps US-6's loading textContent byte-equal pin; mirrors US-7 R2 and US-8 OQ-U8-2) |
| ready (data) | ≥ 1 row | toolbar with selected radio; both splits per the rules above |
| ready (empty payload) | response OK, `rows: []` | toolbar rendered with Tokens selected (switching is a no-op that still announces); split headings shown, row areas empty, disclosure hidden (within reserved height) |
| success | = ready (data) | as above |
| measure = Prompts | radio activated | cells re-levelled by `prompt_count`, split figures/shares/bar widths switch to prompt sums; 0 network requests; status announcement "Showing prompts" |
| expanded | "Show all N" activated | rows viewport scrolls inner, `tabindex=0`; disclosure label flips to "Show first 5 …"; outer geometry unchanged |
| error | n/a in US-9 — failure UX is US-11; these regions follow US-11's offline/unavailable rules when they land (offline cached payload renders these regions normally from the cache) | — |
| disabled | radios: only in the empty-payload state they remain enabled (a no-op switch must still announce); otherwise none disabled | — |

## Interactions (event → result)
| Event | Result |
|---|---|
| Click/tap/Space on the unselected radio (or arrow key within the group) | selection moves (radio semantics: arrows select), quartiles recompute from the already-parsed rows for the new measure, cells re-colour, split figures/shares/bars recompute, status region announces `Showing prompts` / `Showing tokens` (§8.7 example string); **no fetch** (AC-2) |
| Click the selected radio | no-op; no announcement (nothing changed) |
| Load completes | regions fill in place inside reserved bands; zero geometry change; scroll park and US-6/7/8 behaviour untouched |
| "Show all N models" | row viewport gains overflow scroll + `tabindex 0`; label flips; `aria-expanded true`; no layout change outside the fixed viewport |
| Arrow keys inside expanded viewport (while it is focused) | scroll rows; no announcement per row (avoid spam) |
| Filter change (US-10, later) | splits recompute over the filtered row set (aggregation parameterised like US-8's tiles); shares re-normalise against the filtered total |
| Measure state on reload | always resets to the default (Tokens) on page load; no persisted measure (no new localStorage key — cache stays the only stored value, ADR-5) |

## Navigation
| From | Action | To |
|---|---|---|
| — | none | nothing here navigates or changes the URL (flows.md: SCR-2 adds no routes) |

## Responsive behaviour
- 360–767 px: toolbar row 44 px (label + pill inline — widest ≈ 240 px, fits 360 px gutter-to-gutter); split sub-blocks stacked, each 241 px, 16 px between.
- ≥ 768 px (md): splits side by side, equal columns within the card (≈ 1060 px inner → ≈ 518 px columns); toolbar unchanged.
- No page-level horizontal scroll at any width ≥ 360 px (NFR-8): meter rows wrap nothing (ellipsis), the rows viewport scrolls vertically inside the card only.
- Geometry is width-driven: fine and coarse pointers see identical layout at the same width (US-8 rule); the 44 px band already carries coarse-pointer controls.
- 200 % text zoom: names ellipsize, figures are short strings on fixed baselines — the token-fixed-height convention applies (US-8 OQ-U8-4 precedent); owner includes a 200 % glance in UI-9.
- `prefers-reduced-motion: reduce`: the 120 ms bar-width/fill transitions are off (instant); nothing pulses (regions own no skeleton).

## Accessibility
- Focus order (ready state): … intro → **toolbar: label (not focusable) → "Tokens" radio → "Prompts" radio** → totals block (static) → grid scroll container (US-7 tab stop) → day-details controls (US-7) → **h3 "Models" (not focusable) → disclosure "Show all 9 models" (when present) → rows viewport (only when expanded, `tabindex 0`) → h3 "Task types" → its disclosure → its rows viewport** → card bottom. Tab exits the card cleanly; no traps.
- Radios: `role="radiogroup"`/`role="radio"` + `aria-checked`; arrow Left/Right move+select within the group (native radio pattern); visible label associated via `aria-labelledby`; selected state carried by fill **and a check icon and the word itself** (§8.8 — never colour alone).
- Every meter row is a `role=list/listitem` with an accessible name `Example-Model-A: 12,410 tokens, 43 percent` (full figures via visually-hidden spans; visible short forms `aria-hidden`; US-8 owner pattern — AT never hears "twelve point three k").
- Bars are decorative (`aria-hidden`): meaning lives in text. Non-text contrast is met regardless: `meter.fill` = primary 5.8:1 on surface (≥ 3:1); track `#2e2e2e` is decorative context.
- Contrast: unselected radio text `color.text` 16.7:1; selected `color.onPrimary` on primary 6.5:1; pill border `borderStrong` 5.0:1; figure `textMuted` 6.9:1; disclosure `primary` 5.8:1 (design-system §2 values).
- Announcement: US-9 adds one dedicated polite region (`role="status"`, visually hidden) used **only** for `Showing tokens` / `Showing prompts` (§8.7's measure example). It appears solely after user interaction, so US-6's loading textContent pin is untouched. The broader "data loaded with summary figures" announcement stays with US-12's live region (OQ-U8-1 unchanged).
- Headings: two new `h3`s under the section `h2` — no level skip (§8.2). They are static, so landmark order is stable.
- Keyboard: both radios and the disclosures are reachable and operable (Tab, Space/Enter; arrows in the group; arrows scroll the expanded rows viewport). Target sizes: radios 40 px, disclosure 24 px (`size.minTarget`).
- Names are built from payload strings only (BR-1 allow-list: model, task-type names); DOM marker scan must stay clean in both measures (AC-6).
- Measure switching changes colour levels **and** text figures together, so the change is perceptible without colour: split values, the announcement and legend ranges (US-12) all follow (§8.8).

## UI criteria (Given/When/Then; each traced and verifiable)
| ID | Criterion | Traces to | Verification |
|---|---|---|---|
| UI-1 | Given the ready section (fixture payload), when the document renders, then a `radiogroup` labelled "Measure" contains exactly radios "Tokens" (checked) and "Prompts", and the splits region shows `h3` "Models" and "Task types" inside `.activity-splits-block`, with US-6's loading-state textContent pin still byte-equal when the state is loading (regions carry no text). | US-9/AC-1 (FR-4, ADR-5; default = owner answer) | RTL + Playwright textContent pin |
| UI-2 | Given the ready section, when "Prompts" is activated by click and by arrow key, then the fetch spy records 0 further requests, cell levels equal quartiles recomputed in-test over `prompt_count`, meter figures/shares equal the prompt-derived fixture values, and the status region reads `Showing prompts`. | US-9/AC-2 (FR-4, ADR-5, NFR-9) | RTL with fetch spy + status assertion |
| UI-3 | Given a fixture with ≥ 3 models × ≥ 2 task types plus "Uncategorised", when either measure is selected, then each split lists exactly the payload-metadata values present in rows, ordered by share desc then name asc, with figures equal to sums recomputed in-test from the same fixture, names byte-equal to payload strings and containing no `{` or `}`. | US-9/AC-3 (FR-8, FR-9, BR-5, BR-6) | RTL table-driven |
| UI-4 | Given a fixture whose UTC timestamps disagree with `day_local`, when splits and shading compute, then the `day_local`-derived figures show, and the split/bucketing modules contain no `new Date(`, `Intl.` or `toLocaleString` applied to payload strings. | US-9/AC-4 (BR-4, NFR-11) | RTL behavioural + source scan (US-8 UI-3 pattern) |
| UI-5 | Given loading, ready and empty-payload states at one viewport width, then `.activity-measure-block` (44 px) and each `.activity-split-block` (241 px) heights are identical across the three states, stacked below 768 px / side by side at and above, and the card-bottom bounding y is identical (±0) at 1440 px and 360 px — including with 9 models present (disclosure inside the fixed viewport). | US-9/AC-1 support; design-system §1.5, US-6 no-shift convention | Playwright geometry suite |
| UI-6 | Given either measure, then the section DOM contains no fixture marker text, the toolbar group and disclosures are Tab-reachable with visible 2 px `#fafafa` rings, axe reports no new violations, and `aria-checked` tracks the selected radio. | US-9/AC-6 (BR-1, NFR-9) | RTL marker scan + axe + RTL assertions |
| UI-7 | Given a fixture with 9 models, when "Show all 9 models" is activated, then it re-labels to "Show first 5 models" (`aria-expanded true`), the rows viewport becomes scrollable at its fixed 187 px with `tabindex 0` and receives a focus ring when Tab-focused, and outer geometry is unchanged (UI-5 heights hold). | owner answer 2026-12-26 (top 5 + Show all) | Playwright |
| UI-8 | Given the US-9 branch build, then the size report shows the section's client JS within +30 KB gzip of the pre-US-6 baseline and the report artifact is attached to the PR. | US-9/AC-5 (NFR-1) | CI size report artifact (build check, not browser) |
| UI-9 | Given the merged branch, dev server at `http://localhost:3000` and the API on a seeded or fresh scratch database, when the owner toggles the measure and compares both splits' figures against `GET /activity` sums in a second tab, then they agree (agreement only, never values), focus and switching work by keyboard only, and the regions match this wireframe and `tokens.json`. | US-9/AC-7 | Manual (user) |

## Open questions
| ID | Question | Suggested default |
|---|---|---|
| OQ-U9-1 | US-9/AC-2 says "cell shading **and any intensity legend** recompute", but the approved US-6 screen ships no legend — the legend is US-12's component (US-6 screen: "no legend (US-12)"). US-9 therefore provides recomputed ranges invisibly (bucketing parameterised by measure) and US-12/AC-5 renders them per measure. Accept AC-2 as satisfied by the invisible recompute? | Yes — accept; legend arrival is US-12's committed scope. |
| OQ-U9-2 | design-system §5 lists Card as used for "splits"; the US-6 owner decision keeps one single-surface card and US-8 set the borderless-inside-card precedent. This screen follows that precedent (rows/blocks have no own wrapper). Baseline §5 is owner-owned — confirm the deviation here as US-8's OQ-U8-2 was confirmed. | Follow the US-8 precedent; owner records acceptance. |
| OQ-U9-3 | §5 gives the Meter row a "Skeleton rows" loading state; the approved US-6 loading textContent pin (byte-equal placeholder) forbids skeleton text here, and the owner already approved reserved-but-empty for US-7's panel and US-8's tiles. Confirm the same deviation for R-T and R-S. | Reserved-but-empty, mirroring US-7 R2 and US-8 OQ-U8-2. |
| OQ-U9-4 | Tokenless-active days: US-6's shading contract floors an active-but-zero-token day at level 1 (assistant-only rows). Under Prompts, the mirror case is a tokens>0-but-prompts-0 day — level 0 in prompts measure while level 1 in tokens measure. A day can therefore look "empty" in one measure and shaded in the other. Accept (activity really was prompt-shaped) or always-active floor (level ≥ 1 whenever the day has any row)? | Accept the measure-true behaviour: a day with 0 prompts is empty in prompts shading; the cell name states it in text. |
| OQ-U9-5 | The measure selection is session-in-memory only (resets to Tokens on reload). Persisting the choice (localStorage) would add a second cache key and a privacy-relevant write outside ADR-5's allow-list. Persist later or keep resetting? | Keep resetting; no persisted measure. |

## Change log
| Change | Reason |
|---|---|
| Initial version | Screen spec for R-T (measure toolbar) and R-S (models/task splits) from the approved baseline + owner interview answers (Tokens default, top 5 + Show all inner scroll, side-by-side ≥ 768 px) |
