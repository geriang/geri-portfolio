# US-11 screen: Offline fallback and empty states

Status: draft

## Story and traceability
- Story: `docs/product/stories/US-11-offline-fallback-empty-states.md` (Status: approved)
- FRs: FR-18 (last-updated date), FR-19 (keep showing last known data)
- BRs/NFRs: BR-1 (no prompt-shaped content, incl. the cache), NFR-4 (graceful degradation: 5 s timeout, 6 s settle, no uncaught errors, other sections untouched), NFR-5 (allow-listed cache content)
- ADRs: ADR-5 (localStorage copy of the last successful payload + notice)
- Flows: F-2 (live data unavailable, both Retry legs) and the FR-18/FR-19 rows of the flows.md map; SCR-2 (activity section) — this story adds the **status band (R-N, new)** and the **in-grid unavailable notice (part of the US-6 grid block)**; no new screen, no URL change.
- Baseline: `docs/ux/design-system.md` (approved) §5 Notice + Button (secondary) states, §7 Errors/Loading/Empty states, §9 approved copy (offline notice, unavailable, no data yet, early data note, last updated); `docs/ux/tokens.json` (approved). US-6/7/8/9 screens are the reserved-block and loading conventions (loading reserved-but-empty; single-surface card; `activityCopy.ts`-only strings).
- Owner interview for this screen (2026-12-26): **single reserved status band** carrying last-updated / offline notice / zero-data message / early-data note; **unavailable notice inside the grid block** with everything else reserved-empty; **Retry success replaces the notice in place, focus to the grid's existing tab stop, no new copy**.

## Screen: SCR-2 — status band (R-N, new) + in-grid unavailable notice

### R-N: status band
- ID: SCR-2 status region "R-N". Purpose: one always-reserved band that tells the visitor how current the data is and what to do when it is not — so no degraded state ever appears or disappears with a jump.
- Position: inside the single section card, **between `.activity-measure-block` (US-9) and `.activity-totals-block` (US-8)**.
- Content: exactly **one variant at a time** (priority table below). The band is `aria-live="polite"`: variant changes announce (§8.7 "offline notice, retry result").

### Band variants (priority — highest match wins)
| # | When | Band shows | Notice style |
|---|---|---|---|
| 1 | fetch failed (any class) **and** a cached payload exists | §9 offline copy: `Showing the last saved data. The latest figures could not be loaded right now. Last updated {payload's own lastUpdated date}.` + **Retry** button | warning: `statusSurface.warning` #2a2210, ExclamationTriangle icon + words |
| 2 | fetch failed **and** no cached payload | **nothing** (the notice lives in the grid block instead, below); toolbar/tiles/splits render reserved-but-empty | — (info notice in grid block) |
| 3 | success, `rows: []` | §9 `No activity recorded yet. Tracking started recently, so this graph fills in day by day.` + last-updated line | plain band (no status surface), no button |
| 4 | success, rows exist, first active day is under 60 days before the payload's as-of date | §9 `Tracking started recently, so earlier months are empty.` + last-updated line | plain band, no button |
| 5 | success, rows exist | §9 last-updated line: `Last updated 12 Mar 2024, 00:15 (Singapore time)` (from payload metadata; date composition per §9 — `D Mon YYYY, HH:mm`) | plain band, no button |
| 6 | loading (fetch pending) | nothing — reserved-but-empty | — |

### In-grid unavailable notice (variant 2's message)
- §9 copy verbatim: `Activity data is not available right now. Please try again later.` + **Retry** button, info style: `statusSurface.info` #121f33, InformationCircle icon + words.
- Renders **inside the US-6 grid block's reserved band** (122 px fine / 184 px coarse), centred; month labels, weekday labels and cells are not drawn. §7's "in place of the grid".
- Toolbar, totals tiles and split blocks render **reserved-but-empty** (the loading rule) — the section silhouette is identical to loading except the notice inside the grid band. §7's "Totals tiles are hidden" is implemented as hidden-but-reserved (owner answer; keeps no-shift).

### Geometry (derived from tokens; tests pin ±1 px)
| Thing | Rule | Derivation |
|---|---|---|
| Band height | **74 px from 640 px; 136 px below 640 px** — constant in every variant (loading, live, offline, zero-data, early-note, unavailable) | 640+: padding `spacing.3` 12 × 2 + two sm text lines 2 × 21 + line gap `spacing.2` 8 = 74 (offline's inline 40 px Retry row = 64 px fits, centred). <640: padding 12 × 2 + three sm lines 3 × 21 + gap 8 + Retry row 40 = 136 (worst case: offline copy at 296 px inner width) |
| Band margin-bottom | `spacing.4` (16 px) below md; `spacing.6` (24 px) from md | mirrors US-8/US-9 block spacing |
| Occupied notice (variants 1, 2 in-grid) | status surface fill, `radius.md` (6 px), padding `spacing.3` (12 px), icon 16 px (`aria-hidden`) + `spacing.2` (8 px) gap + sm text `color.text` | §5 Notice; §2 status surfaces (≥15:1) |
| Retry button | §5 Button (secondary): 40 px tall (`size.controlHeight`), 1 px `color.borderStrong` border, `radius.sm` 6 px, text `color.text`; ≥640 px inline right of the text; <640 px below it, left-aligned | §5 + §4 coarse 44 px inside the 136 px band |
| Band live variant (5) | plain text line, sm, `color.textMuted`, no fill, vertically centred | FR-18 line is status text, not a notice |
| Unavailable notice in-grid | width fits the card inner; vertically + horizontally centred in the grid block's 122/184 px | fits: 2 text lines 42 + 8 + 40 + 2 × 12 padding = 114 ≤ 122 |

Band/grid heights are per (width band, pointer mode) and identical across **all** states, so a notice appearing, changing or clearing never shifts the card bottom (UI-9). The only focusable element the band ever adds is its Retry button.

## Content and microcopy (§9 approved strings — no new strings)
All strings already exist in the §9 approved set (offline notice, unavailable, no data yet, early data note, last updated) and enter through `activityCopy.ts` (US-6/7/8/9 convention). Retry label `Retry` and its loading form `Retrying…` are §5 Button strings. The date is payload data, not copy.
| Where | Text | Rule |
|---|---|---|
| Last-updated line | `Last updated 12 Mar 2024, 00:15 (Singapore time)` | §9 verbatim pattern; time is the payload's `lastUpdated` metadata (importer finish time), formatted `D Mon YYYY, HH:mm`; zone stated here and in the intro (already shipped) |
| Offline notice | `Showing the last saved data. The latest figures could not be loaded right now. Last updated 12 Mar 2024.` | §9 verbatim; **date is the cached payload's own `lastUpdated`**, never today (AC-6) |
| Unavailable notice | `Activity data is not available right now. Please try again later.` | §9 verbatim; info style |
| Zero-data message | `No activity recorded yet. Tracking started recently, so this graph fills in day by day.` | §9 verbatim; shown with the last-updated line beneath (AC-4 requires the date too) |
| Early-data note | `Tracking started recently, so earlier months are empty.` | §9 verbatim; condition per §9 (first active day < 60 days before as-of); placement is the band, not the intro — OQ-U11-1 |
| Retry / Retrying… | `Retry` · `Retrying…` | §5 Button label + its loading state (`aria-busy`, ignores clicks) |
| Anything else | **Nothing.** No status codes, URLs or stack text (§7); no success toast/message (owner answer); no timeout wording — all failure classes share one notice |

## Components (all from the approved inventory — no new components)
| Component | Use here | States used |
|---|---|---|
| Notice (§5) | offline (warning), unavailable (info), zero-data + early-note as plain band rows | default; no hover/focus (the band itself is not interactive) |
| Button (secondary, §5) | Retry | default (transparent, 1 px control border, text colour), hover (border + text `primaryHover`), focus (2 px ring 2 px offset), disabled (only while `Retrying…`: muted, no pointer), loading (`Retrying…`, `aria-busy`, ignores clicks) |
| Skeleton (§5) | unchanged (US-6) — the band is reserved-but-empty during loading, no skeleton bars in the band | loading |
| Spinner (§5) | 16 px ring beside the `Retrying…` label while a Retry request is in flight | loading |
| Heatmap grid, tiles, splits, toolbar | unchanged; render from the cached payload in the offline variant | — |

## States (US-11 slice of SCR-2)
| State | Trigger | What the user sees |
|---|---|---|
| loading | first fetch pending (≤ 5 s) | unchanged US-6/9 loading: band and all data blocks reserved-but-empty |
| ready (live) | success with rows | band variant 5 (or 4, sparse); everything as shipped |
| ready (empty payload) | success, `rows: []` | band variant 3; grid all level-0; tiles literal zeros (US-8); toolbar live (US-9); split headings + empty row areas (US-9) |
| **offline (saved copy)** | fetch failed any class (network, > 5 s timeout, 429, 5xx, unparseable body) + cache hit | full section renders **from the cached payload**; band variant 1 (warning notice + Retry). Distinct from zero-data by style, copy and the Retry button |
| **unavailable (no copy)** | fetch failed + cache miss/absent | band empty; grid block shows the info notice + Retry; toolbar, tiles, splits reserved-but-empty |
| retrying | Retry activated | button `Retrying…` + spinner, `aria-busy`, ignores further clicks; the current notice/data stays visible; exactly one in-flight request |
| error | = offline or unavailable; failure classes are never distinguished in the UI (no status codes, §7) | — |
| disabled | n/a — only the Retry button disables, and only during its own request | — |

## Interactions (event → result)
| Event | Result |
|---|---|
| Fetch settles (fail) at ≤ 6 s with cache | band swaps (polite announcement) to the offline notice; section fills from cache; zero geometry change |
| Fetch settles (fail) at ≤ 6 s without cache | grid-block notice appears in the reserved band; data blocks stay reserved-empty; announcement from the live band region |
| Retry click | button enters `Retrying…` (§5 L); **exactly one** `GET /activity`; no timers re-armed, no polling (US-5 60/min rule; AC-7) |
| Retry succeeds | response is cached (same rules as AC-1); notice unmounts; band recomputes to variant 3/4/5 from the fresh payload; **focus moves to the grid scroll container** (existing US-6 tab stop, announces its label); the band's aria-live announces the change; zero geometry change |
| Retry fails again | same notice re-renders (variant 1 or 2 by cache presence) within the 6 s bound; focus returns to the Retry button; no uncaught errors; still one request per activation |
| Page reload with a stale cache, then API recovers | stale cache renders with its own date (AC-6); the successful load replaces the cache under the same period key and clears the notice |
| `localStorage` unavailable / write throws | live render proceeds unchanged; error swallowed (no console error); cache write skipped silently (AC-5); the section never blocks on storage |
| Anything else (hover, arrow keys over the band) | nothing — the band is static except its Retry button |

## Cache contract (client rules; module design belongs to the tech lead)
- Key: `activity.payload.<periodId>` — `periodId` is the **logical period id** (`last-12m` today; US-19 adds per-year ids matching its select values). **Not** the resolved `from`/`to` dates: a key containing today's date would miss yesterday's copy and break AC-6 (OQ-U11-4).
- Value: the **exact response JSON**, written only after `parseActivityPayload` accepts it — the backend allow-list (NFR-5) plus the existing parser gate the content; the client caches nothing else and reads nothing else.
- Read/write wrapped in try/catch; quota/disabled-storage failures are silent (AC-5). One payload per period key, replaced wholesale on every successful fetch.

## Navigation
| From | Action | To |
|---|---|---|
| — | none | nothing here navigates or changes the URL (flows.md: SCR-2 adds no routes) |

## Responsive behaviour
- ≥ 640 px: band 74 px; offline notice = one text line + inline Retry right; zero-data/early-note = up to two stacked sm lines.
- < 640 px: band 136 px; offline notice = up to three text lines (copy caps at 3 lines at 296 px inner width) + Retry below, left-aligned, 40/44 px tall.
- Grid block unchanged at 122 px fine / 184 px coarse; the unavailable notice centres inside it (114 px tall worst case fits).
- No page-level horizontal scroll at any width ≥ 360 px (NFR-8); no new scroll containers.
- Geometry identical across all seven states at the same (width, pointer) — UI-9 asserts card-bottom bounding y ±0.
- 200 % text zoom: band copy caps are sized at 360 px already; owner glances at 200 % in the UI-10 pass (US-8 OQ-U8-4 convention).
- `prefers-reduced-motion`: the notice appears instantly; the spinner's rotation is the only motion and it is suppressed to a static ring under reduced motion (§7).

## Accessibility
- Focus order (offline variant): … toolbar radios → **band Retry button** → grid scroll container (US-7 tab stop) → day-details controls → splits … Focus order (unavailable variant): … toolbar (reserved-empty, no focusables) → grid block is the notice container: **Retry button** → splits (no focusables) → card bottom. Exactly one new focusable at a time; no traps.
- Retry after success: focus lands on the grid scroll container (existing tab stop announces "AI usage activity calendar grid…" — US-6/12 semantics); after failure, focus returns to the Retry button (owner answer: no new success message, no focusable dead-end).
- Band is `aria-live="polite"`: variant changes announce (offline notice, retry result per §8.7); it does **not** announce the plain last-updated line on every load (no spam — the line is present from first ready paint).
- Icons are decorative (`aria-hidden`) — the words carry meaning (§8.8); notices pair surface + icon + words, never colour alone. Contrast: `color.text` on `statusSurface.warning` ≥ 15:1, on `statusSurface.info` ≥ 15:1 (§2).
- Retry button: real `<button>`; `aria-busy` while in flight; disabled state pairs muted text/border (§2 exempt); 40/44 px target; focus ring 2 px `#fafafa` 2 px offset.
- The cached copy shown offline carries its own last-updated date (AC-6) — visitors are never told stale data is fresh; no claim of liveness anywhere (§9 plain-English rules).
- Cache stores payload strings only (BR-1 allow-list); the DOM marker scan (AC-5) covers band copy rendered from cached content.
- All copy is §9-approved (§9 "Never show raw errors, status codes or URLs"): every failure class looks identical by design.

## UI criteria (Given/When/Then; each traced and verifiable)
| ID | Criterion | Traces to | Verification |
|---|---|---|---|
| UI-1 | Given a successful fetch, when the payload renders, then `localStorage["activity.payload.last-12m"]` string-equals the response JSON (RTL storage spy) and the band shows `Last updated {metadata.lastUpdated → D Mon YYYY, HH:mm} (Singapore time)`. | US-11/AC-1 (FR-18, ADR-5) | RTL + storage spy |
| UI-2 | Given a seeded cache, when the route is aborted, delayed past 5 s, and stubbed 500 and 429, then within 6 s of the attempt the section renders the cached heatmap, tiles and splits with the warning notice (`Showing the last saved data. …`) and a Retry button; other home-page sections render; the console has no uncaught errors. | US-11/AC-2 (FR-19, NFR-4) | Playwright (4 failure classes) |
| UI-3 | Given cleared storage, when the route is aborted, then the band is empty, the grid block shows the info notice `Activity data is not available right now. Please try again later.` + Retry, toolbar/tiles/splits contain no text, no `NaN`/spinner persists past 6 s, and the band/grid heights are 74/136 and 122/184 px. | US-11/AC-3 (FR-19, NFR-4) | Playwright with storage cleared |
| UI-4 | Given `rows: []`, when the section settles, then the band shows `No activity recorded yet. …` **plus** the last-updated line, no Retry button is present (distinct from the offline notice), the grid is all level-0, tiles show the US-8 zero state, and split headings render with empty row areas. | US-11/AC-4 (FR-18, FR-19) | RTL empty-rows |
| UI-5 | Given `Storage.prototype.setItem` throws (and `localStorage` accessor throws), when a fetch succeeds, then live data still renders, no uncaught error is recorded, and the written cache value (when writable) contains no fixture marker text. | US-11/AC-5 (NFR-4, NFR-5, BR-1) | RTL storage stubs + marker scan |
| UI-6 | Given a cache seeded with `lastUpdated` = yesterday and the route blocked, when the section settles, then the notice states yesterday's date (not today's); when the route unblocks and Retry is activated, then the notice clears, the band shows the fresh payload's last-updated and storage holds the new JSON. | US-11/AC-6 (FR-18, FR-19) | RTL stale-cache → unblock → Retry |
| UI-7 | Given the offline or unavailable notice, when Retry is activated (click, and second click while in flight), then the fetch spy counts exactly one request, the button shows `Retrying…` + `aria-busy` and ignores the second click; on success the notice is replaced by the last-updated line and `document.activeElement` is the grid scroll container; on failure the same notice shows and focus is back on Retry; no further requests occur without activation. | US-11/AC-7 (FR-19, ADR-5) | RTL fetch spy + focus assertions |
| UI-8 | Given a fixture whose first active day is `asOfDate − 40 days`, then the band shows `Tracking started recently, so earlier months are empty.` + last-updated; given `asOfDate − 200 days`, then only the last-updated line shows. | §9 early-data note (US-6 deferral; FR-19 support) — placement OQ-U11-1 | RTL table-driven |
| UI-9 | Given the five settled states (live, zero-data, offline, unavailable, retrying-frozen) plus loading at one viewport width and pointer mode, then the band height (74/136 px) and the grid block height (122/184 px) are identical across states and the card-bottom bounding y is equal (±0) at 1440 px and 360 px. | design-system §1.5, US-6 no-shift convention; NFR-4 | Playwright geometry suite |
| UI-10 | Given the merged branch and the dev server at `http://localhost:3000`, when the owner (a) loads once with the API up, blocks the API port, reloads, and (b) clears site storage, blocks the API and reloads, then (a) shows cached data with the offline notice and a working Retry and (b) shows the unavailable notice + Retry, both matching this wireframe; agreement only, never values. | US-11/AC-8 | Manual (user) |

## Open questions
| ID | Question | Suggested default |
|---|---|---|
| OQ-U11-1 | §9 places the early-data note "in the intro area". Data-conditional text inside the static intro would break US-6's byte-equal loading textContent pin and the no-shift rule (it can only appear when data arrives). This screen places it in the status band (variant 4) instead. Confirm the placement deviation (owner-owned baseline, US-8 OQ-U8-2 pattern). | Keep the band placement; §9 row is satisfied verbatim in copy, re-placed in layout. |
| OQ-U11-2 | The last-updated line has no §5/§7 placement (US-6 shipped none, OQ-U6-2). It shares the new status band with the notices (owner answer 2026-12-26) — one band, one height, zero shift. Confirm the band is its permanent home (US-10/US-19 must not need to move it). | Confirmed by the interview; owner records the decision against OQ-U6-2. |
| OQ-U11-3 | §7's "Totals tiles are hidden" for the unavailable case is implemented as hidden-**but-reserved** (data blocks keep their loading heights, owner answer). Confirm — visible collapse would break UI-9's ±0 card bottom. | Reserved-empty, mirroring the loading rule (US-7 R2, US-8 OQ-U8-2/3). |
| OQ-U11-4 | Cache key contract: `activity.payload.<periodId>` with **logical** period ids (`last-12m` today). Resolved `from`/`to` dates in the key would miss yesterday's copy and fail AC-6. US-19 must reuse its select's value as `periodId`. Record the contract for US-19's story and the tech lead. | Adopt the logical-id key; story Notes' "(e.g. including from/to)" is superseded by this contract (US-19 Out-of-scope already requires the scheme to extend without migration). |
| OQ-U11-5 | All failure classes (network, timeout, 429, 5xx, unparseable body) render the identical notice (§7 never-show-codes). Accept that a rate-limited visitor sees the same message as a down backend — no "slow down" copy — keeping one string and zero probing? | Accept; 60/min makes probing self-limiting; distinct copy would add unapproved strings for a rare case. |

## Change log
| Change | Reason |
|---|---|
| Initial version | Screen spec for the status band (R-N) + in-grid unavailable notice from the approved baseline (F-2, §5/§7/§9) + owner interview answers (single reserved status band; unavailable notice inside the grid block reserved-empty; Retry replaces in place, focus to grid, no new copy) |
