# sprint-3

Status: approved

## Goal
Make the owner's AI usage visible to the public: the activity section appears under the portfolio hero as a 12-month heatmap with per-day details and period totals and streaks, drawn from the merged `GET /activity` API and styled entirely from the approved UX artifacts.

## Stories
1. US-6 Activity section with heatmap below the hero
2. US-7 Day details on hover, tap and keyboard
3. US-8 Totals and streaks

Merge order: US-6 first; US-7 and US-8 follow in either order. One story, one branch, one PR.

## Precondition (start gate)
`docs/ux/` exists and is approved — `tokens.json`, the heatmap/preview/totals mockups and the owner-approved OQ-6 copy (heading, intro, loading placeholder, zero-usage and empty-day wording). Per the owner's sprint-3 planning decision, `/ux` runs before any implementation PR starts; US-6/7/8 implementation must not begin without it.

## Exit condition
All three stories are merged into main and the review confirms each of the following:

- The precondition is met: `docs/ux/tokens.json` exists, and a review of the three merged diffs finds the activity components reading colors, sizes, spacing and static copy only from the tokens/copy modules — no hardcoded hex values or ad-hoc strings (US-6/AC-4, US-7 Notes, US-8 Notes).
- `npm test` in `frontend/` is green, including: US-6's reserved-height/no-layout-shift and single-fetch tests with the deferred-response paint check (AC-1, AC-2, AC-5), one-cell-per-day rendering with empty days filled in order (AC-3) and DOM marker scan (AC-6); US-7's hover/tap/keyboard detail tests, zero-usage day test, no-shift overlay test and marker scans (AC-1 to AC-6); US-8's totals-vs-fixture sums, four-pattern streak table, `day_local`-only grouping test, zero-state test and formatter boundary tests (AC-1 to AC-5); all pre-existing frontend tests pass unchanged.
- The section issues exactly one `/activity` request per page load with no polling or retry loop, keeping every visitor inside the US-5 60/min limit (US-6/AC-5), and client code treats `day_local` as authoritative with no timestamp re-parsing (US-7/AC-5, US-8/AC-3; BR-4, NFR-11).
- A review of each merged diff finds no real personal data, hostnames, real model names from live logs, or prompt/response marker text in code, tests, fixtures or commits.
- The owner has performed the Manual (user) checks: US-6/AC-7, US-7/AC-7 and US-8/AC-6 at `http://localhost:3000` (observations and agreement only, never values), plus the four gates carried over from sprint-2 because they were not yet performed at sprint-3 planning: US-23/AC-6 (fresh real scratch import, 0 brace-containing `model` values, counts only), US-4/AC-9 (API totals match importer summary), US-5/AC-5 (tunnel `200` for `/activity`, `404`/`403` for non-activity paths) and the NFR-2 latency-target confirmation (the confirmation, not the number, is the gate).
- US-6's home-page client JS size report passes within its planning stand-in (+30 KB gzipped over the pre-story baseline) and the owner has confirmed the NFR-1 target against the requirements wording (as with NFR-2: the confirmation, not the number, is the gate).

## Out of scope
- Measure switch and model/task splits (US-9), filters (US-10), offline fallback and empty states (US-11), full keyboard access and table alternative (US-12) — all sprint-4 candidates.
- Docker packaging (US-13), daily schedule (US-14), backups (US-21) — still gated on ADR-6 acceptance, which remains `proposed`.
- Agent-tool and Chat-tool adapters (US-17, US-18) and backfill/reclassify (US-15).
- Production tunnel hostname and real CORS origins (US-16) — blocked on the owner's domain.
- Site-wide red accent (US-22) and earlier-period picker (US-19); tool split lines (US-20).

## Risks
- The `/ux` precondition is the critical path: if the UX artifacts or the OQ-6 copy slip, all three stories stall. The start gate is explicit above; owners of UX slip surface at once rather than mid-implementation.
- The heatmap must not shift the page (NFR-8) while its geometry comes from UX artifacts that do not exist yet; late UX changes to grid size or totals placement can force rework on the just-merged US-6.
- Sparse real data (~1 month of history against a 12-month grid) means the owner's visual check mostly sees empty cells; a misjudged default intensity scale can make the real month look empty too. US-6/AC-7 exists to catch this before US-9 layers shading options on top.
- The 60/min rate limit (US-5) punishes naive fetching; a rogue retry or focus-triggered request could throttle real visitors from behind shared egress IPs. US-6/AC-5 and US-7's no-fetch-on-interaction rule are the guards.
- Streak semantics (FR-7 wording) and the "period being viewed" definition are still unowned open questions; US-8 pins working definitions that a later owner decision could change — the streak module is parameterised to keep that change local.
- US-12's full keyboard grid arrives a sprint later; US-7's focus-triggered preview risks partial-accessibility shipping in between (accepted: preview is usable by keyboard, grid navigation is not).
- The US-5 429 body and the absent-CORS failure modes are not handled until US-11; between merges, a failing API leaves the section in its reserved placeholder with no message (accepted interim state, closed by US-11).

## Carried-over stories
none (sprint-2 stories US-23, US-4 and US-5 are merged into main as PRs #28, #29 and #30; their unfinished Manual (user) gates are restated in this sprint's Exit condition).

## Retrospective notes
Left empty until the sprint review.
