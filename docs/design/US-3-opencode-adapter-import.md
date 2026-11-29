# Design: US-3 — opencode adapter and import run

Status: draft

## Story and traceability

- Story: `docs/product/stories/US-3-opencode-adapter-import.md` (Status: approved), sprint-1.
- FR: FR-12, FR-15, FR-17.
- NFR: NFR-3, NFR-5, NFR-7, NFR-10, NFR-11, NFR-12, NFR-14.
- ADR: ADR-3 (accepted), ADR-6 (proposed — US-3 follows its copy-before-read point; if ADR-6 is rejected the CLI stays valid, US-13/US-14 replan — per sprint-1 risks).
- BR: BR-1, BR-4.
- Foundation: US-2 merged code (`backend/src/import/*`, `backend/config/task-rules.json`) and `docs/design/US-2-usage-database-and-classifier.md` (normative signatures). US-3 codes against the US-2 barrel `backend/src/import/index.ts` only; it does **not** modify any US-2 module signature.

## Analysis

### Domain concepts and responsibilities (US-3 additions)

| Concept | Responsibility | Owner module (new) |
|---|---|---|
| `SourceCopy` | Copy-before-read per ADR-6: copy a live tool SQLite file **and its `-wal` sidecar** (never `-shm`) into an OS temp dir; hand back a path to open; `cleanup()` removes the temp dir. The source file is only ever touched with `fs` copy reads — never opened by SQLite read-write. | `backend/src/import/sourceCopy.ts` |
| `OpenCodeAdapter` | The first real `ToolAdapter`: read message-level `session_message` rows of type `user`/`assistant` from an `opencode.db` copy joined to `session_v2`; drop `text` fields inside the adapter; derive `sourceId` where no natural key exists; emit classifier metadata `{agent, directory}` only. | `backend/src/import/adapters/opencodeAdapter.ts` |
| Import run | One run lifecycle: insert `import_run` (`running`) → pull events from N adapters over a sliding window → normalize via US-2 `toUsageEvent` → upsert **all events in one transaction** → finalize the run row (`success`/`failed`, counts, sanitized error) → WAL checkpoint. Returns a machine-readable `ImportRunSummary`. | `backend/src/import/runImport.ts` |
| Sliding window | `computeWindow(now, days)` — last-7-days default (story Notes / NFR-12 recovery). Deterministic: `now` injectable for tests. | `backend/src/import/runImport.ts` |
| Import CLI | `npm run import:usage -- --tool opencode --db <path>`: parse argv, build adapters, call `runImport`, print **exactly one** stdout summary line of counts and dates only, exit 0/1/2. `main(argv): number` is exported and side-effect-free except stdout/stderr, so Jest can drive it directly and a spawn test can verify the real exit code. | `backend/src/import/cli.ts` |
| Task-rules tuning | Add `agent`-only rules (append-only) so opencode's `{agent, directory}` metadata yields a spread of task types instead of almost everything falling into `Uncategorised`. Config edit only — explicitly anticipated by the US-2 spec ("US-3 tunes them as a config edit", NFR-10). | `backend/config/task-rules.json` |

Reused as-is (US-2, merged — not redefined, not weakened): `ToolAdapter` + registry (`adapter.ts`), `RawUsageRecord`/`UsageEvent` (`types.ts`), `toUsageEvent` (`normalize.ts`), `classify` (`classifier.ts`), `toDayLocal`/`DayConversionError` (`dayLocal.ts`), `loadTaskRulesConfig` (`taskRules.ts`), `openActivityDb`/`initActivitySchema`/`upsertUsageEvents` (`activityDb.ts`).

**Deliberate additive changes to US-2-owned files (the only two):**
1. `src/import/index.ts` — append barrel exports for the new modules (`runImport`, `computeWindow`, types, `copySourceDatabase`, `OpenCodeAdapter`). No existing export changes.
2. `backend/config/task-rules.json` — append new rules after the existing six (see Design). No existing rule, keyword or ordering changes.
Plus non-code edits: `backend/package.json` (scripts only, no dependency changes) and `backend/jest.config.js` (coverage thresholds only).

### Which sqlite API

`backend/` uses **better-sqlite3** (dependency `^13.1.1`) everywhere — that is what the adapter, the copy opens and the activity db all use. Node `node:sqlite` is not used anywhere; it is not introduced. **No new dependencies** (matching US-2). Copying is plain `fs.copyFileSync` — better-sqlite3's `db.backup()` was considered and rejected because it requires opening the live source with SQLite at all; the ADR-6-sanctioned "copy the database file with its WAL file" route via `fs` keeps the source entirely outside every SQLite connection.

### opencode source schema (as inspected by the architecture)

The architecture ("First tools" table) records table/field names only: `opencode.db` holds `session_message` rows of type `assistant`/`user` and `session_v2` per session. Assistant messages carry model, timestamps, tokens and cost; user messages carry the agent and model in metadata; sessions carry directory, agent, model and token totals; the `text` fields hold prompt content. No per-column dump of the real file exists in the repo (the US-1 findings file covers only Hermes/Open WebUI), so this design **fixes the column contract below**; the generated fixture implements exactly this contract, and the adapter names the expected columns in its error text so a drift against a real `opencode.db` fails loudly with an actionable message. Recorded under Open questions.

```sql
-- what the adapter expects in the source copy:
session_v2(id TEXT, directory TEXT, agent TEXT, model TEXT, time_created TEXT|INTEGER)
session_message(id TEXT NULL, session_id TEXT, type TEXT ('user'|'assistant'),
                time_created TEXT|INTEGER, data TEXT (JSON))
-- data JSON fields read: agent, model, tokens.input, tokens.output
-- data JSON fields DROPPED inside the adapter: text (prompt content) and anything unknown
```

### Query (against the copy, opened read-only)

```sql
SELECT m.id AS id, m.session_id AS sessionId, m.type AS type,
       m.time_created AS timeCreated, m.data AS data,
       s.directory AS directory, s.agent AS sessionAgent, s.model AS sessionModel
FROM session_message m
LEFT JOIN session_v2 s ON s.id = m.session_id
WHERE m.type IN ('user','assistant')
```

Window filtering happens in JS after instant normalization, because `time_created` is contractually either an ISO-8601 string with a UTC designator or integer epoch millis (mixed/legacy formats make a portable SQL `BETWEEN` unsafe). Materialized eagerly into an array (see interface below) to keep the copy's lifetime deterministic.

### Row mapping (message-level, per story Notes — never session totals)

| Source | usage_event field | Rule |
|---|---|---|
| message instant | `occurredAtUtc` | `toInstantIso(timeCreated)`: integer → `new Date(ms).toISOString()`; string with `Z`/`±HH:MM` designator → as-is; anything else → `OpenCodeAdapterError` (fail fast). A session's messages therefore land on the correct `day_local` individually — a midnight-crossing session splits across the two days. |
| message id | `sourceId` | non-empty string id → as-is; else `derived:` + first 32 hex chars of `sha256("opencode|sessionId|type|isoTime|inputTokens|outputTokens")` — the ADR-3 derived id. **Merge limit (ADR-3, documented in code):** two genuinely distinct id-less messages with the same session, type, instant and token counts collapse into one row. The fixture pins this behavior. |
| user message | `promptCount` | `1`; assistant messages `0`. AC-1: `SUM(prompt_count)` per session = number of user messages. |
| assistant `data.tokens.input/output` | `inputTokens/outputTokens` | integers ≥ 0; missing → 0; negative or non-numeric → `OpenCodeAdapterError`. User messages: `0`/`0`. `cost` is read by nobody — no column exists for it (NFR-5 allow-list). |
| `data.model` ?? `session_v2.model` | `model` | first non-empty wins (BR-5); empty everywhere → `OpenCodeAdapterError` naming the message id (fail fast; a silent `unknown` model would hide source drift — see Patterns). |
| `data.agent` ?? `session_v2.agent` + `session_v2.directory` | → `metadata {agent, directory}` | classifier input only (story Notes: agent name + project directory as metadata only); never stored (US-2 schema has no column); raw project names therefore never reach `activity.db` (NFR-5). |
| `data.text` (user and assistant) | — | **dropped inside the adapter** — never copied into a `RawUsageRecord` field (BR-1, AC-2). |

### Impact analysis (files/modules affected)

| File | Change |
|---|---|
| `backend/src/import/sourceCopy.ts` | new |
| `backend/src/import/adapters/opencodeAdapter.ts` | new (one new file = one new tool, NFR-10) |
| `backend/src/import/runImport.ts` | new |
| `backend/src/import/cli.ts` | new |
| `backend/src/import/index.ts` | edit — additive barrel exports |
| `backend/config/task-rules.json` | edit — append agent-only rules (additive) |
| `backend/package.json` | edit — `scripts` only: `import:usage`, `import:timing`. No dependency changes |
| `backend/jest.config.js` | edit — add path-glob `coverageThreshold` entries for the new modules |
| `backend/tests/fixtures/opencodeDb.ts` | new — generated `opencode.db` fixture builder |
| `backend/tests/{sourceCopy,opencodeAdapter,runImport,cli}.test.ts` | new |
| `backend/scripts/importTiming.ts` | new — AC-7 timing script (not a Jest test) |

Untouched: every US-2 module under `src/import/` except the barrel, `src/db.ts`, routes, US-2 test files (read as regression gates), docs under `docs/requirements/`, `docs/architecture/`, `docs/product/`.

### Coupling, cohesion, reuse notes

- Layering stays as US-2 defined it: `sourceCopy.ts` depends on nothing but `fs`/`os`/`path` + `better-sqlite3`; `adapters/opencodeAdapter.ts` depends on `types`/`adapter` (via the barrel) and `sourceCopy`; `runImport.ts` depends on `activityDb`, `normalize`, `taskRules`, `adapter` — and takes adapter **instances** as input, so it is registry-agnostic and trivially testable with in-memory fixtures (`DummyAdapter`). The registry is used only by `cli.ts` (registration at CLI boot, `clearToolAdapters()` first so `main()` is re-entrant in tests).
- `runImport` never imports the opencode adapter, and the adapter never imports `runImport` — the Strategy boundary keeps them independent; `cli.ts` is the only file that wires them (Composition Root role).
- Structural privacy guarantee inherited from US-2: `metadata` has no column, so text leaking through metadata cannot land in the db anyway; AC-2's byte scan closes the remaining loop for the columns that do exist.
- Coupling risk: `runImport` must not learn tool-specific knowledge — enforced by keeping `--db` interpretation inside the CLI's per-tool factory map (`Record<string, (opts) => ToolAdapter>`), not in `runImport`.
- Cohesion risk: `sourceCopy` is a standalone module (not a method on the adapter) so US-17/US-18 adapters reuse the exact same copy-before-read path; a per-adapter copy would duplicate the ADR-6 logic N times.

### Risks

| Risk | Mitigation |
|---|---|
| Real `opencode.db` columns drift from the contract (no in-repo per-column inspection) | Fail-fast `OpenCodeAdapterError`/SQL error naming the expected table/column; fixture pins the contract; open question flagged for the owner's first real run (AC-7 manual) |
| Adapter leaks text | text read only inside the row-mapping function, never stored on a returned object; AC-2 byte scan of `activity.db` (+`-wal`) and of every yielded record |
| Derived-id collisions merge distinct rows | ADR-3 accepted trade-off; documented in code; fixture contains two id-less identical-key messages pinning the merged result |
| `import_run.error` echoes source content on an unexpected throw | Sanitizer keeps `name: first line of message` truncated to 500 chars; adapter errors are constructed to contain ids/timestamps/column names only; test asserts no marker appears in the error column |
| Memory on the timing fixture | eager materialization chosen for deterministic copy lifetime; 200k records ≈ tens of MB; AC-7 script measures and enforces < 1 min and < 2 GB temp |

## Use case

```mermaid
flowchart LR
    owner([Site owner])
    agentNode([Hermes agent])
    dev([Adapter developer])
    subgraph System["US-3 import pipeline (backend)"]
        uc1(["UC-1 Import opencode usage (FR-12, FR-16)"])
        uc2(["UC-2 Recover after failed run (NFR-12, FR-17)"])
        uc3(["UC-3 Import several tools in one run (FR-15)"])
        uc4(["UC-4 Add a tool adapter (FR-15, NFR-10)"])
    end
    owner --- uc1
    agentNode --- uc1
    agentNode --- uc2
    owner --- uc3
    dev --- uc4
```

| UC | Actor | Goal | Preconditions | Main flow | Alternative flows | Postconditions | ACs |
|---|---|---|---|---|---|---|---|
| UC-1 | Owner / Hermes agent | opencode activity recorded in `activity.db` on demand | fixture/source `opencode.db` exists; `ACTIVITY_DB_PATH` set | `npm run import:usage -- --tool opencode --db <path>` → copy → read → classify → upsert → `import_run(success)` | Unknown tool → exit 2, usage to stderr; source missing → exit 1, run `failed` | message-level rows with correct `day_local`; one stdout line; exit 0 | AC-1, AC-6, AC-7 |
| UC-2 | Hermes agent | missed events recovered by next run | previous run `failed`; events within the 7-day window | next run's `computeWindow` re-reads the window; upsert fills the gap | source rows older than the window → not recovered (US-15 backfill, out of scope) | totals equal the full fixture; failed rows never partial | AC-3, AC-4, AC-5 |
| UC-3 | Owner | combined multi-tool figures | opencode adapter + US-2 `dummyAdapter` registered | `runImport` with both adapters, one window, one run row | one adapter throws → whole run `failed`, 0 partial rows (atomicity beats partial combination) | rows of both tools coexist; per-day figures combine | AC-8 |
| UC-4 | Adapter developer | add a tool with one file | US-2 `ToolAdapter` + registry exist | new file under `src/import/adapters/`, factory entry in `cli.ts` | schema drift → allow-list test fails | no schema change | AC-9 (pattern gate), AC-8 |

## Design

### Components and interfaces (TypeScript signatures)

```ts
// src/import/sourceCopy.ts                                    — new
export interface SourceCopy {
  readonly originalPath: string;      // what we were given (never opened by SQLite)
  readonly copyPath: string;          // inside dir; open this read-only
  readonly dir: string;               // fs.mkdtempSync(path.join(os.tmpdir(), 'usage-src-'))
  cleanup(): void;                    // fs.rmSync(dir, { recursive: true, force: true })
}
export function copySourceDatabase(
  srcPath: string,
  opts?: { tempRootHint?: string },   // test seam for the temp dir location
): SourceCopy;
// Copies srcPath and, when present, `${srcPath}-wal`. Never copies `-shm`
// (a stale shm from the live process is invalid; SQLite recovers the WAL).
// Throws Error('source database not found: <path>') when srcPath does not exist.
```

```ts
// src/import/adapters/opencodeAdapter.ts                      — new
export const OPENCODE_TOOL = 'opencode';
export class OpenCodeAdapterError extends Error {   // messages carry ids/timestamps/column names only
  constructor(message: string);                     // never source text (NFR-5)
}
export interface OpenCodeAdapterOptions {
  sourceDbPath: string;                             // the operator-supplied --db value
  tempRootHint?: string;                            // passed through to copySourceDatabase
}
export class OpenCodeAdapter implements ToolAdapter {
  readonly tool = OPENCODE_TOOL;
  constructor(options: OpenCodeAdapterOptions);
  // Copies, opens the copy with new Database(copyPath, { readonly: true }),
  // runs the query, maps rows, closes and cleans up in `finally`, then returns.
  readEvents(sinceUtc: string, untilUtc: string): RawUsageRecord[];  // Iterable<RawUsageRecord> widened
  // helpers, exported for unit tests:
  // toInstantIso(value: unknown): string
  // deriveSourceId(row): string
  // mapRow(row: JoinRow): RawUsageRecord
}
```

```ts
// src/import/runImport.ts                                     — new
import type Database from 'better-sqlite3';
export const DEFAULT_WINDOW_DAYS = 7;
export interface ImportWindow { sinceUtc: string; untilUtc: string }   // inclusive/exclusive
export function computeWindow(now?: Date, days?: number): ImportWindow;

export interface ImportRunOptions {
  adapters: readonly ToolAdapter[];         // instances — runImport knows no tool names
  activityDbPath?: string;                  // precedence into openActivityDb: option > env
  window: ImportWindow;                     // CLI passes computeWindow(...)
  rulesConfig?: TaskRulesConfig;            // default: loadTaskRulesConfig()
  failAfter?: number;                       // test seam: throw after N records pulled (pre-upsert)
  now?: () => Date;                         // default: () => new Date() — started/finished stamps
}
export interface ImportRunSummary {
  runId: number;                            // import_run.id
  tools: string[];
  status: 'success' | 'failed';
  startedAt: string; finishedAt: string;    // ISO Z
  sinceUtc: string; untilUtc: string;
  eventsSeen: number; eventsWritten: number;
  days: string[];                           // distinct day_local values touched, ascending
}
export function runImport(options: ImportRunOptions): ImportRunSummary;
// 1. db = openActivityDb({ path }); initActivitySchema(db);
// 2. markAbandonedRuns(db) — stale 'running' rows → failed, error 'abandoned run'.
// 3. INSERT import_run (started_at = now(), status 'running') -> runId.
// 4. for each adapter: for (const rec of adapter.readEvents(since, until)) { count seen;
//      if (seen === failAfter) throw new ImportFailureInjectedError();
//      events.push(toUsageEvent(rec, adapter.tool, config)); }
// 5. upsertUsageEvents(db, events) — ONE transaction (US-2): error anywhere above ⇒
//    nothing was inserted, 0 partial rows (NFR-12).
// 6. UPDATE import_run SET finished_at, status 'success', events_seen, events_written.
//    catch → UPDATE ... status 'failed', error = sanitizeRunError(err).
// 7. on success: db.pragma('wal_checkpoint(TRUNCATE)')  (ADR-6 end-of-run checkpoint).
//    finally: db.close(). Returns the summary; never throws for run-level errors
//    (config errors such as missing ACTIVITY_DB_PATH propagate from openActivityDb).
export function sanitizeRunError(err: unknown): string;
// `${err.name}: ${firstLine(err.message)}` truncated to 500 chars; never echoes source rows.
export class ImportFailureInjectedError extends Error {}
```

```ts
// src/import/cli.ts                                           — new
export interface CliIo {
  out?: (line: string) => void;             // default: line => process.stdout.write(line + '\n')
  err?: (line: string) => void;             // default: stderr
}
export function main(argv: readonly string[], io?: CliIo): number;
// flags: --tool <name> (repeatable), --db <path> (source db for the last --tool),
//        --window-days <n> (default 7), --now <iso> (default now),
//        --fail-after <n> (test seam, documented as such).
// ACTIVITY_DB_PATH (env) locates activity.db — per ADR-6 configuration-via-env.
// Adapter factories (Composition Root): { opencode: (o) => new OpenCodeAdapter(o) }.
// clearToolAdapters(); register factory-built adapters; runImport(...); print ONE line:
//   success: import:success tools=a,b window=<since>/<until> events_seen=<n> events_written=<n> days=<d1,d2>
//   failure: import:failed  tools=a,b window=<since>/<until> events_seen=<n> events_written=<0> days=
// counts and dates only (AC-6); the sanitized error line goes to stderr, never stdout.
// exit codes: 0 success | 1 run failed / bad flag value | 2 unknown tool / missing required flag.
if (require.main === module) process.exit(main(process.argv.slice(2)));
```

```jsonc
// backend/package.json — scripts added (no dependency changes)
"import:usage":  "ts-node src/import/cli.ts",    // precedented by "scrape": "ts-node src/scraper.ts"
"import:timing": "ts-node scripts/importTiming.ts"
```

```js
// backend/jest.config.js — coverageThreshold extended (US-2 entries kept)
'./src/import/runImport.ts': { lines: 80 },
'./src/import/cli.ts': { lines: 80 },
'./src/import/sourceCopy.ts': { lines: 80 },
'./src/import/adapters/opencodeAdapter.ts': { lines: 80 },
```

### Task-rules config delta (append-only; existing 6 rules untouched)

opencode metadata is `{agent, directory}` only, and every shipped rule requires a `command` or `title` key — with US-2 semantics (a rule matches only when **every** match key is present) nearly all opencode events would land in `Uncategorised`. Appending `agent`-only rules **after** the existing six keeps every US-2 test assertion green (verified against `tests/classifier.test.ts` and `tests/adapter.test.ts`, whose repo-config-dependent fixtures all match one of the first six rules or lack `agent` entirely):

```jsonc
{ "taskType": "Debugging/fixing",       "match": { "agent": ["debug", "fix"] } },
{ "taskType": "Review/testing",         "match": { "agent": ["review", "qa"] } },
{ "taskType": "Writing/documentation",  "match": { "agent": ["write", "doc"] } },
{ "taskType": "Planning/design",        "match": { "agent": ["plan", "architect"] } },
{ "taskType": "Research/questions",     "match": { "agent": ["ask", "research"] } },
{ "taskType": "Coding/implementation",  "match": { "agent": ["build", "code"] } }
```

`taskTypes`, `version`, `timezone` and rules 1–6 are byte-identical to the merged file. (Note the substring semantics already accepted in US-2: keyword `ask` matches agent `task-…`; the fixture avoids accidental hits and the `Uncategorised` fixture agent is `general`, which contains no keyword.)

### Fixture builder (`tests/fixtures/opencodeDb.ts`, generated data only)

```ts
export interface OpencodeFixtureOptions {
  dir: string;                    // writes <dir>/opencode.db
  messageCount?: number;          // bulk mode for perf sanity (default small handcrafted set)
  marker?: string;                // unique marker embedded in every text field
}
export interface OpencodeFixtureInfo { dbPath: string; userMessages: number; assistantMessages: number }
export function writeOpencodeFixture(options: OpencodeFixtureOptions): OpencodeFixtureInfo;
```

Handcrafted rows (deterministic constants, `2026-11-…` instants, generated directory `/fixture/projects/alpha/src`):
- `ses_mid` crosses SG midnight: user `2026-11-26T15:59:59Z` (agent `build`, day `2026-11-26`) + assistant `2026-11-26T16:00:05Z` (`tokens.input/output = 120/340`, day `2026-11-27`) → AC-1 split.
- an `ask`-agent session → `Research/questions`; an `orchestrator`-style agent `general` → `Uncategorised` (task-type variety without touching rule keywords used by US-2 tests — `general` contains none of them).
- two id-less (`id NULL`) assistant rows with identical session/type/instant/tokens and different `text` → one derived row (ADR-3 merge limit pinned).
- rows outside the 7-day window (older) → excluded; boundary rows at exactly `since` (included) and `until` (excluded).
- every `text` field contains the caller's unique `marker` string (AC-2 bait); all data is generated — no real prompts, paths or personal data (NFR-5).

## Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Strategy + Registry (continuing US-2) | first real adapter without the importer knowing tool specifics; "one new file per tool" (NFR-10) | `OpenCodeAdapter` behind `ToolAdapter`; `cli.ts` registers | per-tool switches in `runImport` (rejected: coupling) | US-17/US-18 copy the file shape; CLI factory map grows by one line per tool |
| Composition Root | wiring adapters to CLI flags (`--db`) belongs in one place | `cli.ts` factory map | adapters parsing argv themselves (rejected: untestable) | `runImport` stays a pure in-process function driven directly by Jest |
| Template Method over the source copy | every tool needs the same ADR-6 copy→open-readonly→read→cleanup dance | `copySourceDatabase` + adapter `finally` | `better-sqlite3` `db.backup()` (rejected: opens the live source through SQLite at all); per-adapter copies (rejected: duplicated ADR-6 logic) | one audited "source never opened read-write" site; temp dirs always removed |
| Unit of Work (single transaction) | NFR-12 atomic run — a failed run leaves 0 partial rows | all events buffered, one `upsertUsageEvents` call | per-adapter transactions (rejected: mid-run failure would leave the first tool's rows committed) | a pathological giant window keeps all rows in memory (bounded by the 7-day window; measured by AC-7) |
| Null-object-ish `Uncategorised` + fail-fast on identity fields | every event gets a task type, but an event with no model/time is data drift | `classify` fallback stays; `model`/instant problems throw | defaulting `model: 'unknown'` (rejected: silently pollutes FR-8 splits) | source-format breakage surfaces as a `failed` run with a visible error, not bad data |
| Test seam (option, not env) | deterministic failure/window injection | `failAfter`, `now`, `window`, `tempRootHint` options | env-var seams (rejected: leaks test config into prod surface) | prod CLI exposes the same seams under documented flags used only by tests |

## Diagrams

### Class diagram (static structure; `existing` = US-2 merged code)

```mermaid
classDiagram
    class ToolAdapter {
        <<interface>>
        <<existing>>
        +tool: string
        +readEvents(sinceUtc untilUtc) Iterable~RawUsageRecord~
    }
    class OpenCodeAdapter {
        <<new>>
        +tool: string
        +readEvents(sinceUtc untilUtc) RawUsageRecord[]
        -options: OpenCodeAdapterOptions
        -mapRow(row) RawUsageRecord
        -deriveSourceId(row) string
    }
    class SourceCopy {
        <<new>>
        +originalPath: string
        +copyPath: string
        +dir: string
        +cleanup() void
    }
    class RunImport {
        <<new module>>
        +runImport(options) ImportRunSummary
        +computeWindow(now days) ImportWindow
        +sanitizeRunError(err) string
    }
    class ImportRunOptions {
        <<new>>
        +adapters: ToolAdapter[]
        +window: ImportWindow
        +failAfter: number
    }
    class ImportRunSummary {
        <<new>>
        +runId: number
        +status: string
        +eventsSeen: number
        +eventsWritten: number
        +days: string[]
    }
    class Cli {
        <<new module>>
        +main(argv io) number
    }
    class ActivityDb {
        <<existing>>
        +openActivityDb(options) Database
        +upsertUsageEvents(db events) UpsertResult
    }
    ToolAdapter <|.. OpenCodeAdapter : implements
    OpenCodeAdapter ..> SourceCopy : uses copySourceDatabase
    RunImport ..> ToolAdapter : pulls records
    RunImport ..> ActivityDb : run row + one upsert tx
    Cli ..> RunImport : wires and calls
    Cli ..> OpenCodeAdapter : factory map
```

### Sequence diagram — main flow (one successful import)

```mermaid
sequenceDiagram
    participant T as Jest test (or Hermes agent)
    participant C as cli.ts main
    participant R as runImport.ts
    participant A as OpenCodeAdapter
    participant S as sourceCopy.ts
    participant N as normalize.ts (US-2)
    participant D as activityDb.ts (US-2)
    T->>C: --tool opencode --db opencode.db
    C->>D: openActivityDb + initActivitySchema + insert import_run running
    C->>R: runImport(adapters, window)
    R->>A: readEvents(sinceUtc, untilUtc)
    A->>S: copySourceDatabase(opencode.db)
    S-->>A: copyPath in temp dir (db + wal copied)
    A->>A: open copy readonly, query rows, drop text fields
    A->>S: cleanup (finally)
    A-->>R: RawUsageRecord list (no prompt text)
    R->>N: toUsageEvent(record, opencode, config)
    N-->>R: UsageEvent (day_local, task_type filled)
    R->>D: upsertUsageEvents(db, all events) one transaction
    D-->>R: UpsertResult seen and written
    R->>D: update import_run success + wal_checkpoint(TRUNCATE)
    R-->>C: ImportRunSummary
    C-->>T: one stdout line, exit 0
```

### Sequence diagram — injected failure (AC-4 / AC-5)

```mermaid
sequenceDiagram
    participant T as Jest test
    participant R as runImport.ts
    participant A as OpenCodeAdapter
    participant D as activityDb.ts (US-2)
    T->>R: runImport(failAfter = 3)
    R->>D: insert import_run running
    R->>A: readEvents(since, until)
    A-->>R: records 1..3 consumed then seam throws
    Note over R,D: upsert never started - zero partial rows
    R->>D: update import_run failed, sanitized non-empty error
    R-->>T: summary status failed, exit non-zero via CLI
    T->>R: next run same window (no seam)
    R->>D: upsert full window
    R-->>T: totals equal the full fixture (recovered)
```

### State diagram — import_run lifecycle as written by US-3

```mermaid
stateDiagram-v2
    [*] --> running : runImport start
    running --> success : upsert committed + checkpoint
    running --> failed : adapter or upsert error
    running --> failed : abandoned sweep (process died before finish)
    success --> [*]
    failed --> [*] : next windowed run recovers (AC-5)
```

### ER diagram — `activity.db` (US-3 adds **no** schema change)

```mermaid
erDiagram
    %% both entities are EXISTING (US-2 schema) - US-3 adds no column,
    %% no index and no table; it only writes rows into them.
    USAGE_EVENT {
        int id PK
        string tool
        string source_id
        string occurred_at_utc
        string day_local
        int input_tokens
        int output_tokens
        int prompt_count
        string model
        string task_type
    }
    IMPORT_RUN {
        int id PK
        string started_at
        string finished_at
        string status
        int events_seen
        int events_written
        string error
    }
```

`UNIQUE(tool, source_id)` from US-2 is the idempotency key AC-3 leans on; the AC-2 byte scan and the NFR-5 allow-list test stay unchanged. The comment marks the absence of any schema delta.

## Data model

**No schema delta.** US-3 writes the existing `usage_event` and `import_run` tables (US-2 DDL, unchanged) and appends rules to `config/task-rules.json` (see the config delta above — config data, not schema). Migration notes: none. `initActivitySchema` is called on every run (idempotent). `import_run.status` values written by US-3: `running` → `success`/`failed`, plus the abandoned sweep rewriting stale `running` rows to `failed`.

## Error handling and edge cases

| Case | Behavior | Verified by |
|---|---|---|
| `--db` path missing | `copySourceDatabase` throws before any run row → CLI prints usage to stderr, exit 2 (bad invocation) / 1 (file vanished mid-usage: thrown from adapter → run marked failed) | cli.test |
| Source JSON `data` invalid | `OpenCodeAdapterError` naming message id + "data is not valid JSON" (no content) → run `failed`, 0 rows | opencodeAdapter.test |
| `time_created` neither ISO-Z string nor integer | `OpenCodeAdapterError` (id echoed) → run `failed` | opencodeAdapter.test |
| Model absent on message and session | `OpenCodeAdapterError` → run `failed` (no silent `'unknown'`) | opencodeAdapter.test |
| Id-less duplicate messages | merged on the derived hash id (ADR-3 documented limit) | opencodeAdapter.test |
| `--fail-after N` reached | `ImportFailureInjectedError` before the upsert → `import_run` `failed`, error text = sanitized `name: message`, no marker substring present | runImport.test (AC-4) |
| Upsert fails mid-transaction (e.g. CHECK) | better-sqlite3 rolls the whole call back (US-2) → run `failed`, 0 partial rows | runImport.test |
| Same import twice / overlapping windows | upsert changes values in place → row count and all per-day totals change by 0 | runImport.test (AC-3) |
| Stale `running` row from a killed process | swept to `failed` at the next run start (`error = 'abandoned run'`) | runImport.test |
| CLI unknown `--tool` | stderr usage line, exit 2, nothing written to `activity.db` | cli.test |
| `ACTIVITY_DB_PATH` unset | `openActivityDb` throws (US-2) → CLI catches before run row, stderr, exit 1 | cli.test |
| stdout content | exactly one line matching `^import:(success|failed) tools=… window=… events_seen=\d+ events_written=\d+ days=…$` — counts and dates only | cli.test (AC-6) |
| Live source while importing | source opened only by `fs` copy; chmod-0444 test proves no read-write open; `-shm` never copied | sourceCopy.test (AC-6 review point) |
| Timing | generated 200k-message fixture: run < 60 s, temp copy < 2 GB | scripts/importTiming.ts (AC-7 automated part) |

## Security and privacy

- Prompt/response `text` is read inside `mapRow` and discarded — it is never assigned to any `RawUsageRecord` field; metadata is `{agent, directory}` only (story Notes), and US-2's metadata-less schema keeps it unpersistable. AC-2 scans the `activity.db` bytes (plus `-wal`/`-shm` if present after close) and `JSON.stringify` of every yielded record for the fixture markers.
- Source file is never opened by SQLite (copy-before-read, ADR-6); the copy is read-only and deleted in `finally`.
- Error text paths: `sanitizeRunError` keeps `name: first line`, ≤ 500 chars; all US-3-constructed errors contain ids, timestamps and column names only; the AC-4 test asserts no marker appears in `import_run.error`.
- Raw project names: `directory` exists only in metadata → classifier input → never stored (NFR-5). Fixture directories are generated (`/fixture/projects/alpha/src`).
- Activity db + temp dirs live under `fs.mkdtempSync(os.tmpdir(), …)` in tests; `*.db` stays gitignored. No real logs, no personal data anywhere (all fixtures generated).
- No new network surface, no secrets, no new dependencies.

## Test strategy

| Level | What | Mocked | Verifies |
|---|---|---|---|
| Unit | `sourceCopy`: copies db+wal, never `-shm`, copy ≠ source, readonly open of copy works while source is chmod 0444, cleanup removes dir, missing source throws | nothing (real fs, real better-sqlite3) | AC-6 (review point) |
| Unit | `OpenCodeAdapter` over generated fixture: row mapping (tool, sourceId, instants, tokens, model, promptCount), user=1/assistant=0 prompts, window edges inclusive/exclusive, id-less hash derivation + merge limit, fail-fast errors for bad JSON/time/model, metadata keys are exactly `{agent, directory}` | nothing | AC-1, AC-2 (yielded-output half) |
| Integration | `runImport` twice + overlapping windows: `COUNT(*)` and per-day `SUM`s change by 0 | nothing | AC-3 |
| Integration | `runImport({failAfter: 3})`: 0 usage_event rows from the run, `import_run.status='failed'`, error non-empty and marker-free; previously imported rows untouched | `failAfter` seam | AC-4 |
| Integration | fail → rerun same window: per-day totals equal the full fixture | `failAfter` seam | AC-5 |
| Integration | `runImport({adapters: [openCodeAdapter, dummyAdapter]})`: both tools' rows coexist under one schema; `GROUP BY day_local` totals equal the sum of the two adapters' individual runs | nothing | AC-8 |
| Integration (CLI in-process) | `main(argv, {out, err})`: exact one-line stdout, exit codes 0/1/2, unknown tool | io capture only | AC-6 |
| Integration (CLI spawned) | `npm run --silent import:usage -- --tool opencode --db <fixture>` with env `ACTIVITY_DB_PATH=<tmp>`: exit 0, single stdout line matching the regex; `--fail-after` run exits non-zero | nothing (child process) | AC-1 (the story's literal command), AC-6 |
| Byte scan | after a completed import, read the whole `activity.db` (+ sidecars) and scan for markers; scan yielded records too | nothing | AC-2 |
| Perf sanity (Jest) | fixture with 20k messages imports in < 30 s | nothing | AC-7 support |
| Timing script | `scripts/importTiming.ts` on the largest generated fixture (200k messages): wall < 60 s, temp bytes < 2 GB; prints counts/dates only | nothing | AC-7 (automated part; owner's real-db run stays Manual) |
| Coverage gate | `npm test -- --coverage` path-glob thresholds ≥ 80% lines on `runImport.ts`, `cli.ts`, `sourceCopy.ts`, `adapters/opencodeAdapter.ts` (plus the US-2 gates, kept) | — | AC-9 |

Every acceptance criterion is served by at least one row; the AC→task map is repeated in the spec's test plan.

## Deviations from architecture

none. Implements ADR-3 (CLI trigger with exit code + one-line summary, adapter interface, upsert idempotence, sliding 7-day window, derived source ids with the documented merge limit) and follows the proposed ADR-6's copy-before-read rule for the source (copy db+wal to temp, open read-only, never open the source read-write; end-of-run WAL checkpoint). Uses `better-sqlite3` and adds no dependencies, per the architecture's storage stack and "keep the number of moving parts small".

## Open questions

None blocking. Non-blocking notes (carried as spec assumptions): the per-column opencode contract (table names and field semantics were architecture-inspected; no per-column dump exists in the repo — fixture pins the contract, the owner's AC-7 manual real-db run is the real check); ADR-6 remains `proposed` (US-3 follows it; rejection would only affect US-13/US-14 per the sprint risk).

## Change log

| Change | Reason |
|---|---|
| Initial version | US-3 design from the approved story, merged US-2 code and design, architecture opencode inspection table, ADR-3/ADR-6 |
