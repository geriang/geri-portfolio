# US-21: Backup copies of activity.db

Status: approved

## Story

As the site owner, I want a verified copy of `activity.db` written to a host directory outside the compose volume after every successful import, with only the last seven kept and a documented restore step, so that a corrupted or lost data volume costs me at most one day of re-importable history — and NFR-13's open destination question, which I settled on 2026-12-31 (a host directory outside the live volume, named in my git-ignored local file), finally has an implementation.

Origin: backlog US-21 and the architecture's NFR-13 ("a copy … after each successful import … last 7 copies … outside the live data volume. The destination is not yet chosen." — the owner's call closes that sentence). Depends on US-13's volume layout and US-14's daily cadence, both merged; before this story, a bad import that corrupts the volume has no rollback beyond a full re-import from the tools.

## Requirements

FR: FR-12. NFR: NFR-5 (destination-naming hygiene), NFR-10, NFR-12 (a failed run touches no backup), NFR-13. ADR: ADR-3 (the database and import runs), ADR-6 (the volume and compose layout).

## Acceptance criteria

- AC-1: Given a successful importer run, when it completes, then exactly one backup copy of `activity.db` has been written to the configured destination directory — via SQLite's own online-backup path (the same `.backup` route the owner's host passes use), never a raw file copy of a live WAL database — the copy opens with `PRAGMA integrity_check` = ok, and its per-day `GROUP BY day_local` `SUM(input_tokens)` equals the live database's at completion time. (Verified by: Jest test running the importer against a scratch database with the destination pointed at a temp directory, then opening the copy and comparing integrity and per-day sums; FR-12, NFR-13.)
- AC-2: Given eight sequential successful runs with distinct dates, when the eighth finishes, then the destination holds exactly seven copies, the oldest pruned and the newest present, each copy's name carrying its date-time so ordering is unambiguous (naming the design settles), and pruning never removes the newest copy when the count is ≤ 7. (Verified by: Jest test running the backup step eight times with controlled timestamps and listing the directory; FR-12, NFR-13.)
- AC-3: Given a run that fails midway (marker-baited malformed source row, whole-column fail-closed variant), when it exits non-zero, then the destination directory is byte-identical before and after the failed run: no new copy, no pruned copy, no touched names — a failed import can never overwrite a good backup. (Verified by: Jest test snapshotting the destination listing plus file hashes around an injected failure; NFR-12, ADR-3.)
- AC-4: Given the destination unreachable in two injected variants — (i) the configured destination directory is deleted between the import's commit and the backup step, so the copy cannot be written, and (ii) the destination path sits under a root the importer cannot write — when a successful import finishes, then the import itself still commits and exits 0 (the data is already safely on the volume), and **both variants'** summary lines carry a numeric backup-failure signal plus a message naming the destination variable and the failure kind only — no path contents, never silent. (Verified by: Jest fault-injection tests for both variants — design settles the exact injection seam — asserting exit 0, the numeric signal on captured stdout, and a scan that no absolute path appears in output; NFR-5. Whether a backup failure should hard-fail instead is recorded as a design question, not smuggled in here.)
- AC-5: Given the compose stack, when the runbook section this story adds is read, then it documents repo-relative only: the destination env var (default and how to point it at the host directory outside the volume), the 7-copy retention, the integrity-check command the backup was written with, and the restore step — stop the importer, restore a chosen copy over the live file, restart the api, verify `GET /activity` and the `import_run` tail; and no real host path appears in any committed file (the destination value lives in the git-ignored env file, per US-13's AC-3 rule). (Verified by: review of the merged runbook diff plus the AC-3-style forbidden-literal scan US-13 added; FR-12 via NFR-13's "documented restore step", ADR-6.)
- AC-6: Manual (user): Given this story merged on the owner's host, when the owner points the destination variable at their chosen host directory (outside the compose volume) and lets the daily job run, then the next day's listing shows fresh dated copies bounded at seven, each opens with `PRAGMA integrity_check` ok; the owner restores one copy over a scratch `activity.db` per the runbook and the served `GET /activity` figures equal that copy's own per-day sums (report agreement, counts and shapes only, never values); and one deliberately failed run leaves the directory untouched. (NFR-13, ADR-6.)
- AC-7: Given the modified modules, when `npm test -- --coverage` runs in `backend/`, then changed modules keep ≥ 80% line coverage and the entire pre-existing merged suite (every suite merged through US-27, US-13's and US-14's included) passes unchanged, `tests/cli.test.ts` byte-identical and the opencode success line unchanged (the backup signal is additive on the agent-tool/shared success line only as the design settles, pinned like US-26's `rows_folded`). (Verified by: Jest coverage, full-suite run, diff review; NFR-10.)

## Out of scope

- Backup copies of the **tools'** databases (their own stores; the tools own them).
- Off-host / cloud copies and rotation beyond 7 (NFR-13's scope is the last 7 outside the live volume; anything further is the owner's external backup tooling, not this story).
- Encryption, compression or checksum files for the copies (not required by NFR-13's wording — design may note, this story does not promise).
- Automated restore, scheduled integrity re-checks, or alerting on backup failure beyond the summary-line signal (AC-4) — the daily wrapper already reports exit code and one line (US-14).
- Anything changing the importer's commit semantics or `usage_event` (ADR-3); pruning deletes only files the backup step itself created under the configured destination.

## Dependencies

US-13 (compose volume layout, env-var contract, runbook — PR #77), US-14 (the daily cadence that produces "each successful import" — PR #81) and **US-15 (fixed merge order US-15 → US-21: the no-backup-on-reclassify pin is testable only once its reclassify command exists)**, all merged; US-3/US-2 import machinery as the step's host. No design pass (the story needs none — the backup step hooks the merged success path, reusing the owner's own `.backup` probe-tooling pattern); the implementation spec under `docs/specs/` must merge before implementation. AC-6 depends on the owner's host and their chosen destination directory.

## Design needed

no: one additive post-success step plus a retention prune inside the existing importer flow, using SQLite's own backup API — no new component, no new data path, no schema touch; the spec settles the hook point (end of the import run, inside/after the Unit of Work per the design question in AC-4), the counter name and the copy naming.

## Branch name

agent/us-21-activity-db-backups

## Notes

- Where the work lives: the import run path under `backend/src/import/` (the spec settles the exact hook — after the successful commit, before the summary line prints), a small backup module beside it, the compose env-var wiring and runbook section under `deploy/` (extending US-13's artifacts), and `backend/tests/` coverage with temp destinations only.
- Destination contract: the env var holds a path **outside** the `activity-data` volume (NFR-13's wording); the compose importer gets it mounted per ADR-6's volume rules — the design/spec decides whether that is a second bind mount declared via the existing env-placeholder mechanism (US-13 AC-3's scan must stay green: no real host path committed).
- The backup runs after the successful commit precisely so AC-3's failed-run guarantee is structural, not transactional luck; the summary line prints after the backup step so its signal (AC-4) can ride the line like the merged duck-typed counters.
- The daily importer and a reclassify run (US-15, which must merge **before** this story) share the importer process path: US-15's reclassify command does **not** trigger backups — only import runs do, per NFR-13's "after each successful import" — pinned in tests once its command exists (the fixed US-15 → US-21 order, not an option).
- Tool names stay aliased in every tracked file (Agent-tool / Chat-tool — backlog header). AC-6 reports agreement, counts and shapes only.

## Type

enabler

## UX needed

no: no screens are added or changed; backups are an operator-facing durability layer with runbook text only.
