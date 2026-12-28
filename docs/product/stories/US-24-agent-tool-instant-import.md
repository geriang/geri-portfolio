# US-24: Import Agent-tool rows with REAL instants

Status: approved

## Story
As the site owner, I want the Agent-tool adapter to accept the instant values my real database actually carries, and to skip instead of abort on a row whose instant it cannot read at all, so that Agent-tool usage finally imports on my host and one malformed row can never block every future daily run.

## Requirements
FR: FR-12, FR-15, FR-17. BR: BR-1, BR-4. NFR: NFR-5, NFR-7, NFR-10, NFR-11, NFR-12. ADR: ADR-3, ADR-6 (proposed).

Origin: the US-17/AC-8 run on the owner's host, 2026-12-28 (recorded in `docs/specs/us-17-agent-tool-adapter.md` Progress log and its AC-8 evidence row — FAILED; record PR: the merged docs PR carrying that run). Two defects:

1. **The live instant value is outside the accepted value set.** The live `time_updated` is a non-integer number; `toInstantIso` (`backend/src/import/adapters/agentToolMap.ts:126-160`, numeric guard `128-132`) accepts only an ISO-8601 string with a UTC designator or an integer, so no Agent-tool row can be imported. The design's contract (`TEXT|INTEGER`) was never validated against the live file — design OQ-2 anticipated exactly this outcome and prescribed the follow-up route ("the owner reports it under AC-8 and a follow-up widens `toInstantIso`").
2. **The window check cannot protect against a malformed instant.** The design's §"Row-mapping rules" promises rows are window-checked before mapping "so a malformed out-of-window row cannot break every future run", but `resolveInstant` runs at `backend/src/import/adapters/agentToolAdapter.ts:362` BEFORE the window comparison at `366-368`. One malformed instant therefore aborts the run before any window test, blocking the import at every window width.

Owner decisions (2026-12-28, this planning): unresolvable instants are **skipped with a numeric drift signal**, not failed; one story covers both defects plus the closing re-run; the probe lesson stays in the Manual re-run instructions, not adapter code; priority Must. The widening route itself (accept non-integer numerics, truncate toward zero, keep a drift signal) is the follow-up route agreed with the owner and recorded in the US-17 spec's 2026-12-28 entry; the exact rounding rule, counter names and skip plumbing belong to the design update.

## Acceptance criteria
- AC-1: Given a generated fixture row whose instant column holds a non-integer number (epoch millis plus a fraction), when the adapter imports it, then the row is written with `occurred_at_utc` equal to the value truncated toward zero to whole milliseconds, its `day_local` is the `Asia/Singapore` day of that instant (a case within ±1 s of local midnight), and a numeric drift signal counts the truncation. (Verified by: Jest unit tests on the mapping function and an importer test over the fixture; FR-12, FR-17, BR-4, NFR-11, ADR-3.)
- AC-2: Given the test fixture, then it pins BOTH a fractional-REAL instant AND an integral-REAL instant as two distinct named rows (an integral REAL passes `Number.isInteger`, so one REAL row alone proves the widened parser works for the wrong value only), each asserted row-by-row: the integral-REAL row stores its exact millisecond value with no truncation signal, the fractional-REAL row stores the truncated value with the truncation signal incremented. The previously failing shape — a non-integer number where merged `toInstantIso` threw "expected integer epoch millis, got number" — is one of the two pinned rows. (Verified by: Jest tests over the two named fixture rows; FR-12, NFR-11.)
- AC-3: Given a row whose instant cannot be resolved at all (designator-less text, an integer below `MIN_EPOCH_MILLIS` (epoch seconds), or a non-numeric value), placed as the FIRST row of the usage table and also in a variant inside the window, when the import runs, then the run completes with `import_run` `status='success'` and exit code 0, the malformed row is skipped and tallied in a numeric drift signal on the adapter, every other row imports normally, and a schema whose ONLY instant column is unresolvable still fails the run (0 rows) rather than silently importing nothing. (Verified by: Jest importer and adapter tests over generated fixture rows, including an in-window and an out-of-window malformed row; FR-15, NFR-12, ADR-3.)
- AC-4: Given the skipped and truncated rows carry a unique marker string inside their instant values, when any run finishes, then the marker appears nowhere in `activity.db` bytes, `import_run.error`, thrown error messages, captured stdout or stderr; every new skip/truncation message names the table, column and value TYPE only, exactly as the sanitisation in the 2026-12-28 host run already does. (Verified by: Jest test with marker bait in the malformed instant fixtures, scanning the database bytes and captured output; BR-1, NFR-5.)
- AC-5: Given a run that imported truncated-REAL and skipped rows, when the same import runs again, or a second run's window overlaps the first, then `COUNT(*)` and all per-day `GROUP BY day_local` `SUM`s change by 0 — the widened parser introduces no new or shifted rows on re-read. (Verified by: Jest re-run/overlap snapshot test; FR-17, NFR-7.)
- AC-6: Given the modified `agentToolMap.ts` and `agentToolAdapter.ts`, when `npm test -- --coverage` runs in `backend/`, then both files keep at least 80% line coverage and the entire pre-existing suite (US-2, US-3, US-23 and the US-17 suites' non-instant assertions) passes unchanged. Assertions that pinned the OLD fail-on-instant-drift behaviour in the US-17 test files are updated to the new skip-with-signal behaviour and nothing else in them changes. (Verified by: Jest coverage report and full-suite run in CI; NFR-10.)
- AC-7: Manual (user): Given this fix merged on the owner's host, when the owner re-runs the AC-8 import against a copy of the real Agent-tool database (copy-before-read), then the owner first takes the probe snapshot the 2026-12-28 lesson demands — `PRAGMA table_info` declared types and `typeof()` of the instant and token columns grouped by storage class — then runs the import, which must exit 0 with `events_written` > 0, and reports counts and shapes only: `events_seen`/`events_written`, the skip and truncation signal counts, distinct `model` values, count of `model` values containing braces (expected 0), the `days=` list, and confirmation the per-day figures plausibly match the tool's own usage view — i.e. all four observations the 2026-12-28 run could not take. US-17/AC-8 may move off FAILED only on this record. (FR-12, FR-15, ADR-6.)

## Out of scope
- The Chat-tool adapter and its token-variant mapping (US-18).
- Docker packaging, the read-only bind-mount configuration and any cron/scheduler work (US-13, US-14, gated on ADR-6 acceptance): ADR-6 line 34 assigns the daily trigger to the owner's scheduled agent job running the importer container — no scheduling story belongs here. The AC-7 re-run runs against a copy, as the 2026-12-28 run did; the bind-mount half of US-17/AC-8 stays gated on US-13/US-14.
- NFR-14's real-database budget measurement and its "Needs target if the databases turn out larger" clause — that clause is requirement feedback for the architect (backlog Open questions), not something this story resolves.
- Code-level capture of declared column types in `resolveSourceSchema` — by owner decision the `PRAGMA table_info`/`typeof()` probe stays in the Manual AC-7 instructions.
- Tuning ADR-4 task rules for this tool's task column; backfill/reclassify (US-15).
- Any change to US-17's story or AC IDs. US-17/AC-8 stays Manual (user) and FAILED in the US-17 record until the AC-7 re-run of this story passes and the owner records it.

## Dependencies
US-17 (merged, PR #48 — the code under repair), and through it US-2, US-3, US-23 (all merged). A design update must precede implementation (see Design needed). AC-7 depends on the owner having a readable copy of the real database on the host.

## Design needed
yes: the row-mapping contract itself changes — the accepted instant value set widens, the window-check-before-map ordering promise in `docs/design/US-17-agent-tool-adapter.md` §"Row-mapping rules" (line 113) becomes real, and a new skip-plus-drift-signal behaviour is added to the adapter's signal set; the tech lead must update that design (contract table, error table, fixture contract, signals) before implementation, per the route design OQ-2 anticipated.

## Branch name
agent/us-24-agent-tool-instant-import

## Notes
- Where the work lives: `backend/src/import/adapters/agentToolMap.ts` (`toInstantIso` accept-set and `resolveInstant`) and `backend/src/import/adapters/agentToolAdapter.ts` (the resolve-then-window-check loop at lines 362-368, and the numeric signal set alongside `modelFallbackCount`/`skippedRowCount`), plus `backend/tests/fixtures/agentToolDb.ts` and the US-17 test files for the new rows and updated instant-drift assertions.
- Agreed route (owner, 2026-12-28, recorded in the US-17 spec): widen the instant contract to non-integer numerics, truncate toward zero, keep a drift signal for truncated values. Do not "fix" by rounding-half-up or accepting arbitrary strings — the ISO-string rule (UTC designator required) and the epoch-seconds magnitude rule stay; only the numeric accept-set widens.
- Defect 2 semantics (owner decision, this planning): an unresolvable instant skips the row and increments a numeric signal (the design already skips rows without a usable model; US-23 already falls back rather than failing on an unusable descriptor). Fail-closed behaviour for everything else is unchanged: a wrong `--db` path, an unresolvable required role or a schema with no usable instant column at all must still produce `status='failed'`, 0 rows and non-zero exit (US-17/AC-5's tests must stay green).
- Signals are numbers only (drift-signal counters, the one-line stdout summary), consistent with ADR-3; the CLI summary suffix format is the tech lead's call but must stay numeric and marker-free.
- Sanitisation: every new error/skip message names value TYPES only (as the 2026-12-28 stderr line already did: `row(session string(len 70) model string(len 25))`). No source content — no raw column values, no session identifiers — may enter an error, a log line or `import_run.error`.
- `events_seen` semantics: rows skipped for an unresolvable instant should not inflate `events_seen` (it counts yielded records, `backend/src/import/runImport.ts:149-161`); the skip counter is the visible tally. The design fixes the exact counters.
- Tool names stay aliased in every tracked file (Agent-tool / Chat-tool — backlog header). Tests use generated fixtures only; never real logs. The re-run figures in AC-7 are reported as counts and shapes only — never values, never paths.

## Type
backend

## UX needed
no: no screens are added or changed.
