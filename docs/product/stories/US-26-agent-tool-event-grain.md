# US-26: Review the Agent-tool (session, model) event grain

Status: approved

## Story

As the site owner, I want the Agent-tool adapter to stop merging away the tokens of the finer-grained rows in my usage tables, so that the heatmap's daily token shading and the published totals reflect all of my Agent-tool usage instead of importing below my tools' own usage views.

Origin: the US-25/AC-9 host pass of 2026-12-29 (both deployments PASSED), recorded in `docs/product/sprints/sprint-5.md` §Manual gate records and mirrored in `docs/specs/us-25-agent-tool-epoch-seconds.md` §Progress log (task 9). The pass produced this observation verbatim:

> "the usage table's grain is finer than the contract's (session, model) event grain (its key also carries billing and task columns), so 29 rows collapse to 9 pairs and 20 rows' tokens are never yielded — per-day totals import below the tool's own view accordingly"

and, for the second deployment: "usage-table grain finer than (session, model) (31 rows collapse to 13 pairs, 18 rows' tokens never yielded)".

Mechanics today: the adapter emits one event per `(session, model)` pair and `deriveSourceId` hashes only `session|model`, so source rows that share a pair but differ in the billing and task key columns collapse — the last row read wins and the other rows' tokens are never yielded (the ADR-3 merge limit, fixture-pinned by `ses_dup`). The 2026-12-29 probe censuses explain the band-vs-signal gaps exactly: all 29 (and all 31) rows sat inside the window, yet only 9 (and 13) events were yielded.

Owner decisions (2026-12-29, this backlog pass): this is sliced as a follow-up story separate from the count-column story (US-27), and lands first, so US-27's prompt-count behaviour is built on the settled grain; priority Should (owner choice — the figures are internally consistent, just below the tool's own view); the grain route itself (aggregate one summed event per pair vs emit finer-grained events with a wider derived-id basis) belongs to the design pass, and if it concludes that a `usage_event` key or schema change is needed, that is ADR-3 requirement feedback for the architect and the story stops rather than changing the schema.

## Requirements

FR: FR-2, FR-6, FR-12, FR-17. BR: BR-1, BR-4. NFR: NFR-5, NFR-7, NFR-10, NFR-11. ADR: ADR-3; ADR-6 (`accepted` — owner's own Status edit on main, 2026-12-29, PR #73; for the Manual pass).

## Acceptance criteria

- AC-1: Given a fixture usage table with at least two named source rows sharing one `(session, model)` pair while differing in the other key columns (the billing-like and task-like columns, mirroring the 2026-12-29 shape where 29 rows collapsed to 9 pairs and 31 to 13), when the import runs, then every in-window source row contributes its input and output tokens exactly once: the per-day `GROUP BY day_local` `SUM(input_tokens)` and `SUM(output_tokens)` equal sums the test computes independently over every in-window source row, and no row's tokens are missing. Whether the adapter aggregates one summed event per pair or emits finer-grained events is the design's decision — AC-1 pins the sums, not the mechanism. For a source row whose value in a column the design added to the derived-id basis is NULL or otherwise unusable, AC-1's exact-once sums apply to the rows that survive the fate rule the design pins for such rows (see Notes). (Verified by: Jest importer tests over the multi-row-pair fixture comparing per-day sums to in-test row-by-row totals; FR-12, FR-2, FR-6.)
- AC-2: Given a `(session, model)` pair whose source rows' instants straddle an `Asia/Singapore` midnight (one row at 23:59:59 and one at 00:00:00 local, with the pair's rows on different UTC dates), when the import runs, then each row's tokens land on the `day_local` derived from its own instant — no aggregation crosses a local day boundary — with the boundary rows pinned within ±1 s of local midnight. (Verified by: Jest boundary test over a straddling-pair fixture asserting per-day sums; BR-4, NFR-11.)
- AC-3: Given a run that imported the merged-grain rows, when the same window runs again, or a second run's window overlaps the first, then `COUNT(*)` and every per-day `GROUP BY day_local` `SUM` (input tokens, output tokens, prompts) change by 0; and when a pair's source-row token values grow between two runs, the pair's stored event updates in place — one row, the grown sums, no second row — keeping the same stable derived id on daily re-reads. (Verified by: Jest re-run/overlap and growing-pair snapshot tests; FR-17, NFR-7.)
- AC-4: Given the derived-id basis chosen by the design for the settled grain, when the events for that grain are derived and stored, then the basis is stable across re-reads of unchanged source rows (it excludes volatile values — token, count and instant columns — per the merged `deriveSourceId` rule) and distinct across genuinely distinct events at that grain: two same-basis rows hash to the same id and one same-basis pair never produces colliding ids across different pairs; every yielded event satisfies `UNIQUE(tool, source_id)` without an upsert silently folding two events that should both exist. (Verified by: Jest unit tests on the id derivation plus a post-run query pinning `COUNT(*) = COUNT(DISTINCT tool || source_id)`; FR-12, FR-17, ADR-3.)
- AC-5: Given a successful run in which the settled grain folds more than one source row into a single yielded event (or folds rows away for any key-collision reason), when the importer prints its one-line summary, then the fold is visible as a numeric tally on the success line (a new suffix or an `events_seen`-versus-source-rows relation, numeric, success-only, marker-free — counter naming and placement are the design's call), so a future host pass can reconcile row counts against yielded events without extra probes; marker bait placed in the folded rows' non-token values (e.g. their task-like column) appears in no printed line, no `import_run.error` and no `activity.db` bytes (including `-wal`/`-shm` sidecars); the opencode summary line stays byte-identical and `backend/tests/cli.test.ts` stays unmodified. (Verified by: in-process CLI test asserting the tally, the marker-bait scan and the unchanged opencode line; BR-1, NFR-5, ADR-3.)
- AC-6: Given the modified adapter and mapping modules, when `npm test -- --coverage` runs in `backend/`, then both keep at least 80% line coverage and the entire pre-existing merged suite (US-2, US-3, US-23, US-17, US-24 and US-25) passes unchanged — except the assertions pinning the merge-away behaviour itself (the `ses_dup` merge limit and any fixture fact whose correct value changes under the settled grain) and their direct count consequences; nothing else in those suites changes. (Verified by: Jest coverage report, full-suite run, and `git diff origin/main...HEAD` review of the touched suites confined to grain-related assertions; NFR-10.)
- AC-7: Manual (user): Given this fix merged on the owner's host, when the owner re-runs the host pass against copies of BOTH Agent-tool deployments' databases (copy-before-read per ADR-6; the 29-row and 31-row usage tables observed 2026-12-29, or their live size at run time), then for each deployment the owner first takes the probe snapshot — source row count, count of distinct `(session, model)` pairs, and the row-level per-day token sums read straight from the usage table — and only then runs the import, which must exit 0 with `events_written > 0`, reporting counts and shapes only, never raw values or paths: `events_seen`/`events_written`, the fold tally from AC-5, and confirmation that the imported per-day token totals equal the probe's row-level sums — the under-reporting the 2026-12-29 record measured (20 and 18 rows' tokens never yielded) must be gone. (FR-2, FR-6, FR-12, BR-4, ADR-6.)

## Out of scope

- The count-column candidate chain and `api_call_count` (US-27). Until US-27 lands, `prompt_count` keeps its current per-row value; the design must state explicitly that this story does not change prompt-count semantics, so AC-1's sums are token sums.
- The Chat-tool adapter (US-18) — its backlog row now carries a note to design against this story's settled grain.
- Per-deployment attribution: no `usage_event` column distinguishing the two Agent-tool deployments; the existing owner open question stands.
- Any `usage_event` schema or unique-key change: if the grain review concludes one is needed, that is ADR-3 requirement feedback for the architect (the story stops and raises it; it does not edit the discovery files).
- Tuning ADR-4 task rules or how the task key column feeds classification beyond what the grain decision requires; backfill/reclassify (US-15).
- Docker packaging, bind-mount and cron work (US-13, US-14, gated on ADR-6 acceptance); NFR-14's real-database budget measurement (architect feedback).
- Any change to US-17's, US-24's or US-25's story or AC IDs.

## Dependencies

US-17 (merged, PR #48) and US-25 (merged, PR #68 — the current row-mapping contract, `deriveSourceId` and the skip/signal machinery this story repairs), and through them US-2, US-3, US-23, US-24, all merged. A `/design` update to `docs/design/US-17-agent-tool-adapter.md` (and the US-24/US-25 design additions) plus the implementation spec must merge before implementation starts (US-24/US-25 start-gate precedent). AC-7 depends on the owner's host and readable copies of both deployments' databases.

## Design needed

yes: the story replaces the merge-away grain — new grouping/aggregation pattern and a derived-id basis decision (per-pair sums vs finer-grained events keyed on a wider basis) — which the tech lead must settle in the US-17 design update, including the stability rule for whatever columns the wider basis names.

## Branch name

agent/us-26-agent-tool-event-grain

## Notes

- Where the work lives: `backend/src/import/adapters/agentToolAdapter.ts` (row iteration and the per-`(session, model)` fold, around the signal set at lines 309–437) and `backend/src/import/adapters/agentToolMap.ts` (`deriveSourceId` at lines 441–458, `toUsageEvent`'s record build around lines 502–522); additive touches to `backend/src/import/runImport.ts` and `backend/src/import/cli.ts` only if AC-5's tally rides the summary line, following the merged US-24/US-25 duck-typed precedent; `backend/tests/fixtures/agentToolDb.ts` gains the multi-row-pair and straddling-pair fixtures (generated data only).
- Live-data facts this story answers (2026-12-29 probe records, `docs/product/sprints/sprint-5.md` §Manual gate records): deployment one's usage table holds 29 rows collapsing to 9 distinct `(session, model)` pairs (20 rows' tokens never yielded); deployment two holds 31 rows collapsing to 13 pairs (18 rows never yielded). Both tables' key carries billing and task columns in addition to `(session, model)`. All rows sat inside the window in that pass, so the fold — not the window — explains the gap.
- Design routes on the table (for the tech lead, not pre-empted here): (a) aggregate one summed event per `(session, model)` pair — keeps the stable id basis, loses per-row task/billing distinctions unless classification runs per source row before folding; (b) emit finer-grained events with the billing/task columns in the derived-id basis — keeps every row's tokens and task value but makes ids sensitive to drift in those columns (a value edited by the tool between runs would upsert a second row while the stale twin lingers). The design must state the chosen route and pin the drift behaviour of any column it adds to the basis.
- The design must also pin the fate of a source row whose value in a wider-basis column is NULL or unusable under route (b): import it with that column excluded from the derived-id basis, or skip it and tally it in a numeric signal (the US-24/US-25 skip-with-signal pattern, NFR-12 territory). AC-1's exact-once sums apply to the rows that survive that rule; silently dropping such a row uncounted is neither option.
- Idempotency is the hard constraint: whichever route wins, `UNIQUE(tool, source_id)` (ADR-3) and AC-3's re-run invariance hold, and finer rows must not double count a growing pair on the next daily read.
- Prompt-count honesty (the silently-defaulted `prompt_count = 1`) is US-27, which depends on this story so its sums ride the settled grain.
- Sanitisation unchanged: every new message names table, column and value TYPE only (US-24/US-25 pattern); no raw column values or session identifiers in errors, logs or `import_run.error`.
- Tool names stay aliased in every tracked file (Agent-tool / Chat-tool — backlog header). Tests use generated fixtures only, never real logs. AC-7 figures are reported as counts and shapes only — never values, never paths.

## Type

backend

## UX needed

no: no screens are added or changed; the fix is visible only as corrected figures in the existing section.
