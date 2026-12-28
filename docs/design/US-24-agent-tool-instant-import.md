# Design: US-24 — Import Agent-tool rows with REAL instants

Status: approved

## Story and traceability

- Story: `docs/product/stories/US-24-agent-tool-instant-import.md` (Status: approved), sprint-5, Type: backend, UX needed: no.
- **Component: "Tool adapters"** — the row of the architecture Components table (`docs/architecture/architecture.md`: "Tool adapters | Owner's machine, backend package | Read one tool's local logs or database; emit normalised usage events; drop any prompt or response text before returning"). The table carries no `CMP-<n>` IDs, so the row is cited by name (US-6 OQ-D1 / US-17 OQ-7 precedent). No new component, no new inter-component dependency, no new data store, no deployment change.
- FR: FR-12 (each usage unit recorded with date/tokens/model/task), FR-15 (tools combine in one heatmap — unblocked by defect 1), FR-17 (no double counting on repeat/overlap — AC-5 pins it under the widened parser).
- BR: BR-1 (no prompt/response content — every new message names types only), BR-4 (one fixed time zone — the ±1 s midnight pins under NFR-11 hold the `day_local` derivation).
- NFR: NFR-5 (privacy/marker scan), NFR-7 (idempotency snapshot), NFR-10 (≥ 80 % coverage on the two modules, gates already in `backend/jest.config.js`), NFR-11 (`Asia/Singapore` midnight correctness), NFR-12 (failed import leaves 0 rows — the fail-closed case).
- ADR: ADR-3 (accepted — adapter contract, one-line numeric summary + exit code); ADR-6 (**proposed** — copy-before-read unchanged; the AC-7 re-run uses a copy).
- Supersedes (via the paired update of `docs/design/US-17-agent-tool-adapter.md`): that design's §"Row mapping" instant row (the `TEXT|INTEGER` contract and the "window-checked before mapping" promise), its two instant rows of §"Error handling and edge cases", and its adapter signal set and fixture contract rows named below.
- Defect provenance: `docs/specs/us-17-agent-tool-adapter.md` §Progress log, the 2026-12-28 owner-run entries (defect 1: live `time_updated` is a non-integer number; defect 2: `resolveInstant` runs at `agentToolAdapter.ts:362` before the window comparison at `366-368`, so one malformed instant aborts every run at every window width).

## Analysis

Based on: `agent/plan-sprint-5-us10` at `f1c3828` (the branch was fast-forwarded to `origin/main`; `main` itself is checked out in another worktree — US-17 design Analysis precedent).

### Domain concepts and responsibilities (US-24 additions)

| Concept | Responsibility | Owner module |
|---|---|---|
| Widened instant contract | The accepted value set of the instant columns becomes: an ISO-8601 string with a UTC designator (unchanged), or a **finite non-integer number/bigint ≥ `MIN_EPOCH_MILLIS` after truncation toward zero**. Integral REAL is the special case that already passed `Number.isInteger`; the fraction is what was unreachable. | `agentToolMap.ts` (edit) |
| `InstantParts` | The parse result of one instant value: the ISO-Z string plus a `truncated` flag (true only when the stored value differed from the value used). Lets the pure parser report truncation without a second parse. | `agentToolMap.ts` (new) |
| Skip-with-signal | A row whose *preferred* instant (presence-preference unchanged: `timeUpdated` if present, else `timeCreated`) cannot be resolved is skipped — never yielded, never stored — and tallied in the adapter's numeric `unresolvedInstantCount`. This is what makes defect 2 harmless: no malformed value is ever stored or logged, and no window test can be reached-or-blocked by one. | `agentToolAdapter.ts` (edit) |
| Whole-column fail-closed rule | If a usage table held rows but **not one** row's instant resolved, the run fails (0 rows, non-zero exit, error names the table + counts + value types only). A single bad row is drift; a wholly unusable instant column is a broken contract and stays loud. | `agentToolAdapter.ts` (edit) |
| Reportable signals | `unresolvedInstantCount` (rows read whose instant was unresolvable, window-independent) and `instantTruncationCount` (yielded rows stored with a truncated instant) join `modelFallbackCount` as duck-typed adapter counters; `runImport` sums them and the CLI prints two optional numeric suffixes on the success line (owner decision 2026-12-28, this design pass). | `runImport.ts`, `cli.ts` (additive edits) |

Reused as-is (not redefined, not weakened): `copySourceDatabase` + copy-before-read, `resolveSourceSchema`/`buildSourceQuery` (column **presence** resolution is unchanged — value inspection was never possible through `PRAGMA table_info` on untyped instant columns), `describeRow`/`describeValue` sanitisation, `MIN_EPOCH_MILLIS`, the ISO-string rule (UTC designator required), the epoch-seconds magnitude rule, `mapRow`'s other column contracts (REAL token → still a loud failure), `toUsageEvent`/`classify`/`toDayLocal`, the upsert Unit of Work, `sanitizeRunError`, the exit-code contract.

### Why the fix is shaped this way

1. **Truncation toward zero, not rounding (owner-agreed route, US-17 spec 2026-12-28 entry).** The live value is a millisecond epoch carrying a sub-millisecond fraction; rounding half-up could push a value across the local-midnight boundary that the source itself sits below. `Math.trunc` never invents a later instant than the stored value, and the fractional part carries no information the importer is entitled to use.
2. **The "window-check before mapping" promise is replaced, not patched.** Resolution must precede comparison, so the promise as written (`US-17 design` §"Row mapping", line 113) is unreachable for the instant column. The decided semantics (owner, 2026-12-28) move the resilience into the resolver call-site: unresolvable → skip + numeric tally; resolvable → window check → map (other-column drift still fails loudly). An out-of-window malformed row is therefore also skipped, which is exactly what the original promise was trying to achieve, achieved honestly.
3. **Fail-open risk is capped by the whole-column rule.** Sprint-5's own Risk table calls this out ("skip-with-signal turns a loud failure into quiet absence"). The rule `rowsRead > 0 && resolved === 0 → run failed` catches the wholesale-unit-shift scenario (a future tool update writing epoch seconds everywhere: every row unresolvable → loud failure, exit non-zero), while a handful of bad rows among good ones — the actual 2026-12-28 shape — is exactly the case that must stop blocking the daily run.
4. **Existing skip precedents make this idiomatic, not novel:** a row without a usable model is already skipped and tallied (`skippedRowCount`), and US-23 already falls back rather than failing on an unusable descriptor. The new signal follows the same numeric-only, reset-per-call pattern.

### Existing code to reuse (no reimplementation)

| Reused | From | Role in this story |
|---|---|---|
| `describeValue` / `describeRow` | `agentToolMap.ts` | every new message names value TYPES and string lengths only (AC-4) |
| `skippedRowCount` pattern | `agentToolAdapter.ts` | template for the two new counters (reset at top of `readEvents`, public numeric fields) |
| `modelFallbackCount` duck-typed sum | `runImport.ts:167-171` | template for the two new summary sums ("adapters without a counter contribute 0") |
| `model_fallbacks=` optional suffix | `cli.ts:149-153` | template for the two new optional success-only numeric suffixes (opencode lines stay byte-identical → `cli.test.ts` stays green untouched) |
| `EXPECTED_ROWS` / fixture-fact pattern | `tests/fixtures/agentToolDb.ts` | the two REAL pins and all new counts are asserted against facts the builder returns, not hand-copied numbers |
| `scanForMarkers` byte scan | `tests/agentToolImport.test.ts` | reused for the marker-in-instant bait (AC-4) |

### Impact analysis (files and modules affected)

| File | Change |
|---|---|
| `backend/src/import/adapters/agentToolMap.ts` | edit — `InstantParts`, `toInstantParts`, `resolveInstantParts`; `toInstantIso`/`resolveInstant` become thin delegating facades; `MappedRow.instantTruncated` |
| `backend/src/import/adapters/agentToolAdapter.ts` | edit — the row loop (skip branch, counters), the whole-column fail-closed rule, counter resets, one stale comment at 358-360 |
| `backend/src/import/runImport.ts` | edit (additive only) — `ImportRunSummary.instantsUnresolved / instantsTruncated`, duck-typed sums; window/UoW/upsert/run-row logic untouched |
| `backend/src/import/cli.ts` | edit (additive only) — `summaryLine` appends the two optional success-only suffixes; flag parsing and exit codes untouched |
| `backend/tests/fixtures/agentToolDb.ts` | edit — the two canonical REAL-instant rows, three new opt-in variants, new fact fields on `AgentToolFixtureInfo` |
| `backend/tests/agentToolMap.test.ts` | edit — new `toInstantParts` unit tests; the two instant-drift assertions updated |
| `backend/tests/agentToolAdapter.test.ts` | edit — the instant-drift tests re-expressed as skip-with-signal; token-drift and marker-model tests unchanged |
| `backend/tests/agentToolImport.test.ts` | edit — new AC-1/2/3/4/5 integration tests; one anchored stdout regex updated for the new suffixes (instant-drift-related by construction — see OQ-1) |

Untouched: `types.ts`, `normalize.ts`, `adapter.ts`, `classifier.ts`, `dayLocal.ts`, `taskRules.ts`, `modelNormalise.ts`, `activityDb.ts`, `sourceCopy.ts`, `backend/jest.config.js` (both coverage gates already exist), `backend/config/task-rules.json`, `backend/package.json`, **`tests/cli.test.ts` and every US-2/US-3/US-23 suite** (regression gates — opencode has none of the new counters, so its summary line stays byte-identical), dependencies/lockfile, `docs/requirements/`, `docs/architecture/`, `docs/product/`, `docs/ux/`.

### Coupling and cohesion notes

- The pure/fetch boundary is preserved: `agentToolMap.ts` still imports no `fs` and no SQLite; the counters live on the adapter (source-access concern); `runImport` stays registry-agnostic and reads the counters through the same duck-typed interface US-23 established — it still knows no tool names.
- `cli.ts` remains the only place the summary line's text format is decided; the suffix pattern (optional, success-only, `> 0` only) keeps every existing US-3 CLI assertion passing without edit.
- The two counters have **different, deliberate bases** (documented in code): `unresolvedInstantCount` counts rows *read* (pre-window — a signal about the column's usability, needed by the fail-closed rule for any window width), `instantTruncationCount` counts rows *yielded* (merge-aware, per the US-17 reviewer round-1 Deviation-4 precedent: a row a later row merges away is not counted twice in a user-visible figure).
- `docs/design/US-17-agent-tool-adapter.md` is updated in the same design pass (sprint-5 start gate) so no approved document keeps claiming the old contract; the US-17 change log records the supersession.

### Risks

| Risk | Mitigation |
|---|---|
| Quiet absence: rows vanish counted only by a number | Whole-column fail-closed rule (all instants unusable → `failed`, exit non-zero); the two counts are on the one-line summary the owner reads; AC-7's probe snapshot is taken before any import |
| Truncation shifts a row across local midnight | `Math.trunc` toward zero never moves a value later than stored; the fractional pin sits 0.6 s **before** the `Asia/Singapore` midnight boundary so a rounding-up "fix" would visibly fail its `day_local` assertion |
| A skipped row's unresolvable value (which may carry marker bait) leaks to a log or `import_run.error` | Skipped rows never reach `rowError` — nothing is thrown or stored for them; the only message the case produces is the fail-closed error, which names the table, counts and value types; AC-4 byte-scans every artifact |
| The `events_written` counter on re-run suggests growth | AC-5 snapshots `COUNT(*)` and per-day `SUM`s (US-17's proven idempotency pattern), not the run counter |
| `runImport`/`cli` are US-3-owned files | Edits are strictly additive and follow the in-file US-23 precedent line-for-line; `tests/cli.test.ts` passes unmodified, which is the regression proof |
| bigint instants beyond `Number.MAX_SAFE_INTEGER` lose precision on `Number()` | Pre-existing merged behaviour, unchanged by this story; such values also exceed the SQLite date range and land in the unresolvable-skip set (OQ-4) |

## Use case

```mermaid
flowchart LR
    owner([Site owner])
    agentNode([Hermes agent])
    dev([Adapter developer])
    subgraph System["US-24 REAL-instant import (backend)"]
        uc1(["UC-1 Import rows with REAL instants (FR-12, FR-15)"])
        uc2(["UC-2 Skip an unresolvable instant, keep the run (FR-15)"])
        uc3(["UC-3 Fail closed on a wholly unusable instant column (NFR-12)"])
        uc4(["UC-4 Repeat or overlap the import (FR-17)"])
        uc5(["UC-5 Import the real database with the probe pass (AC-7, Manual)"])
    end
    owner --- uc1
    owner --- uc2
    owner --- uc5
    agentNode --- uc1
    agentNode --- uc2
    agentNode --- uc4
    dev --- uc3
```

| UC | Actor | Goal | Preconditions | Main flow | Alternative flows | Postconditions | ACs |
|---|---|---|---|---|---|---|---|---|
| UC-1 | Owner / Hermes agent | Agent-tool rows whose instants are REAL actually import | a copyable Agent-tool database (in tests: the generated fixture with the two REAL pins); `ACTIVITY_DB_PATH` set | `npm run import:usage -- --tool agent-tool --db <db>` → copy → resolve schema → read rows → resolve instants (truncating fractions toward zero) → window → map → upsert → `import_run(success)` → one stdout line with the numeric suffixes | run without fractional or unresolvable rows: byte-identical pre-US-24 success line | both REAL rows stored row-by-row per the pins; the fractional row's `day_local` is correct within ±1 s of local midnight; a truncation signal counted | AC-1, AC-2, AC-6 |
| UC-2 | Owner / Hermes agent | One malformed instant never blocks the daily run again | the same; the fixture variant carries unresolvable instants (designator-less text with marker bait, epoch-seconds fraction, BLOB) including as the physically first row | read loop → instant unresolvable → row skipped, `unresolvedInstantCount += 1` → every other row imports → `status='success'`, exit 0 | the row is out of the merge scope of any window: still skipped before any window test | success run; skipped values stored nowhere, logged nowhere; skip count on the summary line | AC-3, AC-4 |
| UC-3 | Adapter developer | A contract-broken instant column stays loud | a database whose every usage row carries an unresolvable preferred instant | read loop → rows read > 0 but resolved = 0 → `AgentToolAdapterError` naming table + counts + value types → run `failed`, exit 1, 0 rows | empty table (no rows at all): unchanged US-17 success-with-0 behaviour | `import_run(status='failed')`, content-free error, 0 `usage_event` rows | AC-3 |
| UC-4 | Hermes agent | Re-running changes nothing | a completed UC-1 run incl. truncated rows | re-run the same command or an overlapping window → deterministic truncation → identical source ids and `occurred_at_utc` → upsert updates in place | — | `COUNT(*)` and every per-day `SUM` change by 0 | AC-5 |
| UC-5 | Site owner | The real database finally imports, with the probe discipline | the fix merged; a copy of the real database on the owner's host (copy-before-read) | `PRAGMA table_info` declared types + `typeof()` snapshot grouped by storage class → import → exit 0 with `events_written > 0` → report counts/shapes only (seen/written, skip + truncation counts, distinct `model`s, brace count, `days=` list, plausibility vs the tool's usage view) | import fails → report the probe snapshot and the sanitized error; US-17/AC-8 stays FAILED | US-17/AC-8's evidence row moves off FAILED on this record only | AC-7 (Manual) |

## Design

### Interfaces (TypeScript signatures)

```ts
// src/import/adapters/agentToolMap.ts                              — edited (still pure: no fs, no SQLite)
export interface InstantParts {
  /** ISO-8601 UTC string, whole milliseconds. */
  iso: string;
  /** True only when the stored value differed from the value used; computed as `Number(raw) !== trunc` so an accepted integral bigint reports false. */
  truncated: boolean;
}

/**
 * Widen of the merged toInstantIso accept-set. A value is resolvable when it is
 *   - a string matching the existing UTC-designator rule  -> { iso: value, truncated: false }
 *   - a finite number | bigint whose Math.trunc value is an integer
 *       >= MIN_EPOCH_MILLIS and inside the Date range  -> { iso, truncated: Number(raw) !== trunc }
 * Everything else (NaN, ±Infinity, non-designator text, values below MIN after
 * truncation, BLOB/Buffer, boolean, null/undefined, objects) throws
 * AgentToolMapError naming the column and the value TYPE only.
 */
export function toInstantParts(value: unknown, column: string): InstantParts;

/** Facade, unchanged signature and throw contract for resolvable values; returns toInstantParts(...).iso. */
export function toInstantIso(value: unknown, column: string): string;

/** Preferred instant by PRESENCE (timeUpdated ?? timeCreated); no fallback to the sibling
 *  when the preferred one is present-but-unresolvable (that row's drift is the signal). */
export function resolveInstantParts(row: UsageRow): InstantParts;   // throws AgentToolMapError when unresolvable
export function resolveInstant(row: UsageRow): string;              // facade, unchanged contract for resolvable rows

export interface MappedRow {
  record: RawUsageRecord;
  straddlesMidnight: boolean;
  usedPromptCountDefault: boolean;
  /** The stored instant is the value truncated toward zero from a sub-millisecond fraction. */
  instantTruncated: boolean;
}

// mapRow: uses resolveInstantParts; all other column contracts unchanged
// (REAL token etc. still throw AgentToolMapError -> the adapter rethrows via rowError).
export function mapRow(row: UsageRow, session: SessionRow, config: TaskRulesConfig): MappedRow | null;
```

```ts
// src/import/adapters/agentToolAdapter.ts                           — edited (source access)
export class AgentToolAdapter implements ToolAdapter {
  /* existing signals */ modelFallbackCount = 0; promptCountDefaultCount = 0;
  skippedRowCount = 0; straddleRowCount = 0;
  /** Rows READ (pre-window) whose preferred instant was unresolvable — skipped, tallied, stored nowhere. Reset per call. */
  unresolvedInstantCount = 0;
  /** Yielded rows whose instant was truncated toward zero (merge-aware). Reset per call. */
  instantTruncationCount = 0;

  /**
   * readEvents loop, in order per row (rowid ASC):
   *  1. parts = resolveInstantParts(row)
   *     catch -> unresolvedInstantCount += 1; resolvedRowsRead tally untouched; continue
   *  2. resolvedRowsRead += 1; at = Date.parse(parts.iso)
   *     at < since || at >= until -> continue
   *  3. mapped = mapRow(...)  catch -> throw rowError(...)   // other-column drift still fails loudly
   *     mapped === null (no model) -> skippedRowCount += 1; continue
   *  4. bySourceId/signalsBySourceId merge, last read wins (unchanged)
   * after the loop:
   *  5. rowsRead > 0 && resolvedRowsRead === 0 && unresolvedInstantCount > 0
   *     -> throw new AgentToolAdapterError(`usage table "<t>": no row carried a resolvable instant ` +
   *        `(<n> of <m> rows had an unusable value; types: <type>[, <type>])`)
   *  6. signals tallied from signalsBySourceId (unchanged) plus
   *     instantTruncationCount += count of yielded MappedRow.instantTruncated
   */
  readEvents(sinceUtc: string, untilUtc: string): RawUsageRecord[];
}
```

```ts
// src/import/runImport.ts — additive only (US-3 file, US-23 duck-typing precedent)
export interface ImportRunSummary {
  /* existing fields */;
  /** Summed adapter unresolvedInstantCount (0 for adapters without the counter). */
  instantsUnresolved: number;
  /** Summed adapter instantTruncationCount (0 for adapters without the counter). */
  instantsTruncated: number;
}
// success path only, alongside the existing modelFallbacks sum.

// src/import/cli.ts — additive only, inside summaryLine
// after the existing ` model_fallbacks=<n>` suffix, success-only and only when > 0:
//   ` instants_unresolved=<n>` ` instants_truncated=<n>`
// Failed runs and opencode lines stay byte-identical (tests/cli.test.ts unmodified).
```

### Fixture contract delta (`backend/tests/fixtures/agentToolDb.ts`)

1. **Two canonical named REAL rows (always written; AC-1/AC-2 pins), session `ses_real`** (generated session row like the others):
   - `u_real_integral` — `time_updated` bound via `CAST(? AS REAL)` of `Date.UTC(2026, 10, 26, 16, 0, 0)` → SQLite storage class REAL, integral (this is the shape `Number.isInteger` already accepted — the "proves the parser works for the wrong value only" row); `time_created` `'2026-11-26T15:00:00Z'`; model `llm-pi`; input 11, output 22, request_count 2. Pin: `occurred_at_utc` exactly `2026-11-26T16:00:00.000Z`, `day_local` `2026-11-27`, **no** truncation signal.
   - `u_real_fractional` — `time_updated` bound as the non-integer number `Date.UTC(2026, 10, 26, 15, 59, 59) + 400.75` (storage class REAL; the exact shape the merged `toInstantIso` threw `expected integer epoch millis, got number` on); `time_created` `'2026-11-26T15:10:00Z'`; model `llm-rho`; input 12, output 24, request_count 1. Pin: stored `occurred_at_utc` `2026-11-26T15:59:59.400Z` (truncated toward zero), `day_local` `2026-11-26` — the instant sits 0.6 s before the `Asia/Singapore` midnight boundary (`2026-11-26T16:00:00Z` starts local 2026-11-27), satisfying the ±1 s NFR-11 case; truncation signal incremented exactly once.
   - Both rows carry the marker bait in their content columns like every fixture row. The builder exports `REAL_INSTANT_IDS = { integral: 'u_real_integral', fractional: 'u_real_fractional' }`; tests additionally assert `SELECT typeof(time_updated)` is `real` for both rows in the source file — pinning REAL storage, not an accident of binding.
2. **`AgentToolFixtureInfo` fact fields added:** `expectedTruncated: number` (yielded rows stored truncated) and `expectedUnresolved: number` (rows whose preferred instant is unresolvable, any window). Existing counts keep their meanings.
3. **New opt-in variants (canonical run stays green and byte-identical apart from the two pins):**
   - `withBadInstants?: boolean` — three in-window-position rows in sessions `ses_bad_inst_1..3`, each with an unresolvable preferred `time_updated` and a valid `time_created`: `u_bad_i_text` = designator-less text `'2026-11-26 11:00:00 <marker>'` (marker bait INSIDE the instant value, AC-4), `u_bad_i_seconds` = the non-integer REAL `1_770_000_000.5` (epoch-seconds magnitude + fraction), `u_bad_i_blob` = `Buffer.from('not-an-instant')` (BLOB → value type `object`). The canonical run with this variant is `success` with `expectedUnresolved = 3`.
   - `withFirstBadInstant?: boolean` — `u_bad_i_first`, physically inserted **before all other rows** (lowest rowid, so the read loop meets it first), preferred `time_updated` = designator-less marker-bearing text. The run must succeed — the defect-2 scenario made impossible to block a run.
   - `allInstantsUnusable?: boolean` — every usage row is written with `time_updated` = designator-less text and `time_created` NULL → the fail-closed variant (`failed`, 0 rows, exit non-zero).
4. **`withBadRows` (existing) keeps all three rows** — but the semantics of two of them change in the adapter, not in the builder: `u_bad_seconds` (1_770_000_000) and `u_bad_no_designator` are now *skipped* rows; `u_bad_real_token` (REAL `input_tokens`) still aborts the run, so the `withBadRows` run still fails and now names `u_bad_real_token`. The "first drift the run meets" comment is updated accordingly.

### Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| Facade (over the widened parser) | `toInstantIso` is asserted by existing pure-parser tests and used by `straddles()`; the new truncation flag must not churn all call sites | `toInstantIso`/`resolveInstant` delegate to `toInstantParts`/`resolveInstantParts`; only the adapter loop and `mapRow` consume the parts | changing the return type everywhere (rejected by owner this design pass: rewrites non-drift assertions, violating AC-6's confinement) | old assertions stay meaningful; one parser, two views |
| Null object + fail fast on identity fields (continued from US-17) | one unattributable row must not poison a run, but a wholly unattributable table must | skip-with-signal per row; whole-column fail-closed rule | skip everything silently (rejected: NFR-12 — the 2026-12-28 failure mode was silence-by-crash); fail on any bad row (rejected: defect 2 itself) | drift is a number on the line; a broken contract is a failed run |
| Observer counters + duck-typed aggregation (continued US-23) | `runImport` must report adapter drift without knowing tools | two new counters summed like `modelFallbackCount`; optional success-only `> 0` stdout suffixes | a typed signal registry (rejected: new coupling between US-3 machinery and one adapter); sqlite-side audit query (rejected by owner: probe stays in Manual instructions) | opencode line byte-identical; owner reads all numbers off one line |
| Guard clause / fail closed (continued) | AC-3's "no usable instant column still fails closed" | the post-loop `resolvedRowsRead === 0` rule; identifier validation unchanged | value-sampling in `resolveSourceSchema` (rejected: untyped columns report no useful `PRAGMA` declared type; probing values turns the schema resolver into a row reader) | schema phase stays presence-only; value phase fails closed with counts |

No new pattern is invented; every row above extends a pattern the merged code already uses. The `Math.trunc` rule is arithmetic, not a pattern.

## Diagrams

### Sequence — read loop with the two new branches (main flow of defect fixes)

```mermaid
sequenceDiagram
    participant R as runImport.ts
    participant A as AgentToolAdapter
    participant M as agentToolMap.ts
    participant D as activityDb.ts
    R->>A: readEvents(since, until)
    A->>A: reset signals; open copy; resolve schema
    loop each row, rowid ASC
        A->>M: resolveInstantParts(row)
        alt unresolvable
            M-->>A: throws (types only)
            A->>A: unresolvedInstantCount plus 1
        else resolved
            M-->>A: iso and truncated flag
            alt outside window
                A->>A: row ignored
            else in window
                A->>M: mapRow(row, session, config)
                Note over A,M: other-column drift still throws
                A->>A: merge by source id, keep MappedRow
            end
        end
    end
    alt rows read but none resolved
        A-->>R: throw AgentToolAdapterError (counts only)
    else
        A->>A: tally signals from yielded MappedRows incl instantTruncationCount
        A-->>R: RawUsageRecords
        R->>D: upsert in one transaction
    end
```

### Activity — the widened instant decision inside `toInstantParts`

```mermaid
flowchart TD
    s0(["Instant value for column"]) --> t1{"string with UTC designator?"}
    t1 -- "Yes" --> p1(["{ iso, truncated: false }"])
    t1 -- "No" --> n1{"number or bigint and Number.isFinite?"}
    n1 -- "No" --> x1["throw AgentToolMapError naming column and value TYPE"]
    n1 -- "Yes" --> n2["trunc = Math.trunc(raw)  (toward zero)"]
    n2 --> n3{"trunc >= MIN_EPOCH_MILLIS and inside Date range?"}
    n3 -- "No" --> x1
    n3 -- "Yes" --> p2(["{ iso: new Date(trunc).toISOString(), truncated: trunc !== raw }"])
    x1 --> sk(["caller: unresolvedInstantCount plus 1, row skipped"])
```

### Class — new and touched types

```mermaid
classDiagram
    class AgentToolAdapter {
        <<existing edited>>
        +modelFallbackCount: number
        +promptCountDefaultCount: number
        +skippedRowCount: number
        +straddleRowCount: number
        +unresolvedInstantCount: number
        +instantTruncationCount: number
        +readEvents(sinceUtc untilUtc) RawUsageRecord[]
    }
    class AgentToolMap {
        <<existing module edited>>
        +toInstantParts(value column) InstantParts
        +resolveInstantParts(row) InstantParts
        +toInstantIso(value column) string
        +resolveInstant(row) string
        +mapRow(row session config) MappedRow
    }
    class InstantParts {
        <<new>>
        +iso: string
        +truncated: boolean
    }
    class MappedRow {
        <<existing edited>>
        +record: RawUsageRecord
        +straddlesMidnight: boolean
        +usedPromptCountDefault: boolean
        +instantTruncated: boolean
    }
    class RunImport {
        <<existing edited>>
        +runImport(options) ImportRunSummary
    }
    class Cli {
        <<existing edited>>
        +main(argv io) number
        -summaryLine(summary) string
    }
    AgentToolMap ..> InstantParts : produces
    AgentToolMap ..> MappedRow : produces
    AgentToolAdapter ..> AgentToolMap : resolveInstantParts per row
    RunImport ..> AgentToolAdapter : sums new counters
    Cli ..> RunImport : prints optional numeric suffixes
```

### ER — `activity.db` (no schema delta)

```mermaid
erDiagram
    %% No schema change in US-24: same columns, CHECKs, UNIQUE (tool, source_id)
    %% and day indexes as merged (US-2 DDL). The AC-5 snapshot test asserts
    %% COUNT(*) and per-day SUMs change by 0 under the widened parser.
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

No state-diagram delta: `import_run` keeps the US-3 `running → success|failed` lifecycle. `import_run.error` carries the new fail-closed message only in the whole-column case (counts only, sanitized by the inherited `sanitizeRunError`).

## Data model

**No schema delta.** No table, column, constraint or index changes; no migration; no backfill (US-15). The only data-affecting facts:

- `usage_event.occurred_at_utc` for a truncated REAL instant is stored as the whole-millisecond ISO string (the column already stores ISO-Z text — `toUsageEvent`/`toDayLocal` are untouched);
- `events_seen` is unaffected by skipped rows (they are never yielded, `runImport.ts:149-161`);
- `import_run` is written exactly as before, plus the (unchanged) optional `error` text for the fail-closed case.

## Error handling and edge cases

| Case | Behaviour | Verified by |
|---|---|---|
| `time_updated` = non-integer number ≥ MIN (REAL fraction, the live shape) | stored with the value truncated toward zero; `instantTruncationCount += 1` per yielded row | map unit tests + import test on `u_real_fractional` (AC-1, AC-2) |
| `time_updated` = integral REAL ≥ MIN | stored exactly; **no** truncation signal | import test on `u_real_integral` (AC-2) |
| Instant = number whose trunc is below `MIN_EPOCH_MILLIS` (epoch seconds, integer or with fraction) | unresolvable → row skipped, `unresolvedInstantCount += 1`; pure parser still throws naming the column and "seconds, not milliseconds" | map + adapter tests (`u_bad_i_seconds`, `u_bad_seconds`) (AC-3) |
| Instant text without a UTC designator (incl. marker bait inside) | unresolvable → skipped + tallied; nothing about the value stored or logged | adapter + import tests (`u_bad_i_text`, `u_bad_no_designator`) (AC-3, AC-4) |
| Instant = BLOB / boolean / object / `NaN` / ±Infinity | unresolvable → skipped + tallied; message names value TYPE only | adapter tests (`u_bad_i_blob`, parser units) (AC-3, AC-4) |
| Preferred instant present-but-unresolvable while the sibling column is valid | row skipped (presence-preference, no silent fallback) — the preferred column is the row's stated last activity | map test (design decision §Why 1–2) |
| Both instant columns absent/NULL | unresolvable → skipped + tallied (the `no instant` message becomes a skip reason, not a run killer) | adapter test |
| Every row of a non-empty usage table unresolvable | run `failed` (0 rows, exit 1); error names table, `n` of `m` rows, value types only | adapter + import tests on `allInstantsUnusable` (AC-3) |
| Empty usage table (0 rows) | unchanged US-17 behaviour: success, `events_seen = 0` (fail-closed rule requires `unresolvedInstantCount > 0`) | adapter test (regression) |
| First physical row carries an unresolvable instant | run still succeeds; every other row imports | adapter test on `withFirstBadInstant` (AC-3) |
| Unresolvable instant out of any window | skipped before the window comparison is reachable — same tally either way (the replaced promise, honestly) | adapter test (US-17 out-of-window test re-expressed) |
| REAL `input_tokens` / negative token / bad count | **unchanged**: `mapRow` throws, `rowError` wraps, run `failed` (only the instant contract widened) | adapter tests (`u_bad_real_token` marker test unchanged) |
| Marker inside a skipped/truncated row's instant | appears in no DB byte (incl. `-wal`/`-shm`), `import_run.error`, thrown message, stdout or stderr; skip paths store and log nothing; fail-closed error names types only | import test byte scan (AC-4) |
| Re-run / overlapping window over truncated REAL rows | `COUNT(*)` and per-day `GROUP BY day_local` `SUM`s change by 0 (truncation is deterministic) | import snapshot test (AC-5) |
| opencode runs (no new counters on that adapter) | success summary line byte-identical; `tests/cli.test.ts` unmodified | US-3 suite as regression gate (AC-6) |
| Truncation signal naming consistency | the two counters are reset at the top of `readEvents` like the existing four; the CLI prints them only on success and only when > 0 | adapter test reset assertion + CLI test |

## Security and privacy

- AC-4 is the heart: the skipped rows' instant values are **never read out of the error path at all** — there is no thrown error and no stored artifact for them; the only new message (fail-closed) is built from the table name (already `isSafeIdentifier`-validated), integer counts and value-type words. Every new throw reuses `describeValue`.
- Byte scan reuses the merged pattern: after close, scan `activity.db` + `-wal`/`-shm` bytes, captured stdout and stderr, and `import_run.error` for the marker (BR-1, NFR-5).
- The two canonical REAL rows carry the standard content-column bait, so the widened rows sit inside the existing leak tests rather than beside them.
- No new network surface, no new dependency, no new column; `sanitizeRunError` and the schema allow-list test stay the standing gates; tool names stay aliased ("Agent-tool") in every tracked file.
- AC-7 (Manual) reports **counts and shapes only** — the probe snapshot uses `PRAGMA table_info` declared types and `typeof()` grouped by storage class (no row values), satisfying the 2026-12-28 lesson.

## Test strategy

| Level | What | Mocked | Verifies |
|---|---|---|---|
| Unit (pure) | `toInstantParts`: designator text, integral REAL, fractional REAL (toward-zero, incl. a negative-side unit on the truncation rule itself), below-MIN after trunc, `NaN`/±Infinity/BLOB/boolean/null; `resolveInstantParts` presence-preference and no-silent-fallback; the `toInstantIso`/`resolveInstant` facades; `mapRow.instantTruncated` | nothing | AC-1 (mapping half), AC-2 (unit), AC-3 (parser layer) |
| Unit (source access) | adapter loop branches: `withBadInstants` run yields every other row, counters exact and reset per call; `withFirstBadInstant` succeeds; `allInstantsUnusable` throws naming table + counts + types and never a value; `withBadRows` still fails naming `u_bad_real_token`; REAL-truncated `u_real_fractional` yields `instantTruncated: true` | nothing | AC-3, AC-4 (message layer), AC-1 (yield layer) |
| Integration | `runImport` over the canonical fixture: the two REAL pins asserted row-by-row (`tool`, `source_id`, `occurred_at_utc` exact ms, `day_local` ±1 s around local midnight, tokens, `prompt_count`, `model`, `task_type`) + `SELECT typeof()` on the source pins; `withBadInstants` run `status='success'` exit 0 with all other rows; `allInstantsUnusable` run `failed`, 0 rows, exit non-zero | nothing | AC-1, AC-2, AC-3, AC-4 (`import_run` layer) |
| Integration | byte scan after runs carrying marker bait inside instant values: db bytes + sidecars + stdout + stderr + `import_run.error` clean | io capture | AC-4 |
| Integration | snapshot `COUNT(*)` + per-day `SUM`s, re-run and overlapping window over the REAL-instant fixture, change 0 | nothing | AC-5 |
| CLI (in-process + spawned) | success line regex extended with the optional suffixes (`... days=…[ model_fallbacks=\d+][ instants_unresolved=\d+][ instants_truncated=\d+]`); opencode line byte-identical (US-3 suite unmodified); fail-closed run exits non-zero | io capture | AC-4, AC-6 (reportability for AC-7), the two decisions of this design pass |
| Coverage gate | `npm test -- --coverage`: existing ≥ 80 % gates on both modules stay; full suite green with US-17 suite edits confined to instant-drift assertions (plus the one stdout-regex consequence — OQ-1) | — | AC-6 |
| Manual (user) | owner's host: probe snapshot (`PRAGMA table_info` declared types + `typeof()` grouped by storage class), then `npm run import:usage -- --tool agent-tool --db <copy> --now <date> --window-days <n>`; report `events_seen`/`events_written`, `instants_unresolved=`/`instants_truncated=`, distinct `model` values, brace count (expected 0), `days=` list, plausibility vs the tool's usage view | nothing | AC-7 (and US-17/AC-8's closure on this record) |

Every acceptance criterion is served by at least one row; the AC→task map is repeated in the spec's test plan.

## Deviations from architecture

none. The story widens a value contract inside the "Tool adapters" component and reuses the merged Importer/Activity-database components unchanged. The two additive edits in `runImport.ts`/`cli.ts` are in-component interface extensions following the merged US-23 duck-typing/suffix precedent verbatim; no component, dependency, data store, deployment or NFR budget changes (no new dependency, no new network surface; the copy step and its NFR-14 measurement are unchanged and stay Manual).

## Open questions

| ID | Question | Impact | Handling |
|---|---|---|---|
| OQ-1 | AC-6 confines US-17 suite edits to "assertions that pinned the OLD fail-on-instant-drift behaviour"; the anchored agent-tool stdout regex in `agentToolImport.test.ts` is such an assertion only indirectly (it must grow the new optional suffixes because the canonical fixture now stores a truncated row). Is that within "instant-drift assertions"? | A strict reviewer could call the edit out of the confinement | Treated as in-confinement by construction (the suffix exists only because of the instant change; the story's Notes name the suffix format the design's call). Flagged for the PR reviewer; if rejected, the fallback is moving the suffix assertions to the new US-24 test file and pinning the old suffix set as-is |
| OQ-2 | The truncated-pin fractional instant sits 0.6 s before local midnight and the integral pin exactly on it; AC-1's "±1 s of midnight" is met, but the true live value's position relative to midnight is unknown until AC-7 | The pins prove the rule, not the live rows | Manual AC-7 plausibility check; owner's probe snapshot records the live magnitudes without values |
| OQ-3 | Whether real rows fall inside the default 7-day window at AC-7 time (the 2026-12-28 record could not prove window membership) | an `events_seen=0` run proves nothing (sprint Risk 3) | AC-7 instructions widen with `--now`/`--window-days` onto existing rows and forbid recording an empty run as passing |
| OQ-4 | bigint instant values above `Number.MAX_SAFE_INTEGER` lose precision on the merged `Number()` conversion | Such values also exceed the SQLite date range → land in the skip set; no live evidence any such value exists | Unchanged merged behaviour; recorded here for the US-18 author; no code change this story |
| OQ-5 | ADR-6 is still `proposed` | the bind-mount half of US-17/AC-8 stays gated (US-24 Out of scope says the same) | US-24/AC-7 closes only the data half, per the sprint's exit condition wording |

## Change log

| Change | Reason |
|---|---|
| Initial version | US-24 design from the approved story, the merged US-17 code/tests, the 2026-12-28 owner-run record (defects 1–2), sprint-5's start-gate semantics; owner decisions this design pass: parts-returning parser with a delegating facade, and two optional numeric stdout suffixes for reportability |
