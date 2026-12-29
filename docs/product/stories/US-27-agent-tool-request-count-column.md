# US-27: Normalise the Agent-tool request-count column (api_call_count)

Status: approved

## Story

As the site owner, I want the Agent-tool adapter to read my deployments' request-count column instead of silently defaulting every event's prompt count to 1, so that the prompts measure, the day details and the total-prompts figure show how many requests I actually made rather than how many rows the adapter happened to yield.

Origin: the US-25/AC-9 host pass of 2026-12-29 (both deployments PASSED), recorded in `docs/product/sprints/sprint-5.md` §Manual gate records and mirrored in `docs/specs/us-25-agent-tool-epoch-seconds.md` §Progress log (task 9). The pass produced this observation verbatim:

> "the deployment's request-count column api_call_count is outside the adapter's count-column candidate chain, so prompt_count defaults to 1 per row — SUM(prompt_count) equals the row count"

and, for the second deployment: "api_call_count outside the count-column chain (prompt_count defaulted, SUM = row count)". Both deployments' `api_call_count` columns were probed that day: declared INTEGER, storage `typeof()` = integer for 29/29 and 31/31 rows.

Mechanics today: the count-column candidate chain is `request_count` → `message_count` → `prompt_count` → `turn_count` (`COLUMN_CANDIDATES.requestCount`, `backend/src/import/adapters/agentToolAdapter.ts` line 89); none is present in either deployment, so `resolvePromptCount` (`agentToolMap.ts` lines 355–360) falls back to `promptCount = 1` for every row. The record's "silently" is fair from the visitor's side: the per-row default signal (`promptCountDefaultCount`) is tracked in the adapter but the published figures never hinted the fallback was firing across an entire database.

Owner decisions (2026-12-29, this backlog pass): sliced as a second story after the grain review (US-26), which lands first so this story's sums ride the settled grain — if US-26 aggregates per pair, this story's prompt count is the sum of the pair's rows' column values; priority Should; story file drafted at this backlog pass per the US-23/24/25 precedent.

## Requirements

FR: FR-4, FR-5, FR-6, FR-12, FR-17. BR: BR-1. NFR: NFR-5, NFR-7, NFR-10. ADR: ADR-3; ADR-6 (`accepted` — owner's own Status edit on main, 2026-12-29, PR #73; for the Manual pass).

## Acceptance criteria

- AC-1: Given fixture rows carrying a request-count column resolved to the count role through the extended candidate chain (the fixture alias for the column probed 2026-12-29), when the import runs, then each yielded event's `prompt_count` equals that column's integer value — summed across the source rows the settled grain folds into one event (US-26) — and the per-day `SUM(prompt_count)` equals the sum the test computes independently over the in-window source rows' column values; the value is no longer the silent 1. (Verified by: Jest importer tests over a fixture with named request-count rows comparing per-day prompt sums to in-test totals; FR-4, FR-5, FR-6, FR-12.)
- AC-2: Given a usage table with none of the candidate count columns present, when the import runs, then the documented fallback still holds: `prompt_count = 1` per yielded event and the adapter's default-count signal increments — the fallback stays available and stays signalled, not silent. (Verified by: Jest adapter test on a no-count-column fixture asserting `prompt_count` and the signal; FR-12, ADR-3.)
- AC-3: Given a fixture whose usage table carries more than one candidate count column at once (the new request-count candidate alongside an existing chain member, on rows whose values differ), when `resolveSourceSchema` resolves the count role, then the first candidate present in table order wins, exactly as the merged chain contract specifies, and the physical identifier is validated against the identifier pattern before ever appearing in SQL. (Verified by: Jest `resolveSourceSchema` test pinning chain order with the new candidate inserted at its designated position; FR-12, ADR-3.)
- AC-4: Given a row whose resolved request-count value is malformed — non-numeric text, a BLOB, a negative or fractional number — placed as the first row of the usage table and in a variant inside the window, when the import runs, then it behaves exactly as the merged contract handles a malformed value in the resolved count column today: the run fails loudly — the row error names the table, column and value TYPE only, the exit is non-zero and nothing is written (a bad count column fails the whole run; it never silently defaults to 1, and the count role is resolved once per run, so no per-row "fall to the next candidate" exists), while a run over the same table with the malformed value corrected imports every row. The `prompt_count = 1` fallback stays what it is today — reserved for a table with no candidate count column at all (AC-2) and the design's documented NULL-value default — and the adapter's default-count signal counts only those. Marker bait placed inside such malformed values appears nowhere in `activity.db` bytes (including `-wal`/`-shm` sidecars), `import_run.error`, thrown error messages, captured stdout or stderr. Any wish to soften fail-loud count-column drift into a per-row default is an explicit owner/design decision for the design pass, not something this story smuggles in. (Verified by: Jest adapter tests with marker-baited malformed count values asserting the loud-fail behaviour, the corrected-table import, and scanning database bytes and captured output; BR-1, NFR-5.)
- AC-5: Given rows previously stored with the defaulted `prompt_count = 1` (the exact state both live deployments are in today), when the import re-runs over the same window after this fix, then those events are corrected in place through the existing `ON CONFLICT(tool, source_id) DO UPDATE` upsert — `COUNT(*)` and every row `id` unchanged, the stored `prompt_count` values equal the column sums from AC-1, and per-day `SUM(prompt_count)` no longer equals the row count — and a second re-run changes every figure by 0 again. (Verified by: Jest snapshot test: import, assert defaults, re-import, deep-compare ids and counts with only `prompt_count` changed, re-run for invariance; FR-17, NFR-7.)
- AC-6: Given the modified adapter and mapping modules, when `npm test -- --coverage` runs in `backend/`, then both keep at least 80% line coverage and the entire pre-existing merged suite (US-2, US-3, US-23, US-17, US-24, US-25 and US-26) passes unchanged — except fixture facts whose correct `prompt_count` value changes because the request-count column now resolves (and their direct count consequences, e.g. expected per-day prompt sums on the canonical agent-tool run); nothing else in those suites changes. (Verified by: Jest coverage report, full-suite run, and `git diff origin/main...HEAD` review of touched suites confined to prompt-count expectations; NFR-10.)
- AC-7: Manual (user): Given this fix merged on the owner's host, when the owner re-runs the host pass against copies of BOTH Agent-tool deployments' databases (copy-before-read per ADR-6), then for each deployment the owner first probes the request-count column — row count, `typeof()` storage classes, and its row-level per-day sum read straight from the usage table — and only then runs the import, which must exit 0 with `events_written > 0`, reporting counts and shapes only, never raw values or paths: `events_seen`/`events_written`, the default-count signal (expected 0 for a fully covered table), and confirmation that the imported per-day `SUM(prompt_count)` equals the probe's column sum — no longer equal to the row count. (FR-4, FR-6, FR-12, ADR-6.)

## Out of scope

- The `(session, model)` event grain and the tokens merged away by row folding (US-26 — lands first; this story takes its grain as given).
- The Chat-tool adapter (US-18); the US-26 grain note on its backlog row already covers the shape lesson.
- Which physical column name wins when a deployment ever carries both a chain member and the request-count column beyond the pinned chain order (AC-3 pins the chosen order; anything else is drift handled by the existing fail-closed resolution).
- Any change to `usage_event`'s schema or unique key (ADR-3 — architect's remit); no new source column is stored, only mapped.
- Per-deployment attribution (existing owner open question); Docker packaging (US-13/US-14, ADR-6-gated); task-rule tuning and backfill (US-15).
- Surfacing `promptCountDefaultCount` on the CLI summary line — not raised here: US-26/AC-5's fold tally covers row-vs-event accounting only, not the default-count signal; raise separately if the owner wants a dedicated counter suffix.
- Any change to US-17's, US-24's, US-25's or US-26's story or AC IDs.

## Dependencies

US-26 (this story's sums ride its settled grain — merge order US-26 → US-27), and the merged US-17 (PR #48), US-24 (PR #61) and US-25 (PR #68) whose row-mapping contract this story extends. Tests use generated fixtures only. AC-7 depends on the owner's host and readable copies of both deployments' databases.

## Design needed

no: the change is inside the existing structure — one candidate name appended to `COLUMN_CANDIDATES.requestCount`, its value summed across whatever rows US-26's design folds per event, reusing the merged malformed-value and sanitisation patterns; only if US-26's design leaves no clean seam for per-row count sums should a design update be requested before implementing.

## Branch name

agent/us-27-agent-tool-request-count-column

## Notes

- Where the work lives: `backend/src/import/adapters/agentToolAdapter.ts` (`COLUMN_CANDIDATES.requestCount` at line 89 — the chain to extend) and `backend/src/import/adapters/agentToolMap.ts` (`resolvePromptCount` at lines 355–360 and its call site at line 502; the summing rides US-26's aggregation seam); fixtures in `backend/tests/fixtures/agentToolDb.ts` (generated data only).
- API contract for any test that mocks the adapter output (per the repo's mock-first precedent): the normalised event object keeps its shape — `{ sourceId, occurredAtUtc, inputTokens, outputTokens, promptCount, model, metadata, taskType? }` (`RawUsageRecord`, `agentToolMap.ts` lines 506–519); only `promptCount`'s value provenance changes. The public `GET /activity` payload is untouched (ADR-1/ADR-5): rows still carry `prompt_count`, so no frontend change is needed — the visitors' prompts figures (FR-4/FR-5/FR-6) are corrected purely at import time.
- Live-data facts this story answers (2026-12-29 probe records, `docs/product/sprints/sprint-5.md` §Manual gate records): both Agent-tool deployments' usage tables carry `api_call_count`, declared INTEGER, storage `typeof()` = integer on 29/29 and 31/31 rows; today `SUM(prompt_count)` equals the yielded-row count on both because the fallback fires on every row.
- Candidate-chain position (chain order `request_count` → `message_count` → `prompt_count` → `turn_count`, first present wins, design line 84) is the tech lead's call inside the US-17 design update if one is requested; AC-3 pins whatever order is chosen with a two-candidate fixture.
- If the deployments' column ever appears alongside a chain member, drift is handled by the existing once-per-run `resolveSourceSchema` fail-closed resolution — no new mechanism.
- Tool names stay aliased in every tracked file (Agent-tool / Chat-tool — backlog header). AC-7 figures are reported as counts and shapes only — never values, never paths.

## Type

backend

## UX needed

no: no screens are added or changed; the prompts figures it corrects are rendered by the existing frontend (US-7/US-8/US-9) from the payload it already consumes.
