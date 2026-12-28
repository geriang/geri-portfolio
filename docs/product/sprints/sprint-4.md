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
- The owner has performed the Manual (user) checks and recorded them in this file: US-9/AC-7, US-11/AC-8, US-12/AC-6 (agreement and scores only, never values) and US-17/AC-8 (counts and shapes only on the owner's host). The still-deferred US-5/AC-5 tunnel gate stays deferred to US-16 and does not block this sprint. *[As written at planning; superseded for US-11/AC-8, US-12/AC-6 and US-17/AC-8 by the owner-instructed deferrals recorded in §Manual gate records below — two never run, one executed and FAILED, all three retargeted to the US-24/AC-7 owner pass.]*

## Manual gate records

- **US-9/AC-7 — passed (owner, 2026-12-27).** Transcribed from the US-9 spec's evidence row: owner-run from a fresh clone of the review refs against a seeded scratch `activity.db` (`activitySeed`); reported agreement ("looks ok") — default Tokens, Prompts switch re-levels shading in place, both splits render figures/shares under both measures; displayed vocabulary/figures consistent with the seed (prompt figures Σ = Prompts tile; shares Σ 100). Request-count, announcer, keyboard-only and 360 px legs carry automated evidence only (owner did not individually re-confirm; recorded in the US-9 spec task-13 entry). Agreement only, never values.
- **US-11/AC-8 — deferred (owner, 2026-12-28).** Browser check of the cached copy with the offline notice (API port blocked) and of the first-visit empty state (storage cleared), against the approved wireframes, was not run; deferred to be batched into the owner's upcoming US-24/AC-7 host pass. All legs have automated RTL/e2e evidence in the US-11 spec; this gate adds the wireframe-agreement observation only.
- **US-12/AC-6 — deferred (owner, 2026-12-28).** Keyboard-only walkthrough at desktop and 360 px plus the browser Lighthouse accessibility audit (the repo's `npm run lighthouse` is a stub) not run; deferred to the same US-24/AC-7 owner session; owner reports agreement and the score (≥ 90) only. The automated axe/keyboard legs are green in the US-12 spec.
- **US-17/AC-8 — deferred to US-24 (owner, 2026-12-28). Executed, FAILED.** Run on the owner's host 2026-12-28 against a copy of the real Agent-tool database: the structural probe matched but the import failed closed — the live instant column is a non-integer number `toInstantIso` refuses, and `resolveInstant` runs before the window comparison so one malformed instant blocks every window width (both defects recorded in `docs/specs/us-17-agent-tool-adapter.md`). Its closure is US-24/AC-7's real-database re-run; the adapter code merged in #48 imports 0 rows until US-24 lands. Only the data half can be re-gated now — the read-only bind-mount half stays gated on US-13/US-14 (ADR-6 `proposed`), and the NFR-14 budget needs a tool with recorded usage over a period.
- **US-5/AC-5 — deferred (unchanged, owner decision).** Tunnel check stays deferred to US-16, as recorded in sprint-3's closeout.

**Sprint exit condition — closed (owner instruction, 2026-12-28):** all four stories are merged into main (#47, #52, #55, #48) with their automated gates green per the spec evidence tables and CI; US-9/AC-7 recorded passed; US-11/AC-8, US-12/AC-6 and US-17/AC-8 explicitly deferred with their stated target (the US-24/AC-7 owner host pass, scheduled in sprint-5). The owner directed sprint-4 closure on that basis. Nothing in this record claims Agent-tool data reaches the heatmap; that becomes assertable only when US-17/AC-8 moves off FAILED on the US-24/AC-7 record.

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
- The US-17/AC-8 failure mode was a shared assumption: the fixture and the adapter were written against the same unvalidated column contract, so 482 green tests could not see it. Future adapter stories should snapshot the real column contract (declared types + `typeof()`, not just role presence) before pinning a fixture — now required in US-24/AC-7's re-run instructions.
- Three frontend stories landed in strict merge order with no rework; the token/copy-sourcing review gate held. The remaining manual gates were cheap to defer and are batched into one owner session rather than blocking closure.
