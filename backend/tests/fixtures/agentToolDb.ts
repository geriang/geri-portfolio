import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

/**
 * Generated Agent-tool fixture builder (US-17) — invented constants only, no
 * real prompts, paths or personal data (NFR-5). It implements the per-column
 * contract fixed by docs/design/US-17-agent-tool-adapter.md
 * §"Source column contract":
 *
 *   session_model_usage(id NULL, session_id, model, provider, task,
 *                       input_tokens, cached_input_tokens, reasoning_input_tokens,
 *                       output_tokens, request_count,
 *                       time_created TEXT|INTEGER, time_updated TEXT|INTEGER,
 *                       prompt, response, content, summary, note)
 *   sessions(id, working_directory, repository, source, profile, agent, tool_names,
 *            title, note)
 *
 * `session_model_usage` is the event grain (one aggregate row per session and
 * model); `sessions` is LEFT-JOINed for ADR-4 classifier metadata only and is
 * never an event source, so session totals can never be double counted.
 *
 * Marker rule (AC-2): the bait string goes ONLY into the columns that would
 * carry free-text content — title, prompt, response, content, summary, note —
 * none of which belongs to a role the adapter resolves, so none of them is
 * ever selected. The metadata columns (working directory, repository, source,
 * profile, agent, tool names) and the task column hold fixed generated values,
 * because ADR-4 and the architecture's security section allow project and
 * workspace names as rule inputs; they have no column in activity.db.
 */

/** Default marker when the caller does not supply one. */
export const AGENT_FIXTURE_MARKER = 'MK-agent-content-6c1b83e0';

/** Canonical import window: inclusive since, exclusive until (both edges are pinned). */
export const CANONICAL_AGENT_WINDOW = {
  sinceUtc: '2026-11-24T00:00:00Z',
  untilUtc: '2026-11-28T00:00:00Z',
};

/** Generated project paths handed to the classifier (never stored). */
export const AGENT_FIXTURE_DIRS = {
  alpha: '/fixture/projects/alpha',
  alphaSrc: '/fixture/projects/alpha/src',
  beta: '/fixture/projects/beta',
  gamma: '/fixture/projects/gamma',
  delta: '/fixture/projects/delta',
};

/** The session `agent` value that makes rule 6 of config/task-rules.json match. */
export const AGENT_FIXTURE_RULE_AGENT = 'build';

export interface AgentToolFixtureOptions {
  /** Directory the fixture files are written into. */
  dir: string;
  /** File name inside `dir`; default 'agent-tool.db'. */
  fileName?: string;
  /** Unique bait written into every content column. */
  marker?: string;
  /** Bulk generated usage rows appended to session `ses_bulk` (sanity check). */
  usageCount?: number;
  /** Append the three drift rows (epoch seconds, REAL token, designator-less text). */
  withBadRows?: boolean;
  /** Also create opencode's two tables in the same file (one-file coexistence test). */
  withOpencodeTables?: boolean;
}

export interface AgentToolFixtureInfo {
  dbPath: string;
  /** Path of the decoy database written next to the fixture (never opened by the adapter). */
  decoyPath: string;
  /** Rows physically written to session_model_usage (handcrafted + bulk + bad rows). */
  usageRows: number;
  /** Rows physically written to sessions. */
  sessions: number;
  /** In-window usage rows whose model is usable (pre-merge). */
  inWindowRows: number;
  /** In-window usage rows skipped for want of a usable model. */
  expectedSkipped: number;
  /** usage_event rows expected after the derived-id merge. */
  expectedEvents: number;
  /** Rows physically written to the opencode tables when `withOpencodeTables` is on. */
  opencodeMessages: number;
}

/* ------------------------------------------------------------------ *
 * Handcrafted data (all values invented — NFR-5).
 * ------------------------------------------------------------------ */

interface SessionSpec {
  id: string;
  workingDirectory: string | null;
  repository: string | null;
  source: string | null;
  profile: string | null;
  /** The ADR-4 `agent` metadata value; null keeps every rule keyword out. */
  agent: string | null;
  toolNames: string | null;
}

interface UsageSpec {
  /** Value physically written to the id column; null forces a derived source id. */
  id: string | null;
  sessionId: string;
  /** null = the row has no model at all (the adapter skips it). */
  model: string | null;
  provider?: string | number | null;
  task?: string | number | null;
  /** Token values are `unknown` on purpose: the drift rows carry bad ones. */
  input?: unknown;
  cached?: unknown;
  reasoning?: unknown;
  output?: unknown;
  requestCount?: unknown;
  /** Value physically written to time_created / time_updated (TEXT ISO or epoch millis). */
  created: string | number;
  updated: string | number;
}

const SESSIONS: SessionSpec[] = [
  // ses_cross: two per-model rows straddle Asia/Singapore midnight (AC-1).
  mkSession('ses_cross', { workingDirectory: AGENT_FIXTURE_DIRS.alpha, toolNames: 'edit,read' }),
  mkSession('ses_task_in', { workingDirectory: AGENT_FIXTURE_DIRS.beta }),
  mkSession('ses_task_out', { workingDirectory: AGENT_FIXTURE_DIRS.beta }),
  // ses_task_rule: rule 6 (directory src + agent build) must beat the task column.
  mkSession('ses_task_rule', {
    workingDirectory: AGENT_FIXTURE_DIRS.alphaSrc,
    agent: AGENT_FIXTURE_RULE_AGENT,
  }),
  mkSession('ses_dup', { workingDirectory: AGENT_FIXTURE_DIRS.gamma }),
  mkSession('ses_rollup', { workingDirectory: AGENT_FIXTURE_DIRS.gamma }),
  mkSession('ses_breakdown', { workingDirectory: AGENT_FIXTURE_DIRS.gamma }),
  mkSession('ses_breakdown_only', { workingDirectory: AGENT_FIXTURE_DIRS.gamma }),
  mkSession('ses_nocount', { workingDirectory: AGENT_FIXTURE_DIRS.delta }),
  mkSession('ses_count', { workingDirectory: AGENT_FIXTURE_DIRS.delta }),
  mkSession('ses_provider', { workingDirectory: AGENT_FIXTURE_DIRS.delta }),
  mkSession('ses_brace', { workingDirectory: AGENT_FIXTURE_DIRS.delta }),
  mkSession('ses_edges', { workingDirectory: AGENT_FIXTURE_DIRS.alpha }),
  mkSession('ses_old', { workingDirectory: AGENT_FIXTURE_DIRS.alpha }),
  // ses_bulk and the decoy session carry the bulk rows and a real path value.
  mkSession('ses_bulk', { workingDirectory: AGENT_FIXTURE_DIRS.alpha }),
  mkSession('ses_decoy', { workingDirectory: '<decoy>' }),
];

function mkSession(
  id: string,
  fields: Partial<Omit<SessionSpec, 'id'>> = {},
): SessionSpec {
  return {
    id,
    workingDirectory: fields.workingDirectory ?? null,
    repository: fields.repository ?? 'fixture-repo-alpha',
    source: fields.source ?? 'cli',
    profile: fields.profile ?? 'default',
    agent: fields.agent ?? null,
    toolNames: fields.toolNames ?? 'edit',
  };
}

const ms = (...utcArgs: Parameters<typeof Date.UTC>) => Date.UTC(...utcArgs);

const USAGE_ROWS: UsageSpec[] = [
  // --- AC-1: the midnight-crossing session, one row per model per side. -----
  {
    id: 'u_cross_alpha',
    sessionId: 'ses_cross',
    model: 'llm-alpha',
    input: 100,
    cached: 10,
    reasoning: 5,
    output: 300,
    requestCount: 3,
    created: '2026-11-26T15:30:00Z',
    updated: '2026-11-26T15:59:59Z',
  },
  {
    id: null,
    sessionId: 'ses_cross',
    model: 'llm-beta',
    provider: 'acme',
    input: 200,
    output: 400,
    requestCount: 2,
    created: ms(2026, 10, 26, 15, 59, 0),
    updated: ms(2026, 10, 26, 16, 0, 5),
  },
  // --- AC-6: task column inside and outside the configured list. -----------
  {
    id: 'u_task_in',
    sessionId: 'ses_task_in',
    model: 'llm-gamma',
    task: ' coding/implementation ',
    input: 50,
    output: 150,
    requestCount: 1,
    created: '2026-11-26T02:00:00Z',
    updated: '2026-11-26T02:00:00Z',
  },
  {
    id: 'u_task_out',
    sessionId: 'ses_task_out',
    model: 'llm-gamma',
    task: 'internal-mode-7',
    input: 60,
    output: 160,
    requestCount: 2,
    created: '2026-11-26T03:00:00Z',
    updated: '2026-11-26T03:00:00Z',
  },
  {
    // Rules keep authority: the session metadata matches rule 6, so the rule's
    // task type wins even though the task column carries a non-member value.
    id: 'u_task_rule',
    sessionId: 'ses_task_rule',
    model: 'llm-delta',
    task: 'internal-mode-7',
    input: 70,
    output: 170,
    requestCount: 4,
    created: '2026-11-26T04:00:00Z',
    updated: '2026-11-26T04:00:00Z',
  },
  // --- ADR-3 merge limit: same session and model, later row wins. ----------
  {
    id: null,
    sessionId: 'ses_dup',
    model: 'llm-epsilon',
    input: 10,
    output: 20,
    requestCount: 1,
    created: '2026-11-26T05:00:00Z',
    updated: '2026-11-26T05:30:00Z',
  },
  {
    id: null,
    sessionId: 'ses_dup',
    model: 'llm-epsilon',
    input: 80,
    output: 90,
    requestCount: 5,
    created: '2026-11-26T05:00:00Z',
    updated: '2026-11-26T06:00:00Z',
  },
  // --- A row without a model: a per-session roll-up, skipped not guessed. --
  {
    id: 'u_rollup',
    sessionId: 'ses_rollup',
    model: null,
    input: 999,
    output: 999,
    requestCount: 9,
    created: '2026-11-26T07:00:00Z',
    updated: '2026-11-26T07:00:00Z',
  },
  // --- Never-additive token breakdowns. -----------------------------------
  {
    id: 'u_breakdown',
    sessionId: 'ses_breakdown',
    model: 'llm-zeta',
    input: 100,
    cached: 60,
    reasoning: 20,
    output: 40,
    requestCount: 2,
    created: '2026-11-26T08:00:00Z',
    updated: '2026-11-26T08:00:00Z',
  },
  {
    // A NULL total is 0, and the breakdowns that ARE present are never added to
    // it: this row stores input_tokens 0 even though both breakdown columns carry
    // figures. (A table with no total column at all fails closed instead.)
    id: 'u_breakdown_only',
    sessionId: 'ses_breakdown_only',
    model: 'llm-eta',
    input: null,
    cached: 60,
    reasoning: 20,
    output: 40,
    requestCount: 1,
    created: '2026-11-26T08:30:00Z',
    updated: '2026-11-26T08:30:00Z',
  },
  // --- prompt_count from the count column, or defaulted to 1. -------------
  {
    id: 'u_nocount',
    sessionId: 'ses_nocount',
    model: 'llm-theta',
    input: 20,
    output: 30,
    requestCount: null,
    created: '2026-11-26T09:00:00Z',
    updated: '2026-11-26T09:00:00Z',
  },
  {
    id: 'u_count',
    sessionId: 'ses_count',
    model: 'llm-iota',
    input: 25,
    output: 35,
    requestCount: 7,
    created: '2026-11-26T09:30:00Z',
    updated: '2026-11-26T09:30:00Z',
  },
  // --- model shapes: plain + provider column, and a JSON descriptor. ------
  {
    id: 'u_prov_plain',
    sessionId: 'ses_provider',
    model: 'llm-x',
    provider: 'acme',
    input: 5,
    output: 6,
    requestCount: 1,
    created: '2026-11-26T10:00:00Z',
    updated: '2026-11-26T10:00:00Z',
  },
  {
    id: 'u_prov_desc',
    sessionId: 'ses_provider',
    model: '{"id":"llm-y","providerID":"vend"}',
    provider: null,
    input: 7,
    output: 8,
    requestCount: 1,
    created: '2026-11-26T10:10:00Z',
    updated: '2026-11-26T10:10:00Z',
  },
  {
    // Unterminated descriptor with the marker inside: the brace guard must
    // store the fixed fallback and keep the marker out of every artifact.
    id: 'u_brace',
    sessionId: 'ses_brace',
    model: '<marker-in-model>',
    provider: null,
    input: 9,
    output: 9,
    requestCount: 1,
    created: '2026-11-26T10:20:00Z',
    updated: '2026-11-26T10:20:00Z',
  },
  // --- window edges: exactly `since` in, exactly `until` out. -------------
  {
    id: 'u_edge_since',
    sessionId: 'ses_edges',
    model: 'llm-kappa',
    input: 1,
    output: 2,
    requestCount: 1,
    created: '2026-11-23T23:00:00Z',
    updated: CANONICAL_AGENT_WINDOW.sinceUtc,
  },
  {
    id: 'u_edge_until',
    sessionId: 'ses_edges',
    model: 'llm-kappa',
    input: 3,
    output: 4,
    requestCount: 1,
    created: '2026-11-27T23:00:00Z',
    updated: CANONICAL_AGENT_WINDOW.untilUtc,
  },
  // --- older than any canonical window: excluded. -------------------------
  {
    id: 'u_old',
    sessionId: 'ses_old',
    model: 'llm-lambda',
    input: 5,
    output: 5,
    requestCount: 1,
    created: '2026-11-01T01:00:00Z',
    updated: '2026-11-01T01:00:00Z',
  },
  // --- a usage row whose session row does not exist (LEFT JOIN gives n/a). -
  {
    id: 'u_nosess',
    sessionId: 'ses_missing',
    model: 'llm-mu',
    input: 12,
    output: 13,
    requestCount: 1,
    created: '2026-11-26T11:00:00Z',
    updated: '2026-11-26T11:00:00Z',
  },
];

/** Row ids of the three opt-in drift rows, in insertion order. */
export const BAD_ROW_IDS = {
  seconds: 'u_bad_seconds',
  realToken: 'u_bad_real_token',
  noDesignator: 'u_bad_no_designator',
} as const;

const BAD_ROWS: UsageSpec[] = [
  {
    id: BAD_ROW_IDS.seconds,
    sessionId: 'ses_bad_seconds',
    model: 'llm-nu',
    input: 1,
    output: 1,
    requestCount: 1,
    created: '2026-11-26T12:00:00Z',
    // Epoch seconds, not millis: a run must fail loudly rather than land in 1970.
    updated: 1_770_000_000,
  },
  {
    id: BAD_ROW_IDS.realToken,
    sessionId: 'ses_bad_real_token',
    model: 'llm-xi',
    input: 1.5,
    output: 2,
    requestCount: 1,
    created: '2026-11-26T12:10:00Z',
    updated: '2026-11-26T12:10:00Z',
  },
  {
    id: BAD_ROW_IDS.noDesignator,
    sessionId: 'ses_bad_no_designator',
    model: 'llm-omicron',
    input: 3,
    output: 3,
    requestCount: 1,
    created: '2026-11-26T12:20:00Z',
    updated: '2026-11-26 12:20:00',
  },
];

/** Sessions backing the drift rows (they are opt-in, so they are added on demand). */
const BAD_SESSION_IDS = ['ses_bad_seconds', 'ses_bad_real_token', 'ses_bad_no_designator'];

const BULK_SESSION_ID = 'ses_bulk';
const BULK_BASE_MS = Date.parse('2026-11-27T00:00:00Z');
const BULK_MODELS = ['llm-bulk-a', 'llm-bulk-b', 'llm-bulk-c'];
const BULK_TOKEN_INPUT = 500;
const BULK_TOKEN_OUTPUT = 300;

/** Expected stored values per handcrafted usage row id (single source of truth for tests). */
export interface ExpectedRow {
  dayLocal: string;
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
  model: string;
  taskType: string;
  /** How usage_event.source_id was produced. */
  idKind: 'natural' | 'derived';
  /** Whether the row's first and last activity fall on different local days. */
  straddlesMidnight?: boolean;
}

export const EXPECTED_ROWS: Record<string, ExpectedRow> = {
  u_cross_alpha: {
    dayLocal: '2026-11-26',
    inputTokens: 100,
    outputTokens: 300,
    promptCount: 3,
    model: 'llm-alpha',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  // id-less row of ses_cross (the second model row of the midnight-crossing session)
  'ses_cross|llm-beta': {
    dayLocal: '2026-11-27',
    inputTokens: 200,
    outputTokens: 400,
    promptCount: 2,
    model: 'acme/llm-beta',
    taskType: 'Uncategorised',
    idKind: 'derived',
    straddlesMidnight: true,
  },
  u_task_in: {
    dayLocal: '2026-11-26',
    inputTokens: 50,
    outputTokens: 150,
    promptCount: 1,
    model: 'llm-gamma',
    taskType: 'Coding/implementation',
    idKind: 'natural',
  },
  u_task_out: {
    dayLocal: '2026-11-26',
    inputTokens: 60,
    outputTokens: 160,
    promptCount: 2,
    model: 'llm-gamma',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_task_rule: {
    dayLocal: '2026-11-26',
    inputTokens: 70,
    outputTokens: 170,
    promptCount: 4,
    model: 'llm-delta',
    taskType: 'Coding/implementation',
    idKind: 'natural',
  },
  // the merged ses_dup row: the later of the two (session, model) rows wins
  'ses_dup|llm-epsilon': {
    dayLocal: '2026-11-26',
    inputTokens: 80,
    outputTokens: 90,
    promptCount: 5,
    model: 'llm-epsilon',
    taskType: 'Uncategorised',
    idKind: 'derived',
  },
  u_breakdown: {
    dayLocal: '2026-11-26',
    inputTokens: 100,
    outputTokens: 40,
    promptCount: 2,
    model: 'llm-zeta',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_breakdown_only: {
    dayLocal: '2026-11-26',
    inputTokens: 0,
    outputTokens: 40,
    promptCount: 1,
    model: 'llm-eta',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_nocount: {
    dayLocal: '2026-11-26',
    inputTokens: 20,
    outputTokens: 30,
    promptCount: 1,
    model: 'llm-theta',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_count: {
    dayLocal: '2026-11-26',
    inputTokens: 25,
    outputTokens: 35,
    promptCount: 7,
    model: 'llm-iota',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_prov_plain: {
    dayLocal: '2026-11-26',
    inputTokens: 5,
    outputTokens: 6,
    promptCount: 1,
    model: 'acme/llm-x',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_prov_desc: {
    dayLocal: '2026-11-26',
    inputTokens: 7,
    outputTokens: 8,
    promptCount: 1,
    model: 'vend/llm-y',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_brace: {
    dayLocal: '2026-11-26',
    inputTokens: 9,
    outputTokens: 9,
    promptCount: 1,
    model: 'unknown',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_edge_since: {
    dayLocal: '2026-11-24',
    inputTokens: 1,
    outputTokens: 2,
    promptCount: 1,
    model: 'llm-kappa',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
  u_nosess: {
    dayLocal: '2026-11-26',
    inputTokens: 12,
    outputTokens: 13,
    promptCount: 1,
    model: 'llm-mu',
    taskType: 'Uncategorised',
    idKind: 'natural',
  },
};

/** Rows the canonical window excludes or skips (never written). */
export const EXCLUDED_ROW_IDS = ['u_edge_until', 'u_old', 'u_rollup'] as const;

/** The opencode rows written when both tools share one fixture file. */
export const OPENCODE_TABLE_COUNTS = { sessions: 1, messages: 2, events: 2 };

function contentText(marker: string, what: string): string {
  return `[${marker}] generated ${what} — never leaves the adapter`;
}

/** Value physically bound for a usage id column. */
function idBinding(value: unknown): unknown {
  if (value === undefined) {
    return null;
  }
  if (typeof value === 'number' && Number.isInteger(value)) {
    return BigInt(value);
  }
  return value;
}

/** Instant (ms) the adapter resolves for a usage row: time_updated, else time_created. */
function rowInstantMs(row: UsageSpec): number {
  const raw = row.updated ?? row.created;
  return typeof raw === 'number' ? raw : Date.parse(raw);
}

/** Merge key of a row: its natural id, else the (session, model) derived key. */
function mergeKey(row: UsageSpec): string {
  if (row.id !== null) {
    return row.id;
  }
  return `${row.sessionId}|${row.model ?? ''}`;
}

function usableModel(row: UsageSpec): boolean {
  return typeof row.model === 'string' && row.model.trim() !== '';
}

const inWindow = (row: UsageSpec): boolean => {
  const at = rowInstantMs(row);
  return at >= Date.parse(CANONICAL_AGENT_WINDOW.sinceUtc) && at < Date.parse(CANONICAL_AGENT_WINDOW.untilUtc);
};

/** Counts of the handcrafted set the canonical window turns into events. */
function handcraftedCounts(rows: readonly UsageSpec[]): {
  inWindowRows: number;
  expectedSkipped: number;
  expectedEvents: number;
} {
  const visible = rows.filter(inWindow);
  const usable = visible.filter(usableModel);
  return {
    inWindowRows: usable.length,
    expectedSkipped: visible.length - usable.length,
    expectedEvents: new Set(usable.map(mergeKey)).size,
  };
}

/**
 * Build the generated fixture. Returns what was physically written plus the
 * counts the canonical run must produce, so tests assert against facts.
 */
export function writeAgentToolFixture(options: AgentToolFixtureOptions): AgentToolFixtureInfo {
  const marker = options.marker ?? AGENT_FIXTURE_MARKER;
  const dir = options.dir;
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, options.fileName ?? 'agent-tool.db');
  fs.rmSync(dbPath, { force: true });

  const sessions = SESSIONS.slice();
  if (options.withBadRows === true) {
    for (const id of BAD_SESSION_IDS) {
      sessions.push(mkSession(id, { workingDirectory: AGENT_FIXTURE_DIRS.delta }));
    }
  }
  const usageRows: UsageSpec[] = USAGE_ROWS.slice();
  if (options.withBadRows === true) {
    usageRows.push(...BAD_ROWS);
  }
  const bulkRowsList = bulkRows(options.usageCount ?? 0);
  usageRows.push(...bulkRowsList);

  const db = new Database(dbPath);
  let decoyPath = '';
  try {
    db.exec(`
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        working_directory TEXT,
        repository TEXT,
        source TEXT,
        profile TEXT,
        agent TEXT,
        tool_names TEXT,
        title TEXT,
        note TEXT
      );
      CREATE TABLE session_model_usage (
        id TEXT,
        session_id TEXT NOT NULL,
        model TEXT,
        provider TEXT,
        task TEXT,
        input_tokens INTEGER,
        cached_input_tokens INTEGER,
        reasoning_input_tokens INTEGER,
        output_tokens INTEGER,
        request_count INTEGER,
        time_created,
        time_updated,
        prompt TEXT,
        response TEXT,
        content TEXT,
        summary TEXT,
        note TEXT
      );
    `);

    // The decoy is a real generated database whose path is stored as a session
    // working directory: the adapter must treat it as data and never open it.
    decoyPath = path.join(dir, 'decoy.db');
    fs.rmSync(decoyPath, { force: true });
    const decoy = new Database(decoyPath);
    try {
      decoy.exec('CREATE TABLE decoy_values (k TEXT, v TEXT);');
      decoy.prepare('INSERT INTO decoy_values (k, v) VALUES (?, ?)').run('marker', marker);
    } finally {
      decoy.close();
    }

    const insertSession = db.prepare(
      `INSERT INTO sessions (id, working_directory, repository, source, profile, agent, tool_names,
                             title, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertUsage = db.prepare(
      `INSERT INTO session_model_usage (id, session_id, model, provider, task, input_tokens,
                                        cached_input_tokens, reasoning_input_tokens, output_tokens,
                                        request_count, time_created, time_updated,
                                        prompt, response, content, summary, note)
       VALUES (@id, @sessionId, @model, @provider, @task, @input, @cached, @reasoning, @output,
               @requestCount, @created, @updated, @prompt, @response, @content, @summary, @note)`,
    );

    const writeAll = db.transaction(() => {
      for (const session of sessions) {
        const workingDirectory =
          session.workingDirectory === '<decoy>' ? decoyPath : session.workingDirectory;
        insertSession.run(
          session.id,
          workingDirectory,
          session.repository,
          session.source,
          session.profile,
          session.agent,
          session.toolNames,
          contentText(marker, `session title for ${session.id}`),
          contentText(marker, `session note for ${session.id}`),
        );
      }

      for (const row of usageRows) {
        const model = row.model === '<marker-in-model>' ? badParseModelText(marker) : row.model;
        insertUsage.run({
          id: row.id,
          sessionId: row.sessionId,
          model,
          provider: row.provider ?? null,
          task: row.task ?? null,
          input: idBinding(row.input),
          cached: idBinding(row.cached),
          reasoning: idBinding(row.reasoning),
          output: idBinding(row.output),
          requestCount: idBinding(row.requestCount),
          created: typeof row.created === 'number' ? BigInt(row.created) : row.created,
          updated: typeof row.updated === 'number' ? BigInt(row.updated) : row.updated,
          prompt: contentText(marker, `prompt text for ${row.id ?? row.sessionId}`),
          response: contentText(marker, `response text for ${row.id ?? row.sessionId}`),
          content: contentText(marker, `content for ${row.id ?? row.sessionId}`),
          summary: contentText(marker, `summary for ${row.id ?? row.sessionId}`),
          note: contentText(marker, `usage note for ${row.id ?? row.sessionId}`),
        });
      }

      if (options.withOpencodeTables === true) {
        writeOpencodeTables(db, marker);
      }
    });
    writeAll();

    const counts = handcraftedCounts(USAGE_ROWS.concat(bulkRowsList));
    return {
      dbPath,
      decoyPath,
      usageRows: usageRows.length,
      sessions: sessions.length,
      inWindowRows: counts.inWindowRows,
      expectedSkipped: counts.expectedSkipped,
      expectedEvents: counts.expectedEvents,
      opencodeMessages: options.withOpencodeTables === true ? OPENCODE_TABLE_COUNTS.messages : 0,
    };
  } finally {
    db.close();
  }
}

/** Bulk rows, mirroring the insert loop so counts and facts cannot drift apart. */
function bulkRows(count: number): UsageSpec[] {
  const rows: UsageSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    const updated = new Date(BULK_BASE_MS - i * 1000).toISOString();
    const created = new Date(BULK_BASE_MS - i * 1000 - 30_000).toISOString();
    rows.push({
      id: `bulk-${i}`,
      sessionId: BULK_SESSION_ID,
      model: BULK_MODELS[i % BULK_MODELS.length],
      input: i % BULK_TOKEN_INPUT,
      output: i % BULK_TOKEN_OUTPUT,
      requestCount: 1 + (i % 3),
      created,
      updated,
    });
  }
  return rows;
}

/**
 * Unterminated JSON descriptor carrying the marker inside: normaliseModel must
 * fall back and the brace guard must keep the raw text out of the database.
 */
export function badParseModelText(marker: string): string {
  return `{"id":"llm-y","providerID":"vend","note":"${marker}"`;
}

/** Minimal opencode tables in the same file, for the one-file coexistence test. */
function writeOpencodeTables(db: Database.Database, marker: string): void {
  db.exec(`
    CREATE TABLE session_v2 (
      id TEXT PRIMARY KEY,
      directory TEXT,
      agent TEXT,
      model TEXT,
      time_created
    );
    CREATE TABLE session_message (
      id TEXT,
      session_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('user', 'assistant')),
      time_created,
      data TEXT NOT NULL
    );
  `);
  db.prepare(
    'INSERT INTO session_v2 (id, directory, agent, model, time_created) VALUES (?, ?, ?, ?, ?)',
  ).run('oc_ses_1', AGENT_FIXTURE_DIRS.alphaSrc, 'build', 'glm-4.6', '2026-11-26T13:00:00Z');
  const insertMessage = db.prepare(
    'INSERT INTO session_message (id, session_id, type, time_created, data) VALUES (?, ?, ?, ?, ?)',
  );
  insertMessage.run(
    'oc_msg_1',
    'oc_ses_1',
    'user',
    '2026-11-26T13:00:00Z',
    JSON.stringify({ agent: 'build', text: contentText(marker, 'opencode prompt') }),
  );
  insertMessage.run(
    'oc_msg_2',
    'oc_ses_1',
    'assistant',
    BigInt(Date.UTC(2026, 10, 26, 13, 1, 0)),
    JSON.stringify({
      model: 'glm-4.6',
      tokens: { input: 40, output: 120 },
      text: contentText(marker, 'opencode response'),
    }),
  );
}
