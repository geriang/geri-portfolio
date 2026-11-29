# Design: US-2 — Usage database and importer core

Status: draft

## Story and traceability

- Story: `docs/product/stories/US-2-usage-database-and-classifier.md` (Status: approved), sprint-1.
- FR: FR-12, FR-13, FR-14.
- NFR: NFR-5, NFR-10, NFR-11.
- ADR: ADR-3 (accepted), ADR-4 (accepted).
- BR: BR-1, BR-4, BR-5, BR-6.
- Downstream consumers: US-3 (importer CLI + first real adapter), US-4 (read-only API), US-17/US-18 (adapters). The interfaces in this design are the contract they code against.

## Analysis

### Domain concepts and responsibilities

| Concept | Responsibility | Owner module (new) |
|---|---|---|
| `RawUsageRecord` | One normalised usage record as an adapter yields it: source id, UTC instant, token/prompt counts, model, and classifier metadata. Never holds prompt or response text (BR-1). | `backend/src/import/types.ts` |
| `UsageEvent` | A `RawUsageRecord` completed with `tool`, `day_local` and `task_type` — the row shape of `usage_event`. | `backend/src/import/types.ts` |
| `ToolAdapter` | The per-tool strategy: read a tool's local data and yield `RawUsageRecord`s. Adding a tool = one new adapter file (NFR-10, ADR-3). | `backend/src/import/adapter.ts` |
| Task rules config | Versioned file: fixed task type list (BR-6 candidates + `Uncategorised` last) and an ordered rule list matching metadata only (ADR-4). | `backend/config/task-rules.json` |
| Classifier | First-match-wins mapping metadata → task type; no match → `Uncategorised` (FR-13, FR-14). | `backend/src/import/classifier.ts` + `taskRules.ts` (loader/validation) |
| Day conversion | Convert an instant to the `Asia/Singapore` calendar day (BR-4, NFR-11). | `backend/src/import/dayLocal.ts` |
| Activity database | Own `activity.db`: schema creation (WAL), open helpers, upsert on the unique key (FR-12, FR-17 primitive). | `backend/src/import/activityDb.ts` |

### Responsibilities that stay out of this story (US-3)

The importer CLI (`import:usage`), `import_run` lifecycle writes, sliding-window policy, failure injection/recovery and the copy-before-read logic (ADR-6) live in US-3. This story provides the primitives US-3 composes: registry, classifier, day conversion, schema, upsert.

### Reuse of existing code

- `better-sqlite3` (already a dependency) opens `activity.db`; no new SQL library.
- Jest + ts-jest setup (`backend/jest.config.js`, `tests/**/*.test.ts`) is reused; only the coverage options are added.
- **Deliberately not reused:** `backend/src/db.ts`. Its `__dirname`-relative `portfolio.db` path resolves differently under `src/` and `dist/`, which the architecture explicitly flags ("The current `portfolio.db` path logic is not reused"). US-2 never imports `db.ts` and takes the `activity.db` path only from an explicit argument or `ACTIVITY_DB_PATH`, with **no fallback default**.
- `*.db` is already gitignored (`.gitignore` line `*.db`); tests write databases only into an OS temp dir.
- Time zone: **no new dependency**. Node 22.23 with full ICU is verified in this environment (`new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Singapore', ...})` formats correctly), so day conversion uses built-in `Intl.DateTimeFormat`. `date-fns-tz` was considered and rejected: one fixed UTC+8 zone (no DST) does not justify a runtime dependency for a team-of-one project (architecture: "keep the number of moving parts small").

### Impact analysis (files/modules affected)

All additions; no existing file changes except `backend/jest.config.js` (coverage options):

| File | Change |
|---|---|
| `backend/config/task-rules.json` | new — versioned rules config (BR-6 list) |
| `backend/src/import/{types,dayLocal,taskRules,classifier,adapter,normalize,activityDb,index}.ts` | new — the ingestion core modules |
| `backend/tests/{dayLocal,taskRules,classifier,activityDb,schemaAllowlist,adapter}.test.ts` | new — Jest tests |
| `backend/tests/fixtures/DummyAdapter.ts`, `backend/tests/fixtures/task-rules.alt.json`, `backend/tests/fixtures/events.ts` | new — generated fixture data (NFR-5: generated only) |
| `backend/jest.config.js` | edit — `collectCoverageFrom` + path-glob `coverageThreshold` for AC-7 |

`backend/src/db.ts`, `src/index.ts` and existing routes are untouched — no Express change in this story.

### Coupling, cohesion, risks

- Layering: `types.ts` depends on nothing; `classifier.ts`/`dayLocal.ts` depend only on `types.ts`; `adapter.ts` (interface + registry) depends only on `types.ts`; `normalize.ts` composes classifier + dayLocal; `activityDb.ts` depends only on `types.ts`. `index.ts` is the single barrel US-3 imports — the only contract surface.
- The classifier must never receive the raw record, only `metadata: Record<string, string>` — this enforces BR-1 structurally: an adapter that leaked text into metadata could still only get a task type out (metadata is not stored).
- Config path resolution lives in the loader (`taskRules.ts`), resolved relative to the module's own directory at a fixed source depth (`backend/src/import/` and `backend/dist/import/` both reach `backend/config/` via `../../config`), with `TASK_RULES_CONFIG_PATH` as override. A dedicated test asserts the default path exists, so the `__dirname` fragility class of bug is caught.
- Risks: (1) an adapter leaks prompt text into `metadata` — mitigated by NFR-5 (metadata is never stored; US-3's marker tests scan the db file); (2) `Intl` tz data missing on some future runtime — mitigated by a bootstrapping test that fails loudly on the `Asia/Singapore` conversion; (3) schema drift from the architecture data model — mitigated by the allow-list test comparing against the literal allow-list.

## Use case

```mermaid
flowchart LR
    owner([Site owner])
    dev([US-3 implementer])
    subgraph System["US-2 ingestion core (backend)"]
        uc1(["UC-1 Create usage schema (FR-12, NFR-5)"])
        uc2(["UC-2 Classify task type (FR-13, FR-14)"])
        uc3(["UC-3 Convert to local day (BR-4, NFR-11)"])
        uc4(["UC-4 Add a new tool adapter (FR-15, NFR-10)"])
    end
    owner --- uc1
    owner --- uc2
    owner --- uc3
    dev --- uc2
    dev --- uc4
```

| UC | Actor | Goal | Preconditions | Main flow | Alternative flows | Postconditions | ACs |
|---|---|---|---|---|---|---|---|
| UC-1 | Site owner (via Jest) | A dedicated `activity.db` with the architecture's schema | `ACTIVITY_DB_PATH` points to a writable temp path | Call `openActivityDb` + `initActivitySchema`; inspect via `PRAGMA table_info` / `sqlite_master` | Path missing → clear error, no `__dirname` fallback; file exists → schema is idempotent | File holds `usage_event` + `import_run` in WAL mode | AC-1, AC-2 |
| UC-2 | US-3 implementer (importer, later automated) | Each event gets one task type from the fixed list | Rules config loaded and valid; metadata present | `classify(metadata, config)` scans rules in order; first match wins | No rule matches → `Uncategorised`; invalid config → `TaskRulesConfigError` | Task type from the configured list is returned | AC-3, AC-4 |
| UC-3 | US-3 implementer (importer) | Each event lands on the correct `Asia/Singapore` day | Instant is a valid ISO-8601 UTC string | `toDayLocal(occurredAtUtc)` → `YYYY-MM-DD` | Unparseable/instant without explicit zone → `DayConversionError` | Correct `day_local`, equal for all visitors | AC-5 |
| UC-4 | US-3 implementer | Support a new tool with one new file | `ToolAdapter` interface + registry exist | Add adapter file, `registerToolAdapter(a)`, run the shared normalize+upsert path | Schema drift would fail the allow-list test | New tool's rows coexist; zero schema change | AC-6 |

## Design

### Modules and responsibilities

| Module | Exports | Responsibility |
|---|---|---|
| `import/types.ts` | `RawUsageRecord`, `UsageEvent` | Shared data shapes, the contract between adapters, classifier, importer and storage |
| `import/dayLocal.ts` | `toDayLocal()`, `DEFAULT_TIMEZONE`, `DayConversionError` | Instant → `Asia/Singapore` calendar day via `Intl.DateTimeFormat` |
| `import/taskRules.ts` | `loadTaskRulesConfig()`, `defaultTaskRulesConfigPath()`, `validateTaskRulesConfig()`, `TaskRulesConfigError`, types `TaskRulesConfig`, `TaskRule` | Load + validate the versioned config; enforce list invariants (BR-6, FR-14) |
| `import/classifier.ts` | `classify()`, `ruleMatches()` | Pure first-match-wins evaluation |
| `import/adapter.ts` | `ToolAdapter` (interface), `registerToolAdapter()`, `getToolAdapter()`, `listToolNames()`, `clearToolAdapters()`, `AdapterRegistryError` | Per-tool strategy interface + in-process registry |
| `import/normalize.ts` | `toUsageEvent()` | Compose `RawUsageRecord` + tool + config + tz into `UsageEvent` |
| `import/activityDb.ts` | `openActivityDb()`, `initActivitySchema()`, `upsertUsageEvents()`, types | Own database file lifecycle, WAL, schema DDL, idempotent upsert |
| `import/index.ts` | barrel re-export of all of the above | The single public contract for US-3/US-4/US-17/US-18 |

### Interfaces and signatures (the US-3 contract)

```ts
// import/types.ts
export interface RawUsageRecord {
  sourceId: string;          // stable per-tool record id; UNIQUE(tool, source_id) key
  occurredAtUtc: string;     // ISO 8601 with explicit UTC designator, e.g. "2026-11-26T15:59:59Z"
  inputTokens: number;       // integer >= 0
  outputTokens: number;      // integer >= 0
  promptCount: number;       // integer >= 0 (0 for assistant-side records, e.g.)
  model: string;             // model name, stored and shown (BR-5)
  metadata: Record<string, string>;
  // classifier input only (agent, command, directory, title keywords);
  // MUST NOT contain prompt or response text (BR-1); never stored.
}

export interface UsageEvent {
  tool: string;
  sourceId: string;
  occurredAtUtc: string;
  dayLocal: string;          // YYYY-MM-DD, Asia/Singapore (BR-4)
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
  model: string;
  taskType: string;          // one of config.taskTypes
}

// import/adapter.ts
export interface ToolAdapter {
  readonly tool: string;     // allow-listed tool name, e.g. "opencode"
  readEvents(sinceUtc: string, untilUtc: string): Iterable<RawUsageRecord>;
  // window is inclusive-since, exclusive-until, ISO UTC; adapter opens only
  // read-only sources and drops all prompt/response text (BR-1, ADR-6).
}
export function registerToolAdapter(adapter: ToolAdapter): void;   // re-register same tool => AdapterRegistryError
export function getToolAdapter(tool: string): ToolAdapter | undefined;
export function listToolNames(): string[];
export function clearToolAdapters(): void;                          // test isolation

// import/taskRules.ts
export interface TaskRule {
  taskType: string;                       // must be in config.taskTypes
  match: Record<string, string[]>;        // keyword sets per metadata key
}
export interface TaskRulesConfig {
  version: 1;                             // loader rejects other versions
  timezone: string;                       // IANA zone, default "Asia/Singapore" (BR-4)
  taskTypes: string[];                    // fixed list; last element must be "Uncategorised"
  rules: TaskRule[];                      // ordered; first match wins
}
export function loadTaskRulesConfig(configPath?: string): TaskRulesConfig;
// path precedence: argument > env TASK_RULES_CONFIG_PATH > defaultTaskRulesConfigPath()
export function defaultTaskRulesConfigPath(): string;  // backend/config/task-rules.json
export function validateTaskRulesConfig(raw: unknown): TaskRulesConfig; // throws TaskRulesConfigError

// import/classifier.ts
export const UNCATEGORISED = "Uncategorised";
export function classify(metadata: Record<string, string>, config: TaskRulesConfig): string;
// pure; first matching rule's taskType; no match or empty rules => UNCATEGORISED.
export function ruleMatches(metadata: Record<string, string>, rule: TaskRule): boolean;
// matches iff for EVERY key k in rule.match: k exists in metadata AND
// lowercase(trim(metadata[k])) contains lowercase(trim(v)) for AT LEAST ONE v in rule.match[k].
// A rule with an empty match {} matches every event (catch-all); the shipped
// config uses none.

// import/dayLocal.ts
export const DEFAULT_TIMEZONE = "Asia/Singapore";
export function toDayLocal(occurredAtUtc: string, timeZone?: string): string;
// timeZone default: env ACTIVITY_TIMEZONE ?? DEFAULT_TIMEZONE.
// Throws DayConversionError on: unparseable date, string without an explicit
// UTC designator ("Z" or +/-HH:MM), or unsupported IANA zone name.

// import/normalize.ts
export function toUsageEvent(record: RawUsageRecord, tool: string,
  config: TaskRulesConfig, timeZone?: string): UsageEvent;
// fills tool, dayLocal = toDayLocal(record.occurredAtUtc, timeZone ?? config.timezone),
// taskType = classify(record.metadata, config).

// import/activityDb.ts
import Database from "better-sqlite3";
export interface ActivityDbOptions { path?: string; readonly?: boolean }
export function openActivityDb(options?: ActivityDbOptions): Database.Database;
// path precedence: options.path > env ACTIVITY_DB_PATH; none => throw (NO __dirname
// fallback — architecture flags the portfolio.db pattern). Sets
// PRAGMA journal_mode = WAL and PRAGMA busy_timeout = 5000 unless readonly.
export function initActivitySchema(db: Database.Database): void;  // CREATE TABLE IF NOT EXISTS
export interface UpsertResult { seen: number; written: number }
export function upsertUsageEvents(db: Database.Database, events: readonly UsageEvent[]): UpsertResult;
// one better-sqlite3 transaction; INSERT ... ON CONFLICT(tool, source_id) DO UPDATE SET
// (all mutable columns); written counts inserted+updated rows (US-3's import_run counters).
```

### Config file format (`backend/config/task-rules.json`, versioned, committed)

```json
{
  "version": 1,
  "timezone": "Asia/Singapore",
  "taskTypes": [
    "Coding/implementation",
    "Debugging/fixing",
    "Planning/design",
    "Research/questions",
    "Writing/documentation",
    "Review/testing",
    "Uncategorised"
  ],
  "rules": [
    { "taskType": "Debugging/fixing",       "match": { "command": ["fix", "debug"], "agent": ["debug"] } },
    { "taskType": "Review/testing",         "match": { "command": ["review", "test"], "agent": ["review"] } },
    { "taskType": "Writing/documentation",  "match": { "command": ["doc", "write"], "title": ["readme", "docs"] } },
    { "taskType": "Planning/design",        "match": { "command": ["plan", "design"], "agent": ["plan"] } },
    { "taskType": "Research/questions",     "match": { "agent": ["ask", "research"], "title": ["how to", "what is"] } },
    { "taskType": "Coding/implementation",  "match": { "directory": ["src", "app"], "agent": ["build", "code"] } }
  ]
}
```

`Uncategorised` is last and cannot be removed (loader rejects configs where it is absent or not final). Rules match only the metadata keys adapters choose to supply (`agent`, `command`, `directory`, `title`); unknown metadata keys simply never match. The concrete keywords are provisional until US-3 inspects opencode metadata values and may be tuned — that tuning is a config edit, not a code change (NFR-10).

### Loader validation rules (`TaskRulesConfigError`)

`version === 1`; `timezone` a string; `taskTypes` non-empty, no duplicates, last element exactly `Uncategorised`; every `rule.taskType ∈ taskTypes`; every `match` value a non-empty `string[]` of non-empty strings. Error messages quote only config field names/positions (config is repo content, so this is safe and does not violate NFR-5).

## Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Strategy | "A new tool = one new adapter file, no schema change" (NFR-10, ADR-3) | `ToolAdapter` implementations registered per tool | Class-hierarchy inheritance per tool; hard-coded per-tool switches in the importer | One file per tool; registry keeps tools decoupled from the importer; registration is explicit (testable) |
| Registry (in-process) | Importer must discover adapters without importing each tool module directly | `registerToolAdapter` / `getToolAdapter` in `adapter.ts` | Dynamic file scanning of an adapters dir (fragile under src/dist like portfolio.db); DI container (overkill for team-of-one) | Deterministic, test-only registrations possible; US-3's CLI registers the opencode adapter |
| Rule table with first-match-wins | Deterministic, config-editable classification (ADR-4, FR-13/FR-14) | `TaskRule[]` evaluated in order by `classify` | Scoring/best-match (non-obvious, order-insensitive); ML labeling (rejected by ADR-4 Option B) | Reordering rules changes behavior predictably; AC-4 tests it |
| Repository-style store module | All SQL for `activity.db` in one module; idempotent upsert in one place (FR-17 primitive) | `activityDb.ts` | ORM (dependency + schema drift risk vs the NFR-5 allow-list); raw SQL scattered in the CLI | Small hand-written DDL stays exactly equal to the architecture data model; allow-list test locks it |
| Null-object-ish fallback ("Uncategorised") | Every event gets a task type without a nullable column (FR-14) | `classify` returns `UNCATEGORISED` on no match | Nullable `task_type` + client-side handling | Column stays NOT NULL; totals/splits never see nulls |

## Diagrams

### Class diagram (static structure; `<<new>>` = created by this story)

```mermaid
classDiagram
    %% metadata maps classifier-input keys (agent, command, ...) to string values;
    %% match maps the same keys to keyword-string lists (see Design section for types)
    class RawUsageRecord {
        <<new>>
        +sourceId: string
        +occurredAtUtc: string
        +inputTokens: number
        +outputTokens: number
        +promptCount: number
        +model: string
        +metadata: MetadataMap
    }
    class UsageEvent {
        <<new>>
        +tool: string
        +sourceId: string
        +occurredAtUtc: string
        +dayLocal: string
        +inputTokens: number
        +outputTokens: number
        +promptCount: number
        +model: string
        +taskType: string
    }
    class ToolAdapter {
        <<interface>>
        <<new>>
        +tool: string
        +readEvents(sinceUtc untilUtc) Iterable~RawUsageRecord~
    }
    class DummyAdapter {
        <<test fixture>>
        +tool: string
        +readEvents(sinceUtc untilUtc) Iterable~RawUsageRecord~
    }
    class TaskRulesConfig {
        <<new>>
        +version: number
        +timezone: string
        +taskTypes: string[]
        +rules: TaskRule[]
    }
    class TaskRule {
        <<new>>
        +taskType: string
        +match: KeywordMap
    }
    class Classifier {
        <<new module>>
        +classify(metadata, config) string
        +ruleMatches(metadata, rule) boolean
    }
    class DayLocal {
        <<new module>>
        +toDayLocal(occurredAtUtc, timeZone) string
    }
    class ActivityDb {
        <<new module>>
        +openActivityDb(options) Database
        +initActivitySchema(db) void
        +upsertUsageEvents(db, events) UpsertResult
    }
    ToolAdapter <|.. DummyAdapter : implements in tests
    Classifier ..> TaskRulesConfig : evaluates
    TaskRulesConfig o-- TaskRule : ordered rules
    DayLocal ..> UsageEvent : fills dayLocal
    Classifier ..> UsageEvent : fills taskType
    ActivityDb ..> UsageEvent : upserts
```

### Sequence diagram — main flow: normalize and upsert an event (as US-3's importer will run it; verified in tests with the dummy adapter, AC-6)

```mermaid
sequenceDiagram
    participant T as Jest test
    participant R as Registry adapter.ts
    participant A as DummyAdapter
    participant N as normalize.ts
    participant C as classifier.ts
    participant D as dayLocal.ts
    participant S as activityDb.ts
    T->>R: registerToolAdapter(dummyAdapter)
    T->>A: readEvents(sinceUtc, untilUtc)
    A-->>T: RawUsageRecord list (no prompt text)
    T->>N: toUsageEvent(record, tool, config)
    N->>D: toDayLocal(occurredAtUtc, config.timezone)
    D-->>N: dayLocal YYYY-MM-DD
    N->>C: classify(metadata, config)
    alt a rule matches in order
        C-->>N: first matching taskType
    else no rule matches
        C-->>N: Uncategorised
    end
    N-->>T: UsageEvent
    T->>S: upsertUsageEvents(db, events)
    S-->>T: UpsertResult seen and written
    T->>S: PRAGMA table_info (schema unchanged by the new adapter)
```

### ER diagram — `activity.db` schema (matches the architecture data model, `docs/architecture/architecture.md` §Data model)

```mermaid
erDiagram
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

The story's AC-1 and the architecture's data model agree on every column; this design adds only `UNIQUE(tool, source_id)`, `CHECK (status IN ('running','success','failed'))`, `CHECK (day_local GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')`, integer columns `NOT NULL DEFAULT 0` and two indexes — all within "the detailed schema ... belongs to the tech lead" (architecture §Data model).

### State diagram — `import_run.status` lifecycle (schema owned here; rows written by US-3)

```mermaid
stateDiagram-v2
    [*] --> running : openActivityDb + insert run row (US-3)
    running --> success : upserts committed, finished_at set
    running --> failed : injected or real error, error text set
    success --> [*]
    failed --> [*] : next run recovers via sliding window (US-3)
```

## Data model

Schema DDL created by `initActivitySchema` (SQLite, WAL, gitignored file per ADR-3):

```sql
CREATE TABLE IF NOT EXISTS usage_event (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tool            TEXT    NOT NULL,
  source_id       TEXT    NOT NULL,
  occurred_at_utc TEXT    NOT NULL,
  day_local       TEXT    NOT NULL CHECK (day_local GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  input_tokens    INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens   INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  prompt_count    INTEGER NOT NULL DEFAULT 0 CHECK (prompt_count >= 0),
  model           TEXT    NOT NULL,
  task_type       TEXT    NOT NULL,
  UNIQUE (tool, source_id)
);
CREATE INDEX IF NOT EXISTS idx_usage_event_day_local ON usage_event (day_local);
CREATE INDEX IF NOT EXISTS idx_usage_event_tool_day  ON usage_event (tool, day_local);

CREATE TABLE IF NOT EXISTS import_run (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at     TEXT    NOT NULL,
  finished_at    TEXT,
  status         TEXT    NOT NULL CHECK (status IN ('running','success','failed')),
  events_seen    INTEGER NOT NULL DEFAULT 0,
  events_written INTEGER NOT NULL DEFAULT 0,
  error          TEXT
);
CREATE INDEX IF NOT EXISTS idx_import_run_status_started ON import_run (status, started_at);
```

NFR-5 allow-list (the exact set the AC-2 test compares `PRAGMA table_info` against):

| Table | Column | Kind |
|---|---|---|
| usage_event | id | integer key |
| usage_event | tool | tool name |
| usage_event | source_id | opaque stable id (adapter-derived hash allowed; never source content) |
| usage_event | occurred_at_utc | date |
| usage_event | day_local | date |
| usage_event | input_tokens | token count |
| usage_event | output_tokens | token count |
| usage_event | prompt_count | prompt count |
| usage_event | model | model name |
| usage_event | task_type | task type |
| import_run | id | integer key |
| import_run | started_at | date |
| import_run | finished_at | date (nullable until finish) |
| import_run | status | enumerated running/success/failed |
| import_run | events_seen | count |
| import_run | events_written | count |
| import_run | error | **the only free-text-capable column** (run diagnostics; must never echo source content — architecture §Security: "Importer error text must not echo source content") |

Migration notes: none needed (new file, no existing data). `initActivitySchema` is idempotent (`IF NOT EXISTS`), so US-3's CLI and tests can call it on every run. No column renames or drops in this story; future changes belong to later stories and must keep the allow-list test green.

## Error handling and edge cases

| Case | Behavior |
|---|---|
| `openActivityDb` with no path argument and unset `ACTIVITY_DB_PATH` | Throw `Error("ACTIVITY_DB_PATH is not set ...")` — no silent default, no `__dirname` logic |
| `toDayLocal` input unparseable / no explicit UTC designator / unsupported zone name | Throw `DayConversionError` with the offending input echoed (input is a timestamp, not source content) |
| `toDayLocal` at 23:59:59 / 00:00:00 boundaries, month and year boundaries | Covered by Jest table tests, including UTC-date ≠ local-date cases (AC-5) |
| `classify` with empty metadata, empty rules, unknown metadata keys | Returns `Uncategorised` (never throws) |
| Invalid config (wrong version, missing/misplaced `Uncategorised`, duplicate task types, unknown rule taskType, empty match value arrays) | Throw `TaskRulesConfigError` naming field and index |
| `registerToolAdapter` called twice for the same tool | Throw `AdapterRegistryError` (typo guard); tests use `clearToolAdapters()` |
| `upsertUsageEvents` with a duplicate `(tool, source_id)` | ON CONFLICT DO UPDATE → row updated, never duplicated, never double-counted (FR-17 primitive; US-3 proves idempotency end-to-end) |
| Negative token/prompt counts | SQLite CHECK rejects them (`SqliteError` surfaces through the transaction, which rolls back) |
| WAL sidecar files (`-wal`, `-shm`) in temp dirs | Tests close db handles; temp dirs are `fs.mkdtempSync(os.tmpdir())`-scoped |

## Security and privacy

- Generated fixture data only (requirements assumption; NFR-5). No real logs, no personal data in `config/task-rules.json`, tests or fixtures.
- `metadata` is classifier input only and is never persisted — the schema has no column for it, so even a leaking adapter cannot store prompt text; the allow-list test (AC-2) is the structural guarantee.
- `activity.db` matches the existing `*.db` gitignore rule; tests never write inside the repo (temp dirs only).
- `readonly` open option exists now so US-4 opens the API handle read-only (ADR-3 concurrency point) without a schema/interface change later.
- No endpoints, no secrets, no environment values are logged; error messages contain field names, indices and timestamps only.

## Test strategy

| Level | What | Mocked | Verifies |
|---|---|---|---|
| Unit | `classify` + `ruleMatches`: match, first-match-wins (overlapping rules), fallback, keyword case/trim, catch-all | nothing (pure functions; config objects built in-test) | AC-3 |
| Unit | `loadTaskRulesConfig`: default repo config loads and passes validation; alt fixture config with renamed task type and reordered rules changes classification with **zero code change** | nothing | AC-3, AC-4 |
| Unit | `loadTaskRulesConfig` invalid configs → `TaskRulesConfigError` variants | bad configs as in-test objects / temp files | AC-3 (robustness) |
| Unit | `toDayLocal` table: SG 23:59:59 and 00:00:00 instants, UTC-date-differs-from-local-date cases, month/year rollover, invalid inputs | nothing; asserts built-in `Intl` tz support | AC-5 |
| Integration (in-process) | `openActivityDb` + `initActivitySchema` in a temp dir: `PRAGMA table_info`/`sqlite_master` vs the AC-1 column lists; `journal_mode = wal`; unique-key violation; upsert update-not-insert | nothing (real better-sqlite3 on temp file) | AC-1 |
| Integration | Allow-list test: full `(table, column, type)` set equals the NFR-5 table; free-text column set is exactly `{import_run.error}` | nothing | AC-2 |
| Integration | Dummy second adapter (`tests/fixtures/DummyAdapter.ts`) registered and pushed through `toUsageEvent` + `upsertUsageEvents`: rows coexist with another tool's rows; `PRAGMA table_info` identical before/after → "one new adapter file, no schema change" | fixture event data (generated constants) | AC-6 |
| Coverage gate | `npm test -- --coverage` in `backend/` with `collectCoverageFrom: ['src/import/**/*.ts']` and path-glob `coverageThreshold` requiring lines ≥ 80% for `src/import/classifier.ts` and `src/import/dayLocal.ts` | — | AC-7 |

Each acceptance criterion is verified by at least one row above; criterion→test mapping is repeated in the spec's test plan.

## Deviations from architecture

none. The design implements ADR-3 (dedicated `activity.db`, `better-sqlite3`, WAL, unique key + upsert, adapter interface, env-var path with the flagged `portfolio.db` `__dirname` logic explicitly not reused) and ADR-4 (versioned config, ordered metadata-only rules, first-match-wins, always-`Uncategorised` fallback) as accepted, and matches the architecture's data model column-for-column. The timezone from environment (`ACTIVITY_TIMEZONE`, default `Asia/Singapore`) follows the architecture's Configuration section ("the time zone ... come from environment variables").

## Open questions

None blocking. Non-blocking notes recorded as assumptions (see spec): the provisional keyword sets in the shipped rules (tuned by US-3 as a config edit), and the placement of the upsert primitive in the storage layer of this story while the importer CLI and `import_run` lifecycle stay in US-3.

## Change log

| Change | Reason |
|---|---|
| Initial version | US-2 design from the approved story, architecture data model, ADR-3/ADR-4 and the inspected `backend/` test setup |
