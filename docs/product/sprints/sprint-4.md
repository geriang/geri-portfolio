# sprint-4

Status: approved

## Goal
Complete the public activity section and widen the data: the visitor can switch measure and read model/task splits, the section survives backend downtime with a cached copy or an honest empty state, everything is keyboard- and screen-reader-accessible, and the Agent-tool's usage joins the heatmap through a second adapter.

## Stories
1. US-9 Measure switch and model / task splits (frontend)
2. US-11 Offline fallback and empty states (frontend)
3. US-12 Keyboard access and table alternative (frontend)
4. US-17 Agent-tool adapter (backend, parallel)

Merge order: US-9 → US-11 → US-12 strictly (all three edit `ActivitySection`; US-11's states wrap US-9's blocks, US-12's keyboard pass covers US-9's controls and US-11's states). US-17 is backend-only and may merge any time. One story, one branch, one PR.

## Precondition (start gate)
`/ux` runs before the first frontend implementation PR starts: approved screens, wireframes and `docs/ux/tokens.json` entries for (a) the US-9 measure switch and both split blocks (incl. bucket legend and default = Tokens, flows OQ-7), (b) the US-11 offline notice and first-visit/zero-data empty states, and (c) the US-12 keyboard-interaction spec, table alternative and value-range legend (empty-cell neutral per the approved flows OQ-3). US-17 has no UX gate and may start immediately.

## Exit condition
All four stories are merged into main and the review confirms each of the following:

- The start gate is met: the US-9/US-11/US-12 UX artifacts exist in `docs/ux/`, and a review-only check of the three merged frontend diffs (no automated criterion, per the US-6/AC-4 precedent) finds colors, sizes, spacing, states and static copy read only from the tokens/copy modules — no hardcoded hex values or ad-hoc strings.
- `npm test` in `frontend/` is green, including: US-9's no-refetch-on-switch fetch-spy test, splits-vs-fixture figures and `day_local`-only grouping (AC-1–AC-4); US-11's cache-write equality, blocked/timeout/500/429 render paths within the 6 s bound, empty-state, storage-failure and one-request-per-Retry-activation tests (AC-1–AC-7); US-12's keyboard-only walkthrough, table-rows-equal-payload test and legend-text tests (AC-1–AC-5); all pre-existing frontend tests pass unchanged.
- The Playwright axe scan reports 0 critical/serious violations with splits, totals and table rendered, and the token-contrast unit test passes with the approved empty-cell exemption (US-12/AC-4; NFR-9).
- The build size report shows the section within the +30 KB gzip NFR-1 planning budget over the pre-US-6 baseline and the report is attached to the US-9 PR (US-9/AC-5); the section still issues exactly one `/activity` request per page load, including after a 429, with one request per Retry activation (US-9/AC-2, US-11/AC-7; US-5 limit).
- `npm test -- --coverage` in `backend/` is green with the new US-17 adapter modules at ≥ 80% line coverage (US-17/AC-7), and review of the US-17 diff finds the adapter opens only a temporary copy of the source database and stores only allow-listed values (US-17/AC-2, AC-5, AC-6).
- A review of all four merged diffs finds no real personal data, hostnames, real model names from live logs, real tool names (aliasing rule) or prompt/response marker text in code, tests, fixtures or commits.
- The owner has performed the Manual (user) checks and recorded them in this file: US-9/AC-7, US-11/AC-8, US-12/AC-6 (agreement and scores only, never values) and US-17/AC-8 (counts and shapes only on the owner's host). The still-deferred US-5/AC-5 tunnel gate stays deferred to US-16 and does not block this sprint.

## Out of scope
- Filter by model / task type (US-10) — next candidate; it reuses US-9's splits as filter affordances.
- Docker packaging (US-13), daily schedule (US-14), backups (US-21) — remain gated on ADR-6, which the owner chose to keep `proposed` at sprint-4 planning.
- Chat-tool adapter (US-18), backfill/reclassify (US-15), production tunnel hostname and CORS origins (US-16).
- Earlier-period picker (US-19), tool split (US-20), site-wide red accent (US-22).
- Any ADR-4 task-type rule tuning for the Agent-tool's task column (owner open question, tracked in the backlog).

## Risks
- Three sequential frontend PRs editing `ActivitySection` invite merge conflicts and rework: US-11 and US-12 must not start implementation until their predecessor merges. The strict order above is the mitigation; late UX changes to the switch or notice layout can force rework on the just-merged US-9, as sprint-3's UX risk showed.
- US-12's Lighthouse ≥ 90 gate depends on an owner-run audit (the repo's lighthouse script is a stub); if the score disappoints late in the sprint, fixes land as follow-ups rather than blocking the axe-based automated gate.
- The Agent-tool's task column value space was never read (US-1 findings): most events may land in "Uncategorised", making the US-9 task split thin for the second tool too; that is data quality, tracked under the backlog's task-coverage open question, not an adapter defect.
- Prompt_count semantics for a per-session-per-model schema are a design choice (message-derived user turns vs request rows); a wrong choice double-counts or under-counts prompts against the opencode rule (assistant rows carry promptCount 0). AC-3's idempotency and the owner's counts-only check are the guards; the design doc must make the mapping explicit.
- `localStorage` caching of a full 12-month payload is new territory: quota or private-mode failures must not blank the section (US-11/AC-5 exists for exactly this).

## Carried-over stories
none. Sprint-3 stories US-6, US-7 and US-8 are merged into main as PRs #35, #36/#37 and #38, and all their outstanding Manual (user) gates were recorded as passed on 2026-12-26 in `docs/product/sprints/sprint-3.md`. The US-5/AC-5 tunnel check remains deferred to US-16 by owner decision.

## Retrospective notes
Left empty until the sprint review.
