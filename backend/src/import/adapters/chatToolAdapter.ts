import Database from 'better-sqlite3';
import { ToolAdapter } from '../adapter';
import { MODEL_FALLBACK } from '../modelNormalise';
import { RawUsageRecord } from '../types';
import { copySourceDatabase } from '../sourceCopy';
import { MappedRow, foldMapped, toInstantParts } from './agentToolMap';
import { isSafeIdentifier } from './agentToolAdapter';
import {
  CHAT_TOOL,
  ChatRow,
  ChatToolMapError,
  classifyUsage,
  describeRow,
  describeValue,
  mapRow,
  parseUsageObject,
  resolveModel,
  resolveUsageTokens,
} from './chatToolMap';

/**
 * The third real ToolAdapter (US-18): reads the Chat-tool's per-message rows
 * from a read-only COPY of the configured WAL database (ADR-6 — the -wal
 * sidecar is copied with the file), resolves the column contract against the
 * copy's own sqlite_master, and hands every row to the pure mapping module.
 * Adding a tool = one file like this (NFR-10); the row-shape rules live in
 * chatToolMap.ts.
 *
 * Content columns (content, output, files, sources, embeds, status_history,
 * error, context_summary, meta) and the identity/volatile columns (user_id,
 * parent_id, updated_at) belong to no column role, are therefore never
 * selected, and cannot reach a record (BR-1, AC-6). There is no `SELECT *`
 * anywhere in this file, no WHERE (a role filter in SQL could drop
 * token-bearing rows on provider drift — the US-26 defect shape) and no JOIN
 * (unlike the Agent-tool, this table carries everything an event needs).
 *
 * The physical names are not trusted: every table and column name comes from
 * sqlite_master and is validated by isSafeIdentifier (imported from the
 * Agent-tool adapter) before it is placed in SQL, so a hostile or odd name is
 * treated as unresolved rather than run. The folder/tag structures the
 * inventory records are owner-applied: no candidate names them, their tables
 * are never resolved, and their columns are never read (AC-3).
 */

export { CHAT_TOOL, isSafeIdentifier };

/** Thrown for source-access and schema problems; names tables, columns, counts and types only. */
export class ChatToolAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChatToolAdapterError';
  }
}

/** Roles resolved from the per-message table. */
export type ChatField = 'id' | 'chatId' | 'role' | 'modelId' | 'usage' | 'timeCreated';

export interface ChatToolAdapterOptions {
  /** The operator-supplied --db value (the live source file; only ever fs-copied). */
  sourceDbPath: string;
  /** Passed through to copySourceDatabase (test seam for the temp dir location). */
  tempRootHint?: string;
  // NO rulesConfig: this adapter produces no metadata and no task preset, so
  // it has no reason to touch task-rules (toUsageEvent classifies {} with the
  // importer's own config — the single ADR-4 gate).
}

export interface ChatResolvedSchema {
  messageTable: string;
  /** role -> validated physical name (optional roles absent when unresolved). */
  columns: Partial<Record<ChatField, string>>;
}

/** Message-table name candidates, most specific first (pinned from the inventory). */
export const MESSAGE_TABLE_CANDIDATES: readonly string[] = Object.freeze([
  'chat_message',
  'chat_messages',
  'messages',
  'message',
]);

/** Column name candidates per role; the first one present in the table wins. */
export const CHAT_COLUMN_CANDIDATES: Readonly<Record<ChatField, readonly string[]>> = Object.freeze({
  id: Object.freeze(['id']),
  chatId: Object.freeze(['chat_id', 'chatId', 'conversation_id']),
  role: Object.freeze(['role', 'message_role']),
  modelId: Object.freeze(['model_id', 'modelId', 'model']),
  usage: Object.freeze(['usage', 'token_usage', 'usage_json']),
  timeCreated: Object.freeze(['created_at', 'time_created', 'created_time']),
});

/** Roles without which a row cannot be attributed at all: the run fails closed. */
const REQUIRED_CHAT_FIELDS: readonly ChatField[] = ['chatId', 'modelId', 'usage', 'timeCreated'];

/** Fixed order of the SELECT list (the pinned query shape the tests assert verbatim). */
const FIELD_ORDER: readonly ChatField[] = ['id', 'chatId', 'role', 'modelId', 'usage', 'timeCreated'];

/** role -> the ChatRow key each SELECT column is aliased to (pure mapping input). */
const CHAT_ROW_KEYS: Readonly<Record<ChatField, string>> = {
  id: 'id',
  chatId: 'chatId',
  role: 'role',
  modelId: 'modelId',
  usage: 'usage',
  timeCreated: 'createdAt',
};

function quote(name: string): string {
  if (!isSafeIdentifier(name)) {
    throw new ChatToolAdapterError('refused an identifier that is not a plain SQL name');
  }
  return `"${name}"`;
}

interface TableInfo {
  name: string;
}

interface ColumnInfo {
  name: string;
}

/** Table names of a database, through a bound parameter (never interpolated). */
function tableNames(db: Database.Database): string[] {
  return db
    .prepare("SELECT name, type FROM sqlite_master WHERE type = ?")
    .all('table')
    .map((row) => (row as TableInfo).name);
}

/** Column names of a table; the name is validated before the PRAGMA is issued. */
function columnNames(db: Database.Database, table: string): string[] {
  if (!isSafeIdentifier(table)) {
    throw new ChatToolAdapterError(`refused a table name that is not a plain SQL name: ${typeof table}`);
  }
  return db
    .prepare(`PRAGMA table_info(${quote(table)})`)
    .all()
    .map((row) => (row as ColumnInfo).name);
}

/** First candidate present in `available` (case-insensitive), keeping the physical name. */
function firstPresent(
  candidates: readonly string[],
  available: readonly string[],
): string | undefined {
  const lower = new Map(available.map((name) => [name.toLowerCase(), name]));
  for (const candidate of candidates) {
    const found = lower.get(candidate.toLowerCase());
    if (found !== undefined && isSafeIdentifier(found)) {
      return found;
    }
  }
  return undefined;
}

/**
 * Resolve the column contract against an opened copy. Required roles that
 * cannot be resolved abort the run with an error naming the roles and the
 * candidates that were looked for — never a row or table value (the point-at-
 * another-tool negative case: a wrong --db yields a failed run, 0 rows, exit
 * non-zero, before any row is read).
 */
export function resolveSourceSchema(db: Database.Database): ChatResolvedSchema {
  const tables = tableNames(db);

  const messageTable = firstPresent(MESSAGE_TABLE_CANDIDATES, tables);
  if (messageTable === undefined) {
    throw new ChatToolAdapterError(
      `no per-message chat table found (looked for ${MESSAGE_TABLE_CANDIDATES.join(', ')}; ` +
        `tables present: ${tables.length})`,
    );
  }

  const available = columnNames(db, messageTable);
  const columns: Partial<Record<ChatField, string>> = {};
  const unresolved: string[] = [];
  for (const field of FIELD_ORDER) {
    const column = firstPresent(CHAT_COLUMN_CANDIDATES[field], available);
    if (column !== undefined) {
      columns[field] = column;
    } else if (REQUIRED_CHAT_FIELDS.includes(field)) {
      unresolved.push(`${field} (looked for ${CHAT_COLUMN_CANDIDATES[field].join(', ')})`);
    }
  }

  if (unresolved.length > 0) {
    throw new ChatToolAdapterError(
      `message table "${messageTable}" is missing required columns: ${unresolved.join('; ')}`,
    );
  }

  return { messageTable, columns };
}

/**
 * Build the column-list SELECT for a resolved schema. Only resolved role
 * columns appear, aliased to their role names, ordered by rowid so the
 * derived-id fold is deterministic. Never SELECT *, no WHERE (the role rule
 * is D-P1's in-process decision, not a SQL filter), no JOIN, ORDER BY rowid ASC.
 */
export function buildSourceQuery(schema: ChatResolvedSchema): string {
  const selected: string[] = [];
  for (const field of REQUIRED_CHAT_FIELDS) {
    if (schema.columns[field] === undefined) {
      throw new ChatToolAdapterError(`cannot build a query without the ${field} column`);
    }
  }
  for (const field of FIELD_ORDER) {
    const column = schema.columns[field];
    if (column !== undefined) {
      selected.push(`m.${quote(column)} AS ${quote(CHAT_ROW_KEYS[field])}`);
    }
  }
  return `SELECT ${selected.join(', ')} FROM ${quote(schema.messageTable)} m ORDER BY m.rowid ASC`;
}

export class ChatToolAdapter implements ToolAdapter {
  readonly tool = CHAT_TOOL;

  /**
   * Numeric drift signals of the most recent readEvents call; every one is
   * reset at the start of a call and none carries a source value (US-23
   * precedent). Row-level (like unresolvedInstantCount): tokenMissingCount
   * (D-S1: source rows yielded, pre-fold, with no usable token key on either
   * side) and usageSkippedCount (D-S1: in-window rows skipped for a
   * present-but-unusable usage value). Merge-aware (counted from the yielded
   * map, so a folded row contributes its flags once): modelFallbackCount,
   * promptCountDefaultCount, instantTruncationCount, instantRescaleCount.
   * `modelFallbackCount`…`foldedRowCount` keep their merged CLI suffixes;
   * the two new ones print last, success-only, when > 0.
   */
  modelFallbackCount = 0;
  promptCountDefaultCount = 0;
  skippedRowCount = 0;
  unresolvedInstantCount = 0;
  instantTruncationCount = 0;
  instantRescaleCount = 0;
  foldedRowCount = 0;
  tokenMissingCount = 0;
  usageSkippedCount = 0;

  private readonly options: ChatToolAdapterOptions;

  constructor(options: ChatToolAdapterOptions) {
    this.options = options;
  }

  /**
   * Copy-before-read (ADR-6): copy the configured source and its -wal (never
   * -shm), open ONLY the copy read-only, resolve the contract, stream the
   * window, then close and remove the temp dir in `finally`. The live source
   * is never opened by SQLite, and no path other than the configured database
   * (plus its -wal sidecar) is touched.
   *
   * Per-row loop (design §Interfaces, steps 1-6):
   *  1. toInstantParts(created_at)   — merged epoch contract; unresolvable ->
   *                                    unresolvedInstantCount += 1, skip
   *  2. window check (inclusive since, exclusive until) -> continue when outside
   *  3. resolveModel null            -> skippedRowCount += 1, continue
   *  4. classifyUsage                — 'unusable' -> usageSkippedCount += 1,
   *                                    census TYPE recorded, continue;
   *                                    'absent' -> prompt-only 0/0 +
   *                                    tokenMissingCount += 1 (never a silent
   *                                    skip); 'ok' -> parseUsageObject +
   *                                    resolveUsageTokens (malformed chain
   *                                    values fail the run)
   *  5. mapRow                       — natural-id bypass else derived id
   *  6. collision on sourceId        -> foldMapped (tokens + prompts summed,
   *                                    later instant, OR-ed flags), foldedRowCount += 1
   */
  readEvents(sinceUtc: string, untilUtc: string): RawUsageRecord[] {
    this.modelFallbackCount = 0;
    this.promptCountDefaultCount = 0;
    this.skippedRowCount = 0;
    this.unresolvedInstantCount = 0;
    this.instantTruncationCount = 0;
    this.instantRescaleCount = 0;
    this.foldedRowCount = 0;
    this.tokenMissingCount = 0;
    this.usageSkippedCount = 0;

    const copy = copySourceDatabase(this.options.sourceDbPath, {
      tempRootHint: this.options.tempRootHint,
    });
    const since = Date.parse(sinceUtc);
    const until = Date.parse(untilUtc);
    // An unparseable bound would make every window comparison false and import
    // the whole table, so the run refuses instead of failing open.
    if (!Number.isFinite(since) || !Number.isFinite(until)) {
      throw new ChatToolAdapterError(
        'the import window needs an ISO-8601 since and until instant (the ' +
          `${Number.isFinite(since) ? 'until' : 'since'} bound is not a valid instant)`,
      );
    }
    let db: Database.Database | undefined;
    try {
      db = new Database(copy.copyPath, { readonly: true });
      const schema = resolveSourceSchema(db);
      const sql = buildSourceQuery(schema);

      // One event per source id: rows sharing a basis fold into the held
      // event (D-I1, reusing US-26's fold); the signals are counted from this
      // map, so a folded row contributes its flags once through the survivor.
      const bySourceId = new Map<string, RawUsageRecord>();
      const signalsBySourceId = new Map<string, MappedRow>();
      let rowsRead = 0;
      let resolvedRowsRead = 0;
      // D-U3 census over EVERY row the SELECT reads (pre-window), so the
      // whole-column rule fires at every window width. present = non-NULL;
      // usable = parses to a plain JSON object. NULL is a legitimate shape,
      // never corruption evidence — an all-NULL column reports honestly as a
      // success run whose tokens_missing= tally equals the yielded rows.
      let usageCellsPresent = 0;
      let usageCellsUsable = 0;
      const unresolvedTypes = new Set<string>();
      const usageTypes = new Set<string>();
      for (const raw of db.prepare(sql).iterate() as Iterable<Record<string, unknown>>) {
        rowsRead += 1;
        const row = raw as ChatRow;
        const fate = classifyUsage(row.usage);
        if (fate !== 'absent') {
          usageCellsPresent += 1;
          if (fate === 'ok') {
            usageCellsUsable += 1;
          } else {
            usageTypes.add(describeValue(row.usage));
          }
        }
        // 1. Resolve the instant FIRST (merged US-24/25 contract): an
        // unresolvable one is a skip with a numeric tally — nothing is thrown
        // or stored for it, so no malformed value can be reached later.
        let parts;
        try {
          parts = toInstantParts(row.createdAt, 'created_at');
        } catch {
          this.unresolvedInstantCount += 1;
          unresolvedTypes.add(describeValue(row.createdAt));
          continue;
        }
        resolvedRowsRead += 1;
        // 2. window check: inclusive since, exclusive until.
        const at = Date.parse(parts.iso);
        if (at < since || at >= until) {
          continue;
        }
        // 3. no usable model = a roll-up or drift, never a guessed event.
        const model = resolveModel(row);
        if (model === null) {
          this.skippedRowCount += 1;
          continue;
        }
        // 4. the usage column's fates (D-S1 tallies).
        if (fate === 'unusable') {
          this.usageSkippedCount += 1;
          continue;
        }
        if (fate === 'ok') {
          try {
            const tokens = resolveUsageTokens(parseUsageObject(row.usage), describeRow(row));
            if (tokens.missing) {
              this.tokenMissingCount += 1;
            }
          } catch (err) {
            // A malformed chain value is drift: it fails the run loudly, it
            // never reaches the prompt-only default (the merged rule).
            throw this.rowError(schema.messageTable, row, err);
          }
        } else {
          // absent: the tolerated prompt-only 0/0 row, counted per source row
          // (pre-fold) — AC-2's never-a-silent-skip promise.
          this.tokenMissingCount += 1;
        }
        // 5. pure mapping (re-resolves the rules above; the single decision
        // sites for the rules live in chatToolMap, not here).
        let mapped;
        try {
          mapped = mapRow(row);
        } catch (err) {
          throw this.rowError(schema.messageTable, row, err);
        }
        if (mapped === null) {
          this.skippedRowCount += 1;
          continue;
        }
        // 6. D-I1: same full basis = one event, folded, not merged away. The
        // fold sums the tokens AND the prompt counts (US-27), keeps the later
        // instant and ORs the drift flags, so the post-loop signal tally
        // below stays honest.
        const id = mapped.record.sourceId;
        const held = signalsBySourceId.get(id);
        if (held === undefined) {
          bySourceId.set(id, mapped.record);
          signalsBySourceId.set(id, mapped);
        } else {
          const folded = foldMapped(held, mapped);
          bySourceId.set(id, folded.record);
          signalsBySourceId.set(id, folded);
          this.foldedRowCount += 1;
        }
      }
      // Whole-column fail-closed checks (a single bad row is drift; not ONE
      // usable value in a non-empty table is a broken contract, and stays
      // loud: 0 rows, run failed). The messages name the table, the column,
      // the counts and value TYPES only (NFR-5).
      // (a) the merged US-24 instant rule, untouched: a row rescaled from the
      // epoch-seconds band is a RESOLVED row, so an all-band column never
      // trips it.
      if (rowsRead > 0 && resolvedRowsRead === 0 && this.unresolvedInstantCount > 0) {
        throw new ChatToolAdapterError(
          `message table "${schema.messageTable}": no row carried a resolvable instant ` +
            `(${this.unresolvedInstantCount} of ${rowsRead} rows had an unusable value; ` +
            `types: ${[...unresolvedTypes].join(', ')})`,
        );
      }
      // (b) D-U3: every read row's usage value present-but-unusable. An
      // all-NULL or mixed column never trips this (the NULL rows are
      // usable-shape rows that yield; the honest report is a success run
      // carrying the tokens_missing tally — AC-9's usage-typeof() probe is
      // that case's live check).
      if (rowsRead > 0 && usageCellsPresent === rowsRead && usageCellsUsable === 0) {
        throw new ChatToolAdapterError(
          `message table "${schema.messageTable}", column "usage": no row carried a usable usage value ` +
            `(${usageCellsPresent} of ${rowsRead} rows carried a present-but-unusable value; ` +
            `types: ${[...usageTypes].join(', ')})`,
        );
      }
      // The merge-aware signals describe the events the run actually yielded,
      // so a row that folded into another is counted through the surviving
      // entry's OR-ed flags.
      for (const mapped of signalsBySourceId.values()) {
        if (mapped.record.model === MODEL_FALLBACK) {
          this.modelFallbackCount += 1;
        }
        if (mapped.usedPromptCountDefault) {
          this.promptCountDefaultCount += 1;
        }
        if (mapped.instantTruncated) {
          this.instantTruncationCount += 1;
        }
        if (mapped.instantRescaled) {
          this.instantRescaleCount += 1;
        }
      }
      return [...bySourceId.values()];
    } finally {
      if (db) {
        db.close();
      }
      copy.cleanup();
    }
  }

  /**
   * Wrap a row-level error with its table. The label comes from describeRow,
   * which names a conservative natural id or falls back to value TYPES, and
   * the table name is one that already passed isSafeIdentifier, so the whole
   * line stays free of source text — including the import_run.error copy that
   * sanitizeRunError stores.
   */
  private rowError(messageTable: string, row: ChatRow, err: unknown): ChatToolAdapterError {
    const kind =
      err instanceof ChatToolMapError || err instanceof ChatToolAdapterError
        ? (err as Error).name
        : 'Error';
    const firstLine = err instanceof Error ? err.message.split('\n', 1)[0] : String(err);
    return new ChatToolAdapterError(
      `${kind}: chat row ${describeRow(row)} in "${messageTable}": ${firstLine}`,
    );
  }
}
