# sprint-5

Status: approved

## Goal

Make the Agent-tool's real data importable — the adapter accepts the instant values the live database carries, skips rows it cannot read instead of blocking every future run, and the owner's host pass moves US-17/AC-8 off FAILED — and give visitors working single-model and single-task-type filters over the whole activity view, closing sprint-4's deferred manual gates in one owner session.

## Stories

1. US-24 Import Agent-tool rows with REAL instants (backend) — one story, one branch (`agent/us-24-agent-tool-instant-import`), one PR, following the design update below.
2. US-10 Filter by model and by task type (frontend) — one story, one branch (`agent/us-10-filter-by-model-and-task-type`), one PR, following its own start gate below.

The two stories share no files (backend vs frontend) and no dependencies; the PRs may merge in either order. US-10 may be withdrawn from this sprint under the escape hatch in the exit condition; US-24 may not. (Owner direction 2026-12-28 supersedes the earlier same-day choice to keep US-10 out; both options were considered — coupling was judged acceptable because US-24's exit does not depend on US-10's screens.)

## Precondition (start gate)

The design pass runs before implementation: `docs/design/US-17-agent-tool-adapter.md` is updated (via `/design`) — the §Row mapping instant contract widened to non-integer numerics (truncate toward zero, truncation signal); the unreachable "window-checked before mapping" promise replaced by the owner's decided semantics (unresolvable instant → row skipped and tallied in a numeric drift signal; a schema with no usable instant column still fails closed); the fixture contract extended (a fractional-REAL and an integral-REAL instant row); the adapter's signal set and the design's error table updated — plus the implementation spec under `docs/specs/`. Implementation starts only after the design and spec are merged.

US-10 runs its own start gate before its implementation PR (sprint-3/4 precedent; US-24 has no UX gate): `/ux` delivers approved screens, wireframes and `docs/ux/tokens.json` entries for the model and task-type filter controls, the active-filter chips, the "All" option labels, the no-match view with its Clear filters button (flows F-4) and the announcement strings — settling the two decisions US-10 deliberately leaves open (the affordance: clickable US-9 split rows vs dropdowns vs chips; and the shading-bucket basis under an active filter: rescale to the filtered maximum or keep the unfiltered scale) — and `/design` delivers the filter-state interface consumed by the grid, totals, streaks, splits, day details and table, plus the implementation spec under `docs/specs/`. Both merged before US-10 implementation starts.

## Exit condition

All of the following, verified by review of the merged diff and by the owner's recorded run:

- The start gate is met: the design update and implementation spec are merged, and the US-17 design's §Row mapping row now states the widened contract and the skip-with-signal semantics (no surviving claim that a malformed instant is window-checked before resolution).
- US-24 is merged into main and review of its diff confirms each automated criterion: AC-1/2 — both a fractional-REAL and an integral-REAL instant are pinned as named fixture rows (the fractional one being the exact shape that failed on 2026-12-28) and asserted row-by-row (truncation toward zero; truncation signal only on the fractional row; the truncated instant's `day_local` pinned within ±1 s of `Asia/Singapore` midnight); AC-3 — an unresolvable instant (designator-less text, epoch-seconds magnitude, non-numeric) skips its row with a numeric signal while the run succeeds, including the malformed row as the table's first row and in-window, while a schema whose only instant column is unresolvable still fails closed (0 rows, non-zero exit); AC-4 — skip/truncation messages name value TYPES only and marker bait placed in malformed instants appears in no database byte, `import_run.error`, thrown error message, stdout or stderr; AC-5 — repeat/overlapping runs change `COUNT(*)` and every per-day `SUM` by 0; AC-6 — both modified modules keep ≥ 80% line coverage and the US-2/US-3/US-23 suites pass unmodified, with edits to the US-17 suites confined to the instant-drift assertions.
- The owner's host pass (US-24/AC-7) is recorded in this file: the `PRAGMA table_info` declared-types + `typeof()` probe snapshot taken before importing; the import exits 0 with `events_written` > 0; counts and shapes only (rows seen/written, skip and truncation signal counts, distinct `model` values, brace count expected 0, `days=` list, plausibility against the tool's own usage view); US-17/AC-8's evidence row moved off FAILED on this record and only this record.
- The same owner session records the two remaining manual gates deferred from sprint-4: US-11/AC-8 (cached copy + offline notice with the API blocked; first-visit empty state; wireframe agreement) and US-12/AC-6 (keyboard-only walkthrough at desktop and 360 px; browser Lighthouse score ≥ 90) — agreement and score only, never values. (The third deferred gate, US-17/AC-8, is closed by the bullet above.)
- US-10's start gate is met: its `/ux` screens (filter controls, chips, no-match view, announcement copy) and its `/design` filter-state interface and spec are merged, and review of the merged US-10 diff finds colors, sizes, spacing, states and static copy read only from the tokens/copy modules — no hardcoded hex values or ad-hoc strings (review-only, per the US-6/AC-4 precedent).
- US-10 is merged into main and review of its diff confirms each automated criterion: AC-1/AC-2 — single model and single task-type filters, option lists built exactly from the payload metadata plus "All" (with "Uncategorised" selectable when present, labels verbatim) and every figure matching fixture-independent values; AC-3 — AND combination with the no-stale-figures invariant holding across grid, totals, streaks, splits, day preview, pinned panel and US-12 table rows on a fixture where all dimensions differ under filtering; AC-4 — streaks follow active filters on a day_local-adjacency fixture pinning overall vs filtered current/longest streaks (US-8's grouping-authority pattern: `day_local` as sole grouping source, no timestamp re-parsing); AC-5 — zero added requests across a filter session (fetch spy; US-11's Retry outside scope) and the size report within the +30 KB gzip budget, artifact attached to the PR; AC-6 — no-match message plus working Clear filters with announcement; AC-7 — keyboard-only filter session, status-region announcements, table rows equal the filtered set, axe 0 critical/serious with filters active, DOM marker scan clean.
- US-10/AC-8's manual pass is recorded in the same owner session as the US-24 host pass above (agreement and wireframe match only, never values). **Escape hatch (owner decision 2026-12-28):** if US-10's start gate has not converged after two doc-review rounds on its screens or design, the owner may withdraw US-10 — its backlog row returns to `backlog` marked carried, this sprint exits on the remaining bullets, and US-10's two bullets above and its manual pass are voided. The Must import fix is never hostage to a Should story's screens. US-24's bullets carry no equivalent exemption.
- A review of the merged diffs finds no real personal data, hostnames, real model names from live logs, real tool names (aliasing rule) or prompt/response marker text in code, tests, fixtures or commits.

## Manual gate records

- **US-24/AC-7 — executed on the owner's host 2026-12-29, NOT PASSED — blocked by a
  contract gap; the probe snapshot caught it before the import ran.** Copy-before-read
  honoured: online `.backup` of the Agent-tool's live database from its bind-mounted data
  directory (the same file the 2026-12-28 US-17/AC-8 run copied: 29 usage rows), integrity
  `ok`. Probe snapshot (the 2026-12-28 lesson): `PRAGMA table_info` shows the usage table's
  instant columns are `first_seen`/`last_seen`, both declared REAL (the adapter resolves
  these onto its `time_created`/`time_updated` roles); token columns declared INTEGER and
  all stored `integer`. Storage classes: instant columns `real` for 29/29 rows; 0 rows with
  both instants NULL. Magnitude probe: **all 29 `last_seen` values fall in the
  epoch-seconds range (≈10 digits, below the 10¹¹ millisecond floor) and all carry
  fractions** — the exact shape the approved US-24 contract refuses ("seconds, not
  milliseconds"). The import was NOT recorded as the AC-7 attempt; diagnostic run only:
  `import:failed … events_seen=0 events_written=0 days=`, exit 1, scratch `import_run`
  `status='failed'`, error `usage table "session_model_usage": no row carried a resolvable
  instant (29 of 29 rows had an unusable value; types: number)` — table, counts and value
  TYPE only; no raw values on stdout or stderr (NFR-5 held on live data). US-17/AC-8 stays
  FAILED. AC-7 requires a follow-up story widening the instant contract to epoch-seconds
  values. Observation for that story: a second Agent-tool deployment (same software,
  bind-mounted data directory) presents an identical schema with 31 rows and the same
  epoch-seconds grouping; both deployments alias to Agent-tool and must import into one
  merged tool series.
- **US-11/AC-8 and US-12/AC-6 — not run in this session (owner, 2026-12-29).** The host
  pass ended on the epoch-seconds finding; both deferred gates move to the next owner host
  pass, which will also re-attempt US-24/AC-7 after the epoch-seconds follow-up lands.

## Out of scope

- Multi-select or OR filters (FR-10/FR-11 are one model and one task type at most, AND-combined per flows A-7); server-side filtering or new query parameters (`GET /activity` stays as US-4 serves it); persisting filter state to URL or storage.
- US-13, US-14, US-21 — still gated on ADR-6, which remains `proposed`; the read-only bind-mount half of the Agent-tool check stays with them.
- US-16 (production tunnel), US-18 (Chat-tool adapter), US-15 (backfill/reclassify), US-19, US-20, US-22.
- ADR-4 task-rule tuning for the Agent-tool's task column (owner open question).
- NFR-14's real-budget measurement and its "needs target" clause — requirement feedback for the architect, not this sprint's work.

## Risks

- The same shared-assumption failure that hid defect 1 could hide the next one: the fixture still encodes what the author expects the source to be. Mitigation: AC-2's two REAL pins, and AC-7's declared-types/`typeof()` snapshot taken against a live copy before any import is attempted.
- Skip-with-signal turns a loud failure into quiet absence: a wholesale unit shift (e.g. a future tool update writes epoch seconds everywhere) would drop rows counted only by a number. Mitigation: the probe snapshot in the owner pass, and the fail-closed case when the entire instant column is unusable.
- The owner's pass needs rows inside the import window; if the tool has recorded nothing lately, widen with `--now`/`--window-days` onto existing rows — an `events_seen=0` run exercises the window filter, not the mapping, and must never be recorded as AC-7 passing.
- US-17/AC-8's closure covers the data half only; the bind-mount half needs US-13/US-14 (ADR-6 `proposed`). The record must state that scope, not imply the full AC-8 route ran.
- US-10 edits every figure component in `ActivitySection`'s neighborhood (grid, totals, streaks, splits, day details, table) to consume filter state; a late UX change to the filter affordance or bucket basis forces rework across just-merged components — the exact failure sprint-3's UX risk and the US-9 merge-order rule were written about. Mitigation: the start gate converges screens and design before implementation, and the escape hatch caps how long that convergence can hold the sprint.
- The task-type filter may be thin or single-valued on real data (opencode shows 3 task types, mostly "Uncategorised"; the Agent-tool's task column is unproven until US-24/AC-7) — that is data quality (backlog Risk, owner open question), not a US-10 defect; AC-2's "Uncategorised" option is what keeps the figures honest regardless.

## Carried-over stories

none. All four sprint-4 stories are merged into main (#47, #52, #55, #48) and sprint-4 was closed by owner instruction 2026-12-28 with US-11/AC-8, US-12/AC-6 and US-17/AC-8 deferred into this sprint's owner pass (see `docs/product/sprints/sprint-4.md` §Manual gate records). The US-5/AC-5 tunnel check remains deferred to US-16.

## Retrospective notes

Left empty until the sprint review.
