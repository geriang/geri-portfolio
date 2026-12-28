# sprint-5

Status: draft

## Goal

Make the Agent-tool's real data importable: the adapter accepts the instant values the live database carries, skips rows it cannot read instead of blocking every future run, and the owner's host pass moves US-17/AC-8 off FAILED.

## Stories

1. US-24 Import Agent-tool rows with REAL instants (backend) — the only story; the owner chose on 2026-12-28 not to batch US-10 (or anything else) with it.

One story, one branch (`agent/us-24-agent-tool-instant-import`), one PR, following the approved design update below.

## Precondition (start gate)

The design pass runs before implementation: `docs/design/US-17-agent-tool-adapter.md` is updated (via `/design`) — the §Row mapping instant contract widened to non-integer numerics (truncate toward zero, truncation signal); the unreachable "window-checked before mapping" promise replaced by the owner's decided semantics (unresolvable instant → row skipped and tallied in a numeric drift signal; a schema with no usable instant column still fails closed); the fixture contract extended (a fractional-REAL and an integral-REAL instant row); the adapter's signal set and the design's error table updated — plus the implementation spec under `docs/specs/`. Implementation starts only after the design and spec are merged.

## Exit condition

All of the following, verified by review of the merged diff and by the owner's recorded run:

- The start gate is met: the design update and implementation spec are merged, and the US-17 design's §Row mapping row now states the widened contract and the skip-with-signal semantics (no surviving claim that a malformed instant is window-checked before resolution).
- US-24 is merged into main and review of its diff confirms each automated criterion: AC-1/2 — both a fractional-REAL and an integral-REAL instant are pinned as named fixture rows (the fractional one being the exact shape that failed on 2026-12-28) and asserted row-by-row (truncation toward zero; truncation signal only on the fractional row; the truncated instant's `day_local` pinned within ±1 s of `Asia/Singapore` midnight); AC-3 — an unresolvable instant (designator-less text, epoch-seconds magnitude, non-numeric) skips its row with a numeric signal while the run succeeds, including the malformed row as the table's first row and in-window, while a schema whose only instant column is unresolvable still fails closed (0 rows, non-zero exit); AC-4 — skip/truncation messages name value TYPES only and marker bait placed in malformed instants appears in no database byte, `import_run.error`, thrown error message, stdout or stderr; AC-5 — repeat/overlapping runs change `COUNT(*)` and every per-day `SUM` by 0; AC-6 — both modified modules keep ≥ 80% line coverage and the US-2/US-3/US-23 suites pass unmodified, with edits to the US-17 suites confined to the instant-drift assertions.
- The owner's host pass (US-24/AC-7) is recorded in this file: the `PRAGMA table_info` declared-types + `typeof()` probe snapshot taken before importing; the import exits 0 with `events_written` > 0; counts and shapes only (rows seen/written, skip and truncation signal counts, distinct `model` values, brace count expected 0, `days=` list, plausibility against the tool's own usage view); US-17/AC-8's evidence row moved off FAILED on this record and only this record.
- The same owner session records the two remaining manual gates deferred from sprint-4: US-11/AC-8 (cached copy + offline notice with the API blocked; first-visit empty state; wireframe agreement) and US-12/AC-6 (keyboard-only walkthrough at desktop and 360 px; browser Lighthouse score ≥ 90) — agreement and score only, never values. (The third deferred gate, US-17/AC-8, is closed by the bullet above.)
- A review of the merged diffs finds no real personal data, hostnames, real model names from live logs, real tool names (aliasing rule) or prompt/response marker text in code, tests, fixtures or commits.

## Out of scope

- US-10 Filter by model and by task type — the owner keeps it separate (2026-12-28); it returns to sprint planning afterwards.
- US-13, US-14, US-21 — still gated on ADR-6, which remains `proposed`; the read-only bind-mount half of the Agent-tool check stays with them.
- US-16 (production tunnel), US-18 (Chat-tool adapter), US-15 (backfill/reclassify), US-19, US-20, US-22.
- ADR-4 task-rule tuning for the Agent-tool's task column (owner open question).
- NFR-14's real-budget measurement and its "needs target" clause — requirement feedback for the architect, not this sprint's work.

## Risks

- The same shared-assumption failure that hid defect 1 could hide the next one: the fixture still encodes what the author expects the source to be. Mitigation: AC-2's two REAL pins, and AC-7's declared-types/`typeof()` snapshot taken against a live copy before any import is attempted.
- Skip-with-signal turns a loud failure into quiet absence: a wholesale unit shift (e.g. a future tool update writes epoch seconds everywhere) would drop rows counted only by a number. Mitigation: the probe snapshot in the owner pass, and the fail-closed case when the entire instant column is unusable.
- The owner's pass needs rows inside the import window; if the tool has recorded nothing lately, widen with `--now`/`--window-days` onto existing rows — an `events_seen=0` run exercises the window filter, not the mapping, and must never be recorded as AC-7 passing.
- US-17/AC-8's closure covers the data half only; the bind-mount half needs US-13/US-14 (ADR-6 `proposed`). The record must state that scope, not imply the full AC-8 route ran.

## Carried-over stories

none. All four sprint-4 stories are merged into main (#47, #52, #55, #48) and sprint-4 was closed by owner instruction 2026-12-28 with US-11/AC-8, US-12/AC-6 and US-17/AC-8 deferred into this sprint's owner pass (see `docs/product/sprints/sprint-4.md` §Manual gate records). The US-5/AC-5 tunnel check remains deferred to US-16.

## Retrospective notes

Left empty until the sprint review.
