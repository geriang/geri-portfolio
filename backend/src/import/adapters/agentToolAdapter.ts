import Database from 'better-sqlite3';
import { ToolAdapter } from '../adapter';
import { MODEL_FALLBACK } from '../modelNormalise';
import { RawUsageRecord } from '../types';
import { TaskRulesConfig, loadTaskRulesConfig } from '../taskRules';
import { copySourceDatabase } from '../sourceCopy';
import {
  AgentToolMapError,
  MappedRow,
  SessionRow,
  UsageField,
  UsageRow,
  describeInstantValue,
  describeRow,
  foldMapped,
  mapRow,
  resolveInstantParts,
} from './agentToolMap';
import { AGENT_TOOL } from './agentToolMap';

/**
 * The second real ToolAdapter (US-17): reads the Agent-tool's per-session-per-
 * model usage rows from a read-only COPY of the configured database (ADR-6),
 * resolves the column contract against the copy's own sqlite_master, and hands
 * every row to the pure mapping module. Adding a tool = one file like this
 * (NFR-10); the row-shape rules live in agentToolMap.ts.
 *
 * Content columns (title, prompt, response, content, summary, note) belong to
 * no column role, are therefore never selected, and cannot reach a record
 * (BR-1, AC-2). There is no `SELECT *` anywhere in this file.
 *
 * The physical names are not trusted: every table and column name comes from
 * sqlite_master and is validated by `isSafeIdentifier` before it is placed in
 * SQL, so a hostile or odd name is treated as unresolved rather than run.
 */

export { AGENT_TOOL };

/** Thrown for source-access and schema problems; names tables, roles and types only. */
export class AgentToolAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentToolAdapterError';
  }
}

/** Roles resolved from the optional session metadata table (classifier input only). */
export type SessionField = 'directory' | 'repository' | 'source' | 'profile' | 'agent' | 'tools';

export interface AgentToolAdapterOptions {
  /** The operator-supplied --db value (the live source file; only ever fs-copied). */
  sourceDbPath: string;
  /** Passed through to copySourceDatabase (test seam for the temp dir location). */
  tempRootHint?: string;
  /** Default: loadTaskRulesConfig(), which honours TASK_RULES_CONFIG_PATH. */
  rulesConfig?: TaskRulesConfig;
}

export interface ResolvedSchema {
  usageTable: string;
  /** null when the session table (or its join key) is absent: no session metadata. */
  sessionTable: string | null;
  usageColumns: Partial<Record<UsageField, string>>;
  sessionColumns: Partial<Record<SessionField, string>>;
  /** Physical column of the session table joined against the usage row's session id. */
  sessionKeyColumn: string | null;
}

/** Table name candidates, most specific first. */
export const USAGE_TABLE_CANDIDATES: readonly string[] = [
  'session_model_usage',
  'session_models',
  'model_usage',
  'session_usage',
];

export const SESSION_TABLE_CANDIDATES: readonly string[] = ['sessions', 'session'];

/** Column name candidates per role; the first one present in the table wins. */
export const COLUMN_CANDIDATES: Readonly<Record<UsageField | SessionField, readonly string[]>> = {
  id: ['id'],
  sessionId: ['session_id', 'sessionId', 'session'],
  model: ['model', 'model_id', 'model_name'],
  provider: ['provider', 'provider_id', 'billing_provider'],
  task: ['task', 'task_type', 'kind'],
  inputTokens: ['input_tokens', 'inputTokens', 'prompt_tokens'],
  cachedInput: ['cached_input_tokens', 'cache_read_tokens'],
  reasoningInput: ['reasoning_input_tokens', 'reasoning_tokens'],
  outputTokens: ['output_tokens', 'outputTokens', 'completion_tokens'],
  // US-27: the deployments' request-count column joins the chain LAST, so the
  // four merged members keep priority — first present in this order wins
  // (resolveSourceSchema resolves the count role once per run; there is no
  // per-row "fall to the next candidate").
  requestCount: ['request_count', 'message_count', 'prompt_count', 'turn_count', 'api_call_count'],
  timeCreated: ['time_created', 'created_at', 'first_seen', 'started_at'],
  timeUpdated: ['time_updated', 'updated_at', 'last_seen', 'finished_at'],
  directory: ['working_directory', 'directory', 'cwd'],
  repository: ['repository', 'repo', 'git_repo'],
  source: ['source'],
  profile: ['profile', 'profile_name'],
  agent: ['agent'],
  tools: ['tool_names', 'tools'],
};

/** Roles without which a row cannot be attributed at all: the run fails closed. */
const REQUIRED_USAGE_FIELDS: readonly UsageField[] = [
  'sessionId',
  'model',
  'inputTokens',
  'outputTokens',
];

const SESSION_KEY_CANDIDATES: readonly string[] = ['id', 'session_id'];

/** Column names that would carry free text: they are in no role and never selected. */
export const CONTENT_COLUMN_NAMES: readonly string[] = [
  'title',
  'prompt',
  'response',
  'content',
  'text',
  'message',
  'note',
  'summary',
];

/** SQLite identifiers only — anything else is refused before it reaches SQL. */
export function isSafeIdentifier(name: unknown): name is string {
  return typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
}

function quote(name: string): string {
  if (!isSafeIdentifier(name)) {
    throw new AgentToolAdapterError('refused an identifier that is not a plain SQL name');
  }
  return `"${name}"`;
}

interface TableInfo {
  name: string;
  type: string;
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
    throw new AgentToolAdapterError(`refused a table name that is not a plain SQL name: ${typeof table}`);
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
 * candidates that were looked for — never a row value (AC-5).
 */
export function resolveSourceSchema(db: Database.Database): ResolvedSchema {
  const tables = tableNames(db);

  const usageTable = firstPresent(USAGE_TABLE_CANDIDATES, tables);
  if (usageTable === undefined) {
    throw new AgentToolAdapterError(
      `no per-session-per-model usage table found (looked for ${USAGE_TABLE_CANDIDATES.join(', ')}; ` +
        `tables present: ${tables.length})`,
    );
  }

  const usageAvailable = columnNames(db, usageTable);
  const usageColumns: Partial<Record<UsageField, string>> = {};
  const unresolved: string[] = [];
  for (const field of [
    'id',
    'sessionId',
    'model',
    'provider',
    'task',
    'inputTokens',
    'cachedInput',
    'reasoningInput',
    'outputTokens',
    'requestCount',
    'timeCreated',
    'timeUpdated',
  ] as UsageField[]) {
    const column = firstPresent(COLUMN_CANDIDATES[field], usageAvailable);
    if (column !== undefined) {
      usageColumns[field] = column;
    } else if (REQUIRED_USAGE_FIELDS.includes(field)) {
      unresolved.push(`${field} (looked for ${COLUMN_CANDIDATES[field].join(', ')})`);
    }
  }

  if (usageColumns.timeUpdated === undefined && usageColumns.timeCreated === undefined) {
    unresolved.push(
      `time_updated or time_created (looked for ${[
        ...COLUMN_CANDIDATES.timeUpdated,
        ...COLUMN_CANDIDATES.timeCreated,
      ].join(', ')})`,
    );
  }

  if (unresolved.length > 0) {
    throw new AgentToolAdapterError(
      `usage table "${usageTable}" is missing required columns: ${unresolved.join('; ')}`,
    );
  }

  const sessionTable = firstPresent(SESSION_TABLE_CANDIDATES, tables) ?? null;
  let sessionKeyColumn: string | null = null;
  const sessionColumns: Partial<Record<SessionField, string>> = {};
  if (sessionTable !== null) {
    const sessionAvailable = columnNames(db, sessionTable);
    sessionKeyColumn = firstPresent(SESSION_KEY_CANDIDATES, sessionAvailable) ?? null;
    if (sessionKeyColumn === null) {
      // Without a join key the metadata table is unusable; the run continues
      // with no session metadata rather than failing over optional data.
      return { usageTable, sessionTable: null, usageColumns, sessionColumns, sessionKeyColumn };
    }
    for (const field of ['directory', 'repository', 'source', 'profile', 'agent', 'tools'] as SessionField[]) {
      const column = firstPresent(COLUMN_CANDIDATES[field], sessionAvailable);
      if (column !== undefined) {
        sessionColumns[field] = column;
      }
    }
  }

  return { usageTable, sessionTable, usageColumns, sessionColumns, sessionKeyColumn };
}

/**
 * Build the column-list SELECT for a resolved schema. Only resolved role
 * columns appear, aliased to their role names, ordered by rowid so the derived
 * id merge is deterministic (last row read wins).
 */
export function buildSourceQuery(schema: ResolvedSchema): string {
  const usageFields = Object.entries(schema.usageColumns) as Array<[UsageField, string]>;
  const selected: string[] = usageFields.map(
    ([field, column]) => `u.${quote(column)} AS ${quote(field)}`,
  );
  // The join key is needed for the LEFT JOIN even when it was not selected.
  if (schema.usageColumns.sessionId === undefined) {
    throw new AgentToolAdapterError('cannot build a query without a session id column');
  }
  const joinKey = quote(schema.usageColumns.sessionId);

  let join = '';
  if (schema.sessionTable !== null && schema.sessionKeyColumn !== null) {
    const sessionFields = Object.entries(schema.sessionColumns) as Array<[SessionField, string]>;
    for (const [field, column] of sessionFields) {
      selected.push(`s.${quote(column)} AS ${quote(`s_${field}`)}`);
    }
    join = ` LEFT JOIN ${quote(schema.sessionTable)} s ON s.${quote(schema.sessionKeyColumn)} = u.${joinKey}`;
  }

  return (
    `SELECT ${selected.join(', ')} FROM ${quote(schema.usageTable)} u${join}` +
    ` ORDER BY u.rowid ASC`
  );
}

/** Split one selected row into the usage row and its session metadata row. */
function splitRow(raw: Record<string, unknown>): { row: UsageRow; session: SessionRow } {
  const row: UsageRow = {};
  const session: SessionRow = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith('s_')) {
      (session as Record<string, unknown>)[key.slice(2)] = value;
    } else {
      (row as Record<string, unknown>)[key] = value;
    }
  }
  return { row, session };
}

export class AgentToolAdapter implements ToolAdapter {
  readonly tool = AGENT_TOOL;

  /**
   * Numeric drift signals of the most recent readEvents call; every one is reset
   * at the start of a call and none carries a source value (US-23 precedent).
   * `modelFallbackCount` is summed by runImport into the one-line summary.
   */
  modelFallbackCount = 0;
  promptCountDefaultCount = 0;
  skippedRowCount = 0;
  straddleRowCount = 0;
  /**
   * US-24: rows READ (pre-window) whose preferred instant was unresolvable —
   * skipped, tallied, stored nowhere. Window-independent, because it powers the
   * whole-column fail-closed rule at every window width.
   */
  unresolvedInstantCount = 0;
  /**
   * US-24: yielded rows whose instant was truncated toward zero. Counted from
   * the merged map, so a row a later row merges away is not counted twice
   * (US-17 Deviation-4 precedent).
   */
  instantTruncationCount = 0;
  /**
   * US-25: yielded rows whose instant was scaled from the epoch-seconds band
   * (merge-aware, same tally source as instantTruncationCount). Reset per call.
   * A rescaled row counts resolvedRowsRead, so an all-epoch-seconds column
   * never trips the fail-closed rule below.
   */
  instantRescaleCount = 0;
  /**
   * US-26: how many same-basis rows the run folded into an already-held event
   * (the ` rows_folded=` tally). A fold preserves tokens; it is not an error.
   */
  foldedRowCount = 0;

  private readonly options: AgentToolAdapterOptions;

  constructor(options: AgentToolAdapterOptions) {
    this.options = options;
  }

  /**
   * Copy-before-read (ADR-6): copy the configured source and its -wal, open
   * ONLY the copy read-only, resolve the contract, stream the window, then
   * close and remove the temp dir in `finally`. The live source is never opened
   * by SQLite, and no path other than the configured database (plus its -wal
   * sidecar) is touched.
   */
  readEvents(sinceUtc: string, untilUtc: string): RawUsageRecord[] {
    this.modelFallbackCount = 0;
    this.promptCountDefaultCount = 0;
    this.skippedRowCount = 0;
    this.straddleRowCount = 0;
    this.unresolvedInstantCount = 0;
    this.instantTruncationCount = 0;
    this.instantRescaleCount = 0;
    this.foldedRowCount = 0;

    const copy = copySourceDatabase(this.options.sourceDbPath, {
      tempRootHint: this.options.tempRootHint,
    });
    const since = Date.parse(sinceUtc);
    const until = Date.parse(untilUtc);
    // An unparseable bound would make every window comparison false and import
    // the whole table, so the run refuses instead of failing open.
    if (!Number.isFinite(since) || !Number.isFinite(until)) {
      throw new AgentToolAdapterError(
        'the import window needs an ISO-8601 since and until instant (the ' +
          `${Number.isFinite(since) ? 'until' : 'since'} bound is not a valid instant)`,
      );
    }
    const rulesConfig = this.options.rulesConfig ?? loadTaskRulesConfig();
    let db: Database.Database | undefined;
    try {
      db = new Database(copy.copyPath, { readonly: true });
      const schema = resolveSourceSchema(db);
      const sql = buildSourceQuery(schema);

      // One event per source id: rows sharing a basis fold into the held
      // event (US-26); the signals are counted from this map, so a folded row
      // contributes its flags once through the surviving entry.
      const bySourceId = new Map<string, RawUsageRecord>();
      const signalsBySourceId = new Map<string, MappedRow>();
      let rowsRead = 0;
      let resolvedRowsRead = 0;
      const unresolvedTypes = new Set<string>();
      for (const raw of db.prepare(sql).iterate() as Iterable<Record<string, unknown>>) {
        rowsRead += 1;
        const { row, session } = splitRow(raw);
        // Resolve the instant FIRST (US-24): an unresolvable one is a skip with
        // a numeric tally — nothing is thrown or stored for it, so no malformed
        // value can be reached by the window check or reach any later artifact.
        let parts;
        try {
          parts = resolveInstantParts(row);
        } catch {
          this.unresolvedInstantCount += 1;
          unresolvedTypes.add(describeInstantValue(row));
          continue;
        }
        resolvedRowsRead += 1;
        const at = Date.parse(parts.iso);
        if (at < since || at >= until) {
          continue;
        }
        let mapped;
        try {
          mapped = mapRow(row, session, rulesConfig);
        } catch (err) {
          // Other-column drift (a REAL token, a bad count) still fails loudly.
          throw this.rowError(schema.usageTable, row, err);
        }
        if (mapped === null) {
          // A row with no model is a roll-up or drift, never a guessed event.
          this.skippedRowCount += 1;
          continue;
        }
        // US-26: same basis = one event, folded, not merged away. The fold
        // sums the tokens and the prompt counts (US-27), keeps the later
        // instant and last-read metadata, and ORs the drift flags, so the
        // post-loop signal tally below stays honest (a folded entry carries
        // every flag its inputs carried).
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
      // A single bad instant is drift; not ONE resolvable instant in a non-empty
      // usage table is a broken contract, and stays loud (0 rows, run failed).
      // The message names the table, the counts and value TYPES only (NFR-5).
      // US-25: the condition is untouched because a row rescaled from the
      // epoch-seconds band is a RESOLVED row — it increments resolvedRowsRead
      // above — so a column whose every row rescales never trips this rule.
      if (rowsRead > 0 && resolvedRowsRead === 0 && this.unresolvedInstantCount > 0) {
        throw new AgentToolAdapterError(
          `usage table "${schema.usageTable}": no row carried a resolvable instant ` +
            `(${this.unresolvedInstantCount} of ${rowsRead} rows had an unusable value; ` +
            `types: ${[...unresolvedTypes].join(', ')})`,
        );
      }
      // The signals describe the rows the run actually yielded, so a row that
      // folded into another is counted through the surviving entry's OR-ed flags.
      for (const mapped of signalsBySourceId.values()) {
        if (mapped.record.model === MODEL_FALLBACK) {
          this.modelFallbackCount += 1;
        }
        if (mapped.usedPromptCountDefault) {
          this.promptCountDefaultCount += 1;
        }
        if (mapped.straddlesMidnight) {
          this.straddleRowCount += 1;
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
   * Wrap a row-level error with its table. The label comes from `describeRow`,
   * which names a conservative natural id or falls back to value TYPES, and the
   * table name is one that already passed `isSafeIdentifier`, so the whole line
   * stays free of source text — including the `import_run.error` copy that
   * `sanitizeRunError` stores.
   */
  private rowError(usageTable: string, row: UsageRow, err: unknown): AgentToolAdapterError {
    const kind = err instanceof AgentToolMapError || err instanceof AgentToolAdapterError
      ? (err as Error).name
      : 'Error';
    const firstLine = err instanceof Error ? err.message.split('\n', 1)[0] : String(err);
    return new AgentToolAdapterError(
      `${kind}: usage row ${describeRow(row)} in "${usageTable}": ${firstLine}`,
    );
  }
}
