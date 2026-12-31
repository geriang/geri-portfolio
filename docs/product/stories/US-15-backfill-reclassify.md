# US-15: Backfill and reclassify commands

Status: approved

## Story

As the site owner, I want a first-run backfill over up to twelve months of my tools' history and an explicit one-off command to reclassify stored records after I change the task-type rules, so that the heatmap starts with my real history instead of only the days since install, and stays honest under rule changes without rebuilding the database by hand.

Origin: FR-13/FR-14 and the backlog row; the sparse-history risk the backlog records (logs go back about one month today, more later). The reclassify half exists because the ADR-4 rules live in versioned config I edit myself (`backend/config/task-rules.json`, US-2) — today a rules change only affects rows imported after it.

## Requirements

FR: FR-13, FR-14. NFR: NFR-3, NFR-5 (types-only refusals), NFR-10. ADR: ADR-3 (import runs, upsert), ADR-4 (rules in versioned config), ADR-6 (AC-7 runs through the compose `importer` service). BR: BR-1, BR-4.

## Acceptance criteria

- AC-1: Given generated tool fixtures holding rows spread over more than twelve months, when the backfill command runs with the default first-run window, then rows older than twelve months (by `Asia/Singapore` day) are excluded and every in-window row from each configured adapter yields its usage exactly once — per-day sums equal the test's independent totals — and `import_run` records the run; running the backfill twice changes `COUNT(*)` and every per-day `GROUP BY day_local` `SUM` by 0. (Verified by: Jest importer tests over a spanning fixture with a fixed `--now`; FR-13 window semantics ride the merged window filter, with the ADR-3 import machinery yielding each row once; NFR-3's run finishes inside the test run.)
- AC-2: Given a twelve-month backfill over the full generated fixture set (all three tools' fixture scale), when the command runs and its wall time is printed, then it completes within NFR-3's 5-minute budget for a 12-month run with margin, on the container's own clock, and the `import_run` row carries the run's timing metadata as merged. (Verified by: Jest test asserting elapsed wall time < 300 s on the fixture scale and the `import_run` row present; NFR-3, ADR-3. The real-database budget stays with the NFR-14 architect-feedback line — this AC pins the 12-month run only.)
- AC-3: Given stored events classified under an earlier version of `backend/config/task-rules.json`, when the explicit reclassify command runs, then each stored row's `task_type` is re-derived from the **metadata already stored with the event** through the same ADR-4 rule engine (no re-read of the tools' databases), a rule change from "no match" to a matched type replaces "Uncategorised", and the "Uncategorised" fallback stays reachable for rows matching nothing; token counts, prompt counts, ids and `day_local` are unchanged — a before/after snapshot deep-compares everything except `task_type`, and a second reclassify run changes 0 rows. (Verified by: Jest test: seed rows with fixture metadata, edit the rules config copy, reclassify, snapshot-compare, rerun for the 0-change pin; FR-14 — re-derivation through ADR-4 rules with the ADR-3 in-place-update machinery keeping repeat runs inert.)
- AC-4: Given the reclassify command, when a rule config is malformed (unparseable JSON or a rule shape ADR-4 rejects), then the command refuses before touching `activity.db`: non-zero exit, one sanitised line naming the config file and the failure kind only, and every stored row unchanged. (Verified by: Jest test with a broken rules file asserting exit code, output and an unchanged-table snapshot; NFR-5 (the merged adapters' types-only error rule applied to the refusal), NFR-10 hygiene gate, ADR-4.)
- AC-5: Given marker-bait text in fixture metadata that a rule could echo, when backfill or reclassify runs (success or injected failure), then no marker appears in any printed line, `import_run.error` or `activity.db` bytes (including `-wal`/`-shm` sidecars); rule-match messages name field names and value TYPES only. (Verified by: Jest marker scans; BR-1.)
- AC-6: Given the modified modules, when `npm test -- --coverage` runs in `backend/`, then changed modules keep ≥ 80% line coverage and the entire pre-existing merged suite passes unchanged, `tests/cli.test.ts` byte-identical; the two commands are additive CLI entry points reusing the merged import/classifier machinery (no duplicated upsert, window or classification code). (Verified by: Jest coverage, full-suite run, diff review of the CLI surface; NFR-10.)
- AC-7: Manual (user): Given US-13's compose stack on the owner's host, when the owner runs the backfill once against the tools' live data via the `importer` service, then it exits 0 with every tool's per-day totals equal to a probe read straight from each source (the US-26/US-27 pass's probe shapes), reporting counts and shapes only; and when the owner edits one task rule and runs reclassify, then the "Uncategorised" share on the success line moves as the rule intends, and reverting the rule and rerunning restores the previous classification exactly. (FR-13, FR-14, BR-4, ADR-6.)

## Out of scope

- Automatic reclassification on rules change or import — reclassify stays an explicit one-off command (story text; ADR-4 keeps rules in versioned config read at import time regardless).
- Any rule-engine change, new rule shape or task-type list change (ADR-4 and the BR-6 list — the tuning open question stays open; the Agent-tool task-column value space recorded by the US-26 pass may inform it when the owner chooses).
- Backfill beyond twelve months, or per-tool window overrides.
- Backup safety nets around reclassify (US-21's copies cover it; no separate snapshot logic here).
- Any schema change to `usage_event` (ADR-3 — reclassify reads stored metadata only, so none is needed).

## Dependencies

US-3 (import machinery, window filter, `import_run` — PR #23), US-2 (classifier, rules config), US-26 (Agent-tool event grain, PR #78 — reclassify's "stored metadata" is the settled grain's events), all merged; US-13 (the compose `importer` service AC-7 runs through, PR #77). No design pass (no new pattern — two additive entry points over merged modules); the implementation spec under `docs/specs/` must merge before implementation (US-10 spec-PR precedent).

## Design needed

no: both commands are additive entry points over the merged window filter, upsert and rule engine — `runImport`'s window already takes a span and the classifier is already a pure module over stored metadata; the spec settles argument shapes and the reclassify UPDATE statement.

## Branch name

agent/us-15-backfill-reclassify

## Notes

- Where the work lives: the CLI surface under `backend/src/import/` (names the spec settles), reusing `runImport` for backfill; reclassify is an UPDATE-per-row through the existing rule engine over `usage_event.metadata_json` (read, re-derive, write `task_type` only) inside one transaction — the merged Unit of Work pattern; rules config stays `backend/config/task-rules.json` (ADR-4).
- The 12-month bound is the story's own (backlog row: "up to 12 months of history"); the API's default view is also 12 months (FR-20/US-4), so backfilling deeper would serve nothing until US-19 (Could) lands.
- Reclassify deliberately does **not** re-read the tools' live databases: stored rows carry the metadata ADR-4 rules match on; if the design finds a rule that needs a field never stored, that is an ADR-3 feedback item for the architect (stop and raise), not a silent re-read.
- Reclassify mutates stored rows in place while the API serves: it runs through the same single-writer Unit of Work as import (the daily wrapper's run and a reclassify must not interleave — the runbook note from US-14 covers operator timing).
- Tool names stay aliased in every tracked file (Agent-tool / Chat-tool — backlog header). AC-7 reports counts and shapes only.

## Type

backend

## UX needed

no: no screens are added or changed; the effect is visible as deeper history and corrected task labels in the existing section.
