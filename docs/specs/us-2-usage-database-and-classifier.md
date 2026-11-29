# Spec: US-2 — Usage database and importer core

Status: draft

## Goal

US-2: Create the `activity.db` schema, the shared `ToolAdapter` interface + registry, the versioned task-rules config with a first-match-wins classifier, and the `Asia/Singapore` day-conversion module in `backend/`, so US-3 (and later US-4/US-17/US-18) can build on a fixed contract.

## Design

`docs/design/US-2-usage-database-and-classifier.md` — follow its interfaces, DDL, config format, patterns and error table exactly. The signatures in its "Interfaces and signatures (the US-3 contract)" section are normative for US-3.

## Scope

- New modules under `backend/src/import/`: `types.ts`, `dayLocal.ts`, `taskRules.ts`, `classifier.ts`, `adapter.ts`, `normalize.ts`, `activityDb.ts`, `index.ts` (barrel = the public contract).
- New committed config: `backend/config/task-rules.json` (BR-6 candidate list + `Uncategorised` last, `version: 1`, `timezone: "Asia/Singapore"`).
- New Jest tests under `backend/tests/` + generated fixtures under `backend/tests/fixtures/` (dummy adapter, alt config, generated event data).
- Edit `backend/jest.config.js` only to add `collectCoverageFrom` and a path-glob `coverageThreshold` for AC-7.
- Timezone library choice: **no new dependency** — built-in `Intl.DateTimeFormat` (Node 22 full-icu, verified in this environment). `date-fns-tz` explicitly rejected (fixed UTC+8 zone; team-of-one keeps moving parts small).

## Out of scope

- The `import:usage` CLI, `import_run` row writes, sliding-window policy, copy-before-read (US-3); `GET /activity` (US-4); reclassify (US-15); backups (US-21); any real tool data (US-17/US-18). Story Out of scope is authoritative.
- Changes to `backend/src/db.ts`, `src/index.ts`, existing routes or dependencies (`package.json` dependencies must not change).

## Acceptance criteria

Copied verbatim from `docs/product/stories/US-2-usage-database-and-classifier.md`:

- AC-1: Given the backend package, when the schema is created, then `activity.db` contains `usage_event` (id, tool, source_id, occurred_at_utc, day_local, input_tokens, output_tokens, prompt_count, model, task_type) with a unique key on (tool, source_id), and `import_run` (id, started_at, finished_at, status in running/success/failed, events_seen, events_written, error), matching the architecture's data model. (Verified by: Jest schema test against the created file via `PRAGMA table_info` / `sqlite_master`.)
- AC-2: Given the created schema, when the column allow-list test runs, then no column other than `import_run.error` can hold free text and every column name is on the allow-list of dates, token counts, prompt counts, model names, task types and tool names. (Verified by: Jest test comparing the schema against the allow-list, per NFR-5.)
- AC-3: Given a task type rules config (versioned file with the BR-6 candidate list plus "Uncategorised") and fixture event metadata, when the classifier runs, then the first matching rule assigns the task type and an event matching no rule is assigned "Uncategorised". (Verified by: Jest classifier tests covering match, first-match-wins and fallback.)
- AC-4: Given a config edit that renames a task type or reorders rules, when the classifier runs with no code change, then classifications follow the edited config. (Verified by: Jest test loading a second fixture config; per NFR-10.)
- AC-5: Given events timestamped 23:59:59 and 00:00:00 `Asia/Singapore`, including one whose UTC date differs from the local date, when the day conversion runs, then each event's `day_local` is the correct `Asia/Singapore` calendar day. (Verified by: Jest boundary tests, per NFR-11.)
- AC-6: Given the adapter interface, when a second sample adapter is added in tests, then a new tool is supported with one new adapter file and no schema change. (Verified by: Jest test using a dummy second adapter; per NFR-10.)
- AC-7: Given the new modules, when `npm test -- --coverage` runs in `backend/`, then line coverage of the classifier and day-conversion modules built by this story is at least 80% (the importer and adapter modules are gated by US-3/AC-9; the client-side aggregation module arrives with US-6). (Verified by: Jest coverage report in CI, per NFR-10.)

## Files likely touched

Created:

- `backend/src/import/types.ts`, `dayLocal.ts`, `taskRules.ts`, `classifier.ts`, `adapter.ts`, `normalize.ts`, `activityDb.ts`, `index.ts`
- `backend/config/task-rules.json`
- `backend/tests/fixtures/DummyAdapter.ts`, `backend/tests/fixtures/task-rules.alt.json`, `backend/tests/fixtures/events.ts`
- `backend/tests/dayLocal.test.ts`, `taskRules.test.ts`, `classifier.test.ts`, `activityDb.test.ts`, `schemaAllowlist.test.ts`, `adapter.test.ts`

Edited:

- `backend/jest.config.js` (coverage options only)

Never touched: `backend/src/db.ts`, `src/index.ts`, routes, `package.json`/lockfile, docs under `docs/requirements/`, `docs/architecture/`, `docs/product/`.

## Tasks

Ordered checklist; each task ends with its verification and the ACs it serves. Run tests from `backend/` (`npm test -- tests/<name>`). Tests write databases only to `fs.mkdtempSync(path.join(os.tmpdir(), 'us2-'))` and set `ACTIVITY_DB_PATH`/paths explicitly (never the `portfolio.db` `__dirname` pattern).

1. [x] Branch: `git fetch --prune && git switch -c agent/us-2-usage-database-and-classifier origin/main`. **Verify:** `git branch --show-current` prints the branch name. (Branch name.)
2. [x] Create `src/import/types.ts` (`RawUsageRecord`, `UsageEvent` — exact fields from the design). Create `src/import/dayLocal.ts` (`DEFAULT_TIMEZONE`, `DayConversionError`, `toDayLocal` via `Intl.DateTimeFormat('en-CA', {timeZone, year:'numeric', month:'2-digit', day:'2-digit'})`, env `ACTIVITY_TIMEZONE` default, strict input validation per the design error table). **Verify:** `npx tsc --noEmit` passes. (Serves: AC-5 foundation.)
3. [x] Write `tests/dayLocal.test.ts`: a table of instants — SG 23:59:59 (`2026-11-26T15:59:59Z` → `2026-11-26`), SG 00:00:00 (`2026-11-26T16:00:00Z` → `2026-11-27`), a UTC-date-differs-from-local-date case (`2026-11-26T23:30:00Z` → `2026-11-27`), a UTC-ahead-of-local-date case (`2026-11-27T01:00:00Z` → `2026-11-27`), month rollover (`2026-12-31T16:00:00Z` → `2027-01-01`) and year rollover (`2027-12-31T16:30:00Z` → `2028-01-01`); invalid inputs throw `DayConversionError` (garbage string, no-UTC-designator `"2026-11-26 23:59:59"`, unsupported zone name); offset-style input `2026-11-26T20:00:00+08:00` accepted. **Verify:** `npm test -- tests/dayLocal` green. (Serves: AC-5.)
4. [x] Create `config/task-rules.json` exactly as the design's config section (BR-6 six candidates + `Uncategorised` last, `version: 1`, `timezone: "Asia/Singapore"`, ordered rules). **Verify:** `node -e "JSON.parse(require('fs').readFileSync('config/task-rules.json','utf8'))"` passes and the last `taskTypes` entry is `Uncategorised`. (Serves: AC-3, AC-4.)
5. [x] Create `src/import/taskRules.ts` (`TaskRulesConfig`, `TaskRule`, `TaskRulesConfigError`, `validateTaskRulesConfig` with every rule from the design's validation list, `loadTaskRulesConfig` with arg > `TASK_RULES_CONFIG_PATH` > `defaultTaskRulesConfigPath()`, and `defaultTaskRulesConfigPath()` resolving `../../config/task-rules.json` from the module dir). **Verify:** `npx tsc --noEmit` passes. (Serves: AC-3, AC-4.)
6. [x] Create `src/import/classifier.ts` (`UNCATEGORISED`, `ruleMatches` — case-insensitive trimmed substring keyword semantics per the design, `classify` — ordered first-match-wins, `Uncategorised` fallback, never throws). Write `tests/classifier.test.ts`: a fixture event matching one rule gets that type; **first-match-wins** with two rules whose keywords both match the same metadata (e.g. agent `debug-writer` matching Debugging and Writing rules — assert the earlier-listed type, then swap order in a local config copy and assert the flip); no-match metadata (`{}`) → `Uncategorised`; unknown metadata keys → `Uncategorised`; rules `[]` → `Uncategorised`; repo config loads via `loadTaskRulesConfig()` and classifies a fixture with `command: "fix-crash"` as `Debugging/fixing`. **Verify:** `npm test -- tests/classifier` green. (Serves: AC-3.)
7. [x] Write `tests/taskRules.test.ts`: default path exists and validates; **AC-4** — `tests/fixtures/task-rules.alt.json` renames `Debugging/fixing` → `Bugfixing` and moves the Review/testing rule before Debugging; classify the same fixture metadata under both configs with zero code change and assert the labels/order results differ as specified; validation errors: `version: 2`, `Uncategorised` absent, `Uncategorised` not last, duplicate task types, rule `taskType` outside the list, empty keyword array — each throws `TaskRulesConfigError`. **Verify:** `npm test -- tests/taskRules` green. (Serves: AC-3, AC-4.)
8. [x] Create `src/import/activityDb.ts` — DDL **verbatim from the design's Data model section** (columns, `UNIQUE(tool, source_id)`, CHECKs, indexes), `openActivityDb` (path: `options.path` > `ACTIVITY_DB_PATH`, else throw; `PRAGMA journal_mode = WAL` and `busy_timeout = 5000` unless `readonly`), `initActivitySchema` (idempotent), `upsertUsageEvents` (single transaction, `INSERT ... ON CONFLICT(tool, source_id) DO UPDATE SET occurred_at_utc=excluded.occurred_at_utc, day_local=excluded.day_local, input_tokens=excluded.input_tokens, output_tokens=excluded.output_tokens, prompt_count=excluded.prompt_count, model=excluded.model, task_type=excluded.task_type`, returns `{seen, written}`; rolls back on error). No import of `src/db.ts`. **Verify:** `npx tsc --noEmit` passes. (Serves: AC-1, AC-2, AC-6.)
9. [x] Write `tests/activityDb.test.ts` (AC-1): open at a temp path via `ACTIVITY_DB_PATH`, `initActivitySchema`, then assert `PRAGMA table_info(usage_event)` / `PRAGMA table_info(import_run)` column names and types match the story's lists in order, `sqlite_master` shows the unique index on `(tool, source_id)` (e.g. `PRAGMA index_list` + `index_info`), `PRAGMA journal_mode` = `wal`; re-running `initActivitySchema` is a no-op; inserting a duplicate `(tool, source_id)` raw row throws; `upsertUsageEvents` of the same event twice leaves one row with updated values; a negative token count throws and leaves the transaction's prior rows for that call rolled back; missing `ACTIVITY_DB_PATH` (and no option) throws without touching any file. **Verify:** `npm test -- tests/activityDb` green. (Serves: AC-1.)
10. [x] Write `tests/schemaAllowlist.test.ts` (AC-2, NFR-5): read `PRAGMA table_info` for both tables from a freshly created temp db; assert the set of `table.column` names **equals** the design's allow-list table (no extra, none missing); assert every TEXT column is one of the enumerated-name/date columns `{tool, source_id, occurred_at_utc, day_local, model, task_type, started_at, finished_at, status, error}` — i.e. the only column that can hold free text is `import_run.error`; assert the status CHECK rejects `'unknown'`. Fixture values written first are generated constants only (e.g. `tool: 'sample-tool'`, `model: 'sample-model-1'`). **Verify:** `npm test -- tests/schemaAllowlist` green. (Serves: AC-2.)
11. [x] Create `src/import/adapter.ts` (`ToolAdapter` interface, registry `registerToolAdapter` / `getToolAdapter` / `listToolNames` / `clearToolAdapters`, `AdapterRegistryError` on double registration) and `src/import/normalize.ts` (`toUsageEvent` composing `toDayLocal(record.occurredAtUtc, timeZone ?? config.timezone)` and `classify(record.metadata, config)`). **Verify:** `npx tsc --noEmit` passes. (Serves: AC-6.)
12. [x] Create `tests/fixtures/DummyAdapter.ts` — a second sample tool (`tool = 'dummy-tool'`, plus a sibling `first-tool = 'sample-tool'` dataset in `tests/fixtures/events.ts`) implementing `ToolAdapter` over in-memory generated `RawUsageRecord`s with classifier metadata keys (`agent`, `command`, `title`, `directory`) only — **no prompt/response text anywhere** (NFR-5). Write `tests/adapter.test.ts` (AC-6): snapshot `PRAGMA table_info` of both tables; register the dummy adapter via the registry; run `readEvents` → `toUsageEvent` → `upsertUsageEvents` for both tools' rows; assert rows from both tools coexist, `task_type`/`day_local` are filled, `listToolNames()` contains both tools, and `PRAGMA table_info` is **identical before/after** the new adapter (no schema change); duplicate registration throws `AdapterRegistryError`. **Verify:** `npm test -- tests/adapter` green. (Serves: AC-6.)
13. [x] Create `src/import/index.ts` barrel exporting the public contract (everything listed in the design's module table). **Verify:** `npm run build` succeeds and `node -e "const m=require('./dist/import'); console.log(typeof m.classify, typeof m.toDayLocal, typeof m.openActivityDb)"` prints `function function function`. (Serves: AC-6 — US-3 codes against one entry point.)
14. [x] Edit `backend/jest.config.js`: add `collectCoverageFrom: ['src/import/**/*.ts']` and `coverageThreshold: { './src/import/classifier.ts': { lines: 80 }, './src/import/dayLocal.ts': { lines: 80 } }` (Jest 30 path-glob thresholds); keep the existing preset/testMatch keys. **Verify:** `npm test -- --coverage` exits 0 and prints per-file lines ≥ 80% for `classifier.ts` and `dayLocal.ts` (expect ~100% from tasks 3/6/7); record the numbers in the progress log. (Serves: AC-7.)
15. [x] Full gate: `npm run build`, `npm test`, `npm test -- --coverage`, `npm run lint` all green; `git status` shows no `.db`/`-wal`/`-shm` files staged (temp dirs only); `git grep -n "portfolio.db" src/import` returns nothing. **Verify:** all commands exit 0. (Serves: AC-1–AC-7 regression gate.)
16. [x] Commit in small steps (`import core + day conversion`, `task rules config + classifier`, `activity db + upsert`, `adapter interface + dummy adapter test`, `coverage config`), push `git push -u origin HEAD`, open the PR per environment rules. **Verify:** `git diff origin/main...HEAD --name-only` lists only the files in "Files likely touched". (Serves: delivery.)

## Test plan

- Unit (pure): `classify`/`ruleMatches` — match, first-match-wins, keyword case/trim, fallback, empty rules (task 6 → AC-3). `toDayLocal` — SG midnight boundaries at 23:59:59/00:00:00, UTC-date≠local-date cases, month/year rollover, invalid inputs (task 3 → AC-5). Nothing is mocked: the functions are pure and `better-sqlite3`/`Intl` are real.
- Config: repo `config/task-rules.json` loads and validates; alt fixture config rename+reorder changes results with no code change (tasks 6–7 → AC-3, AC-4); every validation failure mode throws `TaskRulesConfigError` (task 7).
- Integration (real SQLite on temp files): schema via `PRAGMA table_info`/`sqlite_master`/`index_list` incl. WAL + unique key (task 9 → AC-1); allow-list equality + single free-text column `import_run.error` (task 10 → AC-2); dummy second adapter end-to-end with unchanged schema (task 12 → AC-6).
- Coverage gate: Jest path-glob thresholds ≥ 80% lines on `classifier.ts` and `dayLocal.ts`, enforced by `npm test -- --coverage` in CI (task 14 → AC-7). Importer/adapter modules are intentionally not threshold-gated here (US-3/AC-9).
- All fixtures are generated constants (task 10/12); no real logs or personal data (NFR-5, requirements assumptions).
- Criterion map: AC-1→task 9; AC-2→task 10; AC-3→tasks 6–7; AC-4→task 7; AC-5→task 3; AC-6→task 12 (+13); AC-7→task 14; all→task 15.

## Assumptions

- Node 22 full-icu is the runtime (verified here: `Intl.DateTimeFormat` with `Asia/Singapore` formats correctly); task 3's tests fail loudly if a future runtime lacks tz data. `Asia/Singapore` is fixed UTC+8 with no DST, which makes the `Intl` approach exactly equivalent to fixed-offset conversion.
- The upsert primitive (`upsertUsageEvents`) belongs to the storage layer of this story (it is the "unique key and upsert" schema work US-3 depends on); the importer CLI, windowing and `import_run` row writes stay in US-3, whose coverage gate (AC-9) covers those modules. The dummy-adapter test drives `readEvents → toUsageEvent → upsertUsageEvents` directly — no importer needed for AC-6.
- The keyword sets in the shipped `config/task-rules.json` are provisional defaults exercising the BR-6 list; US-3 tunes them as a config edit (allowed by NFR-10; metadata keys `agent`/`command`/`title`/`directory` come from the architecture's inspected opencode structure).
- `ACTIVITY_TIMEZONE` and `TASK_RULES_CONFIG_PATH` env overrides exist per the architecture's Configuration section ("the time zone ... come from environment variables") but default to `Asia/Singapore` and the repo config; production behavior is unaffected.
- `source_id` is stored as opaque adapter-derived text (ADR-3 allows hashes); the allow-list test classifies it as a key column, not free text.
- `package.json` scripts are unchanged (no `import:usage` yet — US-3).

## Risks

- **Adapter leaking text into `metadata`** (NFR-5 residual): structurally limited — metadata has no column; the allow-list test (task 10) and US-3's marker-text test are the guards.
- **Config drift from the DDL contract**: any hand-edit of the DDL that adds a column breaks task 10 by design — treat that failure as a signal to revisit the design, not to widen the allow-list casually.
- **Keyword-substring matching is coarse** (ADR-4's accepted trade-off): more events may land in `Uncategorised` until US-3 tunes the rules.
- **Path-glob coverage thresholds** depend on Jest ≥ 29.8 behavior (repo has Jest ^30) — verified locally in task 14 before pushing.
- **`Intl` tz database absent** on an exotic runtime → loud failure in task 3; fallback would be adding `date-fns-tz` (documented rejection), a later-story decision if it ever occurs.

## Deviations from architecture / ADRs

none. Follows ADR-3 (dedicated `activity.db` via `better-sqlite3`, WAL, `ACTIVITY_DB_PATH`, unique key + upsert, adapter interface; `portfolio.db` `__dirname` logic explicitly not reused) and ADR-4 (versioned metadata-only rules config, first-match-wins, `Uncategorised` always last), and the architecture's data model column-for-column (design ER/DDL section cites `docs/architecture/architecture.md` §Data model).

## Open questions

None blocking. (Non-blocking assumptions above; nothing here contradicts an ADR, NFR or acceptance criterion, and every criterion is automatable in this container.)

## Branch name

`agent/us-2-usage-database-and-classifier` (from the story).

## Progress log

(implementer appends one line per completed task.)

- Task 1 done: branch `agent/us-2-usage-database-and-classifier` created from `origin/main` after `git fetch --prune`; `git branch --show-current` printed the branch name.
- Task 2 done: `src/import/types.ts` + `src/import/dayLocal.ts` created; `npx tsc --noEmit` passed. Commit `25d0e21`.
- Task 3 done: `tests/dayLocal.test.ts` green — 15/15 passed (SG 23:59:59/00:00:00, UTC-date-differs both directions, month/year rollover, invalid inputs, offset-style input, ACTIVITY_TIMEZONE override). Commit `25d0e21`.
- Task 4 done: `config/task-rules.json` created verbatim from the design; JSON.parse passed and last `taskTypes` entry is `Uncategorised`. Commit `8db1888`.
- Task 5 done: `src/import/taskRules.ts` created; `npx tsc --noEmit` passed. Commit `8db1888`.
- Task 6 done: `src/import/classifier.ts` + `tests/classifier.test.ts` green — 10/10 passed (match, first-match-wins + reorder flip, `{}`/unknown-keys/`[]` fallbacks, repo config classifies `command: "fix-crash"` as `Debugging/fixing`). Commit `8db1888`.
- Task 7 done: `tests/taskRules.test.ts` + `tests/fixtures/task-rules.alt.json` green — 21/21 passed (AC-4 rename `Debugging/fixing`→`Bugfixing` and Review-rule reorder change results with zero code change; every validation failure mode throws `TaskRulesConfigError`). Commit `8db1888`.
- Task 8 done: `src/import/activityDb.ts` created with the design's DDL verbatim; `npx tsc --noEmit` passed. Commit `7cf68fb`.
- Task 9 done: `tests/activityDb.test.ts` green — 11/11 passed (PRAGMA column lists in order, unique index on (tool,source_id), WAL, idempotent init, duplicate raw row throws, upsert-twice-one-row, negative token rolls back the call, missing path throws without touching files). Commit `7cf68fb`.
- Task 10 done: `tests/schemaAllowlist.test.ts` green — 5/5 passed (table.column set equals allow-list; only `import_run.error` free-text-capable; no metadata/prompt/response columns; status CHECK rejects `'unknown'`; generated fixture constants only). Commit `7cf68fb`.
- Task 11 done: `src/import/adapter.ts` + `src/import/normalize.ts` created; `npx tsc --noEmit` passed. Commit `8459cd6`.
- Task 12 done: `tests/fixtures/DummyAdapter.ts`, `tests/fixtures/events.ts` + `tests/adapter.test.ts` green — 6/6 passed (registry, `AdapterRegistryError` on duplicate, both tools' rows coexist with filled task_type/day_local, `PRAGMA table_info` identical before/after the second adapter, window semantics). Commit `8459cd6`.
- Task 13 done: `src/import/index.ts` barrel; `npm run build` succeeded and the node -e check printed `function function function`; `defaultTaskRulesConfigPath()` resolves and exists from `dist/import` too. Commit `8459cd6`.
- Task 14 done: `jest.config.js` coverage options added; `npm test -- --coverage` exit 0 — classifier.ts lines **100%**, dayLocal.ts lines **94.44%** (threshold 80%). Commit `e236da9`.
- Task 15 done: `npm run build` 0, `npm test` 0 (13 suites, 79 tests passed), `npm test -- --coverage` 0, `npm run lint` 0; `git status` clean of `.db`/`-wal`/`-shm`/coverage artifacts (temp dirs only); `git grep -n "portfolio.db" backend/src/import` returns nothing (one comment reworded, commit `51e3551`).
- Task 16 done: committed in five logical steps + gate fix; pushed `agent/us-2-usage-database-and-classifier`. PR intentionally not opened (orchestrated run). `git diff origin/main...HEAD --name-only` lists only files from "Files likely touched".

### Acceptance criteria evidence

| AC | Status | Evidence |
|---|---|---|
| AC-1 | Met | `npm test -- tests/activityDb` → 11/11 passed; `PRAGMA table_info`/`index_list`/`index_info`/`journal_mode=wal` asserted in `tests/activityDb.test.ts`. |
| AC-2 | Met | `npm test -- tests/schemaAllowlist` → 5/5 passed; full `table.column` set equals the design's allow-list; free-text-capable set is exactly `['import_run.error']`. |
| AC-3 | Met | `npm test -- tests/classifier` → 10/10 and `npm test -- tests/taskRules` → 21/21 passed; match/first-match-wins/fallback covered. |
| AC-4 | Met | `tests/taskRules.test.ts` alt-config tests pass (rename → `Bugfixing`, reorder flips winner) with zero code change. |
| AC-5 | Met | `npm test -- tests/dayLocal` → 15/15 passed incl. `2026-11-26T23:30:00Z` → `2026-11-27` (UTC date ≠ local date) and midnight boundaries. |
| AC-6 | Met | `npm test -- tests/adapter` → 6/6 passed; dummy second adapter end-to-end, `PRAGMA table_info` identical before/after. |
| AC-7 | Met | `npm test -- --coverage` exit 0: classifier.ts lines 100%, dayLocal.ts lines 94.44% (≥ 80 via path-glob `coverageThreshold`). |


## Progress log

- 2026-11-27 review fix R1 (SHOULD): tightened `UTC_DESIGNATOR` in `src/import/dayLocal.ts` to require a `\d{2}:\d{2}` time component before the designator, so date-only strings ("2026-11-26") now throw `DayConversionError`. Added throw cases to `tests/dayLocal.test.ts`. Verified: `npm test -- tests/dayLocal` → 20/20 passed.
- 2026-11-27 review fix R2 (NIT, folded into R1): designator now matches the design exactly — `Z` or `+/-HH:MM` only (`+HH`, `+HHMM`, lowercase `z` rejected); throw cases added for each. Verified: same run.
- 2026-11-27 review fix R3/R4 (NITs): not fixed, out of scope for this fix pass (per orchestrator instruction; listed for the PR body).
