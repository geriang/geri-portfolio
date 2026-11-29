# Spec: US-3 — opencode adapter and import run

Status: draft

## Goal

US-3: Add the first real tool adapter (opencode, message-level `session_message` rows), the import-run orchestrator with `import_run` lifecycle and 7-day sliding window, the copy-before-read source handling (ADR-6) and the `import:usage` CLI to `backend/`, on top of the merged US-2 core.

## Design

`docs/design/US-3-opencode-adapter-import.md` — follow its interfaces, row-mapping table, source-schema contract, CLI line format, config delta, error table and diagrams exactly. The US-2 signatures in `docs/design/US-2-usage-database-and-classifier.md` §"Interfaces and signatures (the US-3 contract)" stay normative; do not modify any US-2 module except the two deliberate additive edits (barrel exports, append-only task-rules rules).

## Scope

- New: `backend/src/import/sourceCopy.ts`, `backend/src/import/adapters/opencodeAdapter.ts`, `backend/src/import/runImport.ts`, `backend/src/import/cli.ts`, `backend/tests/fixtures/opencodeDb.ts`, `backend/tests/{sourceCopy,opencodeAdapter,runImport,cli}.test.ts`, `backend/scripts/importTiming.ts`.
- Edited (additive only): `backend/src/import/index.ts` (barrel exports), `backend/config/task-rules.json` (append 6 agent-only rules after the existing six), `backend/package.json` (`scripts` only: `import:usage`, `import:timing`), `backend/jest.config.js` (4 new path-glob `coverageThreshold` entries).
- All test data generated (marker-text fixture `opencode.db`); no new npm dependencies (`better-sqlite3` + `ts-node`, already present, are the only runtimes used).

## Out of scope

- The `GET /activity` API (US-4), Docker packaging (US-13), cron schedule (US-14), Hermes/Open WebUI adapters (US-17/US-18), backfill beyond the window and reclassify (US-15), real imports from the owner's live `opencode.db` (Manual — owner, AC-7). Story Out of scope is authoritative.
- Changes to `src/import/{types,adapter,normalize,classifier,dayLocal,taskRules,activityDb}.ts`, `src/db.ts`, routes, US-2 tests, dependencies, or docs under `docs/requirements/`, `docs/architecture/`, `docs/product/`.

## Acceptance criteria

Copied verbatim from `docs/product/stories/US-3-opencode-adapter-import.md`:

- AC-1: Given a generated fixture `opencode.db` with assistant and user `session_message` rows and a session crossing local midnight, when `npm run import:usage -- --tool opencode --db <fixture>` runs, then message-level `usage_event` rows are written with correct tool, source_id, timestamps, `day_local`, tokens, model and task type, the midnight-crossing session is split across the two correct days, and prompt count equals the number of user messages. (Verified by: Jest/Supertest-style importer tests over generated fixtures.)
- AC-2: Given fixture logs whose `text` fields contain unique marker strings, when an import completes, then no marker string appears anywhere in `activity.db` or in the events the adapter yields. (Verified by: Jest test scanning the database file bytes and adapter output for the markers, per NFR-5.)
- AC-3: Given a completed import, when the same import is run twice, or a second run's window overlaps the first, then the row count and all totals change by 0. (Verified by: Jest test running the import twice and with overlapping windows, per NFR-7/FR-17.)
- AC-4: Given any run, when it finishes, then an `import_run` row records started_at, finished_at, status, events_seen and events_written, and a run with an injected failure mid-way leaves 0 partial rows, status `failed` and non-empty error text containing no source content. (Verified by: Jest test injecting a failure after N events, per NFR-12.)
- AC-5: Given a failed run, when the next daily run starts, then its sliding window (last 7 days) re-reads and recovers the missed events. (Verified by: Jest test: fail, then succeed, totals equal the full fixture, per NFR-12.)
- AC-6: Given the CLI, when it exits, then the exit code is 0 on success and non-zero on failure, stdout is a one-line summary of counts and dates only, and reading a live source database happens only through a copy (or SQLite backup API) — the source file is never opened read-write. (Verified by: Jest test capturing exit code and stdout; review that the adapter opens only a copied file, per ADR-3/ADR-6.)
- AC-7: Given a daily run against a fixture the size of the owner's real opencode database, when it is timed, then it finishes within 1 minute and temporary disk use stays under 2 GB. (Verified by: timing script on the largest available fixture; on the owner's real database: Manual (user).)
- AC-8: Given a fixture in which a second sample tool's events are present alongside opencode's, when both adapters run in one import, then rows from both tools coexist in `usage_event`, share one schema, and the per-day figures combine across tools without interference. (Verified by: Jest test running the opencode adapter plus US-2's dummy adapter over the same fixture, per FR-15.)
- AC-9: Given the new importer and adapter modules, when `npm test -- --coverage` runs in `backend/`, then line coverage of the importer and opencode adapter modules is at least 80%. (Verified by: Jest coverage report in CI, per NFR-10.)

## Files likely touched

Created:

- `backend/src/import/sourceCopy.ts`
- `backend/src/import/adapters/opencodeAdapter.ts`
- `backend/src/import/runImport.ts`
- `backend/src/import/cli.ts`
- `backend/tests/fixtures/opencodeDb.ts`
- `backend/tests/sourceCopy.test.ts`, `backend/tests/opencodeAdapter.test.ts`, `backend/tests/runImport.test.ts`, `backend/tests/cli.test.ts`
- `backend/scripts/importTiming.ts`

Edited (additive only):

- `backend/src/import/index.ts` (barrel), `backend/config/task-rules.json` (appended rules), `backend/package.json` (scripts), `backend/jest.config.js` (thresholds)

Never touched: US-2 modules other than the barrel, `src/db.ts`, routes, US-2 test files, `dependencies`/`devDependencies`/lockfile, docs outside `docs/design/` + `docs/specs/`.

## Tasks

Ordered; run everything from `backend/`. Tests create dbs only under `fs.mkdtempSync(path.join(os.tmpdir(), 'us3-'))`; env (`ACTIVITY_DB_PATH`, `TASK_RULES_CONFIG_PATH`, `ACTIVITY_TIMEZONE`) is set per-test and restored. "Jest/Supertest-style" per AC-1 = Jest integration tests (no HTTP is involved; supertest stays unused here).

1. [ ] Branch: `git fetch --prune && git switch -c agent/us-3-opencode-adapter-import origin/main`. **Verify:** `git branch --show-current` prints the branch name. (Branch name.)
2. [ ] Write `tests/fixtures/opencodeDb.ts` exactly per the design's fixture section: creates `session_v2`/`session_message` (design §"opencode source schema"), handcrafted rows (midnight-crossing `ses_mid`, `build`/`ask`/`general` agents, two id-less twin assistant rows, older-than-window rows, boundary rows at `since`/`until`), caller-supplied `marker` in every `text` field, bulk `messageCount` mode. Generated constants only. **Verify:** `npx tsc --noEmit` passes; a smoke `it()` (inside `tests/opencodeAdapter.test.ts`, added in task 4) builds the fixture and counts rows = expected. (Serves: AC-1, AC-2 foundation.)
3. [ ] Create `src/import/sourceCopy.ts` per the design interface (copies `<src>` and `<src>-wal`, never `-shm`; `cleanup()` rm -rf temp dir; missing source throws). Write `tests/sourceCopy.test.ts`: copy contains marker bytes of the source (sanity), returned `copyPath !== originalPath` and sits under `os.tmpdir()`, the copy opens `readonly` with better-sqlite3 and queries fine **while the source file is chmod 0444** (proves no read-write open of the source — the AC-6 review point), `-shm` is not copied, `cleanup()` removes the dir, missing source throws with the path echoed. **Verify:** `npm test -- tests/sourceCopy` green. (Serves: AC-6.)
4. [ ] Create `src/import/adapters/opencodeAdapter.ts` per the design (`copySourceDatabase` → open copy `{readonly:true}` → design SQL query → `mapRow` dropping `text` → close+cleanup in `finally`), exporting `OPENCODE_TOOL`, `OpenCodeAdapterError`, and test-visible helpers `toInstantIso`/`deriveSourceId`/`mapRow`. Write `tests/opencodeAdapter.test.ts` over the task-2 fixture: tool is `opencode`; window edges inclusive/exclusive; user rows `promptCount=1` tokens `0/0`, assistant rows token/model from `data.tokens`/`data.model`; instants from both TEXT-ISO and INTEGER epoch-millis sources normalize to ISO-Z (pin both in the fixture); metadata keys are exactly `{agent, directory}` and no field of any yielded record contains the marker (AC-2 adapter-output half); id-less rows get `derived:<32 hex>` ids and the twin rows collapse to one record (ADR-3 merge limit — assert the count and that the doc comment on `deriveSourceId` states the limit); bad JSON, non-ISO/non-int time and model-less rows throw `OpenCodeAdapterError` naming the message id, never content. **Verify:** `npm test -- tests/opencodeAdapter` green. (Serves: AC-1, AC-2.)
5. [ ] Append the six `agent`-only rules from the design's "Task-rules config delta" to `backend/config/task-rules.json`, **after** the existing rules, touching nothing else in the file. **Verify:** `npm test -- tests/classifier tests/taskRules tests/adapter tests/schemaAllowlist` stays green (US-2 repo-config assertions unchanged) and `node -e` check shows the appended rules and `Uncategorised` still last. (Serves: AC-1 task-type correctness; NFR-10 config-only change.)
6. [ ] Create `src/import/runImport.ts` per the design: `DEFAULT_WINDOW_DAYS=7`, `computeWindow`, `ImportRunOptions`/`ImportRunSummary`, `ImportFailureInjectedError`, `sanitizeRunError`, `markAbandonedRuns` and the 7-step `runImport` (run row → pull+normalize with `failAfter` seam → **one** `upsertUsageEvents` transaction → finalize success/failed → `wal_checkpoint(TRUNCATE)` on success → `db.close()` in `finally`; returns summary, never throws for run-level errors). **Verify:** `npx tsc --noEmit` passes. (Serves: AC-3, AC-4, AC-5, AC-8.)
7. [ ] Write `tests/runImport.test.ts`: (a) happy run — rows written with correct tool/source_id/timestamps/`day_local`/tokens/model/task_type for the fixture agents (`build`→Coding/implementation, `ask`→Research/questions, `general`→Uncategorised), midnight-crossing `ses_mid` split across `2026-11-26`/`2026-11-27`, `SUM(prompt_count)` per session = user-message count, older-than-window rows absent, `import_run` row has started_at/finished_at/status `success`/counts; (b) AC-3 — run the same import twice and again with an overlapping shifted window: before/after snapshots of `COUNT(*)` and per-day `GROUP BY day_local` `SUM`s (tokens, prompts) are deep-equal, change 0; (c) AC-4 — seed a successful run first, then `failAfter: 3`: usage_event count and totals unchanged by the failed run (0 partial rows), new `import_run` row status `failed`, `finished_at` set, `error` non-empty and containing none of the marker strings; (d) AC-5 — fresh activity db: run with `failAfter`, then rerun the same `computeWindow` without it: per-day totals equal the full fixture; (e) AC-8 — one `runImport` with `[new OpenCodeAdapter(...), dummyAdapter]` (US-2 fixture, registered via `clearToolAdapters`/`registerToolAdapter` where needed): both tools' rows coexist, `PRAGMA table_info` unchanged, and per-day `SUM`s equal the sum of the two adapters' solo runs; (f) abandoned sweep — insert a stale `running` row, start a run, assert it flips to `failed`; (g) AC-2 db-half — after a completed run, `close()` the db and scan the raw bytes of `activity.db` plus `-wal`/`-shm` sidecars if present for every marker string: zero hits; (h) perf sanity — 20k-message fixture imports in < 30 s. **Verify:** `npm test -- tests/runImport` green. (Serves: AC-1, AC-2, AC-3, AC-4, AC-5, AC-8.)
8. [ ] Create `src/import/cli.ts` per the design (flag parsing, factory map `{opencode: ...}`, `clearToolAdapters()` + register, single stdout line format, sanitized error to stderr, exit codes 0/1/2, `main(argv, io)` exported, `require.main` guard runs `process.exit`). Add the `import:usage` and `import:timing` scripts to `backend/package.json` (`ts-node src/import/cli.ts`, precedented by `scrape`). Write `tests/cli.test.ts`: in-process `main(argv, io)` — exact one-line stdout for success and failure, `out` called exactly once, error line only on `err`; spawned (AC-1's literal command + AC-6): `npm run --silent import:usage -- --tool opencode --db <fixture>` with env `ACTIVITY_DB_PATH=<tmp db>` exits 0 and trimmed stdout matches `^import:success tools=opencode window=\d{4}-\d{2}-\d{2}T[\d:.]+Z\/\d{4}-\d{2}-\d{2}T[\d:.]+Z events_seen=\d+ events_written=\d+ days=[\d,.-]*$` and contains no marker; `--fail-after 3` run exits non-zero; `--tool nosuch` exits 2 with usage on stderr and no `activity.db` writes; unset `ACTIVITY_DB_PATH` exits 1. (Use `--silent` so npm's own banner doesn't pollute stdout; assert the CLI's own line directly in the in-process tests.) **Verify:** `npm test -- tests/cli` green. (Serves: AC-1 literal command, AC-6.)
9. [ ] Extend `backend/jest.config.js` `coverageThreshold` with the four path globs from the design (`runImport.ts`, `cli.ts`, `sourceCopy.ts`, `adapters/opencodeAdapter.ts`, lines 80 each), keeping the US-2 entries and `collectCoverageFrom: ['src/import/**/*.ts']` (already covers the new `adapters/` dir). **Verify:** `npm test -- --coverage` exits 0 and prints lines ≥ 80% for all four new files (in-process `main()` calls in task 8 are what cover `cli.ts`); record the numbers in the progress log. (Serves: AC-9.)
10. [ ] Create `backend/scripts/importTiming.ts` per the design: generate the largest available fixture (default 200k messages via `writeOpencodeFixture({messageCount})`) in a temp dir, `runImport` over a window covering it, measure wall time and total temp bytes (fixture dir + source copy dir), print one line of counts/dates only, exit non-zero if ≥ 60 s or ≥ 2 GB. **Verify:** `npm run import:timing` exits 0 and the recorded time/bytes are within targets; paste numbers into the progress log. (Serves: AC-7 automated part. The owner's real-database run stays **Manual (user)** — flag it in the PR body.)
11. [ ] Append the barrel exports to `src/import/index.ts` (`runImport`, `ImportRunOptions`, `ImportRunSummary`, `ImportWindow`, `computeWindow`, `DEFAULT_WINDOW_DAYS`, `sanitizeRunError`, `copySourceDatabase`, `SourceCopy`, `OpenCodeAdapter`, `OPENCODE_TOOL`, `OpenCodeAdapterError`). **Verify:** `npm run build` succeeds and `node -e "const m=require('./dist/import');console.log(typeof m.runImport, typeof m.copySourceDatabase, typeof m.OpenCodeAdapter)"` prints `function function function`. (Serves: AC-9 consumers, US-17/US-18 reuse.)
12. [ ] Full gate: `npm run build`, `npm test`, `npm test -- --coverage`, `npm run lint` all green (US-2 suites unmodified and passing); `git status` shows no `.db`/`-wal`/`-shm`/coverage artifacts staged; `git diff origin/main...HEAD --name-only` lists only files from "Files likely touched"; grep confirms no marker text in code/tests/commits. **Verify:** all commands exit 0. (Serves: AC-1–AC-9 regression gate.)
13. [ ] Commit in small steps (`source copy helper`, `opencode fixture + adapter`, `task rules append`, `import run + lifecycle tests`, `cli + npm script`, `coverage thresholds + timing script`, `barrel`), push `git push -u origin HEAD`, open the PR per environment rules (PR body: Manual AC-7 item for the owner; ADR-6 still proposed). **Verify:** PR diff matches "Files likely touched". (Serves: delivery.)

## Test plan

- Unit (pure/fs): `sourceCopy` incl. the chmod-0444 "source never opened read-write" proof (task 3 → AC-6); `OpenCodeAdapter` mapping/window/hash-derivation/fail-fast errors, metadata keys exactly `{agent, directory}`, marker-free yielded records (task 4 → AC-1, AC-2). Nothing is mocked; real better-sqlite3 on generated temp files.
- Integration: `runImport` happy path incl. midnight split and prompt counts (task 7a → AC-1); double/overlapping import 0-change snapshots (7b → AC-3); injected failure 0 partial rows + failed run row, marker-free error text (7c → AC-4); fail-then-rerun full-fixture totals (7d → AC-5); opencode+dummy combined run (7e → AC-8); abandoned-run sweep (7f); activity.db byte scan for markers (7g → AC-2); 20k sanity (7h).
- CLI: in-process `main()` stdout/exit-code assertions + spawned `npm run --silent import:usage` matching the one-line regex and exit codes (task 8 → AC-1 literal, AC-6).
- Timing script on the 200k-message fixture (task 10 → AC-7 automated part; owner's real-db run Manual).
- Coverage: Jest path-glob thresholds ≥ 80% lines on the four new importer/adapter modules, kept alongside the US-2 gates (task 9 → AC-9).
- All fixtures generated with unique marker strings in `text` fields; never real logs or personal data (NFR-5).
- Criterion map: AC-1→tasks 4/7a/8 (+2); AC-2→tasks 4/7g (+2 marker fixture); AC-3→7b; AC-4→7c; AC-5→7d; AC-6→tasks 3/8; AC-7→10 (+7h); AC-8→7e; AC-9→9 (+12); all→12.

## Assumptions

- ORCHESTRATED DESIGN run: no user interview; defaults chosen per the design's Patterns table (single-transaction run, fail-fast on identity fields, fs-copy over `db.backup()`, option-based test seams).
- opencode column contract is the design's §"opencode source schema" (the repo holds no per-column inspection of a real `opencode.db`; the architecture confirmed table names/semantics only). The generated fixture pins the contract; drift against the owner's real db fails loudly with an actionable error and is caught by the owner's Manual AC-7 run.
- `time_created` in real data may be ISO text or epoch millis — the adapter accepts both (design row-mapping table).
- `npm run --silent` is used in the spawned CLI test so npm's banner cannot be mistaken for CLI stdout; the CLI itself writes exactly one line (asserted in-process).
- ts-node is used from `node_modules/.bin` (verified present; `scrape` script precedents it). `ts-node` is not added to `dependencies`.
- `events_written` counts inserts+updates (US-2 semantics); AC-3 asserts **row counts and SELECTed totals**, not the run counter.
- The appended agent-only rules keep every US-2 repo-config assertion green (checked against `tests/classifier.test.ts` and `tests/adapter.test.ts` line by line before writing task 5).

## Risks

- Real `opencode.db` schema drift from the fixed contract → loud `OpenCodeAdapterError`/SQL error text (ids/column names only); owner's Manual run is the final check.
- Marker tests cover fixture content only; a real-log leak stays possible until the owner's first real import (sprint-1 risk, accepted).
- 200k-message timing fixture is a proxy for "the owner's real size"; NFR-14 says "Needs target if the databases turn out larger" — the script prints measured bytes so the owner can judge.
- Eager materialization of the full window in memory; pathological windows could grow — bounded by the 7-day window and measured by task 10.
- Coverage on `cli.ts` depends on the in-process `main()` tests; if the spawn-only style were used, coverage would silently miss — task 9 verification prints the per-file number.

## Open questions

None blocking. (Non-blocking notes above; the AC texts are all automatable in this container; the AC-7 owner run is Manual by the story's own wording, not an untestable criterion.)

## Branch name

`agent/us-3-opencode-adapter-import` (from the story).

## Deviations

- **tsconfig.json `exclude`:** `backend/scripts/importTiming.ts` (task 10) sits outside tsconfig `rootDir: "src"`, and `backend/tsconfig.json` excludes only `tests`, so `npm run build` (tsc) fails with `TS6059: File ... is not under 'rootDir'` (confirmed empirically). tsconfig.json is not in "Files likely touched" and is not a US-2 module. Owner-approved additive fix: extend `exclude` to `["tests", "scripts"]` (config-only edit; no US-2 module touched). Recorded here and in the PR body.
- **`ImportRunSummary.error?: string` (additive):** the design's normative interface block lists no error field on `ImportRunSummary`, yet the design's CLI section requires the *sanitized error line on stderr* and `runImport` must never throw for run-level errors — without surfacing the text on the summary, `main()` cannot print it (task 8 wording: "sanitized error to stderr"). Added one optional, documented field set only on failed runs (never contains source content; same sanitized text as `import_run.error`). All normative fields unchanged; AC-4 asserts the text from `import_run.error` directly, so no AC relies on the new field.

- **importTiming default 20k (owner-approved):** default message count lowered from 200_000 to 20_000 in `backend/scripts/importTiming.ts` to avoid memory pressure in the container (~1.7 GB available). The 60 s / 2 GB assertions are unchanged; larger sizes remain runnable via CLI argument (`npm run import:timing -- 200000`); real-database timing stays Manual (user). Spec text mismatch: task 10 and the test/risk notes (lines mentioning "200k") still say 200k; the spec is not edited otherwise.

## Progress log

(implementer appends one line per completed task.)
- Resume step 2: importTiming default lowered to 20k (see Deviations); `jest --runInBand` (no coverage): 17 suites / 133 tests passed, ~7 s.
- Step 3A (coverage/build/lint) on 15a86ed: MemAvailable ~1.78 GB, SwapFree 0. `npx jest --runInBand --coverage` exit 0, 17 suites / 133 tests passed, coverageThreshold gate passed. Line coverage: classifier.ts 100%, dayLocal.ts 94.44%, runImport.ts 100%, cli.ts 90.72%, sourceCopy.ts 100%, opencodeAdapter.ts 97.56% (all files 89.29%). `npm run build` (tsc) exit 0. `npm run lint` (eslint .) exit 0. No compiled artifacts left; backend/coverage/ is untracked (not committed). Timing script not run in this step. Nothing committed.
- Step 3B (timing, 15a86ed; MemAvailable ~1.74 GB, SwapFree 0): `timeout 180 npm run import:timing` (default 20k) exit 0: `messages=20013 events_seen=20011 events_written=20011 elapsed_ms=547 temp_bytes=8413184 status=ok` (wall ~1.4 s). `timeout 240 npm run import:timing -- 100000` TIMED OUT (exit 124, no output; killed during/before the import, partial temp dir was ~8 MB) — not retried. Real-database timing remains Manual (user) per AC-7. Observed script bug (not fixed, nothing committed): `process.exit(ok ? 0 : 1)` inside `try` in backend/scripts/importTiming.ts skips the `finally` cleanup, so every completed run leaks a `us3-timing-*` temp dir (~22 MB at 20k); leftovers from earlier runs were removed manually.
- Fix round 1 (R6): the 100k timing run stalled (>240 s, unexplained) and AC-7 automated evidence exists only at 20k. Scaling beyond 20k is unproven and unexplained; real-database timing stays Manual (user) per AC-7. Not rerun.
- Fix round 1 (R1–R5): R1 importTiming uses process.exitCode so finally cleanup runs; R2 temp_bytes now includes copyBytes; R3 readEvents maps only in-window rows (instant validated for all); R4 rows streamed via .iterate(); R5 error text reports value type/length only. See commits.
