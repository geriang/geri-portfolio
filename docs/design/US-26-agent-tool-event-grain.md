# Design: US-26 — The Agent-tool event grain (finer-grained derived ids with an aggregation fold)

Status: approved

## Story and traceability

- Story: `docs/product/stories/US-26-agent-tool-event-grain.md` (Status: approved), sprint-6, Type: backend, UX needed: no, Design needed: yes.
- **Component: "Tool adapters"** — the row of the architecture Components table (`docs/architecture/architecture.md`: "Tool adapters | Owner's machine, backend package | Read one tool's local logs or database; emit normalised usage events; drop any prompt or response text before returning"). The table carries no `CMP-<n>` IDs, so the row is cited by name (US-17 OQ-7 / US-24 precedent). No new component, no new inter-component dependency, no new data store, no deployment change, and — decisively for this story's stop rule — **no `usage_event` key or schema change** (the story would stop and raise ADR-3 feedback; the settled route does not need one).
- FR: FR-2 (daily token shading honest), FR-6 (published totals honest), FR-12 (each usage unit recorded with date/tokens/model/task), FR-17 (no double counting on repeat/overlap).
- BR: BR-1 (no prompt/response content — the fold tally and every new message carry counts only), BR-4 (one fixed time zone — no aggregation crosses an `Asia/Singapore` day boundary; AC-2's pins).
- NFR: NFR-5 (privacy — the marker bait rides the folded rows' task-like column), NFR-7 (idempotency — re-run/overlap and the growing pair), NFR-10 (≥ 80 % coverage on the two modules, gates already in `backend/jest.config.js`; merged suites pass unchanged except the merge-pinned assertions), NFR-11 (`Asia/Singapore` midnight correctness, ±1 s pins).
- ADR: ADR-3 (accepted — the derived-id merge limit this story settles, `UNIQUE (tool, source_id)`, the one-line numeric summary + exit code); ADR-6 (**accepted** — the owner's Status edit on main, 2026-12-29, wording synced by PR #74; copy-before-read for the AC-7 Manual pass over both deployment copies).
- Depends on merged: US-17 (adapter + mapping modules), US-24/US-25 (instant contract, skip/signal machinery, `deriveSourceId` as the current row-mapping contract). This design **supersedes** the "last row read wins" merge semantics and the 2-part `deriveSourceId` basis recorded in `docs/design/US-17-agent-tool-adapter.md` §Row mapping (the `id` column row), §"Why the per-session-per-model row is the event grain", its `ses_dup` risk/fixture rows, and the step-4 merge of `docs/design/US-24-agent-tool-instant-import.md` §Design; those two files carry the paired US-26 marker edits of this same pass (US-24/US-25 start-gate precedent).
- Owner decisions taken for this design (2026-12-29, this design pass, via the design interview): (1) route (b) — finer-grained events with the widened derived-id basis, including fold-summing same-basis rows so no row's tokens are ever lost; (2) a source row whose value in a basis column is NULL or otherwise unusable is **imported with that column omitted from the basis** (never skipped) — its possible fold is preserved (summed) and made visible by the numeric tally.

## Analysis

Based on: `agent/plan-sprint-6` at `237442d` (the working tree was fast-forwarded to `origin/main`; `main` itself is checked out in another worktree — the US-17/US-24 design Analysis precedent). The delta was the merge commit of this branch's own planning PR; `git diff --stat HEAD origin/main` was empty before the fast-forward, so no code content changed.

### The defect, mechanically

The live Agent-tool usage table's grain is `(session, model, billing-like, task-like)`: the 2026-12-29 probe census (`docs/product/sprints/sprint-5.md` §Manual gate records, mirrored in `docs/specs/us-25-agent-tool-epoch-seconds.md` §Progress log task 9) found 29 rows collapsing to 9 `(session, model)` pairs on deployment one and 31 to 13 on deployment two, all rows in-window — the fold, not the window, explains the gap. Mechanically: `mapRow` builds `sourceId = nonEmpty(row.id) ?? deriveSourceId(sessionId, model)` (`agentToolMap.ts:507`), and the adapter's read loop keeps a `Map<sourceId, record>` in which **the last row read wins** (`agentToolAdapter.ts:374-415`). The live tables carry no usable natural `id` column (the US-25 records' yielded rows were all `derived:`), so every row that shares a pair with an earlier row is dropped with its tokens unaccounted.

### Domain concepts and responsibilities (US-26 additions)

| Concept | Responsibility | Owner module |
|---|---|---|
| Derived-id basis | The identity a derived event is keyed on: the merged `tool + sessionId + resolved model`, **plus an ordered `b=<billing>` segment and `t=<task>` segment** taken from the already-resolved billing-like (`provider` role: `provider`/`provider_id`/`billing_provider`) and task-like (`task` role: `task`/`task_type`/`kind`) columns. Tokens, counters and instants stay excluded (the merged stability rule), so a row that only grows keeps its id and updates in place (FR-17/NFR-7). | `agentToolMap.ts` (edit) |
| Basis normalization | Canonical form of a basis value: trimmed, case-folded string; usable only when a string with non-blank trimmed content. Whitespace/case drift is absorbed; any other value change is a new identity (drift rule pinned in §Patterns and Risks). | `agentToolMap.ts` (new `deriveGrainSegment`) |
| Aggregation fold | When two in-window rows arrive with the same full basis (e.g. both basis columns NULL or blank), they become ONE event whose `input_tokens`/`output_tokens` are the **sums** of both rows, whose instant is the later activity, whose drift booleans are OR-ed, and whose non-summed fields (`prompt_count`, `metadata`, preset `taskType`) take the last row read. No row's tokens are ever lost again. | `agentToolMap.ts` (new `foldMapped`, pure) |
| Fold tally | A numeric, marker-free count of rows consumed by the fold during one `readEvents` call, reported on the one-line summary as the success-only suffix `rows_folded=<n>` — so a host pass can reconcile source rows against yielded events without extra probes (AC-5, AC-7). | `agentToolAdapter.ts`, `runImport.ts`, `cli.ts` (additive) |

Reused as-is (not redefined, not weakened): the whole instant contract of US-24/US-25 (`toInstantParts`, both magnitude paths, skip-with-signal, whole-column fail-closed rule), `resolveSourceSchema`/`buildSourceQuery` (the basis consumes the already-resolved `provider`/`task` roles — no new role, no new SELECT column), `resolveModel`/`resolveTokens`/`resolvePromptCount`/`toMetadata`/`resolveTaskType`, the natural-id bypass (`nonEmpty(row.id) ?? …`), the Unit of Work (`upsertUsageEvents`, one transaction), `UNIQUE (tool, source_id)` (unchanged — see §Data model), `sanitizeRunError`, `describeRow`/`describeValue`, the duck-typed counter pattern (US-23/24/25), the exit-code contract.

**Prompt-count honesty is untouched.** This story does not change prompt-count semantics: `prompt_count` keeps its current per-row value (the resolved count column, else the defaulted 1 — US-17 §prompt_count decision), and a folded row carries the **last row read's** `prompt_count` (never a sum of it). Summing `api_call_count` across the rows the grain folds is US-27's story (backlog US-27 row); US-27 now has a settled grain to build on, per the story's Dependencies. Consequently AC-1's sums are **token sums** only.

### Why finer-grained events, not per-pair sums (the settled route, decision D-G1)

The story left the route open; the requirements settle it. Route (a) — keep `deriveSourceId(session, model)` and emit one summed event per pair — must attribute its single event (one `occurred_at_utc`, one `day_local`) to one day:

- Summing a pair's rows into one event regardless of day moves the 23:59:59-row's tokens onto the 00:00:00-row's day — AC-2's "each row's tokens land on the `day_local` derived from its own instant — no aggregation crosses a local day boundary" fails by construction (the fixture's own `ses_cross` shape proves the straddle exists).
- The only way to keep the sums on the right days is to put `day_local` into the id basis — but instants are volatile (rows grow), so a session whose last activity crosses local midnight between daily runs would hash to a **new** id while the previous day's summed event lingers: one tool row, two events, tokens counted twice (FR-17/NFR-7 violated — the exact failure the merged stability rule exists to prevent).
- Folding per pair also folds the task column's distinctions into one `task_type`, degrading FR-9's task splits for this tool.

Route (b) — finer-grained events keyed on a wider basis naming the billing-like and task-like columns — keeps every row's own instant (one row, one day: AC-2 holds per row, nothing aggregates across the boundary), keeps each row's own task value feeding ADR-4 classification before the event is built (task splits preserved), and keeps `UNIQUE (tool, source_id)` sufficient (no schema change, so the story's stop rule never fires). The owner's residual worry about route (b) — id sensitivity to drift in the basis columns — is pinned with explicit normalization and reconciliation rules (§Patterns, Risks, OQ-2), and the owner chose route (b) in the design interview, with the fold-sum (D-G4) closing its "collision loses tokens" corner: with tokens summed, even rows the source distinguishes only through columns the adapter cannot see contribute their tokens exactly once (AC-1's exact-once holds unconditionally for tokens; the tally makes the residual granularity loss visible).

For the probe shapes: deployment one's 29 rows are unique on `(session, model, billing, task)` (that IS the table's key), so all 29 become events, `rows_folded` is absent (0), and the per-day totals equal the tool's own view — the under-reporting (20 and 18 rows' tokens never yielded) is gone without any probe-visible fold.

### Existing code to reuse (no reimplementation)

| Reused | From | Role in this story |
|---|---|---|
| `deriveSourceId` (hash, `derived:` prefix, 32-hex truncation) | `agentToolMap.ts:454-458` | the widened basis reuses the same hash shape; **no usable segment → byte-identical merged hash** (keeps the US-17/24/25 id pins green, AC-6) |
| `provider`/`task` roles + candidate chains | `agentToolAdapter.ts:79-98` | the basis columns are already resolved and selected; no new role, no new SELECT column, no schema-resolution change |
| `bySourceId`/`signalsBySourceId` merge loop | `agentToolAdapter.ts:377-416` | the collision branch becomes the fold call + tally; ordering (`ORDER BY u.rowid ASC`) already makes the fold deterministic |
| `signalsBySourceId` post-loop tally | `agentToolAdapter.ts:430-448` | unchanged; it now reads the folded entry's OR-ed flags (one count per yielded event, the US-17 Deviation-4 merge-aware discipline) |
| `modelFallbackCount`/instant-signal duck-typed sums | `runImport.ts:182-207` | template for the `rowsFolded` sum (adapters without the counter contribute 0) |
| optional success-only `> 0` suffixes | `cli.ts:134-174` | template for ` rows_folded=<n>` appended last (opencode line byte-identical → `tests/cli.test.ts` stays green unmodified) |
| `resolveFixtureInstant`/`mergeKey` derivation pattern | `tests/fixtures/agentToolDb.ts` | the new facts are derived from the rows the builder wrote; the new pairs are additionally pinned with literal values in tests so the mirror-parser cannot grade itself |
| `scanForMarkers`, snapshot/query helpers | `tests/agentToolImport.test.ts` | AC-5 byte scan and the AC-3/AC-4 snapshots reuse them |

### Impact analysis (files and modules affected)

| File | Change |
|---|---|
| `backend/src/import/adapters/agentToolMap.ts` | edit — `GrainExtra`, `deriveGrainSegment`, widened `deriveSourceId` (third, optional parameter; 2-arg contract byte-compatible), pure `foldMapped`, `mapRow`'s derived-id call |
| `backend/src/import/adapters/agentToolAdapter.ts` | edit — `foldedRowCount` (declaration, per-call reset, collision increment), the merge branch calls `foldMapped`, comment updates |
| `backend/src/import/runImport.ts` | edit (additive only) — `ImportRunSummary.rowsFolded`, fourth duck-typed sum; window/UoW/upsert/run-row logic untouched |
| `backend/src/import/cli.ts` | edit (additive only) — `summaryLine` appends the fourth optional success-only suffix ` rows_folded=<n>` last; flag parsing and exit codes untouched |
| `backend/tests/fixtures/agentToolDb.ts` | edit — the `ses_grain` five-row pair, the `ses_straddle` three-row pair, the `ses_dup` basis-column marker bait, `mergeKey` widened to mirror the basis, `GRAIN_FACTS`/`STRADDLE_FACTS`, `expectedFolded` fact, `ExpectedRow.billing/task` for derived lookups, flipped `ses_dup` EXPECTED_ROWS fact |
| `backend/tests/agentToolMap.test.ts` | edit — smoke facts; new units for `deriveGrainSegment`, the widened `deriveSourceId` (stability, distinctness, normalization, legacy byte-parity) and `foldMapped`; confined to grain-related assertions (AC-6) |
| `backend/tests/agentToolAdapter.test.ts` | edit — `foldedRowCount` tests (canonical count = `expectedFolded`, per-call reset, natural-id collision on a hand-built db, fail-closed rules unaffected); no merged assertion removed |
| `backend/tests/agentToolImport.test.ts` | edit — the merged-pinned count/regex assertions named in the spec task list + new describes for AC-1 sums, AC-2 straddle, AC-3 growing pair, AC-4 distinct-id pin, AC-5 CLI tally + byte scan; `tests/cli.test.ts` stays **unmodified** |
| `docs/design/US-17-agent-tool-adapter.md` | paired start-gate update (this pass) — US-26 markers on the derived-id basis rows, the `ses_dup` limit rows, change log |
| `docs/design/US-24-agent-tool-instant-import.md` | paired start-gate update (this pass) — US-26 markers on the read-loop step-4 merge, the counter/suffix set, change log |
| this design + `docs/specs/us-26-agent-tool-event-grain.md` | new |

Untouched: `types.ts`, `normalize.ts`, `adapter.ts`, `classifier.ts`, `dayLocal.ts`, `taskRules.ts`, `modelNormalise.ts`, `activityDb.ts` (the schema — including `UNIQUE (tool, source_id)` — is exactly what the settled route keeps sufficient), `sourceCopy.ts`, `backend/jest.config.js` (both coverage gates already exist), `backend/config/task-rules.json`, `backend/package.json`, `tests/cli.test.ts` and every other US-2/US-3/US-23 test file, dependencies/lockfile, `docs/requirements/`, `docs/architecture/`, `docs/product/`, `docs/ux/`.

### Coupling and cohesion notes

- The pure/fetch boundary is preserved: `deriveGrainSegment` and `foldMapped` are pure (no `fs`, no SQLite) and live in the mapping module beside `deriveSourceId`; the adapter keeps only the *when* of the fold (collision detection) and the tally. `runImport` still knows no tool names — the new counter rides the same duck-typed interface as the other three.
- One decision site for the basis: only `deriveSourceId` builds the hash input; `mapRow` passes the raw `row.provider`/`row.task` values and normalization happens inside. The builder's `mergeKey` imports `deriveGrainSegment` rather than re-implementing it, so builder facts and adapter ids cannot drift apart.
- The fold has exactly one call site (the adapter's collision branch); `foldMapped` refuses mismatched ids defensively, so a future second call site cannot silently cross-fold events.
- No coupling is added to opencode: its adapter and `tests/cli.test.ts` are untouched, and the absence of `foldedRowCount` on it means `rowsFolded` sums to 0 and its summary line stays byte-identical (AC-5's regression gate).

### Risks

| Risk | Mitigation |
|---|---|
| **Basis-column drift**: the tool rewrites a billing/task value between runs → new derived id, the stale twin lingers (no delete path; window re-reads never delete) | Normalization (trim + case-fold) absorbs the benign drift classes; the residual is the ADR-3-family accepted trade-off for tools without stable ids (mirrored in the architecture's "Duplicate or merged records" risk). The US-17 OQ-4 aggregate-approximation note applies; detection = owner reconciliation (AC-7 probe: probe-side row/pair counts against `usage_event` rows per tool/model). If the owner observes drift twins on live data, removal policy is ADR-3/architect feedback, not this story's |
| The live billing/task columns' physical names fall outside the candidate chains → both roles resolve absent → uniform (omitted) segments → each pair becomes ONE event (fold-summed) | Tokens are still exact (fold-sum preserves them — AC-1 holds); only event granularity degrades. Detection: `rows_folded` > 0 on the AC-7 pass against a probe whose distinct-`(session, model)` count is smaller than the row count; the AC-7 probe records the table's **column names** (`PRAGMA table_info` prints names — names are nameable, values are not) so the chains can be extended later (candidate-chain edits are design-side, US-27-precedented) |
| Same-basis rows that sit on different local days fold all tokens onto the later row's activity day | Inherited limit (the merged design already refuses to split one aggregate row across days without inventing a distribution — US-17 OQ-4). AC-2's fixture rows differ on the basis (like the real key's rows do); AC-7's reconciliation of per-day sums is the tripwire, and a live occurrence is ADR-3 feedback (OQ-3) |
| Fold sum overflowing `Number.MAX_SAFE_INTEGER` | Unreachable at the observed scale (US-25's live rows sum to ~4 × 10⁵ per day, 29–31 rows per deployment); `readNonNegativeInt` still admits only integers, and the sanity-check bulk run bounds it (NFR-3/NFR-14 real sizing stays Manual) |
| A wrong fold silently double-counts on re-read | The fold recomputes from the source rows on every run over deterministic state (`ORDER BY rowid ASC`, sums, MAX instant, OR flags, last-read fields), so AC-3's re-run/overlap/growing-pair snapshots pin 0 change |
| `rows_folded` misread as an error | AC-5 pins it as a number on the success line only (success-only, `> 0`-only, like the three instant suffixes); the spec's Manual task explains the reconciliation arithmetic |
| Suite churn beyond AC-6's confinement | The spec's task list enumerates every pre-existing assertion this design flips (smoke facts, the two literal `events_written` pins, the anchored line regexes, the derived-id lookup call site, the `ses_dup` fact) and a diff-review task gates it |

## Use case

```mermaid
flowchart LR
    owner([Site owner])
    agentNode([Hermes agent])
    dev([Adapter developer])
    subgraph System["US-26 Agent-tool event grain (backend)"]
        uc1(["UC-1 Import every row's tokens once (FR-2, FR-6, FR-12)"])
        uc2(["UC-2 Re-run or overlap without change (FR-17)"])
        uc3(["UC-3 Read the fold tally on the summary line (AC-5)"])
        uc4(["UC-4 Reconcile both deployments on the host (AC-7, Manual)"])
        uc5(["UC-5 Import a row with a NULL basis value (no silent drop)"])
    end
    owner --- uc1
    owner --- uc3
    owner --- uc4
    agentNode --- uc1
    agentNode --- uc2
    dev --- uc5
```

| UC | Actor | Goal | Preconditions | Main flow | Alternative flows | Postconditions | ACs |
|---|---|---|---|---|---|---|---|
| UC-1 | Owner / Hermes agent | Every in-window source row's tokens land exactly once | a copyable Agent-tool database (in tests: the fixture with the `ses_grain`/`ses_straddle` pairs); `ACTIVITY_DB_PATH` set | `npm run import:usage -- --tool agent-tool --db <fixture>` → copy → resolve schema → read rows (rowid ASC) → resolve instant → window → `mapRow` (basis segments from billing/task) → fold or insert per full basis → one upsert transaction → `import_run(success)` → one stdout line incl. `rows_folded=` when rows folded | a row's basis value is NULL/unusable → it is imported with that segment omitted (never skipped); its possible fold is summed and tallied | per-day `SUM(input_tokens)`/`SUM(output_tokens)` equal the row-level sums over every in-window row; no row's tokens missing | AC-1, AC-3, AC-5 |
| UC-2 | Hermes agent | Re-running or overlapping runs change nothing | a completed UC-1 run | re-run the same command, or an overlapping window | a pair's row grows between runs → same derived id, in-place update to the grown sums, one row | `COUNT(*)` and every per-day `SUM` change by 0 | AC-3 |
| UC-3 | Site owner | See that the grain folded (or did not) without a probe | a successful run that folded ≥ 1 row | read the success line's `rows_folded=<n>` suffix | no fold → no suffix (line keeps its pre-US-26 bytes) | rows_seen − rows_folded reconciles against yielded events; opencode line byte-identical | AC-5 |
| UC-4 | Site owner | Confirm both deployments import at their tools' own figures | the fix merged; readable copies of both deployments' databases (copy-before-read per ADR-6) | probe snapshot first (row count, distinct `(session, model)` pair count, row-level per-day token sums from the usage table, column names) → import into a fresh scratch database → exit 0, `events_written > 0` → reconcile imported per-day totals against the probe | fold tally > 0 or totals differing → record the figures and the column names (counts and shapes only) as the grain-feedback record | the 20-/18-row under-reporting measured 2026-12-29 is gone, or the gap is recorded with its explanation | AC-7 (Manual) |
| UC-5 | Adapter developer | A row with an unusable basis value still contributes | a usage row whose billing/task value is NULL, blank, or not a string | `deriveGrainSegment` returns null → segment omitted → row hashed on the narrower basis → fold-sums if it collides | a whole column of such rows behaves like the merged 2-part basis (documented degraded granularity) | row imported and counted in sums; any fold it caused appears in `rows_folded` | AC-1, AC-5 |

## Design

### Components and responsibilities

Everything lives inside the "Tool adapters" component. The importer files ride their US-23/24/25 additive precedent. No new module.

### Interfaces (TypeScript signatures)

```ts
// src/import/adapters/agentToolMap.ts                                — edited (still pure: no fs, no SQLite)

/** The two extra basis columns of a usage row, by ROLE, carrying raw SQLite values.
 *  `billing` is the resolved billing-like column (the `provider` role), `task` the
 *  resolved task-like column (the `task` role). Physical name resolution stays in
 *  resolveSourceSchema; unresolved roles arrive as undefined. */
export interface GrainExtra {
  billing?: unknown;
  task?: unknown;
}

/**
 * Canonical form of one basis value, or null when the value cannot participate
 * (AC-1's fate rule for NULL/unusable basis values: the column is EXCLUDED from
 * this row's basis — the row is still imported). Usable means a string whose
 * trimmed content is non-empty; the returned segment is trimmed and lower-cased,
 * so whitespace and case drift keep the same id. NON-strings (number, bigint,
 * BLOB/Buffer, boolean, object, null, undefined) are NOT coerced with String():
 * hash input must not depend on a value's accidental formatting (a bigint 7, a
 * number 7 and the text '7' would otherwise all hash to '7', and BLOB bytes
 * must never reach a hash input). (decision D-G2/D-G3)
 */
export function deriveGrainSegment(value: unknown): string | null;

/**
 * Widened basis, fixed order:
 *   parts = ['agent-tool', sessionId, model]
 *   b = deriveGrainSegment(extra?.billing); b !== null -> parts.push('b=' + b)
 *   t = deriveGrainSegment(extra?.task);    t !== null -> parts.push('t=' + t)
 *   'derived:' + sha256(parts.join('|'))[0..32]
 * The fixed 'b='/'t=' labels make a billing value and a task value that LOOK
 * alike hash apart, and a row with no usable segment hashes EXACTLY the merged
 * 3-part string — byte-identical to the US-17/24/25 ids (the AC-6 compatibility
 * pin). Basis excludes tokens, counters and instants (the merged stability rule).
 */
export function deriveSourceId(sessionId: string, model: string, extra?: GrainExtra): string;

/**
 * The aggregation fold (decision D-G4): one row sharing a row's FULL basis.
 * Returns a NEW MappedRow (neither input is mutated):
 *   record.sourceId     identical (throws AgentToolMapError naming NO values
 *                                 when they differ — defensive, single call site)
 *   record.model        identical; target's kept
 *   record.inputTokens  target.inputTokens + incoming.inputTokens   (summed)
 *   record.outputTokens target.outputTokens + incoming.outputTokens  (summed)
 *   record.occurredAtUtc the LATER instant (Date.parse compare — order-independent;
 *                                 robust against mixed-offset ISO text)
 *   record.promptCount  incoming's   (last row read; per-row semantics — prompt
 *                                 counting is US-27's story, this story sums TOKENS only)
 *   record.metadata     incoming's   (last row read; same normalized basis, so the
 *                                 classify inputs of folded rows differ only by case/padding)
 *   record.taskType     incoming's preset when set, else target's own
 *   straddlesMidnight, instantTruncated, instantRescaled,
 *   usedPromptCountDefault            logical OR across the two rows
 * target = the row already stored, incoming = the row just read, so "incoming
 * wins" is exactly "last row read wins" (ORDER BY u.rowid ASC — deterministic).
 */
export function foldMapped(target: MappedRow, incoming: MappedRow): MappedRow;

// mapRow (existing, one edited line):
//   sourceId: nonEmpty(row.id) ?? deriveSourceId(sessionId, model,
//                 { billing: row.provider, task: row.task })
// (natural-id rows are untouched; no signature change)
```

```ts
// src/import/adapters/agentToolAdapter.ts                             — edited (source access)
export class AgentToolAdapter implements ToolAdapter {
  /* existing signals unchanged: modelFallbackCount, promptCountDefaultCount,
     skippedRowCount, straddleRowCount, unresolvedInstantCount,
     instantTruncationCount, instantRescaleCount */
  /**
   * US-26 (decision D-G5): rows the read loop FOLDED into an already-seen
   * derived identity during this call (in-window, usable-model rows only —
   * model-skipped and window-excluded rows are tallied by their own signals,
   * not here). Reset at the top of every call; carries no source value
   * (NFR-5). Summed by runImport into ImportRunSummary.rowsFolded and printed
   * by the CLI as the fourth optional suffix (below).
   */
  foldedRowCount = 0;

  /**
   * readEvents loop, in order per row (rowid ASC) — steps 1-3 unchanged
   * (resolve instant -> skip+tally | window check -> continue | mapRow |
   * no-model -> skip+tally). Changed step 4:
   *   const seen = signalsBySourceId.get(sourceId)
   *   seen === undefined -> insert record + MappedRow            (as merged)
   *   else               -> folded = foldMapped(seen, mapped)
   *                        bySourceId.set(id, folded.record)
   *                        signalsBySourceId.set(id, folded)
   *                        foldedRowCount += 1
   * The post-loop signal tally and the whole-column fail-closed rule are
   * untouched — a folded entry is one yielded event counted once, its OR-ed
   * flags honest (the US-17 merge-aware Deviation-4 discipline).
   */
  readEvents(sinceUtc: string, untilUtc: string): RawUsageRecord[];
}
```

```ts
// src/import/runImport.ts — additive only (US-3 file, US-23 duck-typing precedent)
export interface ImportRunSummary {
  /* existing fields */;
  /** US-26: summed adapter foldedRowCount (rows aggregated into an already-seen
   *  derived id). Adapters without the counter contribute 0. Success only. */
  rowsFolded?: number;
}
// success path only, alongside the existing modelFallbacks/instant sums.

// src/import/cli.ts — additive only, inside summaryLine
// after ` instants_rescaled=<n>`, success-only and only when > 0:
//   ` rows_folded=<n>`            // decision D-G5; appended LAST (the US-24
//                                 // D-4 rule: every pre-existing prefix of the
//                                 // line stays byte-identical; opencode has no
//                                 // counter -> its line is unchanged)
```

```ts
// backend/tests/fixtures/agentToolDb.ts — additions (generated data only)
export const GRAIN_SESSION_ID = 'ses_grain';        // the multi-row-pair session
export const STRADDLE_SESSION_ID = 'ses_straddle';  // the straddling-pair session
/** One AC-1 fact: a source row with its basis values and expected stored shape. */
export interface GrainRowFact {
  label: string;                 // test-visible name; NOT stored (id column is NULL)
  sessionId: string;
  model: string;                 // the stored model the row resolves to
  billing: string | null;        // value written to the billing-like column
  task: string | null;           // value written to the task-like column
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
  dayLocal: string;
  taskType: string;
  sourceId: string;              // derived via the widened deriveSourceId — single source of truth
}
/** Five rows, one (session, model) pair, mirroring the 2026-11-26/2026-12-29
 *  deployment shape (rows per pair differing on the key's billing/task columns). */
export const GRAIN_FACTS: readonly GrainRowFact[];
/** Three rows, one pair, one instant per side of local midnight, ±1 s pins. */
export const STRADDLE_FACTS: readonly GrainRowFact[];

export interface AgentToolFixtureInfo {
  /* existing facts */;
  /** US-26: in-window usable rows the settled grain folds (canonical: 1 —
   *  the ses_dup pair; derived from the written rows, never hand-copied). */
  expectedFolded: number;
}
export interface ExpectedRow { /* existing fields */
  /** US-26: basis values of a derived-id row, for source-id lookup in tests. */
  billing?: string | null;
  task?: string | null;
}
```

### The two canonical pairs (fixture contract — pinned values)

**`ses_grain` (AC-1, AC-3, AC-5): one `(session, model)` pair with five named rows.** Session row via `mkSession('ses_grain', { workingDirectory: AGENT_FIXTURE_DIRS.delta })` (agent null → no ADR-4 rule fires). The `model` column of all five rows carries the provider-bearing name **`acme/llm-omega`** — it already contains a `/`, so `resolveModel`'s provider join never fires and the billing column is *pure basis* (two rows with different billing values keep the same stored model; only the `b=` segment separates them — exactly what the probe found in the live key). `id` column NULL on all five (derived ids under test); `task`/`request_count`/instants generated:

| label | billing (`provider` column) | task (`task` column) | input | output | request_count | time_updated (UTC) | time_created (UTC) |
|---|---|---|---|---|---|---|---|
| `u_grain_aa` | `prov-a` | `mode-a` | 110 | 210 | 1 | `2026-11-26T10:00:00Z` | 30 min earlier |
| `u_grain_ab` | `prov-a` | `mode-b` | 120 | 220 | 2 | `2026-11-26T10:30:00Z` | 30 min earlier |
| `u_grain_ba` | `prov-b` | `mode-a` | 130 | 230 | 3 | `2026-11-26T11:00:00Z` | 30 min earlier |
| `u_grain_bb` | `prov-b` | `mode-b` | 140 | 240 | 1 | `2026-11-26T11:30:00Z` | 30 min earlier |
| `u_grain_nn` | `NULL` | `NULL` | 150 | 250 | 2 | `2026-11-26T12:00:00Z` | 30 min earlier |

All five rows are distinct bases (AC-1: every row yields; the pair's day 2026-11-26 sums are `input 650 / output 1150` — asserted in-test as row-by-row totals, not as a hand-copied literal only). `u_grain_nn` is the fate-rule row: no usable segment → merged 3-part hash, still distinct (its model has no twin in the fixture) — and it is the row the AC-3 growing-pair test grows (`UPDATE … SET input_tokens = 999, output_tokens = 1999 WHERE session_id='ses_grain' AND model='acme/llm-omega' AND task IS NULL`, then re-run: same `source_id`, one row, grown sums, `COUNT(*)` unchanged). Task values `mode-*` are outside `config.taskTypes` and name no rule keyword → `task_type = 'Uncategorised'` (FR-14). Marker bait goes into the content columns like every fixture row; the billing/task values are generated non-marker constants (basis values are hash inputs, never stored).

**`ses_straddle` (AC-2): one pair straddling `Asia/Singapore` midnight.** Session row via `mkSession('ses_straddle', { workingDirectory: AGENT_FIXTURE_DIRS.alpha })`; all three rows share `model = 'llm-psi'`, `provider = NULL`, distinct `task` values (the basis — without it the rows would fold onto one day, which is precisely what AC-2 forbids):

| label | task | input | output | request_count | time_updated (UTC) | local instant (SGT) | day_local |
|---|---|---|---|---|---|---|---|
| `u_strad_start` | `mode-a` | 7 | 14 | 1 | `2026-11-25T16:00:00Z` | 2026-11-26 00:00:00 | `2026-11-26` |
| `u_strad_eve` | `mode-b` | 8 | 16 | 1 | `2026-11-26T15:59:59Z` | 2026-11-26 23:59:59 | `2026-11-26` |
| `u_strad_morn` | `mode-c` | 9 | 18 | 1 | `2026-11-26T16:00:00Z` | 2026-11-27 00:00:00 | `2026-11-27` |

Exactly on the boundary (within ±1 s), and the pair's rows sit on two different UTC dates (`2026-11-25` / `2026-11-26`) as AC-2 requires. Per-day expectations for this pair: `2026-11-26 → 15/30`, `2026-11-27 → 9/18`, computed in-test from the three rows.

**`ses_dup` (the fold pin, AC-1/AC-5).** The existing pair becomes the named fold: both rows get the **same** task-like column value `internal-${AGENT_FIXTURE_MARKER}-mode` (the marker bait inside a folded row's non-token value, per AC-5; same value on both → same basis → still one fold) and keep no billing value. Their `EXPECTED_ROWS` fact flips from the merged last-wins values (`input 80 / output 90`, US-17's "later of the two rows wins") to the **fold sums**: `input 90 / output 110` (`10+80`, `20+90`), `prompt_count 5` (last-read row's value — per-row semantics kept), new `occurredAtUtc` pin `2026-11-26T06:00:00Z` (the later instant), `taskType 'Uncategorised'` unchanged. Canonical `expectedFolded` = 1; `readEvents` yields `expectedEvents` records with `foldedRowCount === info.expectedFolded`.

Canonical fixture facts after this contract (the smoke-test re-pin): `usageRows 23 → 31`, `sessions 18 → 20`, `inWindowRows 20 → 28`, `expectedSkipped 1`, `expectedEvents 19 → 27`, `expectedFolded 1` (new), `expectedTruncated 2`, `expectedRescaled 2`, `expectedUnresolved 0`. Canonical success line tail: `… model_fallbacks=1 instants_truncated=2 instants_rescaled=2 rows_folded=1`; derived-id rows 2 → 10; the `ses_epoch`-deleted run shifts `events_written 17 → 25` (tail `… instants_truncated=1 rows_folded=1`); the `days=` list is unchanged (`2026-11-24,2026-11-26,2026-11-27` — both new sessions land inside it). `mergeKey()` in the builder widens to `${sessionId}|${model}` + `|b=<seg>` + `|t=<seg>` (segments via the imported `deriveGrainSegment`), so `expectedEvents`/`expectedFolded` are derived from the rows physically written. Variant interactions: `allInstantsUnusable` yields nothing → `expectedFolded 0`; `allEpochSeconds` rewrites the new rows' instants too (fold unchanged at 1, both folded rows rescale → OR gives one rescaled yielded event); `withBadRows`/`withBadInstants` add rows in their own sessions (fold stays 1).

### Patterns

| Pattern | Problem it solves here | Where applied | Alternatives considered | Consequences |
|---|---|---|---|---|
| **Aggregation fold** (keyed reduce over the read stream) | two source rows under one derived identity must each contribute exactly once — the merged last-read-wins merge deleted one row's tokens (the defect) | `foldMapped` + the adapter's collision branch | last-read-wins (rejected: the defect itself — 20/18 rows' tokens lost per deployment); skip+signal the colliding row (rejected by the owner this pass: its tokens are valid — dropping re-creates the under-reporting); per-pair summed event with the day in the id (rejected: breaks FR-17's growing-row in-place update — D-G1) | tokens exact under any source-key shape; granularity distinctions must ride the basis; the fold is deterministic (rowid ASC, sums, MAX instant, OR flags, last-read fields) and therefore re-run-stable |
| **Canonicalization** (normalized hash segments) | basis columns carry drift-prone labels; raw-value hashing splits one identity over whitespace/case; `String()` coercion hashes accidental formatting and BLOB bytes | `deriveGrainSegment` (trim + case-fold; string-only) | raw trimmed value (rejected: case drift splits ids); `String(value)` (rejected: `7`, `7n`, `'7 '` collide; BLOB bytes must not reach a hash input); skipping the row (rejected by owner: see above) | benign drift absorbed; a genuine value change is a NEW identity → stale twin lingers (documented, OQ-2; reconciliation is the tripwire) |
| Facade / backward-compatible widening | the merged 2-arg `deriveSourceId` is pinned by US-17/24/25 tests and by the merged hash contract AC-6 keeps green | `deriveSourceId(sessionId, model, extra?)` — no usable segment → the exact merged hash | changing the basis unconditionally (rejected: would churn every derived-id pin, exceeding AC-6's confinement); a second function (rejected: two decision sites for one identity) | one identity decision site; the legacy contract is byte-compatible, not approximated |
| Observer counters + duck-typed aggregation (continued from US-23/24/25) | `runImport`/`cli` must report the fold without knowing tools | `foldedRowCount` → `rowsFolded` → success-only ` rows_folded=<n>` appended last | a typed signal registry (rejected: new coupling into US-3 machinery); putting the tally in `import_run` (rejected: no column, and AC-5 pins the success line) | opencode line byte-identical (`tests/cli.test.ts` unmodified); owner reads all numbers off one line |
| Guard clause / fail closed (continued) | a defensive misuse of the fold must not silently cross-fold events | `foldMapped` throws `AgentToolMapError` (naming no values) on mismatched ids; `readEvents`'s unparseable-window guard unchanged | folding whatever arrives (rejected: a future second call site could merge distinct events silently) | one call site + a loud guard |
| Strategy + Registry, Composition Root, Unit of Work, candidate chain (continued from US-2/3/17) | unchanged | unchanged | — | the fold is an adapter-internal detail; the importer machinery stays tool-agnostic and atomic |

## Diagrams

### Class diagram — new and edited types

```mermaid
classDiagram
    class AgentToolMap {
        <<existing module edited>>
        +deriveSourceId(sessionId model extra?) string
        %% deriveGrainSegment returns the normalized segment string, or null
        %% when the value cannot participate (stringOrNone below).
        +deriveGrainSegment(value) stringOrNone
        +foldMapped(target incoming) MappedRow
        +mapRow(row session config) MappedRow
    }
    class GrainExtra {
        <<new>>
        +billing: unknown
        +task: unknown
    }
    class MappedRow {
        <<existing>>
        +record: RawUsageRecord
        +straddlesMidnight: boolean
        +usedPromptCountDefault: boolean
        +instantTruncated: boolean
        +instantRescaled: boolean
    }
    class AgentToolAdapter {
        <<existing edited>>
        +foldedRowCount: number
        +readEvents(sinceUtc untilUtc) RawUsageRecord[]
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
    AgentToolMap ..> GrainExtra : basis segments
    AgentToolMap ..> MappedRow : mapRow and foldMapped produce
    AgentToolAdapter ..> AgentToolMap : foldMapped on id collision
    RunImport ..> AgentToolAdapter : sums foldedRowCount
    Cli ..> RunImport : prints optional rows_folded suffix
```

### Sequence diagram — the read loop with the fold (main flow)

```mermaid
sequenceDiagram
    participant R as runImport.ts
    participant A as AgentToolAdapter
    participant M as agentToolMap.ts
    participant D as activityDb.ts
    R->>A: readEvents(since, until)
    A->>A: reset signals incl foldedRowCount
    loop each row, rowid ASC
        A->>M: resolveInstantParts / window (unchanged)
        A->>M: mapRow(row, session, config)
        M->>M: deriveSourceId(sessionId, model, billing+task)
        M-->>A: MappedRow (or null: skipped)
        alt id already seen this read
            A->>M: foldMapped(seen, mapped)
            M-->>A: summed sums, later instant, OR flags
            A->>A: store folded entry, foldedRowCount plus 1
        else first time
            A->>A: store record and MappedRow
        end
    end
    A->>A: post-loop signal tally (OR-ed flags, once per event)
    A-->>R: RawUsageRecords, one per distinct full basis
    R->>D: upsert in one transaction (UNIQUE tool, source_id)
    R-->>R: rowsFolded sum, cli prints rows_folded on success
```

### Activity diagram — the basis and fold decision per row

```mermaid
flowchart TD
    s0(["In-window, usable-model row"]) --> n1{"Natural id column usable?"}
    n1 -- "Yes" --> nat["sourceId = natural id (unchanged)"]
    n1 -- "No" --> b1{"Billing-like value usable string?"}
    b1 -- "Yes" --> b2["segment b= trim+casefold"]
    b1 -- "No (NULL or non-string)" --> b3["segment omitted (import anyway, D-G3)"]
    b2 --> t1{"Task-like value usable string?"}
    b3 --> t1
    t1 -- "Yes" --> t2["segment t= trim+casefold"]
    t1 -- "No" --> t3["segment omitted"]
    t2 --> der["derived: plus sha256 of the joined basis (merged hash when no segment)"]
    nat --> seen{"sourceId already yielded this read?"}
    der --> seen
    seen -- "No" --> ins(["Store row, tally 0 folds"])
    seen -- "Yes" --> fold["foldMapped: token sums, later instant, OR flags, last-read fields"] --> tally(["Store folded row, foldedRowCount plus 1"])
```

### Use-case view

Drawn in §Use case (flowchart). ER: no delta — see §Data model.

## Data model

**No schema delta — this is the design's confirmation of the story's stop rule.** `usage_event` keeps the US-2 DDL exactly: same columns, same `CHECK`s, same `UNIQUE (tool, source_id)` upsert key, same two day indexes; `import_run` keeps `started_at/finished_at/status/events_seen/events_written/error`. The finer grain is expressed entirely through the *value* of `source_id` (a wider hash basis) and the fold, so ADR-3 stays untouched and the story never stops. Data-affecting facts of the change, for the owner's reconciliation:

- The Agent-tool `source_id` values change (wider basis) for rows carrying usable billing/task values → the first host run **after merge** inserts new rows next to the old merged-grain rows for the same window unless run into a fresh scratch database. The AC-7 task therefore runs against a **fresh scratch** `activity.db` (the US-24/US-25 host-pass pattern), and re-importing into a database holding pre-US-26 rows is explicitly not the pass's shape. The backfill/reclassification of published history from merged-grain rows to settled-grain rows is US-15/owner territory, recorded in OQ-4.
- `events_seen`/`events_written`/`import_run` keep their merged meanings (yielded records post-fold; the fold tally is a separate number, so rows_yielded = rows_yielded_distinct and `rows_folded` explains the row→event relation: source rows yielded usable = `events_seen` + `rows_folded` for the run's window).
- No new column, no migration, no backfill in this story; stored data grows from 22 to ~60 rows across both deployments (still 3+ orders of magnitude inside NFR-2's modeled shape).

## Error handling and edge cases

| Case | Behaviour | Verified by |
|---|---|---|
| Billing/task column value NULL, blank, whitespace-only | `deriveGrainSegment` → null → segment omitted; **row is imported** (owner decision, AC-1's fate rule); if the narrower basis collides, the fold sums and the tally counts it | map units + import test (`u_grain_nn`) |
| Billing/task value non-string (number, bigint, BLOB, boolean, object) | same fate as NULL — never `String()`-coerced into the hash | map units |
| Billing/task values differing only by case/padding between runs or between foldable rows | same normalized segment → same id (drift absorbed) | map units |
| Billing value equals a task value (`b=x` vs `t=x`) | distinct bases (labeled segments) — never collide | map units (AC-4 distinctness) |
| Row with no usable segment at all | hashes the exact merged 3-part basis → **byte-identical id to US-17/24/25** | map unit (AC-6 compat pin) |
| Two rows share the full derived id | one event: tokens summed, later instant (`Date.parse` — order-independent, mixed-offset-safe), `prompt_count`/`metadata`/preset from the last-read row, drift booleans OR-ed; `foldedRowCount += 1` | `foldMapped` units + adapter test (`ses_dup`: 90/110, 06:00, prompt 5) |
| Two rows share a **natural** id | same fold path (natural-id duplicates are the tool writing one identity twice) | adapter test (hand-built db) |
| `foldMapped` handed two different ids | `AgentToolMapError`, message names no values (defensive — one call site) | map unit |
| Fold inputs mutated by mistake | `foldMapped` returns a new object; inputs are left untouched | map unit (freeze-style check) |
| Growing pair between runs (tokens increase; instant may move) | basis excludes tokens/counts/instants → same id → in-place update with grown sums; one row (`COUNT(*)` unchanged) | import test (`u_grain_nn` grown via source UPDATE, re-run) |
| Straddling pair (AC-2) | rows differ on the basis (like the live key's rows) → each event lands on its own `day_local`; no aggregation crosses the boundary | import test (`ses_straddle` facts) |
| Fold sum overflow | unreachable at observed scale; `readNonNegativeInt` still requires integers; bulk sanity run bounds memory (merged) | assumption recorded; no unit (documented unreachable) |
| Re-run / overlapping window | fold recomputed deterministically → `COUNT(*)` and every per-day `SUM` (input, output, prompts) change by 0 | import snapshot tests (AC-3) |
| Post-run uniqueness | every yielded event satisfies `UNIQUE (tool, source_id)`; post-run query pins `COUNT(*) = COUNT(DISTINCT tool || source_id)` (upsert never silently folds two yielded events — `result.seen === result.written`) | import test (AC-4) |
| Whole-column fail-closed instant rule, skip-with-signal, model skip | untouched — the fold sits strictly downstream of the instant/window/model gates; those counters keep their own bases (rows read / yielded) | adapter suite unchanged (regression) |
| opencode runs (no `foldedRowCount` on that adapter) | `rowsFolded` sums to 0 → no suffix → line byte-identical; `tests/cli.test.ts` unmodified | US-3 suite as regression gate (AC-5) |
| Fold tally on a failed run | absent — the suffix is success-only; failed lines keep the merged shape | import test (AC-5) |

## Security and privacy

- The fold tally and every new/edited message carry **counts only**: no basis value ever appears in the summary line, `import_run.error` (which the CLI echoes to stderr, so the numeric-only rule matters there), any thrown message, or any stored artifact. `deriveGrainSegment` values feed only the sha256 hash input — one-way, never recoverable, never stored (`usage_event` has no basis column; the schema allow-list test stays the standing gate).
- AC-5's marker bait sits in the folded rows' **task-like column** (a value that, per US-17's security section, is an ADR-4 rule input with no column of its own): the byte scan proves it appears in no printed line, no `import_run.error`, and no `activity.db` byte including `-wal`/`-shm` sidecars. The `foldMapped` mismatch-guard message names no values.
- The instant contract, skip/fail-closed rules, `describeRow`/`describeValue`, `sanitizeRunError`, copy-before-read, the never-selected content columns and the brace guard are all unchanged; the SELECT gains no column (billing/task were already selected for the classifier/model).
- Tool names stay aliased (Agent-tool / Chat-tool) in every tracked file; fixtures are generated data only; AC-7 reports counts and shapes only — never raw values, never paths.

## Test strategy

| Level | What | Mocked | Verifies |
|---|---|---|---|
| Unit (pure, `tests/agentToolMap.test.ts`) | `deriveGrainSegment` (usable string trimmed/case-folded; NULL/blank/non-string → null); `deriveSourceId` (2-arg hash byte-identical to merged; segments appended in fixed `b=`/`t=` order; case/whitespace equality; `b=x` ≠ `t=x`; distinctness matrix over quadruples — AC-4's unit half); `foldMapped` (token sums, later instant incl. mixed-offset strings, last-read `prompt_count`/metadata/preset, OR-ed booleans, non-mutation, mismatched-id throw); `mapRow`'s derived-id call site; merged pins kept: the existing 872–892 describe, the `mapRow` merge-limit units, the US-24/25 pin units — all unmodified | nothing | AC-1 (rule layer), AC-3 (stability layer), AC-4, AC-6 |
| Unit (source access, `tests/agentToolAdapter.test.ts`) | canonical run `foldedRowCount === info.expectedFolded` (1) and reset per call; hand-built natural-id duplicate folds; folded record carries summed tokens; fail-closed/skip counters unaffected by the fold; smoke-fact updates only in the lines the new rows shift | nothing | AC-1, AC-5 (counter layer), AC-6 |
| Integration (`tests/agentToolImport.test.ts`) | (a) AC-1: the five `ses_grain` rows stored under `GRAIN_FACTS[*].sourceId`, per-day `GROUP BY day_local` `SUM(input_tokens)`/`SUM(output_tokens)` equal in-test row-by-row totals over every in-window row of the pair; (b) AC-2: the `ses_straddle` facts (`2026-11-26 → 15/30`, `2026-11-27 → 9/18`, ±1 s boundary rows on two UTC dates); (c) AC-3: same-window re-run + overlapping shifted window snapshots change by 0 (extended over the new pairs) + growing-pair source UPDATE; (d) AC-4: post-run `COUNT(*) = COUNT(DISTINCT tool || source_id)`; (e) AC-5: canonical success line tail `… rows_folded=1`, marker byte scan (db + sidecars + stdout + stderr + `import_run.error`) over the canonical build (ses_dup's task bait), opencode line byte-identical with `tests/cli.test.ts` unmodified | io capture | AC-1, AC-2, AC-3, AC-4, AC-5, AC-6 |
| Coverage | `npm test -- --coverage` — existing ≥ 80 % line gates on `agentToolMap.ts`/`agentToolAdapter.ts` (`jest.config.js` untouched); full merged suite green with the two US-17/24/25 suites' edits confined to the spec's enumerated grain assertions | — | AC-6 |
| Manual (user) | owner's host, AC-7: per deployment — copy-before-read, probe snapshot first (row count, distinct `(session, model)` pair count, row-level per-day token sums, `PRAGMA table_info` **column names**), then import into a **fresh scratch** `activity.db`, exit 0 with `events_written > 0`, `rows_folded` read off the line, imported per-day totals reconciled against the probe, wall-clock inside NFR-3's 1-minute daily budget; counts and shapes only | nothing | AC-7 |

Every acceptance criterion is served by at least one row; the AC→task map is repeated in the spec's test plan.

## Deviations from architecture

none. The story settles the derived-id basis and the merge semantics inside the "Tool adapters" component, keeps `UNIQUE (tool, source_id)` (ADR-3) as the sufficient key — so no schema/key change and no architect stop — and reuses the Importer, Classifier and Activity-database components as drawn. The `runImport.ts`/`cli.ts` edits are in-component additive extensions of the merged US-23 duck-typing/suffix precedent verbatim. No NFR budget is exceeded: no new dependency or network surface; the read path grows by two string segments per row and one fold per collision (O(rows), same stream); stored data grows 22 → ~60 rows across the two deployments, far inside NFR-2's modeled shape, and the run-time budget check rides the AC-7 Manual pass (NFR-3 daily ≤ 1 min; NFR-14's real-database measurement stays the architect's open item, unchanged).

## Open questions

| ID | Question | Impact | Handling |
|---|---|---|---|
| OQ-1 | The physical names of the live billing-like and task-like columns are not recorded in the tracked docs (the sprint-5 probe records named only the instant/token columns). The basis consumes the resolved `provider`/`task` roles; if the live names fall outside the candidate chains both roles resolve absent | Each pair becomes one fold-summed event — tokens still exact (that is the fold's whole point), but event granularity degrades to the merged grain | Non-blocking: AC-7's probe records the table's column names (names are nameable); `rows_folded` vs the probe's pair count is the tripwire; candidate-chain extension is a design-side follow-up (US-27-precedented), not a schema change |
| OQ-2 | Drift behavior for the basis columns is pinned as "normalized drift absorbed, genuine value change = new identity", but there is no delete path for stale twins | A tool rewriting a billing/task value between runs leaves the old event beside the new one (over-counting — the mirror image of the bug being fixed) | Accepted ADR-3-family trade-off (the architecture's own "Duplicate or merged records" risk); AC-3/AC-4 pins prove invariance for UNCHANGED rows; the owner's AC-7-style reconciliation is the detection. If observed live, twin cleanup policy is ADR-3 requirement feedback for the architect — this story does not add deletes |
| OQ-3 | Same-basis rows sitting on different local days fold all tokens onto the later row's activity day | AC-7's per-day reconciliation would show a day-pair mismatch (totals still exact) | Inherited limit (US-17 OQ-4: an aggregate row cannot be split without inventing a distribution); AC-2's rows differ on the basis as the live key's rows do; a live occurrence is ADR-3 feedback (a date-in-key proposal is the architect's call, and it breaks FR-17 for growing rows — recorded so it is not re-litigated casually) |
| OQ-4 | Re-importing published history at the settled grain (old merged-grain `usage_event` rows) is out of scope; running against a database that still holds the old derived-id rows would leave stale rows beside the new ones | The public figures stay at the merged grain until the owner re-imports the window into a fresh database (US-15/backfill territory) | AC-7 runs into a fresh scratch database (the pass's shape); the production cutover (fresh DB + widened window, or a US-15-adjacent decision) is the owner's operational step, recorded here |
| OQ-5 | The `days=` list and canonical literals assume the new pairs land on `2026-11-24…2026-11-27` inside `CANONICAL_AGENT_WINDOW`; a future fixture edit moving them re-shifts literals | Test churn only | Facts are derived where possible (`expectedFolded`, `mergeKey`), literal where AC-1 demands independence (per-day totals over `GRAIN_FACTS`/`STRADDLE_FACTS` computed in-test) |
| OQ-6 | NFR-3's ≤ 1 minute daily run on the real databases cannot be measured in this container | Unknown against the real databases | Manual (user) task: AC-7's pass reports wall-clock alongside the counts (the container cannot see host resources) |

## Change log

| Change | Reason |
|---|---|
| Initial version | US-26 design from the approved story and the owner's 2026-12-29 backlog decision leaving the grain route to this pass; owner decisions this design pass (route (b) with fold-sum; unusable basis values imported with the column omitted); based on `agent/plan-sprint-6` at `237442d` after the US-17/US-24/US-25 merged code and the 2026-12-29 probe census (`docs/product/sprints/sprint-5.md` §Manual gate records) |
| Status: draft → approved | Owner approved this design and `docs/specs/us-26-agent-tool-event-grain.md` on 2026-12-29 (owner's confirmation in the design session); the ADR-6 traceability line was synced to the ADR's **accepted** Status (owner's edit on `main`, PR #73/#74) in the same commit — no other content changed |
