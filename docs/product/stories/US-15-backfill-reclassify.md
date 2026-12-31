# US-15: Backfill and reclassify commands

Status: approved

## Story

As the site owner, I want a first-run backfill over up to twelve months of my tools' history and an explicit one-off command to reclassify stored records after I change the task-type rules, so that the heatmap starts with my real history instead of only the days since install, and stays honest under rule changes without rebuilding the database by hand.

Origin: FR-13/FR-14 and the backlog row; the sparse-history risk the backlog records (logs go back about one month today, more later). The reclassify half exists because the ADR-4 rules live in versioned config I edit myself (`backend/config/task-rules.json`, US-2) — today a rules change only affects rows imported after it.

Amended 2026-12-31 to ADR-7 semantics (owner-directed, after the accepted ADR-7 closed the spec-gate finding): reclassify is a **bounded re-import** through the merged adapters and the ADR-4 rule engine, conflict-updating `task_type` only. The first draft of this story assumed classifier metadata was stored on the event (`usage_event.metadata_json`); it is not — the schema stores the classification *result* only, and the merged schema allow-list test forbids a metadata column (that absence is NFR-5's structural guarantee that a leaking adapter cannot persist prompt text). The original AC-3/AC-7 were untestable as written; the US-15 spec gate correctly stopped and raised it (the story's own "stop and raise" rule), and the owner accepted ADR-7 as the fix.

## Requirements

FR: FR-13, FR-14, FR-17 (the re-imported rows are the same events — never twins), FR-18 (AC-8's last-updated exclusion). NFR: NFR-3, NFR-5 (types-only signals), NFR-7 (reclassify re-run invariance), NFR-10, NFR-16 (reclassify correctness and budget), NFR-17 (AC-7 records the observed peak memory). ADR: ADR-3 (import runs, upsert), ADR-4 (rules in versioned config), ADR-6 (AC-7 runs through the compose `importer` service), ADR-7 (reclassify = bounded re-import, task_type-only). BR: BR-1, BR-4.

## Acceptance criteria

- AC-1: Given generated tool fixtures holding rows spread over more than twelve months, when the backfill command runs with the default first-run window, then rows older than twelve months (by `Asia/Singapore` day) are excluded and every in-window row from each configured adapter yields its usage exactly once — per-day sums equal the test's independent totals — and `import_run` records the run; running the backfill twice changes `COUNT(*)` and every per-day `GROUP BY day_local` `SUM` by 0. (Verified by: Jest importer tests over a spanning fixture with a fixed `--now`; FR-13 window semantics ride the merged window filter, with the ADR-3 import machinery yielding each row once; NFR-3's run finishes inside the test run.)
- AC-2: Given a twelve-month backfill over the full generated fixture set (all three tools' fixture scale), when the command runs and its wall time is printed, then it completes within NFR-3's 5-minute budget for a 12-month run with margin, on the container's own clock, and the `import_run` row carries the run's timing metadata as merged. (Verified by: Jest test asserting elapsed wall time < 300 s on the fixture scale and the `import_run` row present; NFR-3, ADR-3. The real-database budget stays with the NFR-14 architect-feedback line — this AC pins the 12-month run only.)
- AC-3: Given stored events classified under an earlier version of `backend/config/task-rules.json`, when the explicit reclassify command runs, then it is ADR-7's bounded re-import: it re-runs the same merged adapters and the same ordered ADR-4 rule engine over the stored span capped at twelve months and, on the `UNIQUE(tool, source_id)` conflict, updates **only** `task_type`; a rule change from "no match" to a matched type replaces "Uncategorised", the "Uncategorised" fallback stays reachable for rows matching nothing, and no stored row ever gains a task type outside `config.taskTypes`. Token counts, prompt counts, ids and `day_local` are unchanged — a before/after snapshot deep-compares everything except `task_type` — and a second reclassify run changes 0 rows (NFR-7). Given a stored row whose source record is no longer present in the tool's logs, then it keeps its stored `task_type` and is counted in a numeric skip signal that carries no name or value (counter name the spec settles). Given the full fixture scale, when the reclassify run prints its wall time, then it completes within NFR-16's 5-minute budget (same condition as AC-2's backfill run) and the run's own record — the distinguishable run record the spec settles — carries the timing metadata as merged. (Verified by: Jest test: import fixtures under rules-v1, point the command at a rules-v2 copy, reclassify, snapshot deep-compare, re-run for the 0-change pin, a fixture-source-deletion row pinned in the skip tally, and elapsed wall time < 300 s on the fixture-scale reclassify run with the timing record present; FR-14 via ADR-4 rules through ADR-7's task_type-only re-import on the ADR-3 upsert; FR-17 — the re-read upserts the *same* `(tool, source_id)` rows, never twins; NFR-7, NFR-16.)
- AC-4: Given the reclassify command, when a rule config is malformed (unparseable JSON or a rule shape ADR-4 rejects), then the command refuses before reading the tools' databases or touching `activity.db`: non-zero exit, one sanitised line naming the config file and the failure kind only, and every stored row unchanged. (Verified by: Jest test with a broken rules file asserting exit code, output and an unchanged-table snapshot; NFR-5 (the merged adapters' types-only error rule applied to the refusal), NFR-10 hygiene gate, ADR-4.)
- AC-5: Given marker-bait text in fixture metadata that a rule could echo, when backfill or reclassify runs (success or injected failure), then no marker appears in any printed line, `import_run.error` or `activity.db` bytes (including `-wal`/`-shm` sidecars); rule-match and skip messages name field names and value TYPES only — the skip signal carries a count and nothing else. (Verified by: Jest marker scans; BR-1.)
- AC-6: Given the modified modules, when `npm test -- --coverage` runs in `backend/`, then changed modules keep ≥ 80% line coverage and the entire pre-existing merged suite passes unchanged, `tests/cli.test.ts` byte-identical; the two commands are additive CLI entry points reusing the merged import/classifier machinery (no duplicated upsert, window, adapter or classification code — reclassify drives `runImport`'s own path, not a parallel reimplementation). (Verified by: Jest coverage, full-suite run, diff review of the CLI surface; NFR-10.)
- AC-7: Manual (user): Given US-13's compose stack on the owner's host, when the owner runs the backfill once against the tools' live data via the `importer` service, then it exits 0 with every tool's per-day totals equal to a probe read straight from each source (the US-26/US-27 pass's probe shapes), reporting counts and shapes only, and the owner records the observed peak importer memory from `docker stats` during the run (the architecture's NFR-17 MUST-check); and when the owner edits one task rule and runs reclassify while the tools' retention still covers the window, then the "Uncategorised" share on the success line moves as the rule intends, the skip signal is 0 or its count is recorded and explained (rows whose source aged out keep their stored label — the ADR-7 trade-off), and reverting the rule and rerunning restores the previous classification exactly. (FR-13, FR-14, BR-4, ADR-6, ADR-7.)
- AC-8: Given a database whose visitor-visible "last updated" (FR-18) was set by a successful import, when a reclassify run completes, then the `GET /activity` metadata `last_updated` the api serves is unchanged before and after (ADR-7: reclassify is not an import — its run record is distinguishable from daily-import rows and excluded from the metadata the api reports, with no schema change; how the distinction is carried is the spec's to settle), and the command's own summary prints only counts (re-derived rows, skipped rows) with no field names or values. (Verified by: Jest test calling the merged `GET /activity` handler before and after a reclassify run and comparing the metadata; FR-18 via ADR-7; the no-backup-on-reclassify half is pinned in US-21, which merges after this story.)

## Out of scope

- Automatic reclassification on rules change or import — reclassify stays an explicit one-off command (story text; ADR-4 keeps rules in versioned config read at import time regardless).
- Any rule-engine change, new rule shape or task-type list change (ADR-4 and the BR-6 list — the tuning open question stays open; the Agent-tool task-column value space recorded by the US-26 pass may inform it when the owner chooses).
- Backfill beyond twelve months, or per-tool window overrides.
- Backup safety nets around reclassify beyond the guarantee it never *triggers* one (US-21's copies cover the pre-change net and pin the no-backup-on-reclassify half; no separate snapshot logic here).
- Any schema change to `usage_event` (ADR-3, ADR-7 — reclassify needs none, and adding a classifier-input column was explicitly rejected: it would put host paths and account-bearing repo names into the database and its backups and downgrade NFR-5's structural no-prompt-text guarantee to scan-enforcement). If the spec finds the FR-18 exclusion needs one, it stops and raises ADR-3 feedback rather than adding it.

## Dependencies

US-3 (import machinery, window filter, `import_run` — PR #23), US-2 (classifier, rules config), US-26 (Agent-tool event grain, PR #78 — its stable derived-id basis is what makes reclassify's re-read upsert hit the *same* rows instead of creating twins), all merged; US-13 (the compose `importer` service AC-7 runs through, PR #77); ADR-7 (accepted — the semantics this story's reclassify half implements). No design pass (no new pattern — two additive entry points over merged modules; ADR-7 already settled reclassify's route); the implementation spec under `docs/specs/` must merge before implementation (US-10 spec-PR precedent).

## Design needed

no: both commands are additive entry points over the merged `runImport`, window filter, upsert and rule engine — reclassify is ADR-7's bounded re-import driving that same path with a task_type-only conflict update; the spec settles argument shapes, the conflict-update statement, the skip-signal counter name and how the reclassify run record is distinguished for FR-18 exclusion without a schema change.

## Branch name

agent/us-15-backfill-reclassify

## Notes

- Where the work lives: the CLI surface under `backend/src/import/` (names the spec settles), reusing `runImport` for backfill; reclassify re-runs the adapters + rule engine over the stored window and applies a task_type-only conflict update inside one transaction — the merged Unit of Work pattern; rules config stays `backend/config/task-rules.json` (ADR-4).
- The 12-month bound is the story's own (backlog row: "up to 12 months of history"); the API's default view is also 12 months (FR-20/US-4), so backfilling deeper would serve nothing until US-19 (Could) lands.
- Per ADR-7 reclassify **does** re-read the tools' databases (through the adapters only — no bypass of the adapter contract, content columns never selected): the classifier inputs ADR-4 rules match on are not stored anywhere, so re-derivation means re-reading through the same path that produced the rows. Consequences pinned as ACs: task_type-only update (AC-3), rows whose source aged out keep their stored label counted in the numeric skip signal (AC-3/AC-5), no backup trigger and no FR-18 last-updated move (AC-8, US-21's pin), re-run invariance (AC-3/NFR-7).
- Reclassify mutates stored rows in place while the API serves: it runs through the same single-writer Unit of Work as import, and the US-15 spec extends the deploy runbook with the operator-timing note — run it outside the daily import window (the US-14 wrapper's schedule) so the two writers never interleave.
- If the re-import finds an ADR-4 rule whose inputs the adapters cannot even express from source data, that is ADR-4/ADR-3 feedback for the architect (stop and raise), not a silent approximation.
- Tool names stay aliased in every tracked file (Agent-tool / Chat-tool — backlog header). AC-7 reports counts and shapes only.

## Type

backend

## UX needed

no: no screens are added or changed; the effect is visible as deeper history and corrected task labels in the existing section.
