# Design: US-17 — Agent-tool adapter

Status: approved

## Story and traceability

- Story: `docs/product/stories/US-17-agent-tool-adapter.md` (Status: approved), sprint-4, Type: backend, UX needed: no.
- **Component: "Tool adapters"** — the row of the architecture Components table (`docs/architecture/architecture.md`: "Tool adapters | Owner's machine, backend package | Read one tool's local logs or database; emit normalised usage events; drop any prompt or response text before returning"). Every module below lives inside that one component. The table carries no `CMP-<n>` IDs, so the row is cited by name (US-6 design precedent OQ-D1). No new component, no new inter-component dependency, no new data store, no deployment change.
- FR: FR-12, FR-14, FR-15, FR-17.
- BR: BR-1 (no prompt/response content), BR-3 (only the owner's tools are read), BR-6 (fixed task type list).
- NFR: NFR-5 (privacy), NFR-7 (idempotency), NFR-10 (one adapter file per tool, ≥ 80 % coverage), NFR-11 (time-zone correctness). NFR-3/NFR-12/NFR-14 are exercised through the merged US-3 run/CLI machinery, not re-implemented.
- ADR: ADR-3 (accepted — adapter interface, derived source ids with a documented merge limit, upsert idempotency, one-line summary + exit code), ADR-4 (accepted — rules over metadata only, "Uncategorised" always in the list), ADR-6 (**proposed** — copy-before-read of a live tool database; AC-5/AC-8 follow it, and the story's Out of scope keeps the mount/schedule work in US-13/US-14).
- Foundation (merged, reused, not redefined): US-2 core (`backend/src/import/{types,adapter,normalize,classifier,dayLocal,taskRules,activityDb}.ts`), US-3 machinery (`runImport.ts`, `cli.ts`, `sourceCopy.ts`) and the US-23 shared normaliser (`modelNormalise.ts`).
- Findings input: `docs/product/findings/us-1-tool-log-inspection.md` §3.1 (Agent-tool: bind-mounted host data directory; session-level and per-session-per-model rows with timestamps, input tokens with cache/reasoning breakdowns, output tokens, model with billing provider, a task column plus session metadata usable as ADR-4 rule input; the task column's value space was never read).
- Owner decisions taken for this design (2026-12-26): prompt count comes from the usage row's count column; the source column contract is fixed by this document and drift fails loudly; the task column is wired classifier-first with an exact-match fallback to configured list members.

## Analysis

Based on: `main` @ `ecbfb7d` (working tree fast-forwarded to `origin/main`; the checked-out branch points at the same commit — `main` itself is checked out in another worktree, so the ff was taken on the current branch).

### Domain concepts and responsibilities (US-17 additions)

| Concept | Responsibility | Owner module (new) |
|---|---|---|
| Source column contract | The fixed, fixture-pinned description of what the Agent-tool database must contain: the per-session-per-model **usage** table (event grain) and the optional per-**session** metadata table (classifier input only). Includes the candidate-name chains used to resolve physical column names. | `backend/src/import/adapters/agentToolAdapter.ts` |
| `ResolvedSchema` | Resolve table and column names once per run from `sqlite_master`/`PRAGMA table_info` against the candidate chains; fail closed (naming table/column/value-type only) when a required role cannot be resolved. | `backend/src/import/adapters/agentToolAdapter.ts` |
| `AgentToolAdapter` | The second real `ToolAdapter`: copy the configured source, open **only the copy** read-only, resolve the schema, stream in-window rows, hand each to the mapping module, close and clean up in `finally`. Holds the numeric-only drift signals. | `backend/src/import/adapters/agentToolAdapter.ts` |
| Row mapping | Pure conversion of one usage row (+ its session metadata) into a `RawUsageRecord`: instant, tokens, prompt count, model (US-23 normalisation + provider join + brace guard), derived source id, ADR-4 metadata and task type. No `fs`, no SQLite. | `backend/src/import/adapters/agentToolMap.ts` |
| Derived source id | `derived:` + sha256 of `agent-tool|sessionId|model` (first 32 hex) for rows without a natural id, deliberately built from **stable** fields only so a still-growing aggregate row updates in place (FR-17) instead of accumulating a second row. Merge limit documented as US-3 did (ADR-3). **Widened by US-26 (2026-12-29, approved by the owner — normative in `docs/design/US-26-agent-tool-event-grain.md` §Interfaces, decisions D-G1…D-G5): the basis gains fixed-order `b=`/`t=` segments from the billing-like and task-like columns (normalized, unusable values omitted — such rows are imported, never skipped), rows sharing the full basis are aggregated by fold-sum (no row's tokens lost), and a row with no usable segment keeps the exact 3-part hash above, byte-identical.** | `backend/src/import/adapters/agentToolMap.ts` |
| Task-type resolution | ADR-4 classifier over the fixed metadata key set first; if nothing matches, an exact (trim/case-insensitive) match of the raw task column against `config.taskTypes` yields **the config's own spelling** of that member; anything else is `Uncategorised` (FR-14). | `backend/src/import/adapters/agentToolMap.ts` |
| Validated preset task type | `RawUsageRecord.taskType?` (additive, optional): `toUsageEvent` honours it only when it is one of `config.taskTypes`, otherwise it uses `classify` exactly as before. Lets an adapter pre-decide a task type without any ability to store a value outside the configured list. | `backend/src/import/{types,normalize}.ts` (deliberate additive edits, see below) |

Reused as-is (not redefined, not weakened): `ToolAdapter` + registry, `RawUsageRecord`/`UsageEvent`, `toUsageEvent`, `classify`/`ruleMatches`/`UNCATEGORISED`, `toDayLocal`/`DayConversionError`, `loadTaskRulesConfig`, `openActivityDb`/`initActivitySchema`/`upsertUsageEvents`, `runImport`/`computeWindow`/`sanitizeRunError`/`markAbandonedRuns`, `copySourceDatabase`, `normaliseModel`/`MODEL_FALLBACK`.

**Deliberate additive changes to merged (US-2/US-3-owned) files — three, all append-only:**

1. `src/import/types.ts` — add `taskType?: string` to `RawUsageRecord` with a doc comment stating it is honoured only when it is a `config.taskTypes` member and that no adapter may use it to bypass ADR-4 rules.
2. `src/import/normalize.ts` — one branch in `toUsageEvent`: use `record.taskType` when `config.taskTypes.includes(record.taskType)`, else `classify(record.metadata, config)`. Records without the field (opencode, the dummy adapters) take the unchanged path, so every US-2/US-3 assertion stays green.
3. `src/import/cli.ts` — one entry in the `ADAPTER_FACTORIES` composition map (`'agent-tool': (o) => new AgentToolAdapter(o)`). `AdapterFactoryOptions`, flag parsing, the summary line format and exit codes are unchanged, so the opencode CLI tests are unaffected.
4. `src/import/index.ts` — append barrel exports for the new modules. (Additive, precedented by US-3.)

Non-code edits: `backend/jest.config.js` (two new path-glob `coverageThreshold` entries). **No `package.json` change is needed**: `import:usage` already exists and `--tool` is data, so AC-1's literal command works as soon as the factory entry exists. **No task-rules config change**: tuning the rules for this tool's task column is explicitly out of scope, and not touching `backend/config/task-rules.json` keeps every US-2/US-3 repo-config assertion a valid regression gate.

### Why the per-session-per-model row is the event grain

US-1 §3.1 records that tokens (input with cache/reasoning breakdowns, output), model and the task column exist **per session per model**, while message-level rows carry timestamps only. Three consequences drive the design:

- The per-session-per-model row is the only row that carries both a model and tokens, so it is the only grain that can fill `usage_event.model`, `input_tokens`, `output_tokens` and (via ADR-4) `task_type` at once. Reading per-session totals instead would attribute one row to several models and break FR-8's model split.
- Because it is an **aggregate**, one row belongs to exactly one instant (its last activity) and therefore exactly one `Asia/Singapore` day. A session that spans midnight splits across the two days when the source holds one row per model on either side of it — which is exactly what AC-1 pins. A single-row, single-model session that straddles midnight cannot be split without inventing a distribution; the design does not invent one, it reports the case through the numeric `straddleRowCount` signal and the owner's AC-8 plausibility check.
- Per-session rows are read **only** for classifier metadata (working directory, repository, source, profile, tool names). They are never an event source, so session totals can never be double counted alongside the per-model rows.

### prompt_count decision (the story's Notes ask the design to fix it)

**Decision: per-usage-row request count, not user-message-derived events.** `prompt_count` = the resolved count column's value (`request_count` → `message_count` → `prompt_count` → `turn_count`, first column present in the table wins). If the table has no such column, or the row's value is NULL, `prompt_count` = 1 and the adapter's `promptCountDefaultCount` is incremented.

Rejected alternative — separate user-message-derived events (opencode's shape): it needs a third source table plus a role column and a per-message model attribution that US-1 §3.1 does not record for this tool, it yields token-less rows whose derived ids collide with the usage-row ids (same session, same model), and it double counts prompts whenever the usage row *also* has a count column. Its only advantage — exact opencode parity — is not required by any AC. The choice is idempotent (AC-3): `prompt_count` comes from a column value on a row with a stable source id, so re-reads write the same number.

### Source column contract (fixed by this design; the fixture pins it)

US-1 records structure and presence flags only; the physical names live in the owner's git-ignored inventory. Following the US-3 precedent, this document **fixes the contract**; the generated fixture implements exactly it, every error names table/column/value-type (never a value), and the owner's Manual AC-8 run against the real database is the true check.

```sql
-- "usage" table (event grain): one aggregate row per (session, model)
<usageTable>( id                   TEXT NULL,      -- optional natural row id
              session_id           TEXT NOT NULL,   -- required
              model                TEXT,            -- required role; plain name or JSON descriptor {id, providerID}
              provider             TEXT,            -- optional billing provider
              task                 TEXT,            -- optional task column (ADR-4 rule input)
              input_tokens         INTEGER,         -- total input (already includes the breakdowns)
              cached_input_tokens  INTEGER,         -- breakdown, NEVER additive
              reasoning_input_tokens INTEGER,       -- breakdown, NEVER additive
              output_tokens        INTEGER,          -- required role
              request_count        INTEGER,         -- optional prompt_count source
              time_created         TEXT|INTEGER,    -- first activity in the bucket
              time_updated         TEXT|INTEGER )   -- last activity (preferred instant)  ← one of the two is required

-- "session" table (optional; LEFT JOIN, classifier input only, never an event source)
<sessionTable>( id TEXT, working_directory TEXT, repository TEXT, source TEXT,
                profile TEXT, agent TEXT, tool_names TEXT )
```

Candidate chains — resolved per run against the actual `PRAGMA table_info` output; **first candidate present wins**; identifiers are validated against `^[A-Za-z_][A-Za-z0-9_]*$` before they are ever placed in SQL.

| Role | Candidates | Required? | Behaviour when absent |
|---|---|---|---|
| usage table | `session_model_usage`, `session_models`, `model_usage`, `session_usage` | yes | `AgentToolAdapterError: no per-session-per-model usage table found (looked for …)` → run `failed`, exit non-zero |
| session table | `sessions`, `session` | no | session metadata keys are simply absent from `metadata` |
| `sessionId` | `session_id`, `sessionId`, `session` | yes | fail closed |
| `model` | `model`, `model_id`, `model_name` | yes (column must exist) | fail closed; a **row** with no usable model is skipped instead (see below) |
| `provider` | `provider`, `provider_id`, `billing_provider` | no | provider join skipped |
| `task` | `task`, `task_type`, `kind` | no | task-based typing unavailable → `Uncategorised` |
| `inputTokens` (total) | `input_tokens`, `inputTokens`, `prompt_tokens` | yes | fail closed |
| `cachedInput` | `cached_input_tokens`, `cache_read_tokens` | no | see token rule |
| `reasoningInput` | `reasoning_input_tokens`, `reasoning_tokens` | no | see token rule |
| `outputTokens` | `output_tokens`, `outputTokens`, `completion_tokens` | yes | fail closed |
| `requestCount` | `request_count`, `message_count`, `prompt_count`, `turn_count` | no | `prompt_count` = 1 + `promptCountDefaultCount` |
| `timeCreated` | `time_created`, `created_at`, `first_seen`, `started_at` | one of the two instant roles is required | — |
| `timeUpdated` | `time_updated`, `updated_at`, `last_seen`, `finished_at` | see above | `timeCreated` is the instant |
| `id` (row id) | `id` | no | derived source id is used |
| session `directory` | `working_directory`, `directory`, `cwd` | no | metadata key absent |
| session `repository` | `repository`, `repo`, `git_repo` | no | metadata key absent |
| session `source` | `source` | no | metadata key absent |
| session `profile` | `profile`, `profile_name` | no | metadata key absent |
| session `agent` | `agent` | no | metadata key absent |
| session `tools` | `tool_names`, `tools` | no | metadata key absent |

**Never selected:** no `SELECT *` exists anywhere in this adapter. The query lists only the resolved role columns above. Free-text-bearing names (`title`, `prompt`, `response`, `content`, `text`, `message`, `note`, `summary`) belong to no chain, so prompt/response content is never even read out of the copy (BR-1, AC-2).

### Row mapping (usage row → `RawUsageRecord`)

| Source | `usage_event` field | Rule |
|---|---|---|
| `time_updated` ?? `time_created` | `occurredAtUtc` | **Widened by US-24** (`docs/design/US-24-agent-tool-instant-import.md`, which is normative here) **and again by US-25** (same file, §Design interfaces and §Decisions D-1…D-4): `toInstantParts(value, column)` accepts an ISO-8601 string with a `Z`/`±HH:MM` designator (as-is) or a **finite number/bigint** (US-24 widened the set to non-integers) whose `Math.trunc` value is an integer ≥ `MIN_EPOCH_MILLIS` (1e11) and inside the `Date` range — stored truncated toward zero with the parts' `truncated` flag feeding the adapter's `instantTruncationCount`. **US-25: a value whose truncated value satisfies `MIN_EPOCH_SECONDS` (1e9) ≤ trunc < `MIN_EPOCH_MILLIS` is epoch seconds — it is scaled by 1 000 and the product truncated toward zero, storing `trunc(value × 1000)` whole milliseconds, flagged `rescaled` and tallied in the adapter's `instantRescaleCount`; the flag is independent of `truncated`, which the rescaled row also reports when the scaled product lost a fraction (decision D-1).** Below `MIN_EPOCH_SECONDS` after truncation → `AgentToolMapError` naming the column and stating "epoch value looks like seconds, not milliseconds"; NaN/±Infinity/BLOB/boolean/other → error naming the column and value type. **A row whose preferred instant cannot be resolved is SKIPPED and tallied in the adapter's numeric `unresolvedInstantCount` — it does not fail the run** (owner decision 2026-12-28): resolution must precede the window comparison, so the earlier "window-checked before mapping" promise was unreachable for the instant column and is replaced by skip-with-signal, which protects every window width equally. A usage table with rows but **not one** resolvable instant still fails the run closed (0 rows, non-zero exit; error names table, counts and value types only) — **a column whose rows all rescale from epoch seconds is a fully resolvable column and never trips that rule (US-25 AC-4)**. Other-column drift (tokens, count) still fails the run loudly. |
| `id` column, else hash | `sourceId` | non-empty string id → as-is; else `derived:` + first 32 hex of `sha256("agent-tool|" + sessionId + "|" + normalisedModel)`. **Merge limit (ADR-3, documented in code and pinned by the fixture):** two genuinely distinct rows sharing session and model collapse into one row, last one read wins (`ORDER BY rowid ASC`, so the result is deterministic). The basis deliberately excludes tokens and instants so a session whose aggregate grows between daily runs **updates in place** instead of adding a second row (FR-17/NFR-7). **Widened by US-26** (2026-12-29, approved by the owner; normative in `docs/design/US-26-agent-tool-event-grain.md` §Interfaces): the hash basis becomes `tool|sessionId|resolvedModel` plus optional labelled `b=`/`t=` segments from the billing- and task-like columns (trim+lowercase normalised), and on a derived-id collision the rows are combined with `foldMapped` (tokens summed, later instant kept) instead of last-read-wins, tallied in `foldedRowCount`. |
| `input_tokens` (+ breakdown rule) | `inputTokens` | resolved total column value → used as-is. The cache/reasoning breakdown columns are **never added** to a total (they are subsets of it): they are read only when the total column is absent from the table, and then input = sum of the breakdowns that exist (0 when none). Value must be a non-negative integer (`number` or `bigint`); NULL → 0; REAL/string/negative → `AgentToolMapError` naming column + value type. |
| `output_tokens` | `outputTokens` | same value rule; no breakdowns. |
| `request_count` chain | `promptCount` | non-negative integer → as-is; column absent or value NULL → 1 with `promptCountDefaultCount += 1`. |
| `model` (+ `provider`) | `model` | Rows whose model value is absent/blank are **skipped** (`skippedRowCount += 1`, no record) — such a row is either drift or a per-session roll-up and cannot be attributed to FR-8's model split. Otherwise `normaliseModel(value)` (US-23) → `provider/id` or `id`; when the result is a plain name without `/` and a non-empty provider column exists, store `provider/name`. **Brace guard:** if the stored value contains `{` or `}`, store `MODEL_FALLBACK` and count it in `modelFallbackCount`. This is what makes AC-6's "0 values containing braces" a structural guarantee, not a hope. `modelFallbackCount` is read by the merged `runImport` sum, so the existing `model_fallbacks=` numeric suffix covers this tool too. |
| `task` + session metadata | → `metadata` | exactly the keys whose column resolved, from the fixed allow-list `{task, agent, profile, directory, repository, source, tools}`; values trimmed, empty values omitted. These are ADR-4 rule inputs, and the architecture's Security section explicitly allows project/workspace names as rule input while storing only the resulting task type; `usage_event` has no column for them. No `command`/`title` key is invented. |
| classifier + task column | `taskType` | `classify(metadata, config)` first (owner rules keep authority — this is how ADR-4 stays the tuning knob). If it returns `UNCATEGORISED` and the trimmed/lower-cased raw task column equals a `config.taskTypes` member, set `record.taskType` to **the string taken from `config.taskTypes`**, never the source string; `toUsageEvent` accepts it only after re-checking membership. Everything else lands in `Uncategorised` (FR-14). |

### Impact analysis (files and modules affected)

| File | Change |
|---|---|
| `backend/src/import/adapters/agentToolMap.ts` | new — pure mapping module (no `fs`, no SQLite) |
| `backend/src/import/adapters/agentToolAdapter.ts` | new — source access, schema resolution, dynamic SELECT, numeric signals |
| `backend/src/import/types.ts` | edit — optional `taskType?: string` on `RawUsageRecord` (additive) |
| `backend/src/import/normalize.ts` | edit — validated preset branch in `toUsageEvent` (additive) |
| `backend/src/import/cli.ts` | edit — one `ADAPTER_FACTORIES` entry (additive) |
| `backend/src/import/index.ts` | edit — append barrel exports (additive) |
| `backend/jest.config.js` | edit — two `coverageThreshold` entries for the new modules |
| `backend/tests/fixtures/agentToolDb.ts` | new — generated Agent-tool fixture builder (contract + marker bait) |
| `backend/tests/agentToolMap.test.ts` | new — pure unit tests over the mapping functions |
| `backend/tests/normalizeTaskType.test.ts` | new — the preset-`taskType` branch (accept/reject) |
| `backend/tests/agentToolAdapter.test.ts` | new — schema resolution, copy/open review, wrong-path fail-closed |
| `backend/tests/agentToolImport.test.ts` | new — `runImport`/CLI integration: idempotency, cross-tool coexistence, byte scan, exit codes |

Untouched: `runImport.ts`, `sourceCopy.ts`, `activityDb.ts`, `classifier.ts`, `dayLocal.ts`, `taskRules.ts`, `modelNormalise.ts`, `backend/config/task-rules.json`, every US-2/US-3/US-23 test file (regression gates), `src/db.ts`, routes, activity/hardening modules, dependencies and lockfile, `docs/requirements/`, `docs/architecture/`, `docs/product/`, `docs/ux/`.

### Coupling and cohesion notes

- The mapping module imports nothing from SQLite or `fs`; the adapter imports `better-sqlite3`, `sourceCopy`, the mapping module and `taskRules`. Neither imports `runImport` or `cli` — the Strategy/Composition-Root boundary from US-3 is preserved, and `runImport` stays registry-agnostic.
- The adapter takes an optional `rulesConfig` (test seam). When it is not given it calls `loadTaskRulesConfig()` itself, which honours `TASK_RULES_CONFIG_PATH`; that keeps `AdapterFactoryOptions` unchanged. The value it produces is double-checked in `toUsageEvent` against the config the **importer** uses, so a mismatched adapter config can never inject an off-list task type.
- The additive `RawUsageRecord.taskType` is the only new coupling between this tool and the shared contract. It is optional, validated at the single point where task types are produced, and never set by the opencode or dummy adapters; `normalize.ts` keeps one decision site.
- Privacy coupling stays as US-2/US-3 built it: the columns that exist are enumerated/date/model/task only (`tests/schemaAllowlist.test.ts` is the gate), `metadata` has no column, so a leaking adapter still cannot persist text.

### Risks

| Risk | Mitigation |
|---|---|
| The real Agent-tool database drifts from the fixed contract | Fail-closed `AgentToolAdapterError` naming table/column/value-type; the fixture pins the contract; the owner's Manual AC-8 run is the check (Open question OQ-1) |
| Aggregate rows make one day's figures approximate | No invented day splits; `straddleRowCount` counts rows whose first and last activity fall on different local days; AC-8 asks the owner to confirm plausibility only |
| Derived id too coarse merges two real rows | ADR-3 accepted trade-off, documented in code, pinned by a fixture pair (`ses_dup`). **Widened by US-26** (2026-12-29, approved by the owner; normative in `docs/design/US-26-agent-tool-event-grain.md`): the basis gained the labelled `b=`/`t=` segments, and rows that still share a derived id are folded (`foldMapped`), not merged away, so no row's tokens are lost |
| Derived id too fine double counts a growing session | Basis excludes tokens/instants on purpose; AC-3 re-run/overlap test proves 0 change |
| Provider join or a raw name stores braces | Brace guard forces `MODEL_FALLBACK`; AC-6 asserts 0 brace values and the numeric fallback count |
| A wrong `--db` path is silently imported | Required-role schema resolution fails closed before any row is read → run `failed`, 0 rows, exit non-zero; negative test points the adapter at another tool's database and at an unrelated database |
| Marker bait in a legitimate ADR-4 metadata column breaks AC-2 | Contract states markers go only into content-bearing columns the adapter never selects; metadata columns hold generated non-marker constants (working directory, repository, profile, task values are rule inputs the architecture allows, never stored) |
| `RawUsageRecord.taskType` becomes a bypass | Membership re-checked in `toUsageEvent` against the importer's own config; a dedicated test asserts an off-list preset falls through to `classify` |
| Bulk rows grow memory | Rows stream via `iterate()` and only in-window rows are mapped; a 20k-row Jest sanity check bounds it (NFR-3/NFR-14 real sizing stays Manual) |

## Use case

```mermaid
flowchart LR
    owner([Site owner])
    agentNode([Hermes agent])
    dev([Adapter developer])
    subgraph System["US-17 Agent-tool import (backend)"]
        uc1(["UC-1 Import Agent-tool usage (FR-12, FR-15)"])
        uc2(["UC-2 Re-run or overlap an import (FR-17)"])
        uc3(["UC-3 Refuse an unconfigured source (BR-3)"])
        uc4(["UC-4 Combine with opencode figures (FR-15)"])
    end
    owner --- uc1
    owner --- uc4
    agentNode --- uc1
    agentNode --- uc2
    dev --- uc3
    dev --- uc4
```

| UC | Actor | Goal | Preconditions | Main flow | Alternative flows | Postconditions | ACs |
|---|---|---|---|---|---|---|---|
| UC-1 | Owner / Hermes agent | Agent-tool activity in `activity.db` | a copyable Agent-tool database (in tests: the generated fixture); `ACTIVITY_DB_PATH` set | `npm run import:usage -- --tool agent-tool --db <fixture>` → copy → resolve schema → read → map → classify → one upsert transaction → `import_run(success)` → one stdout line | Missing/unreadable path → exit 2 before any run row; contract drift → run `failed`, exit 1, 0 rows | rows with correct `tool`, `source_id`, `occurred_at_utc`, `day_local`, tokens, `prompt_count`, `model`, `task_type`; a two-model session is split across the two correct days | AC-1, AC-2, AC-4, AC-5, AC-6 |
| UC-2 | Hermes agent | Re-running or overlapping runs change nothing | a completed UC-1 run | re-run the same command, or a run whose window overlaps the first | rows older than the window are not re-read (backfill is US-15) | row count and all per-day totals change by 0 | AC-3 |
| UC-3 | Adapter developer | An unconfigured database is refused | any other SQLite file (another tool's database, an unrelated database) | point `--db` at it → required-role resolution throws before reading | — | run `failed`, exit non-zero, 0 `usage_event` rows written, no path outside the configured database touched | AC-5 |
| UC-4 | Owner | One heatmap across tools | opencode fixture + Agent-tool fixture both imported | one run with both `--tool`/`--db` pairs | one adapter throws → the whole run is `failed`, 0 partial rows (US-3 semantics) | both tools' rows coexist under one schema; per-day figures combine | AC-3, AC-7 |

## Design

### Interfaces (TypeScript signatures)

```ts
// src/import/adapters/agentToolMap.ts                                — new (pure)
export const AGENT_TOOL = 'agent-tool';                 // the --tool name (AC-1), aliased per backlog header
export const MIN_EPOCH_MILLIS = 100_000_000_000;        // below this an integer is not epoch millis
export const MIN_EPOCH_SECONDS = 1_000_000_000;         // US-25: at or above this (and below the floor) a number is epoch SECONDS

/** Thrown by the mapping module. Messages name row ids, column names and value types only. */
export class AgentToolMapError extends Error { constructor(message: string) }

/** Roles resolved from the usage table; undefined value = the column does not exist. */
export type UsageField =
  | 'id' | 'sessionId' | 'model' | 'provider' | 'task'
  | 'inputTokens' | 'cachedInput' | 'reasoningInput' | 'outputTokens'
  | 'requestCount' | 'timeCreated' | 'timeUpdated';

/** One row of the dynamic SELECT, keyed by role (values are raw SQLite values: string | number | bigint | null). */
export interface UsageRow {
  id?: unknown; sessionId?: unknown; model?: unknown; provider?: unknown; task?: unknown;
  inputTokens?: unknown; cachedInput?: unknown; reasoningInput?: unknown;
  outputTokens?: unknown; requestCount?: unknown; timeCreated?: unknown; timeUpdated?: unknown;
}
/** The LEFT-JOINed session row (classifier input only). */
export interface SessionRow {
  directory?: unknown; repository?: unknown; source?: unknown;
  profile?: unknown; agent?: unknown; tools?: unknown;
}
export interface MappedRow {
  record: RawUsageRecord;
  /** Row's first and last activity fall on different Asia/Singapore days (informational). */
  straddlesMidnight: boolean;
  /** prompt_count came from the default, not a count column. */
  usedPromptCountDefault: boolean;
}

export function toInstantIso(value: unknown, column: string): string;      // ISO-Z; facade over toInstantParts (US-24)
export interface InstantParts { iso: string; truncated: boolean; rescaled: boolean } // US-24 (+ rescaled, US-25)
export function toInstantParts(value: unknown, column: string): InstantParts; // widened accept-set, see row-mapping table
export function resolveInstant(row: UsageRow): string;                      // facade; timeUpdated ?? timeCreated (presence)
export function resolveInstantParts(row: UsageRow): InstantParts;           // US-24
export function readNonNegativeInt(value: unknown, column: string, rowLabel: string): number | null;
export function resolveTokens(row: UsageRow, rowLabel: string): { input: number; output: number };
export function resolvePromptCount(row: UsageRow, rowLabel: string): { promptCount: number; defaulted: boolean };
/** null = no usable model on the row (the caller skips it). */
export function resolveModel(row: UsageRow): string | null;
export function toMetadata(row: UsageRow, session: SessionRow): Record<string, string>;
/** classify() first, then the configured-member exact match, then UNCATEGORISED. */
export function resolveTaskType(
  metadata: Record<string, string>, taskValue: unknown, config: TaskRulesConfig,
): { taskType?: string };                                                    // set only for a config-member match
export function deriveSourceId(sessionId: string, model: string): string;    // 'derived:' + 32 hex
/** null = skipped row (no usable model); rowLabel is used for error text only. */
export function mapRow(row: UsageRow, session: SessionRow, config: TaskRulesConfig): MappedRow | null;
```

```ts
// src/import/adapters/agentToolAdapter.ts                             — new (source access)
export class AgentToolAdapterError extends Error {}    // names tables/columns/value types only

export interface AgentToolAdapterOptions {
  sourceDbPath: string;         // the operator-supplied --db value; only ever fs-copied
  tempRootHint?: string;        // passed through to copySourceDatabase (test seam)
  rulesConfig?: TaskRulesConfig; // default: loadTaskRulesConfig()
}

export interface ResolvedSchema {
  usageTable: string;
  sessionTable: string | null;
  usageColumns: Partial<Record<UsageField, string>>;     // role -> validated physical name
  sessionColumns: Partial<Record<SessionField, string>>; // role -> validated physical name
}

export type SessionField = 'directory' | 'repository' | 'source' | 'profile' | 'agent' | 'tools';

export const USAGE_TABLE_CANDIDATES: readonly string[];
export const SESSION_TABLE_CANDIDATES: readonly string[];
export const COLUMN_CANDIDATES: Readonly<Record<UsageField | SessionField, readonly string[]>>;

export function isSafeIdentifier(name: unknown): name is string;   // /^[A-Za-z_][A-Za-z0-9_]*$/
/** Read sqlite_master + PRAGMA table_info on the COPY; fail closed naming every role it could not resolve. */
export function resolveSourceSchema(db: Database.Database): ResolvedSchema;
/** Build the column-list SELECT (never `SELECT *`) with validated identifiers and fixed camelCase aliases. */
export function buildSourceQuery(schema: ResolvedSchema): string;

export class AgentToolAdapter implements ToolAdapter {
  readonly tool = AGENT_TOOL;
  modelFallbackCount = 0;          // read by runImport's US-23 numeric sum (model_fallbacks= suffix)
  promptCountDefaultCount = 0;     // informational, tests only
  skippedRowCount = 0;             // rows without a usable model, tests only
  straddleRowCount = 0;            // aggregate rows spanning two local days, tests only
  // US-24 additions (both summed by runImport into optional numeric summary suffixes):
  unresolvedInstantCount = 0;      // rows read whose preferred instant was unresolvable (skipped, not failed)
  instantTruncationCount = 0;      // yielded rows stored with the instant truncated toward zero
  // US-25 addition (same duck-typed treatment and the same reset/tally discipline):
  instantRescaleCount = 0;         // yielded rows whose instant was scaled from the epoch-seconds band
  constructor(options: AgentToolAdapterOptions);
  /**
   * copySourceDatabase → open the copy { readonly: true } → resolveSourceSchema
   * → iterate buildSourceQuery (ORDER BY rowid) → resolve the instant
   * (unresolvable → skip + unresolvedInstantCount) → window-check the resolved
   * instant (inclusive since / exclusive until) → mapRow (other-column drift
   * still fails the run) → close + cleanup in finally.
   * Rows read > 0 with zero resolvable instants → AgentToolAdapterError (fail closed).
   * Signals reset at the start of every call, like US-3's modelFallbackCount.
   */
  readEvents(sinceUtc: string, untilUtc: string): RawUsageRecord[];   // widened Iterable
}
```

```ts
// src/import/types.ts — additive (existing fields unchanged)
export interface RawUsageRecord {
  /* … existing fields … */
  /**
   * Optional adapter-precomputed task type. toUsageEvent honours it only when it
   * is one of config.taskTypes, so it can never store a value outside the ADR-4
   * list; rules keep priority because the adapter computes it after classify().
   */
  taskType?: string;
}

// src/import/normalize.ts — one new branch, one decision site
export function toUsageEvent(record: RawUsageRecord, tool: string,
                             config: TaskRulesConfig, timeZone?: string): UsageEvent;
// taskType = (typeof record.taskType === 'string' && config.taskTypes.includes(record.taskType))
//            ? record.taskType
//            : classify(record.metadata, config)
```

```ts
// src/import/cli.ts — one new factory entry, nothing else
export const ADAPTER_FACTORIES: Record<string, AdapterFactory> = {
  [OPENCODE_TOOL]: (options) => new OpenCodeAdapter(options),
  [AGENT_TOOL]:    (options) => new AgentToolAdapter(options),
};
```

```js
// backend/jest.config.js — coverageThreshold extended (existing entries kept)
'./src/import/adapters/agentToolMap.ts':     { lines: 80 },
'./src/import/adapters/agentToolAdapter.ts': { lines: 80 },
```

### Fixture contract (`backend/tests/fixtures/agentToolDb.ts`, generated data only)

```ts
export interface AgentToolFixtureOptions {
  dir: string;
  fileName?: string;                 // default 'agent-tool.db'
  marker?: string;                   // unique bait written into every content column
  usageCount?: number;               // bulk rows for the sanity check
  withBadRows?: boolean;             // opt-in drift rows (sub-floor numeric, REAL token, designator-less text; US-25: its epoch-seconds row now resolves and is window-excluded)
  withOpencodeTables?: boolean;      // also create opencode's two tables → one file for the coexistence test
  withBadInstants?: boolean;         // US-24 (US-25: plus the below-10⁹ sub-floor row)
  withFirstBadInstant?: boolean;     // US-24: unresolvable instant at the lowest rowid
  allInstantsUnusable?: boolean;     // US-24: whole-column fail-closed variant
  allEpochSeconds?: boolean;         // US-25: whole column of physically REAL epoch-seconds values
}
export interface AgentToolFixtureInfo {
  dbPath: string; sessions: number; usageRows: number;
  /** Rows the canonical window lets through, before and after the (session, model) merge. */
  inWindowRows: number; expectedEvents: number; expectedSkipped: number;
  expectedTruncated: number;         // US-24: yielded rows stored truncated
  expectedUnresolved: number;        // US-24: rows whose preferred instant is unresolvable (any window)
  expectedRescaled: number;          // US-25: yielded rows scaled from the epoch-seconds band
}
export function writeAgentToolFixture(options: AgentToolFixtureOptions): AgentToolFixtureInfo;
export const CANONICAL_AGENT_WINDOW: { sinceUtc: string; untilUtc: string };  // 2026-11-24 → 2026-11-28
export const AGENT_FIXTURE_MARKER = 'MK-agent-content-6c1b83e0';
export const REAL_INSTANT_IDS: { integral: 'u_real_integral'; fractional: 'u_real_fractional' };          // US-24
export const EPOCH_SECONDS_INSTANT_IDS: { integral: 'u_epoch_integral'; fractional: 'u_epoch_fractional' }; // US-25
```

Handcrafted content (constants only; instants pin TEXT-with-designator, INTEGER epoch-millis, — **US-24** — REAL storage-class millisecond instants, and — **US-25** — REAL storage-class epoch-seconds instants):

| Session | Purpose |
|---|---|
| `ses_cross` | two usage rows, model A last seen `2026-11-26T15:59:59Z` → `2026-11-26`, model B last seen `2026-11-26T16:00:05Z` → `2026-11-27`: the AC-1 `Asia/Singapore` split (NFR-11) |
| `ses_real` (US-24) | the two named REAL-instant pins, `SELECT typeof()` = `real` on both: `u_real_integral` (`time_updated` = integral REAL of `Date.UTC(2026,10,26,16,0,0)` → exact ms stored, **no** truncation signal, `day_local` `2026-11-27`) and `u_real_fractional` (`time_updated` = non-integer REAL `Date.UTC(2026,10,26,15,59,59) + 400.75` → stored truncated toward zero as `2026-11-26T15:59:59.400Z`, truncation signal +1, `day_local` `2026-11-26` — 0.6 s before local midnight) |
| `ses_epoch` (US-25) | the two named epoch-seconds pins, `SELECT typeof(time_updated)` = `real` on both (bound through the same `CAST(? AS REAL)` path as the US-24 pins): `u_epoch_integral` (`time_updated` = `1_795_716_000` → stores exactly `1_795_716_000 × 1000` = `2026-11-26T18:00:00.000Z`, `day_local` `2026-11-27`, rescale signal +1, **no** truncation signal) and `u_epoch_fractional` (`time_updated` = `1_795_708_799.4007`, the live-data shape → stores `trunc(× 1000)` = `2026-11-26T15:59:59.400Z`, `day_local` `2026-11-26`, 0.6 s before local midnight, rescale +1 **and** truncation +1 per decision D-1). Distinct `(session, model)` keys from `ses_real`, so the merge can never remove a pin before its row-by-row assertion |
| `ses_task_in` | task value `' coding/implementation '` (a configured member with noise) → stored as `config.taskTypes` spelling `Coding/implementation` (AC-6) |
| `ses_task_out` | task value `'internal-mode-7'` → `Uncategorised` (AC-6, FR-14) |
| `ses_task_rule` | session row with `agent = 'build'` and `working_directory = /fixture/projects/alpha/src` → the merged ADR-4 rule wins over the task column value, proving rules keep authority |
| `ses_dup` | two rows, same session + model, different tokens/instants → one `derived:` row, last read wins (ADR-3 merge limit). **Widened by US-26** (2026-12-29, approved by the owner; normative in `docs/design/US-26-agent-tool-event-grain.md` §The two canonical pairs): both rows now carry the same task-role value, so they share the full widened basis and the single `derived:` row is the `foldMapped` combination — tokens summed, later instant kept — not the last read |
| `ses_rollup` | a row with `model = NULL` → skipped, `skippedRowCount = 1`, no event (no silent `'unknown'` model) |
| `ses_breakdown` | `input_tokens = 100`, `cached_input_tokens = 60`, `reasoning_input_tokens = 20` → `input_tokens = 100`, not 180 |
| `ses_nocount` | no count value → `prompt_count = 1`, `promptCountDefaultCount += 1` |
| `ses_count` | `request_count = 7` → `prompt_count = 7` |
| `ses_provider` | `model = 'llm-x'` + `provider = 'acme'` → `acme/llm-x`; sibling row stores a JSON descriptor string → `provider/id` (US-23) |
| `ses_brace` | model value `{"id":"llm-y"` (unterminated, marker inside) → `unknown`, `modelFallbackCount += 1`, marker stays out of the database |
| `ses_edges` | rows exactly on `since` (in) and exactly on `until` (out) |
| `ses_old` | rows far older than the window → excluded by every canonical run |
| `ses_nosession` | a usage row whose `session_id` has no session row → LEFT JOIN gives no session metadata, event still valid |
| bulk (`usageCount`) | generated rows stepping back one second each, for the sanity check |
| `withBadRows` | one row with `time_updated = 1_770_000_000` (epoch seconds), one with `input_tokens = 1.5` (REAL), one with `time_created = '2026-11-26 08:00:00'` (no designator) — each in its own session, opt-in, so the canonical run stays green. **US-24 semantics:** the two bad-instant rows are now *skipped* (tallied in `unresolvedInstantCount`); the REAL-token row still aborts the run, so the `withBadRows` run still fails and names `u_bad_real_token`. **US-25 semantics:** `u_bad_seconds` is no longer a skip — its instant resolves to `2026-02-02T02:40:00.000Z` and it is excluded by the window instead, so this variant's `expectedUnresolved` drops to **1** (`u_bad_no_designator` only). |
| `withBadInstants` (US-24) | **US-24 enumeration (now partly superseded — read the US-25 sentence below as normative):** three in-window rows whose preferred `time_updated` is unresolvable — designator-less text carrying the marker bait, non-integer REAL epoch-seconds `1_770_000_000.5`, and a BLOB — run still `success`, `expectedUnresolved = 3`. Plus `withFirstBadInstant` (an unresolvable-instant row at the lowest rowid — the first row the loop meets — run still succeeds) and `allInstantsUnusable` (every row's preferred instant unresolvable → run `failed`, 0 rows). **US-25 semantics (normative):** the variant holds **four** rows. `u_bad_i_seconds` leaves the unresolvable set — it resolves to `2026-02-02T02:40:00.500Z` and is excluded by the window, not skipped — so a fourth row `u_bad_i_subfloor` (`time_updated = 1.5`, below `MIN_EPOCH_SECONDS`, session `ses_bad_inst_4`, model `llm-nu`, valid `time_created`) joins it to keep the skip-path pin and the merged "before 1973" throw. `expectedUnresolved` stays **3**: `u_bad_i_text`, `u_bad_i_blob`, `u_bad_i_subfloor`. |
| `allEpochSeconds` (US-25) | every usage row's `time_updated` rewritten to `<the row's resolved millisecond value> / 1000`, bound `CAST(? AS REAL)` — a column of physically REAL epoch-seconds values inside the window (resolution rule and facts are normative in `docs/design/US-24-agent-tool-instant-import.md` §Fixture contract delta item 3). Proves the fail-closed rule never trips on an all-rescale column: run `success`, `expectedUnresolved = 0`, `expectedRescaled` = that build's yielded-row count, `expectedTruncated` = the yielded rows whose rewritten value loses a fraction on the scale (derived, not hand-copied; 1 on the canonical build), `days=` unchanged. |
| `ses_epoch` (US-25, **not** a variant) | the two always-written epoch-seconds pins, described in the handcrafted-content table above (`ses_epoch`); they are part of every build, which is what shifts the canonical run's `events_written`, `expectedRescaled` (2) and `expectedTruncated` (1 → 2). The two US-24 millisecond pins never report `rescaled` |

Marker rule (AC-2): the bait string is written into the content columns only — `title`, `prompt`, `response`, `content`, `note`, `summary` on both tables — none of which belongs to a role chain. Metadata columns use fixed generated values (`/fixture/projects/alpha/src`, `fixture-repo-alpha`, `cli`, `default`, `edit`), because ADR-4 and the architecture's Security section allow project/workspace names as rule inputs; they are never stored.

### Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Strategy + Registry (continued from US-2/US-3) | a second tool without the importer learning tool specifics; "one new adapter file" (NFR-10) | `AgentToolAdapter` behind `ToolAdapter`; one `cli.ts` map entry | per-tool switches in `runImport` (rejected: coupling) | US-18 copies this file shape; the CLI map grows by one line per tool |
| Composition Root (continued) | `--db` interpretation belongs in one file | `cli.ts` factory map | adapters parsing argv (rejected: untestable) | `runImport` stays a pure in-process function; the CLI test needs no change for opencode |
| Template Method over the source copy (continued) | the ADR-6 copy → open-read-only → read → cleanup dance must not be re-implemented | `copySourceDatabase` + the adapter's `finally` | a per-adapter copy (rejected: duplicated ADR-6 logic); `db.backup()` (rejected: opens the live file through SQLite) | one audited "source never opened read-write" site for both real adapters |
| Candidate chain (Specification) | physical column names are not recorded in the tracked findings; the same roles appear under plausible names | `COLUMN_CANDIDATES` + `resolveSourceSchema`, `resolveInstant`, `resolveModel` | dynamic pattern matching over any `%token%` column (rejected: could select a free-text column, unreviewable against BR-1); hard-coding one name (rejected: guaranteed drift) | resolution happens once per run, is pure and unit-testable; drift is loud, never silent |
| Guard clause / fail closed | AC-5's "unrelated database → non-zero exit, no rows" | required roles in `resolveSourceSchema`; identifier validation before any SQL interpolation; the parser's sub-`MIN_EPOCH_SECONDS` throw (US-25 narrows this guard to its anti-1970 purpose: the 10⁹…10¹¹ band is read as seconds by the tolerant-reader row of `docs/design/US-24-agent-tool-instant-import.md` §Patterns instead of refused) | importing whatever columns exist and hoping (rejected: silent bad data); catching and continuing (rejected: hides drift); refusing every below-millisecond-floor number as garbage (rejected by owner 2026-12-29: it is the shape BOTH live deployments store, so it refused the real data rather than the garbage) | a wrong `--db` produces a `failed` `import_run` with an actionable, content-free error; a real seconds value produces an imported row with a number on the line |
| Null object + fail fast on identity fields (continued) | every event needs a task type, but a row with no model is not attributable | `UNCATEGORISED` always; `resolveModel` returns `null` → row skipped and counted | defaulting `model = 'unknown'` (rejected: pollutes FR-8 splits); throwing on a roll-up row (rejected: one roll-up row would fail the whole run) | source-format breakage surfaces as numbers on the adapter and a `failed` run, not bad rows |
| Unit of Work (inherited) | NFR-12 atomicity | unchanged: all events buffered, one `upsertUsageEvents` call | per-adapter transactions (rejected: partial commits) | a failed run leaves 0 rows; a pathological window keeps rows in memory (bounded by the window, sanity-checked) |
| Test seam (option, not env) | deterministic rules config, temp dir and failure injection | `rulesConfig`, `tempRootHint` options; inherited `failAfter`, `now`, `window` | env-var seams (rejected: leaks test config into the prod surface) | prod CLI exposes the same seams under documented flags used only by tests |

## Diagrams

### Class diagram (static structure)

```mermaid
classDiagram
    class ToolAdapter {
        <<interface>>
        <<existing>>
        +tool: string
        +readEvents(sinceUtc untilUtc) Iterable~RawUsageRecord~
    }
    class OpenCodeAdapter {
        <<existing>>
        +tool: string
        +readEvents(sinceUtc untilUtc) RawUsageRecord[]
        +modelFallbackCount: number
    }
    class AgentToolAdapter {
        <<new>>
        +tool: string
        +readEvents(sinceUtc untilUtc) RawUsageRecord[]
        +modelFallbackCount: number
        +promptCountDefaultCount: number
        +skippedRowCount: number
        +straddleRowCount: number
        +unresolvedInstantCount: number
        +instantTruncationCount: number
        +instantRescaleCount: number
        -options: AgentToolAdapterOptions
    }
    class ResolvedSchema {
        <<new>>
        +usageTable: string
        +sessionTable: string
        +usageColumns: UsageField
        +sessionColumns: SessionField
    }
    class AgentToolMap {
        <<new module>>
        +mapRow(row session config) MappedRow
        +resolveModel(row) string
        +resolveTokens(row rowLabel) Tokens
        +resolvePromptCount(row rowLabel) PromptCount
        +resolveTaskType(metadata task config) TaskType
        +deriveSourceId(sessionId model) string
        +toInstantIso(value column) string
        +toInstantParts(value column) InstantParts
        +resolveInstantParts(row) InstantParts
    }
    class SourceCopy {
        <<existing>>
        +originalPath: string
        +copyPath: string
        +cleanup() void
    }
    class Normalize {
        <<existing edited>>
        +toUsageEvent(record tool config timeZone) UsageEvent
    }
    class RawUsageRecord {
        <<existing edited>>
        +sourceId: string
        +occurredAtUtc: string
        +model: string
        +metadata: Metadata
        +taskType: string
    }
    class RunImport {
        <<existing>>
        +runImport(options) ImportRunSummary
    }
    class Cli {
        <<existing edited>>
        +main(argv io) number
    }
    ToolAdapter <|.. OpenCodeAdapter : implements
    ToolAdapter <|.. AgentToolAdapter : implements
    AgentToolAdapter ..> ResolvedSchema : resolves on the copy
    AgentToolAdapter ..> SourceCopy : copy-before-read
    AgentToolAdapter ..> AgentToolMap : maps each row
    AgentToolMap ..> RawUsageRecord : produces
    RunImport ..> ToolAdapter : pulls records
    RunImport ..> Normalize : toUsageEvent
    Cli ..> AgentToolAdapter : factory map
```

### Sequence diagram — main flow (one successful import)

```mermaid
sequenceDiagram
    participant T as Jest test (or Hermes agent)
    participant C as cli.ts main
    participant R as runImport.ts
    participant A as AgentToolAdapter
    participant P as sourceCopy.ts
    participant M as agentToolMap.ts
    participant N as normalize.ts
    participant D as activityDb.ts
    T->>C: --tool agent-tool --db agent-tool.db
    C->>R: runImport(adapters, window)
    R->>D: insert import_run running
    R->>A: readEvents(sinceUtc, untilUtc)
    A->>P: copySourceDatabase(sourceDbPath)
    P-->>A: copyPath in temp dir (db + wal copied)
    A->>A: resolveSourceSchema on the copy
    A->>A: buildSourceQuery then iterate rows
    A->>M: mapRow(row, sessionRow, rulesConfig)
    M-->>A: MappedRow or null (skipped)
    A->>P: cleanup in finally
    A-->>R: RawUsageRecords (no prompt text)
    R->>N: toUsageEvent(record, agent-tool, config)
    N-->>R: UsageEvent (preset taskType re-validated)
    R->>D: upsertUsageEvents in one transaction
    D-->>R: UpsertResult seen and written
    R->>D: update import_run success plus wal_checkpoint
    R-->>C: ImportRunSummary
    C-->>T: one stdout line, exit 0
```

### Activity diagram — mapping one usage row (the decisions this story adds)

```mermaid
flowchart TD
    s0(["Start: one usage row"]) --> w1{"Resolved instant inside the window?"}
    w1 -- "No" --> s1(["End: row ignored"])
    w1 -- "Yes" --> d1{"Usable model value?"}
    d1 -- "No" --> sk["skippedRowCount plus 1"] --> s2(["End: no record"])
    d1 -- "Yes" --> m1["normaliseModel, provider join, brace guard"]
    m1 --> t1{"Count column value present?"}
    t1 -- "No" --> t2["prompt_count = 1, default signal plus 1"]
    t1 -- "Yes" --> t3["prompt_count = count column"]
    t2 --> tok["tokens: total only, breakdowns never added"]
    t3 --> tok
    tok --> meta["metadata from task plus session columns"]
    meta --> r1{"An ADR-4 rule matches?"}
    r1 -- "Yes" --> r2["task_type = rule taskType"]
    r1 -- "No" --> r3{"Task value names a configured member?"}
    r3 -- "Yes" --> r4["task_type = that config member spelling"]
    r3 -- "No" --> r5["task_type = Uncategorised"]
    r2 --> fin(["End: RawUsageRecord"])
    r4 --> fin
    r5 --> fin
```

### ER diagram — `activity.db` (no schema delta)

```mermaid
erDiagram
    %% Both entities are EXISTING (US-2 DDL, unchanged). US-17 adds no table,
    %% column, constraint or index; it writes rows into them. The NFR-5
    %% allow-list test stays the gate, so usage_event keeps no free-text column.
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

### ER diagram — source fixture contract (new: this story's contract, not a store)

```mermaid
erDiagram
    %% Generated fixture tables only (tests/fixtures/agentToolDb.ts). Physical
    %% names are resolved through the candidate chains; required roles are marked
    %% in the contract table above. They are read-only inputs, never written to.
    SESSION {
        text id
        text working_directory
        text repository
        text source
        text profile
        text agent
        text tool_names
    }
    %% Required roles (see the contract table): session_id, model, input_tokens,
    %% output_tokens and one instant. Optional: id, provider, task, request_count.
    SESSION_MODEL_USAGE {
        text id
        text session_id
        text model
        text provider
        text task
        int input_tokens
        int cached_input_tokens
        int reasoning_input_tokens
        int output_tokens
        int request_count
        text time_created
        text time_updated
    }
    SESSION ||--o{ SESSION_MODEL_USAGE : aggregates
```

In the source-contract diagram above, `cached_input_tokens` and `reasoning_input_tokens` are breakdowns that are **never added** to `input_tokens`; `time_updated` is the preferred instant; `request_count` is the `prompt_count` source; `id` is the optional natural row id; `task` is an ADR-4 rule input only.

## Data model

**No schema delta.** US-17 writes the existing `usage_event` and `import_run` tables (US-2 DDL, unchanged): same columns, same `CHECK`s, same `UNIQUE (tool, source_id)` idempotency key and the same two day indexes. `initActivitySchema` stays idempotent and is called by `runImport` on every run. No migration, no backfill (US-15), no new data store, and `import_run.status` keeps the same `running → success|failed` lifecycle defined by US-3.

Per-tool rows are separated by the `tool` column (`'agent-tool'`), so Agent-tool and opencode rows with structurally identical `derived:` ids never collide, and `tests/schemaAllowlist.test.ts` keeps asserting the exact column allow-list.

The only data-model-adjacent change is the **optional interface field** `RawUsageRecord.taskType` (a TypeScript field, never a column) plus its single validated consumer in `toUsageEvent`.

## Error handling and edge cases

| Case | Behaviour | Verified by |
|---|---|---|
| `--db` path missing | CLI `fs.existsSync` check → usage on stderr, exit 2, no run row | `agentToolAdapter.test.ts` + inherited `cli.test.ts` pattern |
| `--db` points at an unrelated database (e.g. a fresh `activity.db`) | `resolveSourceSchema` throws `AgentToolAdapterError` naming the missing roles → run `failed`, `error` non-empty and content-free, 0 rows written, exit 1 | AC-5 negative test |
| `--db` points at the **other tool's** database (opencode tables only) | Same fail-closed path — the usage-table candidates do not match `session_message`/`session_v2` | AC-5 negative test (BR-3) |
| Required column missing but the table exists | Same fail-closed error, naming the role and the table | adapter test |
| Usage table exists but no session table | `sessionTable = null`, no session metadata keys; run succeeds | adapter test |
| Ambiguous names / odd identifiers (e.g. a column named `a"b`) | `isSafeIdentifier` rejects before any SQL interpolation → the role is treated as unresolved (fail closed), never interpolated | adapter test |
| Row without a usable model (NULL/blank) | Skipped, `skippedRowCount += 1`; the run does not fail on a roll-up row | map test |
| `time_updated` numeric in the epoch-seconds band `MIN_EPOCH_SECONDS` … `MIN_EPOCH_MILLIS` (integer or fractional — US-25) | pure parser scales it: stores `Math.trunc(value × 1000)` whole milliseconds, `rescaled: true`, and `truncated: true` only when the scaled product lost a fraction (decision D-1); the adapter tallies `instantRescaleCount` from the yielded rows. A column whose rows ALL rescale is a resolvable column: the fail-closed rule never trips and `unresolvedInstantCount` stays 0 | map test on the two `ses_epoch` pins + adapter/import tests on `allEpochSeconds` |
| `time_updated` numeric below `MIN_EPOCH_SECONDS` after truncation (e.g. `1.5`, or a negative value — US-25 keeps the merged guard) | pure parser throws `AgentToolMapError` naming the column and the "seconds, not milliseconds … before 1973" reason, message unchanged from US-24; **the adapter skips the row and tallies `unresolvedInstantCount` — the run continues** (a wholly unusable instant column still fails the run closed) | map test with `withBadRows`/`withBadInstants` (`u_bad_i_subfloor`) + adapter test |
| Instant text without a UTC designator (US-24) | pure parser throws; **the adapter skips the row and tallies `unresolvedInstantCount`** | map test with `withBadRows`/`withBadInstants` + adapter test |
| `time_updated` non-integer number ≥ `MIN_EPOCH_MILLIS` (REAL fraction — US-24) | stored truncated toward zero (`instantTruncated`); `instantTruncationCount += 1` on the yielded row; `instantRescaled` stays false, so the US-25 signal never double-reports a millisecond row (AC-2) | map + import tests on `u_real_fractional` |
| NaN / ±Infinity / BLOB / boolean instant (US-24) | unresolvable → row skipped and tallied; message names value TYPE only | parser + adapter tests |
| Token value REAL / string / negative | `AgentToolMapError` naming column + value type; NULL → 0 | map test with `withBadRows` |
| Breakdown columns present alongside the total | Total wins; breakdowns ignored (never summed in) | map test (`ses_breakdown`) |
| No count column / NULL count | `prompt_count = 1`, `promptCountDefaultCount += 1` | map test (`ses_nocount`) |
| Model descriptor unparseable or brace-bearing | `MODEL_FALLBACK`, `modelFallbackCount += 1`; AC-6's brace-free assertion holds | map + import tests |
| Task value equals a configured member with different case/padding | The `config.taskTypes` spelling is stored (the source string is never copied) | map test (`ses_task_in`) |
| Task value outside the list | `Uncategorised` | map test (`ses_task_out`) |
| A rule matches metadata **and** the task column is a member | The rule's task type wins (adapter runs `classify` first) | map test (`ses_task_rule`) |
| An adapter sets `taskType` to a non-member | `toUsageEvent` ignores it and uses `classify` (no bypass) | `normalizeTaskType.test.ts` |
| Two rows, same session + model | One `derived:` row; last row read (`ORDER BY rowid`) wins. **Widened by US-26** (2026-12-29, approved by the owner; normative in `docs/design/US-26-agent-tool-event-grain.md`): such rows now additionally share the billing/task basis segments, and the survivor is the `foldMapped` combination (tokens summed, later instant, last-read `prompt_count`/metadata) with `foldedRowCount += 1` — never a discarded row | map/import test (`ses_dup`) |
| Same import twice / overlapping windows | `COUNT(*)` and per-day `SUM`s change by 0 (AC-3 asserts selected rows and totals, not `events_written`, which counts inserts+updates as US-3 documented) | import test |
| Both real adapters in one run, one of them failing | Whole run `failed`, 0 partial rows (inherited Unit of Work) | import test |
| `ACTIVITY_DB_PATH` unset | `openActivityDb` throws before any run row → stderr, exit 1 (inherited) | import test (inherited pattern) |
| stdout content | exactly one line matching `^import:(success\|failed) tools=… window=… events_seen=\d+ events_written=\d+ days=…$`, plus the optional numeric suffixes in this fixed order, each success-only and printed only when > 0: `model_fallbacks=`, `instants_unresolved=`, `instants_truncated=` (US-24), `instants_rescaled=` (US-25) and `rows_folded=` (US-26 — 2026-12-29, approved by the owner; normative in `docs/design/US-26-agent-tool-event-grain.md` §Interfaces, decision D-G5) | import test (AC-4, US-25 AC-7) |
| Live source while importing | Only `fs` copy reads; source left `chmod 0444` during a successful read proves no read-write open | adapter test (US-3 precedent) |
| Bulk rows | 20k generated rows import in < 30 s in Jest (sanity, not an AC) | import test |
| Real-database size (NFR-14: ≤ 2 GB temp, daily run ≤ 1 min) | Cannot be measured in this container | Manual (user) — see the spec's AC-8 task and host command |

## Security and privacy

- Content columns (`title`, `prompt`, `response`, `content`, `note`, `summary`) are **never selected**: the dynamic SELECT lists only resolved role columns. Prompt/response text therefore never leaves the copy, let alone the process (BR-1, NFR-5, AC-2). The AC-2 test scans the `activity.db` bytes plus `-wal`/`-shm` sidecars after close, every yielded record's `JSON.stringify`, and captured stdout/stderr for the fixture markers.
- Adapter inputs are limited to the configured database: the only paths touched are `<sourceDbPath>` and `<sourceDbPath>-wal` (asserted by spying `fs.copyFileSync`), and the only SQLite open is the copy inside the temp dir (proved by keeping the source `chmod 0444`). A session metadata value that names a real path is **data**, and the fixture puts a real generated database path in `working_directory` to prove it is never opened.
- Metadata keys are a fixed allow-list (`task`, `agent`, `profile`, `directory`, `repository`, `source`, `tools`); values are ADR-4 rule inputs and have no column, so they cannot be persisted (the schema allow-list test is the standing gate).
- Every error message from this story carries ids, table/column names and value **types** only; `sanitizeRunError` (inherited) keeps `import_run.error` to `name: first line`, ≤ 500 chars, and the tests assert no marker appears there.
- Model values are normalised through US-23 plus the brace guard, so no JSON descriptor text can be stored in `usage_event.model`.
- Task types stored by this story come from `config.taskTypes` (rules or the configured-member match) — the source's task string is never copied verbatim.
- Copy-before-read per ADR-6 (proposed): the live file is copied with its `-wal` (never `-shm`) into `fs.mkdtempSync(os.tmpdir(), 'usage-src-')` and closed + removed in `finally`. US-1 recorded no `-wal` on the inspected copy, and the copy rule stands regardless.
- No new network surface, no secrets, no new dependencies, no real logs or personal data anywhere (fixtures are generated; the tool name stays aliased as "Agent-tool" in every tracked file).

## Test strategy

| Level | What | Mocked | Verifies |
|---|---|---|---|
| Unit (pure) | `agentToolMap.ts`: instants (TEXT/INTEGER/seconds/designator-less), tokens incl. the breakdown rule, prompt count chain + default, model normalisation + provider join + brace guard, skip-on-no-model, metadata key allow-list, task-type resolution (rule wins / member match / `Uncategorised`), derived id stability and the `ses_dup` merge (**US-26, approved by the owner 2026-12-29; normative in `docs/design/US-26-agent-tool-event-grain.md`**: derived id stability also covers the widened `b=`/`t=` basis and the byte-identity of segment-free rows, and the `ses_dup` merge is a `foldMapped` fold) | nothing | AC-1 (mapping half), AC-2 (yielded records), AC-6 |
| Unit (interface contract) | `toUsageEvent` honours a preset `taskType` only when it is in `config.taskTypes`; off-list presets fall through to `classify`; records without the field behave exactly as before | nothing | AC-6, regression gate for US-2/US-3 |
| Unit (source access) | `resolveSourceSchema` over the fixture, over a session-less fixture, over a fresh `activity.db` and over the opencode fixture (fail closed), identifier rejection, built SELECT contains no `SELECT *` and no content column; copy spies record only the configured path + `-wal`; source `chmod 0444` run succeeds | `fs.copyFileSync` spy only | AC-5, AC-2 (open-path review) |
| Integration | `runImport` with `new AgentToolAdapter(...)`: rows written with correct `tool`, `source_id`, `occurred_at_utc`, `day_local`, tokens, `prompt_count`, `model`, `task_type`; `ses_cross` split across `2026-11-26`/`2026-11-27`; out-of-window rows absent | nothing | AC-1, AC-6 |
| Integration | Same import twice + an overlapping shifted window: `COUNT(*)` and per-day `GROUP BY day_local` `SUM`s deep-equal, change 0 | nothing | AC-3 |
| Integration | One run with both real adapters (opencode fixture + Agent-tool fixture): rows coexist, `PRAGMA table_info` unchanged, per-day `SUM`s = the sum of the two solo runs | nothing | AC-3, AC-7 (coexistence), FR-15 |
| Integration | `import_run` after a run: `started_at`, `finished_at`, `status`, `events_seen`, `events_written`; failed run (wrong path): `failed`, non-empty content-free `error`, 0 rows | nothing | AC-4, AC-5 |
| Byte scan | After a completed run, close and scan the `activity.db` bytes (+ sidecars) and captured stdout for every marker | nothing | AC-2 |
| CLI (in-process + spawned) | `main(['--tool','agent-tool','--db',fixture], {out, err})` → one line, exit 0; spawned `npm run --silent import:usage -- --tool agent-tool --db <fixture>` with `ACTIVITY_DB_PATH` in a temp dir → exit 0 and stdout matching the one-line regex; wrong path → exit non-zero | io capture only | AC-1 (the story's literal command), AC-4, AC-5 |
| Coverage gate | `npm test -- --coverage` path-glob thresholds ≥ 80 % lines on `agentToolMap.ts` and `agentToolAdapter.ts` (existing gates kept) | — | AC-7 |
| Manual (user) | On the owner's host: run the import against the read-only bind-mount path of the real Agent-tool database into a fresh scratch `activity.db`; report rows seen/written, distinct `model` values, count of brace-containing `model` values (expected 0), `days=` list, and confirm day figures plausibly match the tool's own usage view; also record temp bytes against the NFR-14 budget | nothing | AC-8 |

Every acceptance criterion is served by at least one row; the AC→task map is repeated in the spec's test plan.

## Deviations from architecture

none. The story implements ADR-3 (adapter behind the shared interface, derived source ids with the merge limit documented as US-3 did, upsert idempotency over a sliding window, exit code + one-line summary) and follows the *proposed* ADR-6's copy-before-read rule, exactly as US-3 did. It adds no component, no inter-component dependency, no data store and no deployment change — the new modules live inside the "Tool adapters" component and reuse the Importer, Classifier and Activity database components as they are drawn. The additive `RawUsageRecord.taskType` field is an in-component interface extension consumed by the existing `toUsageEvent` call; the ADR-4 rule engine remains the authority (rules are evaluated first, and the preset is re-validated against the configured list). No NFR budget is exceeded: no new dependency, no new network surface, and the copy step is the same one NFR-14 already budgets for opencode (its real-database measurement stays Manual).

## Open questions

| ID | Question | Impact | Handling |
|---|---|---|---|
| OQ-1 | The physical table/column names of the real Agent-tool database are not in the tracked repo (US-1 records structure in a git-ignored inventory). This design fixes the contract plus candidate chains. | If the real database uses names outside the chains, the first real run fails closed with an actionable error rather than importing data | Non-blocking: fail-closed resolution + the owner's Manual AC-8 run is the check. The owner may supply the real names before implementation and the chains are extended by config-free edits |
| OQ-2 | Instant storage format in the real database (TEXT with designator, epoch millis, or epoch seconds) is unknown; US-1 confirmed only that timestamps exist | Epoch-second storage would fail the run by design instead of silently importing 1970 rows | **Answered 2026-12-29 by the US-24/AC-7 host pass** (recorded in `docs/product/sprints/sprint-5.md` §Manual gate records and `docs/specs/us-24-agent-tool-instant-import.md`): both live deployments store their instants in REAL columns as **fractional epoch seconds** (declared REAL, all rows `real`, 0 rows both-NULL on the 29-row copy), which is the shape this row predicted. The predicted failure duly happened (skip-all → whole-column rule → exit 1), and the risk is closed by the epoch-seconds band of this design's row-mapping contract; the closing record is US-25/AC-9's pass over copies of both deployments. The "follow-up widens `toInstantIso`" branch is NOT taken — the merged facade delegates to `toInstantParts` and keeps its contract |
| OQ-3 | The value space of the task column was never read (US-1 §3.1 3b), so how much of BR-6's list this tool can actually populate is unknown | Task-type splits for this tool may be mostly `Uncategorised` | Non-blocking and explicitly out of scope: rules tuning is the owner's separate decision (backlog open question on task coverage); FR-14 behaviour is the fallback |
| OQ-4 | Aggregate rows cannot be split across days without inventing a distribution, so a single-model session that straddles midnight contributes to one day only | Per-day figures for this tool are approximate; AC-1's split relies on a session having rows on both sides | Accepted trade-off, documented in code and reported through `straddleRowCount`; AC-8 asks the owner to confirm plausibility, not exactness |
| OQ-5 | NFR-14's real-database budget (≤ 2 GB temp, ≤ 1 minute daily run) cannot be measured in this container | Unknown against the real database | Manual (user) task in the spec, with the host command named |
| OQ-6 | ADR-6 is still `proposed` | If it is rejected, AC-5/AC-8's access route (read-only bind mount + copy) must be re-checked before US-13/US-14 | Per the story's Dependencies note the fixture-level work here stands; no code change is implied |
| OQ-7 | The architecture Components table carries no `CMP-<n>` IDs, while design rules ask for one | Cosmetic traceability only | Cite the "Tool adapters" row by name (US-6 OQ-D1 precedent) |

## Change log

| Change | Reason |
|---|---|
| Initial version | US-17 design from the approved story, merged US-2/US-3/US-23 code, US-1 §3.1 findings, ADR-3/ADR-4/ADR-6; owner decisions recorded for prompt count, the source column contract and task-column wiring |
| Status: draft → approved | Owner approved this design and `docs/specs/us-17-agent-tool-adapter.md` on 2026-12-26; no content changed |
| US-24 update 2026-12-28 (§Row mapping instant row, parser/adapter interfaces and signals, fixture contract, error table) | Sprint-5 start gate: defect 1 (live instant is a non-integer REAL) and defect 2 (the window-check-before-map promise is unreachable for the instant column) recorded by the owner's 2026-12-28 AC-8 run; owner decided skip-with-signal. The owner approved these sections on 2026-12-28 alongside `docs/design/US-24-agent-tool-instant-import.md` and `docs/specs/us-24-agent-tool-instant-import.md` |
| US-25 update 2026-12-29 (§Row mapping instant row — second magnitude rule; §Interfaces — `MIN_EPOCH_SECONDS`, `InstantParts.rescaled`, `instantRescaleCount`; §Fixture contract — `ses_epoch` pins, `u_bad_i_subfloor`, `allEpochSeconds`, `expectedRescaled`; §Patterns — guard-clause scope; §Error handling — the band row and the sub-floor row; §Open questions — OQ-2 recorded as answered; class diagram) | Sprint-5 start gate for `docs/product/stories/US-25-agent-tool-epoch-seconds.md`: the owner's 2026-12-29 US-24/AC-7 host pass found that BOTH live deployments store fractional epoch **seconds**, the shape the row above refused by design, so every row was skipped and the diagnostic run failed closed. Owner chose magnitude-based unit detection with a rescale signal of its own; the threshold constant, counter name and suffix ordering were delegated to this update and are fixed in `docs/design/US-24-agent-tool-instant-import.md` §Decisions D-1…D-4. **These US-25 sections are approved by the owner 2026-12-29**; the paired spec is `docs/specs/us-25-agent-tool-epoch-seconds.md` |
| US-26 update 2026-12-29 (§Domain concepts — derived source id row; §Row mapping — `id` row; §Risks — coarse-derived-id row; §Fixture contract — `ses_dup` row; §Error handling — two-rows-same-session row; §Test strategy — unit row and stdout row (fourth suffix)) | Sprint-6 start gate for `docs/product/stories/US-26-agent-tool-event-grain.md`: the owner's 2026-12-28 record (reproduced in `docs/product/sprints/sprint-6.md`) showed 29/31 source rows collapsing to 9/13 `(session, model)` pairs — this design's derived-id basis names only session and model, and the step-4 merge discarded all but the last row of each pair, so 20/18 rows' tokens were never yielded. The owner chose the finer-grain route (widen the basis, fold on collision); the basis shape, fold rules and the `foldedRowCount`/`rows_folded=` reporting are normative in `docs/design/US-26-agent-tool-event-grain.md` (decisions D-G1…D-G5). **These US-26 sections are approved by the owner 2026-12-29**; the paired spec is `docs/specs/us-26-agent-tool-event-grain.md` |
