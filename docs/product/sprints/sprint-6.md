# sprint-6

Status: approved

## Goal

Make the published Agent-tool figures honest — no source row's tokens merged away, prompt counts summed from the real request-count column instead of defaulted to 1 — and deliver the ADR-6 automation the release goal still owes: one image, a compose stack whose public API never sees tool data, and a daily unattended import the owner's Agent-tool triggers through a narrow wrapper, with the three never-run frontend manual gates closed in the same owner sessions.

## Stories

1. US-26 Review the Agent-tool (session, model) event grain (backend) — one story, one branch (`agent/us-26-agent-tool-event-grain`), one PR, following the design-first gate below.
2. US-27 Normalise the Agent-tool request-count column (backend) — one story, one branch (`agent/us-27-agent-tool-request-count-column`), one PR, merged **after** US-26 (the two edit the same adapter files; US-27's sums ride US-26's settled grain).
3. US-13 Docker packaging for api and importer (enabler) — one story, one branch (`agent/us-13-docker-packaging-api-importer`), one PR, following its own start gate below. Shares no files with US-26/US-27 (compose/Dockerfile/runbook vs adapter internals); may merge in either order relative to them, but see the image-content risk.
4. US-14 Daily schedule and failure reporting (enabler) — one story, one branch (`agent/us-14-daily-schedule-failure-reporting`), one PR, merged **after** US-13 (the wrapper calls US-13's `importer` compose service).

Two independent tracks: accuracy (US-26 → US-27) and automation (US-13 → US-14). Within each track the merge order is fixed; across tracks the PRs are independent.

## Precondition (start gates)

- **ADR-6 acceptance (blocks US-13 and US-14 only).** The owner accepted ADR-6 on 2026-12-29 at sprint-6 planning (recorded in `docs/product/backlog.md` §Assumptions); per the ID scheme the owner must also set `docs/architecture/adr/ADR-6-docker-deployment-of-api-and-importer.md` Status to `accepted`. Neither US-13 nor US-14 implementation starts before that edit is on main. The accuracy track may start immediately.
- **US-26 design-first gate.** The `/design` pass updates `docs/design/US-17-agent-tool-adapter.md` (with the US-24/US-25 additions): the grain route chosen (one summed event per `(session, model)` pair vs finer-grained events with a wider derived-id basis), the fate rule for a row whose value in a wider-basis column is NULL/unusable (excluded-from-basis vs skip-and-tally — silently dropping it uncounted is neither option), the stability rule for every column added to the basis, and the AC-5 fold-tally signal; plus the implementation spec under `docs/specs/`. The owner approves the route with the design (owner decision at planning, 2026-12-29). If the design concludes a `usage_event` key or schema change is needed, the story stops and raises ADR-3 feedback to the architect; US-26 and US-27 are then withdrawn from this sprint and the sprint exits on the automation track and the manual gates.
- **US-27 spec gate.** No design pass (the story needs none — one candidate appended to the merged chain); the implementation spec under `docs/specs/` must merge after the US-26 design settles the fold its counts sum across, and before US-27 implementation starts.
- **US-13 design gate.** A `/design` pass for the new image-and-compose structure (service definitions, `activity-data` volume, read-only tool mounts via env-var placeholders, the importer entry point in the image, non-root and temp hygiene) plus the implementation spec under `docs/specs/`, both merged before implementation starts.
- **US-14 spec gate.** No design pass; the implementation spec under `docs/specs/` merges before implementation (US-10 spec-PR precedent).

## Exit condition

All of the following, verified by review of the merged diffs and by the owner's recorded runs:

- The ADR-6 Status line reads `accepted` on main, and review confirms no US-13/US-14 implementation commit predates it.
- US-26's design gate is met: the merged design update names the chosen grain route, the wider-basis fate rule and stability rule, and the fold-tally signal; the owner's approval of the route is recorded.
- US-26 is merged (first accuracy PR) and review of its diff confirms each automated criterion of its story file: AC-1 exact-once token sums per day against independently computed row totals on the multi-row-pair fixture; AC-2 straddling-pair rows landing on their own `day_local` with ±1 s midnight pins; AC-3 re-run/overlap invariance and the growing-pair in-place update on the same stable derived id; AC-4 id stability/distinctness and `UNIQUE(tool, source_id)` with no silent folding of distinct events; AC-5 the numeric fold tally on the success line, marker bait in folded rows' non-token values absent from every printed line, `import_run.error` and database bytes, the opencode summary byte-identical and `backend/tests/cli.test.ts` unmodified; AC-6 ≥ 80% line coverage on both adapter modules with the pre-existing suites (US-2/3/23/17/24/25) passing unchanged except the merge-away pins and their direct count consequences.
- US-27 is merged after US-26 and review confirms its automated criteria: the request-count candidate resolved and summed per day (AC-1), the no-count-column fallback still defaulting to 1 **with** its signal (AC-2), chain order pinned with the new candidate at its designated position (AC-3), malformed resolved-count values failing the run loudly with table/column/type-name-only errors and marker-bait scans clean (AC-4), defaulted `prompt_count = 1` rows corrected in place through the upsert with ids and row counts unchanged (AC-5), and coverage plus confined suite edits (AC-6).
- US-13 is merged and review confirms its automated criteria: compose-config assertions (one image with importer + rules config; `api` long-running, `importer` on-demand with no ports/restart — AC-1; shared `activity-data` volume, read-only tool mounts on the importer only, none on the api — AC-2), the env-var/secrets/paths scan and `.env.example` (AC-3), non-root `USER` plus temp-dir cleanup after success and injected failure (AC-4), the multi-tool merged series through the image's own CLI entry point (AC-5), the US-4/US-5 suites unchanged with no new network surface (AC-6), and the repo-relative runbook (AC-7).
- US-14 is merged after US-13 and review confirms: the wrapper's single recorded `docker compose run --rm importer` invocation and nothing else (AC-1), exit-code passthrough for 0/1/2 (AC-2), byte-for-byte one-line summary passthrough with no added content (AC-3), no scheduler inside the script (AC-4), and the scratch-database success/failure/recovery test — failed run records `import_run` status and error, data keeps being served, the missed day reappears exactly once on the next run (AC-5).
- The combined owner host session (owner-confirmed scheduling at planning) is recorded in this file: US-26/AC-7 on **both** Agent-tool deployment copies (probe snapshot first — row count, distinct `(session, model)` pairs, row-level per-day token sums — then import exit 0 with `events_written > 0` and imported per-day token totals equal to the probe's row-level sums: the 20-and-18-rows-never-yielded under-reporting gone); US-27/AC-7 in the same session (request-count probe then imported per-day `SUM(prompt_count)` equal to the column sum, no longer the row count); and the three frontend gates deferred since sprint-4 — US-10/AC-8 (filter session against a second-tab `GET /activity` read, wireframe agreement, keyboard-only — its spec UI-16 adds the 200%-zoom and 360-px checks, run as agreed there), US-11/AC-8 (cached copy + offline notice with the API blocked; first-visit empty state), US-12/AC-6 (keyboard-only walkthrough desktop and 360 px; browser Lighthouse ≥ 90). Agreement and scores only, never values.
- US-13/AC-8 and US-14/AC-6 host observations are recorded in this file, in the same owner session or a follow-up one before the sprint review: build succeeds, `docker compose run --rm importer` exits 0 with `events_written > 0`, the api serves `GET /activity` from the volume, non-zero uid, no tool mount visible in the api container, importer with no published port (US-13/AC-8); and the registered daily job completing untouched past one `Asia/Singapore` midnight within the NFR-3 one-minute daily budget, plus the one deliberately-failed run reporting only the sanitised line and exit code (US-14/AC-6).
- A review of every merged diff finds no real personal data, hostnames, real account-bearing host paths, real model names from live logs, real tool names (aliasing rule) or prompt/response marker text in code, tests, fixtures, runbooks or commits.

## Out of scope

- US-21 (backup copies of `activity.db`) — depends on US-13 and US-14 landing; the NFR-13 destination open question still stands. Next candidate.
- US-18 (Chat-tool adapter) — held until US-26's settled grain is proven on the owner's host (its backlog row carries the grain-design note); US-15 (backfill/reclassify) — held.
- US-16 (production tunnel hostname and cross-origin proof), US-19, US-20, US-22.
- Per-deployment attribution of the two Agent-tool copies and any `usage_event` schema change (ADR-3 — architect's remit; the standing owner open question).
- ADR-4 task-rule tuning; NFR-14's real-database budget measurement (architect feedback).
- Any scheduler implementation inside our code (US-14/AC-4 pins there is none) and any notification channel beyond exit code + one line.

## Risks

- US-26's finer-grained route makes derived ids sensitive to the columns it adds to the basis: a tool rewriting a billing/task value between daily reads would leave a stale twin row instead of updating in place. Mitigation: the design's stability rule, AC-3's growing-pair pin, AC-4's distinctness pins, and the AC-7 host re-run over both deployment copies before the sprint exits.
- US-26 stopping on an ADR-3 schema need would strand US-27 mid-sprint (its sums pin to the settled grain). Mitigation: the design-first gate surfaces this before any implementation; the exit condition's contingency releases the sprint on the automation track.
- The accuracy and automation tracks touch the same image content: US-13 bakes the importer into the image while US-26/US-27 change what the importer does. Mitigation: merge-order freedom across tracks is deliberate — the image ships whatever `src/import/**` holds at build; AC-5 runs the same CLI entry point in-process, so accuracy regressions cannot hide in packaging. Review must confirm no adapter logic duplicated into deploy code.
- US-13's automated ACs are config assertions and in-process tests — they cannot prove Docker behaviour. Mitigation: every Docker-truth claim lives in AC-8 as Manual (user); the exit condition requires the host record, mirroring the US-17/AC-8 lesson that fixtures and configs encode assumptions the live host can falsify.
- US-14/AC-6 needs a scheduled `Asia/Singapore` midnight to pass; the sprint cannot close until the owner lets one day pass untouched. Mitigation: the exit condition allows a follow-up session before the sprint review; the wrapper's stubbed tests (AC-1–AC-3) prove the script itself early.
- A real host falsifies the compose assumptions (WAL sidecars, mount permissions, WAL `-shm` failures — ADR-6 Context; the Chat-tool database is WAL per the US-1 findings). Mitigation: copy-before-read is already the adapters' rule (AC-4 pins its temp lifecycle); AC-8's host record will show any falsification before the daily job is trusted.
- The commit that registers the wrapper on the owner's Agent-tool grants that tool import power; the narrowness is the guard (US-14/AC-1 pins a single recorded invocation). Review must reject any widening (extra subcommands, arbitrary arguments).

## Carried-over stories

none. Sprint-5's stories (US-24 PR #61, US-10 PR #63, US-25 PR #68) are all merged and recorded done. The three frontend manual gates carried here (US-10/AC-8, US-11/AC-8, US-12/AC-6) are deferred *verifications* of already-merged stories, not carried stories; US-17/AC-8 closed on the US-25/AC-9 record (data half — the bind-mount half rides US-13/US-14 now being built). The US-5/AC-5 tunnel check remains deferred to US-16.

## Retrospective notes

Left empty until the sprint review.
