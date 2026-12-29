# US-14: Daily schedule and failure reporting

Status: approved

## Story

As the site owner, I want my Agent-tool to run the importer every day shortly after midnight `Asia/Singapore` through a narrow wrapper script that can do nothing else, receiving only its exit code and one summary line, so that the heatmap fills itself (FR-16) with no manual step of mine and the agent gets no general Docker access.

Origin: ADR-6 Trigger bullet (the cron agent "runs `docker compose run --rm importer` … To limit the privilege, give the agent a dedicated wrapper script that runs only that command") — accepted by the owner 2026-12-29 at sprint-6 planning (`docs/product/backlog.md` §Assumptions). US-13 delivers the compose service this script calls.

## Requirements

FR: FR-16, FR-17 (the wrapper's exact command path must preserve the merged no-double-count guarantee), FR-18. BR: BR-7, BR-8. NFR: NFR-3, NFR-12. ADR: ADR-6 (accepted verbally by the owner 2026-12-29 at sprint-6 planning; the owner's `accepted` file edit is pending — see Dependencies); ADR-3 (the import run and `import_run` record it reports on).

## Acceptance criteria

- AC-1: Given the wrapper script, when it runs in an automated test with `docker` replaced by a recording stub on `PATH`, then it invokes `docker` exactly once and only with the compose arguments that run the importer service once and remove it (the command US-13's runbook names); the script contains no other `docker` subcommand or executable. (Verified by: Jest/shell test with a PATH-stubbed recording `docker`, asserting the recorded argv, plus a script-content scan for other invocations; FR-16, BR-7, ADR-6.)
- AC-2: Given the stub `docker` exiting 0, 1 and 2 in three runs, when the wrapper completes each time, then the wrapper's own exit code equals the importer command's exit code in every case — the exit code is the agent's failure signal, unchanged and unwidened. (Verified by: the same stubbed test asserting exit codes; NFR-12, FR-16, ADR-6.)
- AC-3: Given a stubbed importer run whose one-line summary is a success line or a failure line (the merged importer's real formats, per US-25's success-line shape and US-24's failure diagnostic), when the wrapper finishes, then it emits exactly that one line on stdout (verbatim, no added values), and on failure also reports the exit code on its output; the wrapper itself prints no database path, no row content and no container detail beyond what the already-sanitised importer line carries. (Verified by: stubbed test comparing wrapper stdout to the stub's canned line byte-for-byte, and asserting no extra stdout lines; NFR-12, FR-16.)
- AC-4: Given the wrapper as merged, when its file is reviewed and its tests run, then it contains no scheduler: no timers, no `sleep`, no cron syntax — scheduling belongs entirely to the owner's Agent-tool (ADR-6 Trigger); the schedule the owner registers is to run it shortly after midnight `Asia/Singapore` (minute is the owner's choice, e.g. 00:15 SGT, once daily). (Verified by: script-content scan plus review of the merged diff and the US-13 runbook section this story extends; FR-16, BR-8, ADR-6.)
- AC-5: Given a successful daily run through the wrapper against a scratch `activity.db`, when the API metadata is read afterwards, then `import_run` holds a new success row for that run and the `GET /activity` metadata's last-updated value reflects it, so the served data is never more than one day (BR-8) — and, after a failure injected mid-run, `import_run` holds a `failed` row with status and error text (NFR-12, as US-2 already pins), existing data keeps being served, and the next successful run's window (default ≥ 7 days back) re-imports the missed days: a row whose day was skipped by the failed run appears after the next run with no double counting. (Verified by: Jest test driving the wrapper with the AC-1 `docker` stub re-pointed to delegate to the in-process importer CLI — the wrapper's exact command path, resolved in-container without Docker — against a scratch database: success read of `import_run` and the API metadata, then failure injection (a marker-baited malformed source copy per the US-24 pattern, with only table/column/type names in error text), then a recovery run asserting the missed day appears once; NFR-12, FR-18, FR-17, ADR-3.)
- AC-6: Manual (user): Given US-13 and this story merged on the owner's host, when the owner registers the wrapper as the Agent-tool's daily job shortly after midnight `Asia/Singapore` and lets one scheduled day pass untouched, then the agent's job shows exit 0, `import_run` gained a success row without any manual import, the activity section's last-updated date advanced, and the recorded wall time of the run is within the NFR-3 daily budget of one minute; and when the owner once runs the wrapper with the importer command pointed at a temporarily unavailable tool mount, the agent receives the non-zero exit plus the one sanitised line and nothing else — reported as counts, shapes and pass/fail only, never values or paths. (FR-16, FR-18, BR-8, NFR-3, NFR-12.)

## Out of scope

- Anything the Agent-tool's own scheduler does (its configuration UI, retries, alerting beyond exit code + one line) — this story ships the script the owner registers there (ADR-6 Trigger).
- The compose services, image and volume (US-13 — must merge first; this story adds no Docker files).
- Backup copies after each import (US-21, depends on US-13 + US-14).
- The production tunnel and cross-origin proof (US-16); the cloudflared daemon (ADR-2, US-5).
- Any adapter, grain or count-column change (US-26/US-27 are this sprint's separate track; the wrapper calls the CLI, it does not touch it).
- Email/push/any new notification channel — the agent's report is the exit code and the summary line only (ADR-6 Trigger).

## Dependencies

US-13 (the `importer` compose service this script wraps; merge order US-13 → US-14), and through it US-3 (CLI, PR #23) and US-5 (hardening, PR #30), all merged. No design pass is required (the design needed no, below); the implementation spec under `docs/specs/` must merge before implementation starts (US-10 spec PR #62 precedent). AC-6 depends on the owner's host, the registered schedule and one scheduled midnight passing.

## Design needed

no: the script rides existing structure — it calls US-13's `docker compose run --rm importer` command verbatim and reuses the merged `import_run`/summary-line behaviour; only the env-var contract from US-13 is consumed, nothing new is designed.

## Branch name

agent/us-14-daily-schedule-failure-reporting

## Notes

- Where the work lives: a wrapper script under `deploy/` (name the spec settles, e.g. `deploy/run-import.sh`), its Jest/shell tests (runnable in this container with `docker` stubbed on `PATH` — the tests never touch Docker), and a runbook extension documenting the registration command for the owner's Agent-tool (repo-relative paths, aliasing rule).
- The narrowness of the wrapper is a security property, not a style preference: ADR-6 hands the schedule to the owner's Agent-tool, whose normal privileges must not extend to general Docker access (AC-1 pins this; ADR-6 Option A "Cons").
- `Asia/Singapore` anchoring (BR-4 pattern): "shortly after midnight" is midnight in the site's zone, not the host's — the registration docs say so; the wrapper itself stays zone-agnostic because it does no time arithmetic (AC-4).
- The one-line summary is already sanitised at the source (US-24/US-25 rules: table, column and value TYPE only); the wrapper must not widen it — AC-3's byte-for-byte comparison to the canned stub line is that test.
- AC-5's double-count guard exists because the daily import re-reads a multi-day window (US-3/US-17 upsert); it re-pins FR-17 through the wrapper's exact command path, not the CLI's internals.
- NFR-3's ≤ 1-minute daily-run budget is recorded in AC-6 as wall time of the scheduled run (the `import_run` row carries run metadata per ADR-3); this stays the owner's observation, never values in a commit.
- Tool names stay aliased in every tracked file (Agent-tool / Chat-tool — backlog header). Tests use generated fixtures only.

## Type

enabler

## UX needed

no: no screens are added or changed; the deliverable is a wrapper script, its tests and runbook wording.
