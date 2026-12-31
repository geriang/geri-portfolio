# Design: US-18 — Chat-tool adapter (per-message rows, JSON usage column with provider key variants)

Status: draft

## Story and traceability

- Story: `docs/product/stories/US-18-chat-tool-adapter.md` (Status: approved), sprint-7, Type: backend, UX needed: no, Design needed: yes.
- **Component: "Tool adapters"** — the row of the architecture Components table (`docs/architecture/architecture.md`: "Tool adapters | Owner's machine, backend package | Read one tool's local logs or database; emit normalised usage events; drop any prompt or response text before returning"). The table carries no `CMP-<n>` IDs, so the row is cited by name (US-17 OQ / US-24 / US-26 precedent). No new component, no new inter-component dependency, no new data store, no deployment change — and, decisively for the story's stop rule, **no `usage_event` schema change**: the third tool is expressed entirely through existing columns, so ADR-3 is untouched and the stop rule never fires (see §Data model).
- FR: FR-4 (prompts measure), FR-12 (each usage unit recorded with date/tokens/model/task), FR-14 ("Uncategorised" fallback), FR-15 (multi-tool combine), FR-17 (no double counting).
- BR: BR-1 (no prompt/response content — the adapter never selects a content column and every message names table/column/value-type only), BR-3 (only the owner's configured Chat-tool database is read), BR-4 (one fixed time zone — every row's `day_local` comes from its own `created_at`, nothing aggregates across an `Asia/Singapore` boundary except through the pinned fold rules below).
- NFR: NFR-5 (privacy — marker bait rides content columns, model-reference aliases and usage-JSON string values), NFR-7 (idempotency — re-run/overlap/growing-row pins), NFR-10 (two new modules at ≥ 80 % lines; the merged suite passes unchanged), NFR-11 (`Asia/Singapore` midnight correctness, ±1 s pins), NFR-12 (atomic run via the merged Unit of Work). NFR-3 (≤ 1-minute daily run) and NFR-14 (bounded temp disk) are measured by the AC-9 Manual pass on the owner's host — the container cannot see host resources.
- ADR: ADR-3 (accepted — adapter interface behind the registry, derived source ids with the documented merge/fold limit, `UNIQUE (tool, source_id)` upsert idempotency, one-line numeric summary + exit code); ADR-6 (accepted — copy-before-read of the live WAL database, `-wal` carried with the copy); ADR-4 (accepted — classifier context, unchanged: the adapter supplies no task value and the fallback is the classifier's own).
- Design-guidance dependency: `docs/design/US-26-agent-tool-event-grain.md` (approved) — settled route **(b) D-G1**: finer-grained events on a widened derived-id basis with fold-summing and the natural-id bypass. This design states in §Derived id how the Chat-tool's **per-message** table maps onto that settled basis and where the natural-id bypass applies. US-26 is not a code dependency (different table); the reuse here is of its pure, exported machinery (`deriveGrainSegment`, `foldMapped`) and its rules.
- Findings input: `docs/product/findings/us-1-tool-log-inspection.md` §3.2 (tracked conclusions: named volume, WAL database, per-message timestamps and model references, token counts inside a JSON usage column with provider-dependent key sets, **no tool-recorded task metadata**). Per the story's Notes, this design **pins the physical names and the full JSON key-name inventories from the git-ignored local findings file** (US-1 §3.2 full inventory, key-names-only extraction of 2026-11-27) — key and column NAMES only; no value from live data is copied into any tracked file.
- Owner decisions this design takes (per the story's Design needed): **D-T1** the JSON-usage key-variant chains; **D-P1** the prompt-count rule; **D-I1** the derived-id basis for per-message rows under US-26's settled route; **D-S1** the token-missing/skip signal set; **D-U3** the whole-column fail-closed rule for the usage column.

## Analysis

Based on: `agent/us-18-design-docs` at `60af87e` (branched from current `origin/main`; `git log --oneline HEAD..origin/main` empty before branching — the US-17/US-26 Analysis precedent).

### Domain concepts and responsibilities (US-18 additions)

| Concept | Responsibility | Owner module (new) |
|---|---|---|
| Chat-tool source column contract | The fixed, fixture-pinned description of the Chat-tool's **per-message** table: the physical name and column roles the adapter resolves (`id`, `chat_id`, `role`, `model_id`, `usage`, `created_at`) plus the candidate chains; fail closed (naming table/role/value-type only) when a required role cannot be resolved. No session/metadata table exists or is read; the message table is the single event source. | `backend/src/import/adapters/chatToolAdapter.ts` |
| Usage-column JSON contract | The usage column is read **as its stored value and parsed in-process**; the key-name allow-list (both provider key-set variants, §Token chains) is the only thing the parser reads; every other key — combined totals, approximations, detail objects — is ignored, never summed. Unparseable values are a per-row skip with a numeric signal; a wholly unusable column fails the run closed (D-U3). | `backend/src/import/adapters/chatToolMap.ts` |
| `ChatToolAdapter` | The third real `ToolAdapter`: copy the configured source with its `-wal` (ADR-6), open **only the copy** read-only, resolve the schema, stream rows (`ORDER BY rowid ASC`), hand each to the mapping module, close and clean up in `finally`. Holds the numeric-only signals. | `backend/src/import/adapters/chatToolAdapter.ts` |
| Row mapping (pure) | One message row → one `MappedRow` (or a skip): instant (merged epoch contract), model (US-23 normalisation + brace guard), tokens from the JSON usage chains, prompt count from the role rule (D-P1), derived id (D-I1). No `fs`, no SQLite. | `backend/src/import/adapters/chatToolMap.ts` |
| Prompt-count role rule | The Chat-tool records no count column and no baseline of its own; the rule **mirrors the opencode baseline of US-1 findings §5 — prompts are user-role messages** — reusing the merged `resolvePromptCount` pattern shape `{ promptCount, defaulted }` including its default-with-signal fallback for unusable role values (D-P1). | `chatToolMap.ts` |
| Derived id for message rows | Natural-id bypass (`id` column); else `derived:` + sha256 over `tool|chatId|resolvedModel` plus fixed-order `r=` (normalized role) and `i=` (resolved instant) segments, unusable values omitted (imported, never skipped) — and a residual collision is **folded, not merged away** (D-I1, US-26 route (b) applied to this table). | `chatToolMap.ts` |

Reused as-is (imported, not redefined, not weakened — and the merged modules are **not edited**): `ToolAdapter` + registry, `RawUsageRecord`/`UsageEvent`, `toUsageEvent` (computes `day_local` via `config.timezone`; the classifier's `UNCATEGORISED` fallback is the only task source for this tool — the adapter never sets `record.taskType`), `copySourceDatabase` (copies `-wal`, never `-shm`), `normaliseModel`/`MODEL_FALLBACK` (US-23), `runImport`'s window/UoW/`sanitizeRunError`/`markAbandonedRuns`/exit codes, and from `agentToolMap.ts` the exported shared machinery: `toInstantParts`/`InstantParts` (the US-24/25 epoch contract — INTEGER **and** REAL epoch-seconds values are exactly the live shape here), `readNonNegativeInt`, `deriveGrainSegment` (trim + case-fold canonicalization), `foldMapped` (the US-26 token-preserving fold; since US-27 it sums `prompt_count` too), `MappedRow`; and `isSafeIdentifier` from `agentToolAdapter.ts`.

**The table grain is genuinely different from the Agent-tool's, and that changes two rule applications (not the rules themselves):**

- The Agent-tool usage table holds **aggregate** rows that grow between runs (that is why US-26's basis excludes tokens, counters and instants and why same-basis rows fold). The Chat-tool's message rows are **immutable birth records** (US-1 §3.2: per-message timestamps; the tool appends messages). For such a table the row's own resolved `created_at` is *not* a volatile column — it never changes between re-reads of the same row — so it belongs in the derived basis (this is exactly opencode's shape: its `deriveSourceId` includes `time_created`, `opencodeAdapter.ts:180-195`). The genuinely volatile columns of this table — `updated_at` and the `usage` JSON itself (an assistant row's usage is filled when the generation completes) — stay **out** of the basis, so a still-growing message row keeps its id and updates in place (FR-17/NFR-7; AC-5's growing-row pin).
- Dropping the instant from the basis (the Agent-tool answer) would fold a whole chat's messages for one model into a single event on the later row's day — AC-1's "every in-window message row yields an event" and its straddling pair on two different `day_local`s would fail by construction, exactly the reasoning that killed route (a) in US-26 §"Why finer-grained events". Excluding it from the basis is therefore the Chat-tool's correct application of US-26's stability rule, and the fold-sum remains the safety net for the same-second residual.

### The five settled decisions (the story's Design needed + sprint-7 precondition)

**D-T1 — JSON-usage key-variant chains.** The usage column is a SQLite column declared JSON; the adapter selects it (as a data column, never `SELECT *`) and parses it in-process. Physical key names are pinned from the git-ignored full inventory (key-names-only extraction, US-1 §2 provenance rule):

| Side | Ordered candidate chain (first present, usable key wins) | Origin (key-variant family) |
|---|---|---|
| **Input** | `prompt_tokens` → `input_tokens` → `prompt_eval_count` → `prompt_token` | OpenAI-style first, Ollama-style (`prompt_eval_count`) as the second recorded variant; the bare and plural-recorded names cover the mixed shapes |
| **Output** | `completion_tokens` → `output_tokens` → `eval_count` → `response_tokens` → `response_token` | same two families |
| **Input breakdown** (summed **only** when the input chain yields nothing: input = hit + miss; **never** added to a chain value) | `prompt_cache_hit_tokens` + `prompt_cache_miss_tokens` | OpenAI-style cache breakdown, recorded in the inventory |
| **Ignored keys** (recorded in the inventory; read by no line of code, summed into nothing) | `total_tokens` (combined total — combined figures are never decomposable into the two stored sides), `approximate_total`, `prompt_tokens_details` and `completion_tokens_details` (detail objects, scalar children — the parser never descends into them) | provider-dependent extras |

Usable chain value: an integer `number` ≥ 0 (what `JSON.parse` can produce for a count), via the merged `readNonNegativeInt` discipline. A candidate present with a NULL value is skipped over (the chain continues); a candidate present with a **non-integer / negative / string / boolean / object** value is drift → `ChatToolMapError` naming table, column `usage`, the key name and the value TYPE only → the run fails loudly (a malformed value never reaches the prompt-only default — the merged rule). Absence of BOTH sides' keys (NULL column, `{}`, or an object with none of the chain keys) is NOT drift: it is the story's tolerated token-missing case (AC-2, D-S1). The recorded `prompt_token`/`response_token(s)` spellings are taken literally from the inventory rows (its "…/s" notation records the singular and plural variants); this reading is recorded under Open questions as the one inventory ambiguity.

**D-P1 — prompt-count rule (the story's "mirrors the opencode baseline").** US-1 findings §5 records the opencode baseline: *prompt count = user messages* (`session_message` type user/assistant; `opencodeAdapter.mapRow` stores `promptCount: isAssistant ? 0 : 1`). The Chat-tool has no recorded baseline of its own (backlog doc-review R2), so the design pins its rule from the git-ignored inventory's `chat_message.role` column, mirroring the opencode baseline, in the merged `resolvePromptCount` pattern shape:

```
resolvePromptCount(row, rowLabel) → { promptCount: number, defaulted: boolean }
  role is a usable string (trim + ASCII-lowercase):
      'user'      → { promptCount: 1, defaulted: false }   // the prompt-bearing role (FR-4 measure)
      any other usable role ('assistant', 'system', 'tool', …) → { promptCount: 0, defaulted: false }
  role unusable (NULL, non-string, blank after trim) — or the role column absent from the table:
      → { promptCount: 1, defaulted: true }                // the merged default-with-signal fallback
                                                            // (adapter promptCountDefaultCount += 1)
```

The fallback value **1** is the merged pattern's own default (`agentToolMap.resolvePromptCount`: no count column / NULL value → 1 + signal, "at least one request happened") — chosen over 0 because a yielded row whose role cannot be read is an anomaly that should inflate a measure visibly (with its number on the line) rather than silently under-count FR-4's prompts. AC-4's independent per-day count is therefore *user-role rows + yielded role-unusable rows* (0 of the latter in the canonical build's window except the named `msg_defrole` pin). `metadata` is the fixed empty object: the tool records no classifier inputs (§3.2 3b), so `toUsageEvent`'s `classify({}, config)` returns `UNCATEGORISED` for every row — the adapter **supplies no task value and hardcodes nothing** (AC-3). The folder/tag fields (`chat.folder_id`, `folder.name`, `tag.name`, `chatidtag.tag_name` — owner-applied, §3.2 3c) are **not read**: no such name appears in any candidate chain, and the spec pins a unit test that scans the adapter's candidate tables for `folder`/`tag`/`meta` names.

**D-I1 — derived-id basis for per-message rows under US-26's settled route.** Route (b)'s mechanism maps onto this table as follows (the analysis above is the justification):

- **Natural-id bypass:** `sourceId = nonEmpty(row.id) ?? deriveSourceId(...)` — the `chat_message.id` TEXT column is the real id when present and usable; the derived path only serves id-less rows (the probe's AC-9 "distinct … shapes" tells the owner how common that is live).
- **Widened basis, fixed order** (same hash shape as merged: `derived:` + first 32 hex of sha256):
  `parts = ['chat-tool', chatId, resolvedModel]` then `r=` + `deriveGrainSegment(role)` when the role is usable (omitted — never skipped — when unusable, D-G3's fate rule), then `i=` + the resolved whole-millisecond ISO instant from `created_at`. The `r=`/`i=` labels keep a role value and an instant that look alike apart, and an unusable role hashes the narrower `chat-tool|chatId|model|i=…` string exactly, so a role-column drift behaves like US-26's omitted segment.
- **Stability rule, applied per tool:** the basis excludes the columns that change between reads of the *same row* — the `usage` JSON values (an in-flight assistant row gains its token keys when generation finishes) and `updated_at`. It includes the birth instant because for an appended message row `created_at` never changes — opencode's merged derived id includes `time_created` for the same reason. The residual granularity loss (two genuinely distinct same chat/role/model messages within one millisecond-resolution instant) is exactly US-26's fold case: tokens **and** prompt counts sum, the later instant wins, drift booleans OR — no row's tokens lost, `foldedRowCount` tallied (the existing ` rows_folded=` suffix reports it).
- **`UNIQUE (tool, source_id)`** stays sufficient (no schema delta); post-run `COUNT(*) = COUNT(DISTINCT tool || source_id)` is pinned (AC-5).

**D-S1 — the token-missing / skip signal set (numeric, values-free, NFR-5).** New on the Chat-tool adapter, reset at the top of every `readEvents` call:

| Counter | Basis (deliberately pinned) | Fate it reports |
|---|---|---|
| `tokenMissingCount` | **source rows yielded** (pre-fold — it describes rows, like `unresolvedInstantCount`) whose usage side keys were absent or an object with no usable chain key on **either** side | still yields a prompt-only event with `0/0` tokens (AC-2's "never a silent skip"); CLI suffix ` tokens_missing=<n>` |
| `usageSkippedCount` | **in-window rows skipped** whose usage value was present (non-NULL) but unusable (not a plain JSON object — bad text, BLOB, JSON scalar/array) | row skipped, run continues; each skip's value **TYPE** enters the fail-closed census set; CLI suffix ` usage_skipped=<n>` |

Reused with their merged meanings and merged CLI suffixes: `modelFallbackCount` (`model_fallbacks=`), `unresolvedInstantCount` (`instants_unresolved=`), `instantTruncationCount` (`instants_truncated=`), `instantRescaleCount` (`instants_rescaled=`), `foldedRowCount` (`rows_folded=`). Tests-only (not on the line, as merged): `skippedRowCount` (in-window rows without a usable model reference), `promptCountDefaultCount` (D-P1 fallback rows). The two new suffixes are **success-only, printed only when > 0, appended LAST after `rows_folded=`** (the US-24 D-4 byte-identity rule: every pre-existing prefix of the line stays byte-identical; opencode and agent-tool adapters carry neither counter), summed by `runImport` through the same duck-typed pattern as the five existing ones (`ImportRunSummary.tokensMissing?`, `ImportRunSummary.usageSkipped?`). No signal ever carries a value, path, or the marker text (NFR-5).

**D-U3 — the whole-column fail-closed rule for the usage column.** The merged rule reads: *one bad row is drift (skip with signal); a column no row can use is a broken contract, and stays loud — 0 written, run `failed`, exit non-zero, error naming table, column and value TYPES only* (US-24's instant rule). Applied to `usage`:

> The run fails closed when the SELECT returned at least one row **and every row's usage value was present-but-unusable** — i.e. `rowsRead > 0 && rowsUsagePresent === rowsRead && rowsUsageUsable === 0`, where *present* = non-NULL and *usable* = parses to a plain (non-array) JSON object.

Census is over **all rows the SELECT reads** (pre-window), so the rule fires at every window width, like US-24's. Two deliberate asymmetries from the instant rule, both traceable to the story promise:

- **NULL/absent is a legitimate shape, never corruption evidence.** AC-2's first half promises missing token counts are tolerated ("never a silent skip"), and user-role rows legitimately carry no usage JSON; a column that is entirely NULL is the *absence* of data, not a broken contract — its honest report is a successful run whose ` tokens_missing=<n>` equals the yielded-row count, cross-checked live by AC-9's usage-`typeof()` census (the US-17 precedent: an entirely missing count column defaults with a signal, it never fails the run). A column mixing NULL and garbage continues (the NULL rows are usable-shape rows that yield).
- The fail-closed message names the table, the column `usage`, the counts and the value-TYPE set (e.g. `string(len …), blob`) — never any value (NFR-5), because it is stored in `import_run.error`.

### Token chains vs. the merged agent-tool token rule

The Agent-tool's `cached_input_tokens`/`reasoning_input_tokens` breakdown rule ("subsets, never additive; summed only when the total column is absent") is the direct precedent for D-T1's cache-hit/miss row: the two cache keys are summed into `input_tokens` **only** when the input chain found nothing, and are ignored (type-checked, then dropped) when a chain key won. `total_tokens` is the *combined* total the inventory records — a figure that belongs to neither stored side, so it is never selected into any sum; `approximate_total` and the two `*_tokens_details` objects are equally unread. The parser is a fixed key allow-list, not a `%token%` pattern scan (the US-17 Patterns rejection: an unreviewable dynamic match could pull a text value out of the JSON).

### Impact analysis (files and modules affected)

| File | Change |
|---|---|
| `backend/src/import/adapters/chatToolMap.ts` | **new** — pure mapping module (no `fs`, no SQLite): `CHAT_TOOL`, `ChatToolMapError`, `ChatRow`, `UsageStatus`/`classifyUsage`/`parseUsageObject`, `resolveUsageTokens`, `resolvePromptCount`, `resolveModel`, `deriveSourceId(chatId, model, extra)`, `mapRow`, local `describeValue`/`describeRow` mirrors |
| `backend/src/import/adapters/chatToolAdapter.ts` | **new** — source access: `ChatToolAdapterError`, options, table/column candidate chains, `resolveSourceSchema`, `buildSourceQuery` (never `SELECT *`), the read loop with the two whole-column fail-closed rules, the eight counters |
| `backend/src/import/cli.ts` | edit (additive only) — one `ADAPTER_FACTORIES` entry `'chat-tool'`; `summaryLine` appends ` tokens_missing=<n>` then ` usage_skipped=<n>` last, success-only, only when > 0. Flag parsing, exit codes, every pre-existing suffix unchanged |
| `backend/src/import/runImport.ts` | edit (additive only) — `ImportRunSummary.tokensMissing?` and `.usageSkipped?` with two more duck-typed sums on the success path; window/UoW/upsert/run-row logic untouched |
| `backend/src/import/index.ts` | edit (additive) — barrel exports for the two new modules (US-3/US-17 precedent) |
| `backend/jest.config.js` | edit (non-code) — two `coverageThreshold` entries for the new modules (NFR-10) |
| `backend/tests/fixtures/chatToolDb.ts` | **new** — generated Chat-tool fixture builder (all inventory columns, WAL + `-wal` sidecar, marker bait, canonical named rows, variants) |
| `backend/tests/chatToolMap.test.ts` | **new** — pure unit tests (chains, breakdown sum, ignored keys, prompt-count rule, derived id, usage classification) |
| `backend/tests/chatToolAdapter.test.ts` | **new** — schema resolution, copy/open review, counters, both fail-closed rules, fold |
| `backend/tests/chatToolImport.test.ts` | **new** — `runImport`/CLI integration: sums, straddle, idempotency, marker byte scan, three-tool coexistence via the `GET /activity` handler |

**Untouched:** `agentToolMap.ts`, `agentToolAdapter.ts`, `opencodeAdapter.ts` (used as-is — the new adapter *imports* exported helpers, it edits nothing; the merged agent-tool/opencode suites are regression gates), `types.ts`, `normalize.ts`, `adapter.ts`, `classifier.ts`, `dayLocal.ts`, `taskRules.ts`, `modelNormalise.ts`, `activityDb.ts` (the schema — including `UNIQUE (tool, source_id)` — is exactly what this design keeps sufficient), `sourceCopy.ts`, `backend/config/task-rules.json`, `deploy/` (US-13 already mounts the Chat-tool's named volume read-only at the importer with its env-var wiring, and `deploy/run-import.sh` is US-14's; see OQ-5), `tests/cli.test.ts` and every other merged test file, dependencies/lockfile, `docs/requirements/`, `docs/architecture/`, `docs/product/`, `docs/ux/`.

### Coupling and cohesion notes

- **Dependency direction is one-way:** `chatToolMap → agentToolMap` (instant contract, `readNonNegativeInt`, `deriveGrainSegment`, `foldMapped`, `MappedRow`) and `chatToolAdapter → agentToolAdapter` (`isSafeIdentifier`). The agent-tool modules are not edited and never import the chat modules; the merged suites stay the standing gate on the shared code. The alternative — copying the epoch-band parser into the new module — was rejected: two sites for the US-24/25 magnitude contract is how band drift forks. A shared `import/` module refactor is a later owner call (OQ-4).
- The pure/fetch boundary is preserved exactly as US-17 drew it: `chatToolMap` imports neither `fs` nor `better-sqlite3`; the adapter keeps only *when* (census, window, fold trigger, tallies); `runImport` still knows no tool names — the two new counters ride the same duck-typed sums.
- One decision site per rule: chains live only in `chatToolMap`'s frozen key arrays; candidate chains and required roles only in `chatToolAdapter`'s tables; the derived basis only in `chatToolMap.deriveSourceId`; the fixture builder imports `deriveSourceId`/`resolvePromptCount`/`toInstantParts` rather than re-deriving, so builder facts and adapter ids cannot drift apart (the US-26 discipline).
- `ChatToolAdapter` takes no `rulesConfig` option: it produces no metadata and no task preset, so it has no reason to touch task-rules; `toUsageEvent` classifies `{}` with the **importer's own** config (the single gate ADR-4 keeps).

### Risks

| Risk | Mitigation |
|---|---|
| The live usage column carries a key-set outside the two recorded variants (backlog Risk row) | AC-2's skip-with-signal keeps single rows from failing the run; D-U3's whole-column rule keeps wholesale drift loud; AC-9's probe (usage `typeof()` census + both key-variant counts) is the tripwire, and candidate-chain extension is a design-side follow-up (US-25/US-27 precedent) |
| Live user-role rows carry no `model_id` → skipped by the no-model rule, silently losing the prompts measure | AC-9's probe counts **prompt-bearing rows from the source** and reconciles against the imported per-day `SUM(prompt_count)` — a mismatch is the familiar probe-catches-it-before-import bug slice (backlog Risk row), not a silent gap; recorded in OQ-1 |
| Live assistant rows gain `usage` after first import (streaming) | Basis excludes usage values (D-I1) → same id, in-place update; AC-5's growing-row test pins it (fixture `msg_grow`) |
| Same-instant genuinely distinct messages fold into one event (granularity loss) | Tokens and prompts are preserved by `foldMapped` (exact-once holds unconditionally); ` rows_folded=` makes the loss visible; AC-1's per-day sums stay equal; a live occurrence is reconciliation data, not lost data (US-26 OQ-3 analogue) |
| A wrong `--db` path (another tool's database) is imported | Required-role schema resolution fails closed before any row is read (the message-table candidates + required `chat_id`/`model_id`/`usage`/`created_at`) → `failed` run, 0 rows, exit non-zero (the point-at-another-tool negative test) |
| Usage-JSON values smuggle text into an error line (string values, marker bait) | Every message path goes through `describeValue` (TYPE + string length only) or a key/column name; the brace guard forces `MODEL_FALLBACK` for brace-bearing model aliases; AC-6's byte scan over db + sidecars + stdout/stderr + `import_run.error` is the gate |
| WAL falsification: a `-wal`-less copy misses recent rows (ADR-6's named risk; the AC-9-vs-probe guard mirrors US-25 catching the instant-shape gap) | `copySourceDatabase` carries `-wal` (merged); the fixture is physically WAL with a live `-wal` sidecar at import time; AC-9 reconciles imported per-day totals against the probe's row-level sums before anything is recorded |
| Derived-id drift twin (a rewritten `created_at` between runs leaves a stale row) | Unreachable at observed scale for an appended message table; if it occurs it is the ADR-3-family accepted trade-off and reconciliation is AC-9's (US-26 OQ-2 analogue) — removal policy is ADR-3/architect territory, not this story's |
| Suite churn beyond AC-8's confinement | Only additive lines touch `cli.ts`/`runImport.ts`/`index.ts`/`jest.config.js`; every merged suite passes with zero edits (diff-review task gates it) |

## Use case

```mermaid
flowchart LR
    owner([Site owner])
    agentNode([Hermes agent])
    dev([Adapter developer])
    subgraph System["US-18 Chat-tool import (backend)"]
        uc1(["UC-1 Import Chat-tool messages (FR-12, FR-15)"])
        uc2(["UC-2 Re-run or overlap without change (FR-17)"])
        uc3(["UC-3 Tolerate missing tokens, refuse a broken column (FR-12)"])
        uc4(["UC-4 Count prompts from user-role rows (FR-4)"])
        uc5(["UC-5 Refuse an unconfigured source (BR-3)"])
        uc6(["UC-6 Reconcile the live volume on the host (AC-9, Manual)"])
    end
    owner --- uc1
    owner --- uc4
    owner --- uc6
    agentNode --- uc1
    agentNode --- uc2
    dev --- uc3
    dev --- uc5
```

| UC | Actor | Goal | Preconditions | Main flow | Alternative flows | Postconditions | ACs |
|---|---|---|---|---|---|---|---|
| UC-1 | Owner / Hermes agent | Chat-tool activity in `activity.db` beside the two merged tools | a copyable Chat-tool database (in tests: the generated WAL fixture); `ACTIVITY_DB_PATH` set | `npm run import:usage -- --tool chat-tool --db <fixture>` → copy (+`-wal`) → resolve schema → read rows (rowid ASC) → resolve instant → window → map row (model, usage chains, role rule, derived id) → fold or insert per id → one upsert transaction → `import_run(success)` → one stdout line | a row's usage is `{}`/NULL → prompt-only event + ` tokens_missing=`; malformed usage → row skipped + ` usage_skipped=` | per-day `GROUP BY day_local` `SUM(input_tokens)`/`SUM(output_tokens)` equal the row-level sums over every in-window yielding row; OpenAI- and Ollama-style named rows individually correct | AC-1, AC-2, AC-6 |
| UC-2 | Hermes agent | Re-running or overlapping runs change nothing | a completed UC-1 run | re-run the same command, or an overlapping window | a message row's `usage` filled between reads → same derived id (basis excludes usage values), in-place update to the grown figures | `COUNT(*)` and every per-day `SUM` (input, output, prompts) change by 0 | AC-5 |
| UC-3 | Adapter developer | Missing tokens tolerated, wholesale corruption loud | fixture variants (token-less rows; `allUsageUnusable` schema variant) | per-row: tolerate + tally; whole column present-but-unusable → run `failed`, 0 written, exit non-zero, error names table/column/TYPEs | mixed NULL/garbage column → run continues (NULL rows are usable-shape rows) | never a silent skip of a missing-token row; never a committed partial run | AC-2, NFR-12 |
| UC-4 | Owner | Honest prompts measure for the third tool | the fixture | each yielded event's `prompt_count` = 1 exactly for `role = 'user'` (trim + case-fold), 0 for other usable roles, 1-with-signal for unusable roles | role column unusable on a yielded row → default 1 + `promptCountDefaultCount` | per-day `SUM(prompt_count)` equals the test's independent count of prompt-bearing rows | AC-4 |
| UC-5 | Adapter developer | An unconfigured database refused | any other SQLite file (the Agent-tool's or opencode's database) | `--db` → required-role resolution throws before reading | — | run `failed`, exit non-zero, 0 rows, nothing outside the configured file touched | AC-2 (shape), BR-3, ADR-3 |
| UC-6 | Site owner | The third tool honest on live data | merged; readable copy of the live Chat-tool database from its named volume | probe snapshot FIRST (row count, usage `typeof()` census, both key-variant counts, distinct model-reference shapes, row-level per-day token sums, prompt-bearing row count) → import into a fresh scratch `activity.db` → exit 0 with `events_written > 0` → reconcile imported per-day totals and prompt sums against the probe; read the tallies | mismatch → record counts and shapes only as the falsification record (the US-25/AC-9 pattern) | the third tool's figures stand or the gap is recorded with its explanation | AC-9 (Manual) |

## Design

### Components and responsibilities

Everything lives inside the "Tool adapters" component (the third adapter pair beside the merged two). `runImport`/`cli` ride their US-23/24/25/26 additive precedent (additive sums, additive suffixes); no new module anywhere else.

### Interfaces (TypeScript signatures)

```ts
// src/import/adapters/chatToolMap.ts                                 — new (pure: no fs, no SQLite)
export const CHAT_TOOL = 'chat-tool';                 // the --tool name (AC-1), aliased per backlog header

/** Thrown by the mapping module. Messages name table/column/key/value-TYPE only — never a value. */
export class ChatToolMapError extends Error { constructor(message: string) }

/** One row of the adapter's column-list SELECT, keyed by role (raw SQLite values). */
export interface ChatRow {
  id?: unknown;          // chat_message.id  — natural-id bypass when a usable string
  chatId?: unknown;      // chat_message.chat_id
  role?: unknown;        // chat_message.role
  modelId?: unknown;     // chat_message.model_id
  usage?: unknown;       // chat_message.usage — raw stored value, parsed in-process
  createdAt?: unknown;   // chat_message.created_at — the row's own instant (epoch contract)
}

/** The usage column's three fates (D-U3's vocabulary; the adapter drives census and skip from it). */
export type UsageFate = 'absent' | 'ok' | 'unusable';   // absent = NULL/undefined (tolerated);
                                                        // ok     = parses to a plain JSON object;
                                                        // unusable = present, not a plain JSON object
export function classifyUsage(value: unknown): UsageFate;
/** Throws ChatToolMapError naming no values when the value is not 'ok'; returns the object. */
export function parseUsageObject(value: unknown): Record<string, unknown>;

/**
 * Token figures from the D-T1 chains. Each side: first usable chain key wins
 * (integer >= 0 via the merged readNonNegativeInt discipline; a present-but-
 * malformed value THROWS — drift is loud, a malformed value never defaults).
 * The input side additionally falls back to prompt_cache_hit_tokens +
 * prompt_cache_miss_tokens SUMMED, but ONLY when its chain found nothing.
 * missing = neither side had any usable figure (and not even the cache pair) —
 * the caller yields the row 0/0 and tallies tokenMissingCount (AC-2).
 * Ignored keys (never read): total_tokens, approximate_total,
 * prompt_tokens_details, completion_tokens_details.
 */
export const INPUT_USAGE_KEYS: readonly string[];       // chain order pinned above (D-T1)
export const OUTPUT_USAGE_KEYS: readonly string[];      // chain order pinned above (D-T1)
export const INPUT_CACHE_KEYS: readonly string[];       // summed only when the chain is empty
export function resolveUsageTokens(usage: Record<string, unknown>, rowLabel: string):
  { input: number; output: number; missing: boolean };

/**
 * D-P1: prompt_count for a message row (the opencode user-message baseline,
 * merged resolvePromptCount pattern incl. the default-with-signal fallback).
 * 'user' (trim + ASCII-lowercase) -> { 1, false }; any other usable role -> { 0, false };
 * NULL / non-string / blank role  -> { 1, true }  (the merged default; signal).
 */
export function resolvePromptCount(row: ChatRow, rowLabel: string):
  { promptCount: number; defaulted: boolean };

/** Model reference -> stored name: normaliseModel (US-23) + brace guard -> MODEL_FALLBACK.
 *  null = absent/blank (the caller skips the row and tallies skippedRowCount). */
export function resolveModel(row: ChatRow): string | null;

/** The two extra basis values of D-I1, by role, raw SQLite values. */
export interface ChatGrainExtra { role?: unknown; instantIso?: string }

/**
 * D-I1: 'derived:' + first 32 hex of sha256 over the FIXED-ORDER basis
 *   ['chat-tool', chatId, resolvedModel] (+'r='+deriveGrainSegment(role)) (+'i='+instantIso)
 * Unusable role -> segment omitted (row still imported, D-G3's fate rule);
 * the instant segment is always present (a row without a resolvable instant
 * never reaches this call). Volatile columns (usage values, updated_at) are
 * excluded: a still-growing message row keeps its id and updates in place.
 */
export function deriveSourceId(chatId: string, model: string, extra: ChatGrainExtra): string;

/**
 * Map one message row to a MappedRow (shape reused from agentToolMap), or null
 * when the row carries no usable model reference (skip). metadata is always {}
 * (AC-3: no classifier input, no preset taskType — toUsageEvent's classify({})
 * yields the ADR-4 'Uncategorised' fallback). straddlesMidnight stays false:
 * a message row belongs to one instant by construction.
 * Throws ChatToolMapError (naming table/column/key/TYPE only) on: missing chatId,
 * a malformed usage chain value.
 */
export function mapRow(row: ChatRow): MappedRow | null;   // imports toInstantParts, readNonNegativeInt,
                                                          // deriveGrainSegment, MappedRow from agentToolMap
```

```ts
// src/import/adapters/chatToolAdapter.ts                              — new (source access)
export class ChatToolAdapterError extends Error {}      // names table/column/counts/value-TYPES only

export interface ChatToolAdapterOptions {
  sourceDbPath: string;         // the operator-supplied --db value; only ever fs-copied
  tempRootHint?: string;        // passed through to copySourceDatabase (test seam)
                                // NO rulesConfig: this adapter produces no metadata and no preset (AC-3)
}

export interface ChatResolvedSchema {
  messageTable: string;
  columns: Partial<Record<ChatField, string>>;          // role -> validated physical name
}
export type ChatField = 'id' | 'chatId' | 'role' | 'modelId' | 'usage' | 'timeCreated';

export const MESSAGE_TABLE_CANDIDATES: readonly string[];   // 'chat_message' (pinned from the
                                                            // git-ignored inventory) + plausible fallbacks
export const CHAT_COLUMN_CANDIDATES: Readonly<Record<ChatField, readonly string[]>>;
// id: ['id']  chatId: ['chat_id','chatId','conversation_id']  role: ['role','message_role']
// modelId: ['model_id','modelId','model']  usage: ['usage','token_usage','usage_json']
// timeCreated: ['created_at','time_created','created_time']
// Required roles (fail closed when unresolved): chatId, modelId, usage, timeCreated.
// NO candidate anywhere names a folder/tag/chat-metadata column (AC-3's review check is a test).

export function isSafeIdentifier(name: unknown): name is string;   // reused from agentToolAdapter (import)
/** sqlite_master + PRAGMA table_info on the COPY; fail closed naming every required role it could not resolve. */
export function resolveSourceSchema(db: Database.Database): ChatResolvedSchema;
/** The column-list SELECT — never `SELECT *`, no WHERE (no role filter: filtering rows by role in SQL
 *  could drop token-bearing rows on provider drift — the US-26 defect shape), no JOIN, ORDER BY rowid ASC. */
export function buildSourceQuery(schema: ChatResolvedSchema): string;

export class ChatToolAdapter implements ToolAdapter {
  readonly tool = CHAT_TOOL;
  // merged semantics, merged CLI suffixes:
  modelFallbackCount = 0;        // model_fallbacks=
  unresolvedInstantCount = 0;    // instants_unresolved=   (rows READ, pre-window — powers the instant fail-closed)
  instantTruncationCount = 0;    // instants_truncated=    (yielded rows, merge-aware OR from the fold map)
  instantRescaleCount = 0;       // instants_rescaled=     (yielded rows, merge-aware)
  foldedRowCount = 0;            // rows_folded=           (D-I1 residual collisions folded by foldMapped)
  // tests-only counters (merged practice): skippedRowCount (no usable model), promptCountDefaultCount (D-P1)
  // new signals (D-S1), reset per call, values-free:
  tokenMissingCount = 0;         // rows yielded (pre-fold) with no usable token key on either side -> tokens_missing=
  usageSkippedCount = 0;         // in-window rows skipped for a present-but-unusable usage value  -> usage_skipped=
  constructor(options: ChatToolAdapterOptions);
  /**
   * readEvents loop, per row (rowid ASC):
   *  1. toInstantParts(row.createdAt, 'created_at')      // epoch contract reused (US-24/25 bands)
   *     unresolvable -> unresolvedInstantCount += 1, census TYPE recorded, continue
   *  2. window check (inclusive since / exclusive until) -> continue when outside
   *  3. resolveModel null -> skippedRowCount += 1, continue
   *  4. classifyUsage: 'unusable' -> usageSkippedCount += 1, census TYPE recorded, continue;
   *     'absent' -> prompt-only row (0/0, tokenMissing counted per source row);
   *     'ok' -> parseUsageObject + resolveUsageTokens (throws on malformed chain values — run fails)
   *  5. mapRow -> MappedRow; sourceId = nonEmpty(id) ?? deriveSourceId(chatId, model, { role, instantIso })
   *  6. collision on sourceId -> foldMapped (reused: tokens + prompts summed, later instant,
   *     OR-ed flags), foldedRowCount += 1
   *  post-loop: whole-column fail-closed checks —
   *     (a) instants (merged US-24 rule, untouched): rowsRead > 0 && resolvedRowsRead === 0
   *         && unresolvedInstantCount > 0 -> ChatToolAdapterError
   *     (b) usage (D-U3): rowsRead > 0 && usageCellsPresent === rowsRead && usageCellsUsable === 0
   *         -> ChatToolAdapterError naming table, column 'usage', counts and TYPE set
   *  then the merge-aware signal tally over the yielded map (instant flags once per event),
   *  close + cleanup in finally.
   */
  readEvents(sinceUtc: string, untilUtc: string): RawUsageRecord[];
}
```

```ts
// src/import/runImport.ts — additive only (US-3 file, US-23/24/25/26 duck-typing precedent)
export interface ImportRunSummary {
  /* existing fields */;
  /** US-18: summed adapter tokenMissingCount. Adapters without the counter contribute 0. */
  tokensMissing?: number;
  /** US-18: summed adapter usageSkippedCount. Success only, numbers only (NFR-5). */
  usageSkipped?: number;
}
// success path only, alongside the five existing sums.

// src/import/cli.ts — additive only
export const ADAPTER_FACTORIES: Record<string, AdapterFactory> = {
  [OPENCODE_TOOL]: (options) => new OpenCodeAdapter(options),
  [AGENT_TOOL]:    (options) => new AgentToolAdapter(options),
  [CHAT_TOOL]:     (options) => new ChatToolAdapter(options),   // one new line
};
// summaryLine: after ` rows_folded=<n>`, success-only and only when > 0, in this fixed order:
//   ` tokens_missing=<n>`      // D-S1
//   ` usage_skipped=<n>`       // appended LAST (every pre-existing prefix byte-identical;
//                              // opencode and agent-tool carry neither counter)
```

```js
// backend/jest.config.js — coverageThreshold extended (existing entries kept)
'./src/import/adapters/chatToolMap.ts':     { lines: 80 },
'./src/import/adapters/chatToolAdapter.ts': { lines: 80 },
```

### The Chat-tool source column contract (fixed by this design; the fixture pins it)

Physical names pinned from the git-ignored full inventory (US-1 §3.2; structure only — key names were confirmed by the owner-approved key-names-only extraction, §2 provenance; **no value was or is copied**):

```sql
-- "chat_message" table (event grain): one immutable row per message
<chatMessageTable>( id            TEXT NULL,     -- optional natural row id (the D-I1 bypass)
                    chat_id       TEXT NOT NULL, -- required role: groups a conversation
                    user_id       TEXT,          -- NEVER selected (identity data, no role)
                    role          TEXT,          -- 'user' | 'assistant' | … (D-P1 prompt rule; not a SQL filter)
                    parent_id     TEXT,          -- never selected
                    content       JSON,          -- content: NEVER selected (BR-1)
                    output        JSON,          -- content: NEVER selected
                    model_id      TEXT,          -- required role: the per-message model reference
                    files|sources|embeds JSON,   -- never selected
                    done          BOOLEAN,       -- never selected
                    status_history JSON, error JSON,   -- never selected
                    usage         JSON,          -- required role: the token JSON (parsed in-process, D-T1)
                    created_at    BIGINT,        -- required role: the row's own instant (epoch contract)
                    updated_at    BIGINT,        -- volatile: never selected, never in the basis
                    context_summary TEXT, meta JSON )  -- never selected
```

No join table exists: unlike the Agent-tool, this table carries everything an event needs, so there is no session/metadata LEFT JOIN at all. The folder/tag structures the inventory records (`chat.folder_id`, `folder.name`, `tag.name`, `chatidtag.tag_name`) are owner-applied, name **no** candidate anywhere (AC-3's review check becomes an assertion that no candidate string contains `folder`, `tag` or `meta`), and no query touches their tables. The vector-store directory beside the database (US-1 §3.2 3a) is not opened.

**Never selected:** no `SELECT *` exists in this adapter; the query lists only the five/six resolved role columns. AC-6's diff check is against this list.

### The canonical fixture contract (`backend/tests/fixtures/chatToolDb.ts`, generated data only)

`writeChatToolFixture(options: { dir, fileName?, marker?, usageCount?, allUsageUnusable? }) : ChatFixtureInfo`. The builder creates the table with **all** inventory columns (so "not selected" is a real property, not an absence), sets `PRAGMA journal_mode = WAL` and keeps a connection open until `info.close()` so the `-wal` sidecar physically exists beside the file at import time (AC-1's WAL-with-sidecar precondition). `CHAT_FIXTURE_MARKER = 'MK-chat-content-<8 generated hex>'` goes into every content-bearing column (`content`, `output`, `status_history`, `error`, `context_summary`, `meta`) **plus** the named cases below; role values, chat ids and model references are generated non-marker constants except the named bait rows. `CANONICAL_CHAT_WINDOW = { sinceUtc: '2026-11-24T00:00:00Z', untilUtc: '2026-11-28T00:00:00Z' }`. Instants are epoch **seconds** (the live BIGINT shape) on the numeric rows — every yielded numeric row therefore takes the US-25 rescale path (the census-visible `instants_rescaled=` tally proves the band rule covers this tool) — plus two TEXT-with-designator rows (the straddle pair) and one REAL fractional row (the truncation pin). Named rows (facts asserted individually):

| Row (id column / session chat) | role | model_id | usage (JSON text) | created_at (UTC) | Expected stored shape |
|---|---|---|---|---|---|
| `msg_oa_assist` (id set, `cht_alpha`) | `assistant` | `acme/llm-alpha` | **OpenAI-style variant**: `{"prompt_tokens":100,"completion_tokens":30,"total_tokens":130,"prompt_tokens_details":{"cached_tokens":10},"completion_tokens_details":{"reasoning_tokens":5}}` | INTEGER s, 2026-11-26T02:00:00Z | input 100 / output 30 (chain keys 1; `total_tokens` and detail objects ignored), prompt 0, day 2026-11-26, `Uncategorised` |
| `msg_oa_user` (id set) | `user` | `acme/llm-alpha` | NULL | INTEGER s, 2026-11-26T01:59:00Z | prompt-only: 0/0, prompt 1, `tokenMissingCount` +1 |
| `msg_ol_assist` (id set) | `assistant` | `acme/llm-gamma:latest` | **Ollama-style variant**: `{"prompt_eval_count":200,"eval_count":50,"total_tokens":250,"approximate_total":1}` | INTEGER s, 2026-11-26T03:00:00Z | input 200 / output 50 (eval keys; combined total + approximation flag ignored), prompt 0 |
| `msg_ol_user` (id set) | `user` | `acme/llm-gamma:latest` | NULL | INTEGER s, 2026-11-26T02:59:00Z | prompt-only: 0/0, prompt 1, tokenMissing +1 |
| `msg_cache_only` (id set) | `assistant` | `acme/llm-alpha` | `{"prompt_cache_hit_tokens":40,"prompt_cache_miss_tokens":60,"completion_tokens":25}` | INTEGER s, 2026-11-26T04:00:00Z | input 100 (hit+miss summed **only** because the input chain is empty), output 25, **not** token-missing |
| `msg_missing_note` (id set) | `user` | `acme/llm-alpha` | `{"note":"<marker> filler"}` — valid object, **no token keys**, marker in a usage string value | INTEGER s, 2026-11-26T04:30:00Z | prompt-only 0/0, prompt 1, tokenMissing +1; marker stays out of every artifact (AC-6) |
| `msg_bad_usage` (id set) | `assistant` | `acme/llm-alpha` | `not json: <marker>` (TEXT) | INTEGER s, 2026-11-26T05:00:00Z | **skipped**, `usageSkippedCount` +1, run continues (AC-2); TYPE enters the census set only |
| `msg_norole` (id set) | `assistant` | NULL | `{"prompt_tokens":1,"completion_tokens":1}` | INTEGER s, in-window | **skipped** (no usable model), `skippedRowCount` +1 |
| `msg_strad_eve` (id set, `cht_straddle`) | `assistant` | `llm-epsilon` | `{"prompt_tokens":7,"completion_tokens":14,"total_tokens":21}` | TEXT `2026-11-25T15:59:59Z` (23:59:59 SGT) | day_local `2026-11-25`: 7/14 |
| `msg_strad_morn` (id set) | `assistant` | `llm-epsilon` | `{"prompt_eval_count":8,"eval_count":16}` | TEXT `2026-11-25T16:00:00Z` (00:00:00 SGT) | day_local `2026-11-26`: 8/16 (±1 s of local midnight, the AC-1 pin) |
| `msg_dup_a` / `msg_dup_b` (**id NULL**, `cht_dup`) | `assistant` | `llm-omega` | `{"prompt_tokens":10,"completion_tokens":20,"total_tokens":30}` / `{"prompt_tokens":5,"completion_tokens":15,"total_tokens":20}` | both INTEGER s, same instant 2026-11-26T06:00:00Z | **one** `derived:` event (same basis `chat-tool|cht_dup|llm-omega|r=assistant|i=…`): tokens **folded** 15/35, prompt 0, `foldedRowCount` +1 |
| `msg_dup_c` (id NULL) | `assistant` | `llm-omega` | `{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}` | INTEGER s, 06:00:01Z (+1 s) | a **separate** event (`i=` segment differs) — the never-fold-distinct-events pin |
| `msg_grow` (id **NULL**, `cht_grow`) | `assistant` | `llm-kappa` | NULL on the canonical build (→ 0/0, tokenMissing +1); the AC-5 test `UPDATE`s it to `{"prompt_tokens":999,"completion_tokens":99}` between runs | INTEGER s, 2026-11-26T07:00:00Z | same `derived:` id across both runs (usage values excluded from the basis), in-place update to 999/99, `COUNT(*)` unchanged (AC-5) |
| `msg_defrole` (id NULL, `cht_edges`) | **NULL role** | `llm-mu` | `{"input_tokens":12,"output_tokens":3}` (bare chain members) | REAL epoch-seconds `1.79e9 + 0.4` shape | 12/3, prompt 1 **from the default** (`promptCountDefaultCount` +1), role segment omitted from the basis, rescaled + truncated flags |
| `msg_edge_in` / `msg_edge_out` (id set) | `assistant` | `llm-edge` | `{"prompt_tokens":3,"completion_tokens":4}` / `{"prompt_tokens":900,"completion_tokens":900}` | exactly `since` (in) / exactly `until` (out) | window edges per the merged contract |
| `msg_old` (id set) | `assistant` | `llm-old` | small OpenAI-style usage | far outside (2026-10-01) | excluded by every canonical run |
| `msg_brace` (id set, `cht_brace`) | `assistant` | `{"id":"<marker>` (unterminated, marker inside) | `{"prompt_tokens":5,"completion_tokens":5}` | INTEGER s, in-window | stored `MODEL_FALLBACK` (`unknown`), `modelFallbackCount` +1, marker never leaves the source (AC-6) |
| `msg_bad_inst` (id set) | `assistant` | `llm-zeta` | small usage | `1.5` (below the seconds band) | **skipped**, `unresolvedInstantCount` +1; the instant whole-column rule never trips |
| bulk (`usageCount`) | alternating | generated names | generated | stepping back 1 s each, own chats | the sanity check (20 000 rows import bounded) |
| `allUsageUnusable` (variant) | — | — | **every** row's usage rewritten to unusable TEXT (non-NULL) | — | run `failed`, 0 written, exit non-zero; the D-U3 error names table, column `usage`, counts and TYPE set only |

Canonical facts, **derived by the builder from the rows it physically wrote** (never hand-copied; the US-26 discipline — tests additionally recompute every AC-1/AC-4 sum in-test from the source rows): `messageRows` 21 (+bulk), `inWindowRows` 18 (excludes `msg_edge_out`, `msg_old`, `msg_bad_inst`), `expectedSkipped` 1, `expectedUsageSkipped` 1, `expectedFolded` 1, `expectedTokenMissing` 4 (`msg_oa_user`, `msg_ol_user`, `msg_missing_note`, `msg_grow` canonical), `expectedModelFallbacks` 1, `expectedPromptCountDefaults` 1, `expectedUnresolved` 1, `expectedTruncated` 1, `expectedRescaled` = yielded rows through the band (derived), `expectedEvents` 15, `days` `2026-11-24,2026-11-25,2026-11-26`. Canonical success-line tail: `… model_fallbacks=1 instants_unresolved=1 instants_truncated=1 instants_rescaled=<n> rows_folded=1 tokens_missing=4 usage_skipped=1`. AC-4's canonical per-day prompt sums (in-test independent counts): `2026-11-26 → 4` (three `user` rows + `msg_defrole`'s default), every other day `0` prompts. Variant interactions: `allUsageUnusable` yields nothing (run fails, the two fail-closed counters untouched); `usageCount` bulk rows carry their own chats so they never fold with the canonical rows.

### Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Strategy + Registry (continued US-2/3/17) | a third tool without the importer learning tool specifics; "one new adapter file" (NFR-10) | `ChatToolAdapter` behind `ToolAdapter`; one `cli.ts` map entry | per-tool switches in `runImport` (rejected: coupling) | merged suites unaffected; the CLI map grows one line |
| Candidate chain (Specification) + Guard clause / fail closed (continued) | physical names are pinned from a git-ignored inventory and can drift; a wrong `--db` must not import | required roles in `resolveSourceSchema`; identifier validation before any SQL; the D-U3 whole-column rule | dynamic `%token%`-style matching inside the usage JSON (rejected: unreviewable against BR-1, could pull a text value); hard-coding one name (rejected: guaranteed drift) | drift is loud and content-free; a wrong database produces a `failed` row and non-zero exit, 0 events |
| **Key-variant chain over a JSON column** (this story's shape of Candidate chain, one level deeper) | the same fact (input/output tokens) is recorded under provider-dependent key names inside one JSON column | `INPUT_USAGE_KEYS`/`OUTPUT_USAGE_KEYS`/`INPUT_CACHE_KEYS` in `chatToolMap` | one merged mapping table per provider (rejected: two decision sites for one fact — first-present wins in ONE chain); reading `total_tokens` when chains miss (rejected: a combined total cannot be attributed to either stored side; US-17's never-additive rule) | both recorded variants import from one chain; a new provider is a pinned key-name addition to the chain (design-side, AC-9 detects the need) |
| Aggregation fold + canonicalization (reused from US-26, unmodified) | residual same-basis collisions must not lose a row's tokens or prompts | `foldMapped`/`deriveGrainSegment` imported; the adapter's collision branch is the single call site | last-read-wins (rejected: the US-26 defect); skipping the colliding row (rejected: valid tokens dropped); excluding the instant from the basis (rejected: folds a whole chat onto one day — kills AC-1, see the Analysis) | exact-once tokens/prompts under any source shape; the existing ` rows_folded=` suffix reports the loss of granularity |
| Skip-with-signal + whole-column fail closed (reused from US-24/25, re-pinned as D-U3) | one row's missing or malformed usage is tolerated (story promise); a wholly unusable column is a broken contract | `tokenMissingCount`/`usageSkippedCount` + the D-U3 census | failing on one bad row (rejected: AC-2's promise); defaulting every row to zero silently (rejected: wholesale drift invisible, the US-24 lesson); counting NULL usage toward the fail-closed census (rejected: user rows legitimately carry none — all-NULL would fail honest databases; AC-9's probe is that case's check) | never a silent skip; never a silent whole-column import of nothing |
| Observer counters + duck-typed aggregation (continued US-23…26) | the two new tallies without `runImport` knowing tools | `tokenMissingCount`/`usageSkippedCount` → `tokensMissing`/`usageSkipped` → the two last-appended suffixes | typed signal registry (rejected: new coupling into US-3 machinery); `import_run` columns (rejected: no columns, schema freeze) | opencode and agent-tool lines byte-identical; `tests/cli.test.ts` unmodified |
| Facade / Template Method over the source copy (continued) | WAL copy-before-read must not be re-implemented (ADR-6) | `copySourceDatabase` (carries `-wal`) + the adapter's `finally` | a per-adapter copy (rejected: duplicated ADR-6 logic); `db.backup()` (rejected: opens the live file through SQLite) | one audited "source never opened read-write" site, now for three tools |
| Unit of Work / Null object (inherited) | atomicity; honest fallback task type | unchanged merged machinery; `metadata = {}` → `classify` → `Uncategorised` | hardcoding `'Uncategorised'` in the adapter (rejected: AC-3 — the fallback is the classifier's, not the adapter's) | failed run leaves 0 rows; FR-14 honesty structural |

## Diagrams

### Class diagram — new and edited types

```mermaid
classDiagram
    class ToolAdapter {
        <<interface>>
        <<existing>>
        +tool: string
        +readEvents(sinceUtc untilUtc) Iterable~RawUsageRecord~
    }
    class ChatToolAdapter {
        <<new>>
        +tool: string
        +modelFallbackCount: number
        +unresolvedInstantCount: number
        +instantTruncationCount: number
        +instantRescaleCount: number
        +foldedRowCount: number
        +tokenMissingCount: number
        +usageSkippedCount: number
        +skippedRowCount: number
        +promptCountDefaultCount: number
        +readEvents(sinceUtc untilUtc) RawUsageRecord[]
        -options: ChatToolAdapterOptions
    }
    class ChatToolMap {
        <<new module>>
        +classifyUsage(value) UsageFate
        +parseUsageObject(value) object
        +resolveUsageTokens(usage rowLabel) UsageSides
        +resolvePromptCount(row rowLabel) PromptCountDecision
        +resolveModel(row) stringOrNone
        +deriveSourceId(chatId model extra) string
        +mapRow(row) MappedRowOrNone
    }
    class ChatRow {
        <<new>>
        +id: unknown
        +chatId: unknown
        +role: unknown
        +modelId: unknown
        +usage: unknown
        +createdAt: unknown
    }
    class ChatGrainExtra {
        <<new>>
        +role: unknown
        +instantIso: string
    }
    class ChatResolvedSchema {
        <<new>>
        +messageTable: string
        +columns: ChatField
    }
    class MappedRow {
        <<existing reused>>
        +record: RawUsageRecord
        +instantTruncated: boolean
        +instantRescaled: boolean
    }
    class AgentToolMap {
        <<existing reused untouched>>
        +toInstantParts(value column) InstantParts
        +readNonNegativeInt(value column rowLabel) numberOrNone
        +deriveGrainSegment(value) stringOrNone
        +foldMapped(target incoming) MappedRow
    }
    class RunImport {
        <<existing edited additive>>
        +runImport(options) ImportRunSummary
    }
    class Cli {
        <<existing edited additive>>
        +main(argv io) number
        -summaryLine(summary) string
    }
    ToolAdapter <|.. ChatToolAdapter : implements
    ChatToolAdapter ..> ChatToolMap : maps each row
    ChatToolAdapter ..> ChatResolvedSchema : resolves on the copy
    ChatToolMap ..> ChatRow : input
    ChatToolMap ..> ChatGrainExtra : derived-id segments
    ChatToolMap ..> MappedRow : produces
    ChatToolMap ..> AgentToolMap : instant contract fold canonicalizer
    RunImport ..> ChatToolAdapter : sums the two new counters
    Cli ..> RunImport : prints the two optional new suffixes
```

### Sequence diagram — the read loop (main flow, one successful import)

```mermaid
sequenceDiagram
    participant R as runImport.ts
    participant A as ChatToolAdapter
    participant P as sourceCopy.ts
    participant M as chatToolMap.ts
    participant G as agentToolMap.ts (reused)
    participant D as activityDb.ts
    R->>A: readEvents(since, until)
    A->>A: reset all eight counters
    A->>P: copySourceDatabase(sourceDbPath) — db plus -wal (never -shm)
    P-->>A: copyPath in temp dir
    A->>A: resolveSourceSchema + buildSourceQuery on the copy (never SELECT *)
    loop each row, rowid ASC
        A->>G: toInstantParts(created_at) (band rules)
        alt instant unresolvable
            A->>A: unresolvedInstantCount plus 1, continue
        else outside window
            A->>A: continue
        else no usable model
            A->>A: skippedRowCount plus 1, continue
        else usage present but unusable
            A->>A: usageSkippedCount plus 1, census TYPE, continue
        else usable or absent usage
            A->>M: mapRow(row)
            M->>G: deriveGrainSegment(role), readNonNegativeInt chain values
            M-->>A: MappedRow (tokens, prompt_count, derived id)
            alt sourceId already held this read
                A->>G: foldMapped(held, mapped)
                A->>A: store folded entry, foldedRowCount plus 1
            else first time
                A->>A: store record and signals
            end
        end
    end
    A->>A: whole-column fail-closed checks (instants, then usage D-U3)
    A->>A: merge-aware signal tally
    A->>P: cleanup in finally
    A-->>R: RawUsageRecords (one per distinct id)
    R->>D: upsert in one transaction (UNIQUE tool, source_id)
    R-->>R: new sums tokens_missing and usage_skipped, cli prints the line
```

### Activity diagram — per-row fate (the settled rules)

```mermaid
flowchart TD
    s0(["row read (rowid ASC)"]) --> n1{"created_at resolves (epoch bands)?"}
    n1 -- "No" --> c1["unresolvedInstantCount plus 1"] --> s0
    n1 -- "Yes" --> n2{"inside window?"}
    n2 -- "No" --> s0
    n2 -- "Yes" --> n3{"model_id usable?"}
    n3 -- "No" --> c2["skippedRowCount plus 1"] --> s0
    n3 -- "Yes" --> n4{"usage value present?"}
    n4 -- "No (NULL)" --> m1["prompt-only 0/0, tokenMissing plus 1"]
    n4 -- "Yes" --> n5{"parses to a plain JSON object?"}
    n5 -- "No" --> c3["usageSkippedCount plus 1, census TYPE"] --> s0
    n5 -- "Yes" --> t1["resolveUsageTokens: input chain then cache sum only if empty; output chain"]
    t1 --> n6{"any usable token figure at all?"}
    n6 -- "No" --> m1
    n6 -- "Yes" --> p1["prompt_count: role user -> 1, other role -> 0, unusable role -> 1 plus default signal"]
    m1 --> d1
    p1 --> d1{"natural id column value usable?"}
    d1 -- "Yes" --> nat["sourceId = natural id (bypass)"]
    d1 -- "No" --> der["derived: sha256 of tool, chatId, model plus r= (when usable) and i= segments"]
    nat --> seen{"sourceId already held this read?"}
    der --> seen
    seen -- "No" --> ins(["store event"]) --> s0
    seen -- "Yes" --> fold["foldMapped: tokens and prompts summed, later instant, OR flags"] --> tally(["store folded event, foldedRowCount plus 1"]) --> s0
```

### Use-case view

Drawn in §Use case (flowchart + table). ER: **no delta** — see §Data model; no schema diagram is warranted.

## Data model

**No schema delta — this is the design's confirmation of the story's stop rule.** `usage_event` keeps the US-2 DDL exactly (columns, `CHECK`s, `UNIQUE (tool, source_id)` upsert key, day indexes); `import_run` keeps `started_at/finished_at/status/events_seen/events_written/error`. The third tool is a new `tool` value (`chat-tool`) and new `source_id` shapes (`derived:` + 32 hex over the D-I1 basis) — pure data, no migration, no new column, no index change: **ADR-3 is never touched and the story's stop rule (schema change → halt) does not fire.**

Data-affecting facts for the owner's reconciliation (AC-9):

- New stored rows = the Chat-tool's in-window, model-bearing, usage-usable message rows (one per distinct id); the AC-9 pass records `events_seen`/`events_written` and the per-day totals — counts and shapes only, never values, never paths.
- `events_seen` counts yielded (post-fold) records; source-row → event reconciliation is `rows_folded` + `usage_skipped` + the tests-only skip/unresolved counters, mirroring US-26's published arithmetic.
- `tokens_missing`/`usage_skipped` are run tallies, not stored rows; nothing new is persisted beyond rows.
- Stored data grows by this tool's volume only; the NFR-2 modeled shape (365 days × 3 tools × models × task types) stays three orders of magnitude inside its budget at the observed scale (real-size confirmation is AC-9's wall-clock + disk record — Manual on the owner's host, the container cannot measure it).

## Error handling and edge cases

| Case | Behaviour | Verified by |
|---|---|---|
| OpenAI-style usage row (`prompt_tokens`/`completion_tokens` present) | chain members 1 win; `total_tokens` and detail objects ignored; breakdown cache keys untouched | map units + import test (`msg_oa_assist` asserted individually) |
| Ollama-style usage row (`prompt_eval_count`/`eval_count`) | chain members 3 win; `approximate_total` ignored | map units + import test (`msg_ol_assist` asserted individually) |
| Usage object with **no** token keys (`{}`, or only ignored keys) | row still yields prompt-only (`0/0`); `tokenMissingCount` +1 — never a silent skip (AC-2) | map units + import test (`msg_missing_note`) |
| Usage NULL on a user-role row | prompt-only event carrying `prompt_count` 1 | map units (`msg_oa_user`) |
| Cache hit/miss keys with no chain key | input = hit + miss **summed once**; with a chain key present they are ignored, never added | map units (`msg_cache_only`) |
| Chain key present with NULL value | chain continues to the next candidate | map units |
| Chain key present with string / boolean / negative / non-integer number value | `ChatToolMapError` naming table, column `usage`, the key name and the value TYPE → run `failed` (drift loud; a malformed value never defaults) | map units + adapter test |
| Usage value present but not a plain JSON object (bad text, BLOB, JSON scalar/array) | row **skipped**, `usageSkippedCount` +1, run continues (AC-2); its TYPE joins the census set | adapter test (`msg_bad_usage`) + units |
| Usage column present-but-unusable on **every** read row | **run failed closed**: 0 written, exit non-zero, error names table + column `usage` + counts + TYPE set only (D-U3) | adapter test (`allUsageUnusable` variant) |
| Usage column entirely NULL | run succeeds; every yielded row tallied in `tokens_missing=`; the case is reported, not refused (D-U3's asymmetry; AC-9 probe is the live check) | adapter test (variant) + Manual AC-9 |
| Mixed NULL / unusable column | run continues (NULL rows are usable-shape rows) | adapter units |
| `created_at` unresolvable (sub-band number, BLOB, designator-less text) | skip + `unresolvedInstantCount` (pre-window basis); the merged instant fail-closed rule fires only if NO row resolves | adapter tests (`msg_bad_inst` + merged regression) |
| No usable `model_id` on the row | skip + `skippedRowCount` — no guessed model | adapter test (`msg_norole`) |
| Model alias with braces / unterminated descriptor | `MODEL_FALLBACK` + `modelFallbackCount` (brace guard reused), marker cannot escape | import test (`msg_brace`) |
| Role `user` (trimmed/case-folded variants ` User `) | `prompt_count` 1 (FR-4) | map units + `msg_oa_user` |
| Role `assistant` / `system` / `tool` (any other usable string) | `prompt_count` 0 | map units |
| Role NULL / non-string / blank on a yielded row | `prompt_count` 1 **from the merged default** + `promptCountDefaultCount` +1 (D-P1) | map units + `msg_defrole` |
| Role column entirely absent from the table | every yielded row defaults 1 + default signal (the merged pattern); the run still imports | map units (synthetic row shapes) |
| Row without natural id | derived id per D-I1; unusable role → `r=` segment omitted (row still imported) | map units |
| Two yielded rows share the full basis | ONE event via `foldMapped`: tokens **and** prompts summed, later instant, OR flags, `foldedRowCount` +1 (existing suffix) | import test (`msg_dup_a/b`) |
| Growing row: usage NULL → filled between runs | same derived id (basis excludes usage values), in-place update, `COUNT(*)` unchanged | import test (`msg_grow` UPDATE + re-run) |
| Straddling pair (AC-1) | each row's tokens land on its own `day_local` (±1 s pins, TEXT instants on the merged boundary strings) | import test (`msg_strad_eve`/`msg_strad_morn`) |
| Re-run same window / overlapping window | `COUNT(*)` and every per-day `SUM` (input, output, prompts) change by 0 | import snapshots (AC-5) |
| Post-run uniqueness | `COUNT(*) = COUNT(DISTINCT tool || source_id)` and `result.seen === result.written` | import test (AC-5) |
| Folder/tag column names anywhere in the adapter's candidate tables | none exist — a unit test asserts no candidate contains `folder`, `tag` or `meta`; no folder/tag/chat table is ever resolved | unit test (AC-3's review check, automated) |
| `--db` points at another tool's database | required-role resolution fails before any read → `failed` run, 0 rows, exit non-zero | adapter negative tests (agent-tool + opencode fixtures) |
| Marker bait (content columns, model alias, usage string value) on success AND injected-failure (`--fail-after`) runs | zero hits in `activity.db` bytes (incl. `-wal`/`-shm`), `import_run.error`, thrown messages, stdout/stderr | byte-scan test (AC-6) |
| Three tools in one database | `GET /activity` metadata lists `chat-tool`; combined per-day totals equal the three tools' independent totals | import test via the API handler (AC-7) |
| opencode / agent-tool runs | neither carries the two new counters → their summary lines stay byte-identical; `tests/cli.test.ts` unmodified | merged suites (AC-8) |

## Security and privacy

- **Nothing content-bearing is ever selected:** the SELECT lists only the resolved role columns (`id`, `chat_id`, `role`, `model_id`, `usage`, `created_at`); `content`, `output`, `files`, `sources`, `embeds`, `status_history`, `error`, `context_summary`, `meta`, `user_id`, `parent_id`, `updated_at` belong to no chain (BR-1, AC-6's diff check). The usage column IS selected — it is the token source the story names — and its parsed object is read **only** through the frozen key allow-list; every other key (including text values such as the fixture's `note` bait) is never read, never echoed (`describeValue` prints TYPE + string length only), never stored.
- Every new message (skip census, both fail-closed errors, `ChatToolMapError`) names table, column, key and value **TYPE** only; `sanitizeRunError` keeps `import_run.error` content-free; the CLI's stderr line carries the sanitized text only.
- The derived-id basis hashes `chat_id` and the model name (already-stored values) and the role + instant — one-way, never recoverable, never stored as a column; no content value can reach a hash input (the fold/canonicalization rules refuse non-strings, so BLOB bytes never reach sha256).
- The adapter reads the live database **only** through `copySourceDatabase` (db + `-wal`, never `-shm`) and opens the copy `{ readonly: true }`; close + `cleanup()` in `finally` (ADR-6 WAL rule — the story's falsification risk, guarded by AC-9's probe-first reconciliation).
- Tool names stay aliased in every tracked file (Chat-tool / Agent-tool); fixture data is generated only (the real Chat-tool database is never copied into the repo); AC-9 reports counts and shapes only — never values, never paths. The folder/tag fields are never read (AC-3), and the classifier stays the single producer of `task_type` (ADR-4, FR-14).

## Test strategy

| Level | What | Mocked | Verifies |
|---|---|---|---|
| Unit (pure, `tests/chatToolMap.test.ts`) | chains per variant (OpenAI/Ollama/bare/mixed rows; first-present order; NULL candidate skipped; malformed chain value throws TYPE-only), cache-pair sum only when chain empty and never additive when present; ignored keys never leak into figures; `classifyUsage` fates (NULL/text/blob/JSON scalar/array); `resolvePromptCount` role rule incl. trim/case-fold and the default-with-signal; `resolveModel` brace guard + descriptor refs; `deriveSourceId` (natural bypass covered at adapter level; segment order, role omission, instant segment stability under INTEGER vs REAL of the same ms); `mapRow` shapes and skips | nothing | AC-1 (rule layer), AC-2 (rule layer), AC-4 (rule layer), AC-5 (id layer), D-T1/D-P1/D-I1/D-S1/D-U3 unit halves |
| Unit (source access, `tests/chatToolAdapter.test.ts`) | schema resolution fail-closed on wrong databases; WAL sidecar copied with the DB (tempRootHint seam); counters per call (reset + canonical values from `ChatFixtureInfo`); the usage fail-closed rule on `allUsageUnusable`, its NON-tripping on all-NULL and mixed columns; the instant rule regression; fold call; ordering (`ORDER BY rowid ASC`) | nothing | AC-1, AC-2, AC-5, AC-6 (counter layer) |
| Integration (`tests/chatToolImport.test.ts`) | (a) AC-1: named OpenAI/Ollama rows asserted individually; per-day `GROUP BY day_local` `SUM(input_tokens)`/`SUM(output_tokens)` equal in-test row-by-row totals over every in-window yielding source row; straddle pair ±1 s on different days; (b) AC-2: token-less row prompt-only in `tokens_missing` tally, malformed row skipped in `usage_skipped` tally while the run continues, whole-column variant fails closed (0 written, exit non-zero); (c) AC-3: stored `task_type` = `Uncategorised` for every row + the candidate-name scan; (d) AC-4: per-day `SUM(prompt_count)` equals the in-test independent prompt-bearing-row count (incl. the default row); (e) AC-5: re-run + overlap snapshots, `msg_grow` growth via source `UPDATE` (same id, in place), post-run `COUNT(*) = COUNT(DISTINCT tool || source_id)`; (f) AC-6: byte scan over db + `-wal`/`-shm` + stdout + stderr + `import_run.error` on the canonical build AND an injected-failure (`failAfter`) run; SELECT-list diff review; (g) AC-7: three adapters (opencode + agent-tool + chat fixtures) in one `runImport`, `GET /activity` handler metadata lists `chat-tool`, combined per-day totals = sum of the three solo runs; (h) canonical success-line tail incl. the two new suffixes; sanity: `usageCount: 20000` imports bounded | io capture | AC-1…AC-8 |
| Coverage | `npm test -- --coverage` in `backend/`: the two new ≥ 80 % gates (jest.config.js extended); full merged suite (US-2, US-3, US-23, US-17, US-24, US-25, US-26, US-27, US-13, US-14) passes unchanged; `tests/cli.test.ts` byte-untouched, opencode success line byte-identical | — | AC-8 |
| Manual (user) | AC-9 on the owner's host: copy-before-read of the live Chat-tool database copy from its named volume **with `-wal`**, `PRAGMA integrity_check` ok; **probe snapshot first** (message-row count, usage `typeof()` census, both key-variant counts, distinct model-reference shapes, row-level per-day token sums via `json_extract` over the pinned chains grouped by the `Asia/Singapore` day, prompt-bearing row count); then import into a **fresh scratch** `activity.db` — exit 0, `events_written > 0` (an `events_seen=0` run is never recorded as passing); report counts and shapes only: `events_seen`/`events_written`, `tokens_missing`/`usage_skipped`/`rows_folded`/instant tallies, the `Uncategorised` share (expected 100 % — a number, not a shrug), imported per-day token totals equal to the probe's row-level sums and the prompt sums equal to the probe's prompt-bearing count; wall-clock of the run against NFR-3's ≤ 1-minute daily budget and the copy's size against NFR-14's ≤ 2 GB (host-side `time` + disk-usage command; the container cannot see host resources — Manual (user)) | nothing | AC-9 |

## Deviations from architecture

None. No component, dependency, data store or deployment change; no `usage_event` schema delta (the story's stop rule never fires — ADR-3 feedback is not owed); `deploy/docker-compose.yml` untouched — US-13's merged importer already mounts the Chat-tool's named volume read-only with its env-var wiring (see OQ-5 for how the tool reaches the daily compose command).

## Open questions

- **OQ-1 (probe-pinned, not blocking):** whether live user-role rows carry a usable `model_id` (the inventory pinned the column's existence, not role-by-value populations, which key-names-only extraction could not see). If they do not, they would be skipped as model-less and the prompts measure would under-report; AC-9's prompt-bearing-row reconciliation is the tripwire, and the fix (e.g. sourcing the model reference for prompt rows from the row's chat) is a bug-slice follow-up, exactly the US-24/25/26 precedent.
- **OQ-2 (inventory notation):** the git-ignored inventory records the marginal names as `prompt_token/s` and `response_token/s`; this design reads the notation as recording the singular and plural variants and pins the literal keys `prompt_token`, `response_tokens`, `response_token` alongside the explicit plurals. The full key-name rows are pinned in the local findings file per the owner-approved key-names-only extraction; if the owner's re-check finds a different literal spelling, the chain is a design-side one-line extension (US-27 precedent) — the unit tests pin whatever the chain contains.
- **OQ-3:** the epoch-seconds-vs-milliseconds unit of live `created_at` (BIGINT existence is pinned, magnitude is not) — the merged US-24/25 band contract reads both and reports which through `instants_rescaled=`; AC-9's probe records the census. No design decision pending.
- **OQ-4 (architecture-adjacent, owner-later):** the shared epoch/fold machinery physically lives in `agentToolMap.ts` and is now imported by `chatToolMap.ts`. If a fourth tool joins, lifting `toInstantParts`/`foldMapped`/`deriveGrainSegment` into a shared `import/` module is the architect/owner call; this story deliberately avoids moving merged code.
- **OQ-5 (owner wiring):** the merged compose importer command lists opencode and agent-tool; adding `--tool chat-tool --db <mount path>` is an owner edit (its file belongs to US-13/US-14 territory, whose suites AC-8 must pass unchanged — and the tool data volume mount + env wiring is already in place). The daily import of the third tool on the owner's host is only complete once the owner adds that argument pair; recorded here so it is not mistaken for this story's omission.

## Change log

- 2026-12-31: initial draft for US-18 (design-first gate, US-24/25/26 precedent). Settles D-T1 (JSON-usage key-variant chains, pinned from the git-ignored US-1 §3.2 inventory), D-P1 (prompt-count = user-role rows, opencode baseline mirrored via the merged `resolvePromptCount` pattern), D-I1 (per-message derived-id basis under US-26's settled route (b): natural-id bypass + `tool|chatId|model|r=…|i=…` with fold-summing; volatile `usage`/`updated_at` excluded, immutable `created_at` included with the stated justification), D-S1 (numeric values-free `tokenMissingCount`/`usageSkippedCount` + two success-only suffixes), D-U3 (whole-column fail-closed rule for the usage column, with the NULL-is-legitimate asymmetry). Confirms the story's stop rule never fires: no `usage_event` schema delta, ADR-3 untouched.
