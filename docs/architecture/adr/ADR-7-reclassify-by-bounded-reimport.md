# ADR-7: Reclassify history by a bounded re-import (task_type-only update)

Status: accepted

## Context
ADR-4 promises that "Re-classifying older history is an explicit one-off command run by the owner", but ADR-3's schema stores the *result* of classification only: `usage_event` has no classifier-input column (verified 2026-12-31 in `backend/src/import/activityDb.ts` DDL, `backend/src/import/types.ts` — `RawUsageRecord.metadata` is "Classifier input only … never stored" — and `backend/tests/schemaAllowlist.test.ts`, which asserts the exact column set and that no `metadata`/`prompt`/`response` column exists). The merged allowlist test is not incidental: it is NFR-5's *structural* guarantee that an adapter bug can never persist prompt text ("a leaking adapter cannot store prompt text"), and the only free-text-capable column in the whole schema is `import_run.error`. The US-15 story text assumed a persisted `usage_event.metadata_json`; that string exists nowhere in the architecture, the ADRs, the designs or the code. Every ADR-4 rule matches on metadata keys (the shipped rules use `command`, `agent`, `title`, `directory`) that no stored row carries, so a reclassify "from stored rows" can only ever write "Uncategorised". Reclassify is impossible as written; one of the two sides must give.

Per-tool metadata shapes: opencode yields `{agent, directory}` and the Agent-tool yields an allow-list of session keys (`task`, `agent`, `profile`, `directory`, `repository`, `source`, `tools`) — both merged code; the Chat-tool yields `{}` — design-pinned by the merged US-18 design D-P1 (no classifier inputs exist for it, so its rows are "Uncategorised" by the classifier's own fallback, re-derivation or not).

## Options considered
### Option A: Persist a sanitised classifier-input column on `usage_event`
US-2's upsert stores the metadata it already receives; the schema allowlist test and the marker scans extend to it (key allow-list, size cap, never served by the API).
- Pros: US-15 as written survives; reclassify works from stored rows even after the tools' logs age out.
- Cons: introduces a new stored data class — host-path-like `directory` strings and account-bearing `repository` names — into `activity.db` and into the 7 US-21 backup copies; downgrades NFR-5 from "no free-text column exists" to "scan-enforced"; contradicts this architecture's own "Raw project names are not stored or exposed" line; edits a merged privacy test that several stories pin; benefits no Chat-tool rows at all (their metadata is empty).

### Option B: Bounded re-import with a task_type-only upsert (chosen)
The reclassify command re-runs the existing adapters and the ADR-4 rule engine over the stored window (default: the full 12 months) and, on conflict, updates **only** `task_type`. Rows whose source record no longer exists keep their stored `task_type` and are counted in a numeric signal.
- Pros: no schema change — the structural NFR-5 guarantee survives untouched; reuses `runImport`, the window filter, the upsert and the single-writer Unit of Work (NFR-10: no duplicated machinery); generalises ADR-4's own "import re-evaluates records inside the sliding window" model to a wider window, so it is the same mechanism, not a new one; deterministic and fixture-testable.
- Cons: needs the tools' databases readable and the history still present — if a source row is gone its label cannot be refreshed (mitigated: numeric skip signal, old value retained, NFR-13 backups are the pre-change net); contradicts the US-15 story's "no re-read of the tools' databases" wording, so the product owner must amend AC-3/AC-7 and the story Notes; re-reads a full window, bounded by NFR-3's 12-month/5-minute budget.

### Option C: BA re-scope — reclassify over stored columns only
- Pros: least code; no story dependency on the tools.
- Cons: reclassify could re-derive only the Agent-tool's preset path; every metadata rule would miss and rows would regress toward "Uncategorised"; FR-13/FR-14's promise ("assign each usage to a task type from the source data") becomes hollow for history. Requires a BA rewrite of FR-14/US-15 and makes half of US-15 worthless.

## Decision
Option B. The reclassify command is a bounded re-import, additive on the CLI beside the merged import surface:
- **Window:** the stored span, capped at 12 months (the same bound as the US-15 backfill command; FR-20's view is also 12 months, so deeper serves nothing).
- **Write rule:** on `UNIQUE(tool, source_id)` conflict, set `task_type` only. No other column is re-derived or rewritten — token counts, prompt counts, ids and `day_local` stay exactly as stored (a deep-compare snapshot test pins this). The classifier is the only task gate (ADR-4): the Agent-tool preset path re-applies under the same config-member rule as at import; the Chat-tool's empty metadata keeps its rows "Uncategorised" honestly.
- **Missing sources:** a stored row whose source record is no longer in the tool's logs is skipped, keeps its stored `task_type`, and increments a numeric counter on the summary line (name the spec settles; types-only, never values).
- **Not an import run:** reclassify does not trigger the US-21 backup step — NFR-13's wording is "after each successful import" (US-21's no-backup-on-reclassify pin reads this ADR) — and it does not move the FR-18 "last updated" date visitors see: that date is the finish time of the latest successful **import**, so a reclassify run's record is distinguishable from daily-import rows and excluded from the metadata the api reports (the US-15 spec settles how the distinction is carried without a schema change).
- **Concurrency:** same single-writer Unit of Work as import; the runbook (US-14's daily-job section, extended by the US-15 spec) tells the operator to run it outside the scheduled import window so it cannot interleave with the daily run.

## Consequences
- Positive: privacy posture unchanged (no new column, no new stored data class); one mechanism for import, backfill and reclassify; US-15's backfill half is unaffected; US-21's pins stay valid.
- Negative or accepted trade-offs: reclassify can only refresh labels for rows whose source logs still exist (logged as a risk with the numeric-signal mitigation); the US-15 story's AC-3/AC-7 and Notes ("no re-read of the tools' databases") are wrong against the merged schema and **must be amended by the product owner** to this task_type-only re-import semantics; a full-window adapter read costs more than an UPDATE sweep, bounded by NFR-3.
- ADR-4's rule language and task-type list are unchanged; this ADR refines ADR-4's reclassify sentence (where the re-derivation reads its rule inputs from) and closes the ADR-3 ↔ ADR-4 gap. Neither ADR is superseded.

## Resource footprint
Reuses the importer container and image (ADR-6) — no new component, no schema growth. Estimates (unmeasured): peak resident memory ≤ 512 MB on a full 12-month re-read (Node process, batched prepared-statement upserts over ~10^5 rows), wall time ≤ 5 min (NFR-3's 12-month budget). Fits the budget (NFR-3, NFR-17): **yes** — verify on the host with `docker stats` during the first full-window run; see architecture "Resource feasibility".

## Related
Requirements: FR-13, FR-14, FR-17, BR-1, BR-4, BR-6. NFRs: NFR-3, NFR-5, NFR-7, NFR-10, NFR-13, NFR-16, NFR-17. ADRs: refines ADR-4 (reclassify command) within ADR-3's schema (unchanged); deployment per ADR-6. Supersedes: none.
