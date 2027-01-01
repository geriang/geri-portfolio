import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { AGENT_TOOL } from '../../src/import/adapters/agentToolAdapter';
import { OPENCODE_TOOL } from '../../src/import/adapters/opencodeAdapter';
import { CHAT_TOOL } from '../../src/import/adapters/chatToolAdapter';
import { writeChatToolFixture } from './chatToolDb';
import {
  TaskRule,
  TaskRulesConfig,
  defaultTaskRulesConfigPath,
  loadTaskRulesConfig,
} from '../../src/import/taskRules';

/**
 * US-15 generated spanning fixture builders (NFR-5: invented constants only —
 * no real prompts, paths or personal data; Agent-tool / Chat-tool aliases
 * only). Each builder writes one self-contained source database per
 * registered adapter's own fixture convention, with generated rows spread
 * over MORE than twelve months around a fixed reference `--now`, so the
 * backfill default window (computeBackfillWindow's 12 calendar months,
 * Asia/Singapore-midnight anchored) excludes the oldest days and keeps
 * everything inside.
 *
 * Every value the tests compare against is recorded HERE, in the generator's
 * own arithmetic (never read back from the database): the per-`(tool,
 * day_local)` expected totals — COUNT, token sums and the prompt sum — that
 * `tests/backfill.test.ts` matches against the `GROUP BY day_local` query
 * over usage_event.
 *
 * Row-shape decisions that keep the equality exact:
 *  - every row carries a NATURAL id, so no derived-id folding can collapse
 *    rows and the re-import re-reads the same (tool, source_id) pairs;
 *  - instants are whole epoch milliseconds physically written as INTEGERs,
 *    so both adapters store them in the exact `toISOString()` text shape
 *    (the window-scoped set-difference compares them as text);
 *  - no row sits on either window edge: the day base sits at `09:07` SGT in
 *    five-minute steps, so no instant is ever `10:00` SGT (the reference
 *    now's UTC minute) or the `00:00` SGT day cut, and rows at or after the
 *    reference `--now` are never written;
 *  - the marker bait lives only in the free-text columns (opencode
 *    `data.text`; Agent-tool title/note/prompt/response/content/summary)
 *    plus ONE task-column value per build — the task column names no rule
 *    key and has no activity.db column (US-26 ses_dup precedent), so the
 *    bait can only ever leak through a defect.
 *
 * Sessions share per-index definitions across both tools so the same
 * expected task types apply to both adapters: `build` in a src directory
 * (Coding/implementation), `general` (matches nothing under the merged /
 * rules-v1 config — the AC-3 flip target), `scribe` (matches nothing under
 * any config — the reachable-Uncategorised row) and `review`
 * (Review/testing).
 */

/** Fixed run instant every window test passes as --now (SGT 10:00). */
export const SPANNING_REFERENCE_NOW = '2026-12-31T02:00:00.000Z';

/**
 * computeBackfillWindow(reference, 12) pinned here, so the fixture's
 * in/out split is independent of the implementation: the reference SGT day
 * `2026-12-31` minus twelve calendar months is `2025-12-31`, whose SGT
 * midnight is 2025-12-30T16:00:00Z (Asia/Singapore is fixed UTC+8).
 */
export const SPANNING_SINCE_UTC = '2025-12-30T16:00:00.000Z';
export const SPANNING_UNTIL_UTC = SPANNING_REFERENCE_NOW;
export const SPANNING_FIRST_IN_WINDOW_DAY = '2025-12-31';

/** First SGT day written — ~13.5 months before the reference now (AC-1). */
export const SPANNING_FIRST_DAY = '2025-11-15';
/** Last SGT day enumerated (the reference now's own SGT day). */
export const SPANNING_LAST_DAY = '2026-12-31';

/** Default marker bait for both builders. */
export const SPANNING_FIXTURE_MARKER = 'MK-span-content-3d9e77a1';

/**
 * Bulk scale used by the AC-2/AC-3 wall-time runs (thousands per tool).
 * The generator's default: each ingested row builds a per-call day
 * formatter in the merged ingest path, so total row count drives child
 * memory directly — this is the largest scale that keeps every spawned
 * CLI child inside this container's headroom while still clearing the
 * >2 000 rows-per-tool floor with margin.
 */
export const SPANNING_BULK_ROWS_PER_SESSION = 2;

/** One shared session definition; the task types are config-relative facts. */
export interface SpanningSessionDef {
  key: string;
  /** metadata `agent` value (session column, classifier input). */
  agent: string;
  /** metadata `directory` value; only `build-src` carries a rule keyword. */
  directory: string;
  /** Plain model name — stored exactly as given by both adapters. */
  model: string;
  /** Value written to the Agent-tool task column (`{{MARKER}}` is replaced). */
  taskColumn: string;
  /** Stored task_type under the merged (== rules-v1) ordered rules. */
  taskTypeV1: string;
  /** Stored task_type once the rules-v2 extra rule joins the list. */
  taskTypeV2: string;
}

export const SPANNING_SESSIONS: readonly SpanningSessionDef[] = [
  {
    key: 'build-src',
    agent: 'build',
    directory: '/fixture/projects/alpha/src',
    model: 'llm-span-alpha',
    taskColumn: 'mode-span-a',
    taskTypeV1: 'Coding/implementation',
    taskTypeV2: 'Coding/implementation',
  },
  {
    key: 'general-none',
    agent: 'general',
    directory: '/fixture/projects/none',
    model: 'llm-span-beta',
    taskColumn: 'mode-span-b',
    taskTypeV1: 'Uncategorised',
    taskTypeV2: 'Planning/design',
  },
  {
    key: 'scribe-none',
    agent: 'scribe',
    directory: '/fixture/projects/none',
    model: 'llm-span-gamma',
    // The AC-5 bait inside a classifier input no rule keys on and no
    // activity.db column stores.
    taskColumn: 'internal-{{MARKER}}-mode',
    taskTypeV1: 'Uncategorised',
    taskTypeV2: 'Uncategorised',
  },
  {
    key: 'review-none',
    agent: 'review',
    directory: '/fixture/projects/none',
    model: 'llm-span-delta',
    taskColumn: 'mode-span-d',
    taskTypeV1: 'Review/testing',
    taskTypeV2: 'Review/testing',
  },
];

/** The shared session row id (both tools use it as their session key). */
export function spanningSessionId(sessionIndex: number): string {
  return `ses_span_${SPANNING_SESSIONS[sessionIndex].key}`;
}

/** Per-day expected totals — the "independent totals" AC-1 compares to. */
export interface SpanningDayTotal {
  events: number;
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
}

export interface SpanningFixtureOptions {
  /** Directory the source database is written into. */
  dir: string;
  /** File name inside `dir`. */
  fileName?: string;
  /** Unique bait for the free-text columns and the one task-column value. */
  marker?: string;
  /** Generated rows per session per SGT day (default 2; bulk uses more). */
  rowsPerSessionPerDay?: number;
}

export interface SpanningFixtureInfo {
  tool: string;
  dbPath: string;
  marker: string;
  /** Rows physically written to the source table (all days, incl. old). */
  rowsWritten: number;
  /**
   * Expected usage_event contributions keyed by day_local: only rows whose
   * instant falls inside [SPANNING_SINCE_UTC, SPANNING_UNTIL_UTC).
   */
  totalsByDay: Record<string, SpanningDayTotal>;
  /** day_local values with at least one in-window row (ascending). */
  inWindowDays: string[];
  /** SGT days whose physically-written rows all predate the window. */
  oldDays: string[];
  /** Agent-tool only: physically written row ids per session index. */
  rowIdsBySession?: Record<number, string[]>;
}

export type SpanningBuilder = (options: SpanningFixtureOptions) => SpanningFixtureInfo;

/* ------------------------------------------------------------------ *
 * Shared generation arithmetic (single source of truth per row).
 * ------------------------------------------------------------------ */

function sgtDays(): string[] {
  const days: string[] = [];
  const firstMs = Date.parse(`${SPANNING_FIRST_DAY}T00:00:00+08:00`);
  const lastMs = Date.parse(`${SPANNING_LAST_DAY}T00:00:00+08:00`);
  for (let ms = firstMs; ms <= lastMs; ms += 24 * 60 * 60 * 1000) {
    days.push(new Date(ms + 8 * 60 * 60 * 1000).toISOString().slice(0, 10));
  }
  return days;
}

/**
 * The k-th generated instant of one SGT day: 09:07 SGT plus five-minute
 * steps. Its minutes are always `2 mod 5`, so no instant can land on
 * `10:00` SGT (= the reference now) or on the `00:00` SGT day cut, and
 * every row stays inside its own SGT day (latest: 11:42 SGT).
 */
function instantMs(day: string, k: number): number {
  return Date.parse(`${day}T00:00:00+08:00`) + (9 * 60 + 7) * 60 * 1000 + k * 5 * 60 * 1000;
}

/** The SGT calendar day of an instant — fixed UTC+8, no Intl (independent). */
export function spanningDayLocal(utcMs: number): string {
  return new Date(utcMs + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** One physically-written row plus its expected stored figures. */
interface GeneratedRow {
  id: string;
  sessionIndex: number;
  dayIndex: number;
  rowIndex: number;
  instantMs: number;
  dayLocal: string;
  /** opencode user rows prompt; assistant rows carry the tokens. */
  isUser: boolean;
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
}

/**
 * Enumerate the generated rows for one tool across the whole >12-month span.
 * Rows at or after the reference now are never produced; the per-day totals
 * count ONLY the in-window rows, from the same arithmetic that is physically
 * written — never a hand-copied number.
 */
function generatedRows(
  prefix: string,
  rowsPerSessionPerDay: number,
  userRow: (rowIndex: number) => boolean,
  tokens: (row: { dayIndex: number; rowIndex: number }) => { input: number; output: number },
  prompts: (row: { dayIndex: number; rowIndex: number }) => number,
): { rows: GeneratedRow[]; totalsByDay: Record<string, SpanningDayTotal>; oldDays: string[] } {
  const untilMs = Date.parse(SPANNING_UNTIL_UTC);
  const sinceMs = Date.parse(SPANNING_SINCE_UTC);
  const days = sgtDays();
  const rows: GeneratedRow[] = [];
  const totalsByDay: Record<string, SpanningDayTotal> = {};
  const oldDays: string[] = [];
  days.forEach((day, dayIndex) => {
    let dayHasInWindowRow = false;
    SPANNING_SESSIONS.forEach((_, sessionIndex) => {
      for (let rowIndex = 0; rowIndex < rowsPerSessionPerDay; rowIndex += 1) {
        const k = sessionIndex * rowsPerSessionPerDay + rowIndex;
        const at = instantMs(day, k);
        if (at >= untilMs) {
          continue;
        }
        const isUser = userRow(rowIndex);
        const figure = { dayIndex, rowIndex };
        const { input, output } = isUser ? { input: 0, output: 0 } : tokens(figure);
        const promptCount = prompts(figure);
        const row: GeneratedRow = {
          id: `${prefix}-${dayIndex}-${sessionIndex}-${rowIndex}`,
          sessionIndex,
          dayIndex,
          rowIndex,
          instantMs: at,
          dayLocal: spanningDayLocal(at),
          isUser,
          inputTokens: input,
          outputTokens: output,
          promptCount,
        };
        rows.push(row);
        if (at >= sinceMs) {
          dayHasInWindowRow = true;
          const total = totalsByDay[row.dayLocal] ?? {
            events: 0,
            inputTokens: 0,
            outputTokens: 0,
            promptCount: 0,
          };
          total.events += 1;
          total.inputTokens += row.inputTokens;
          total.outputTokens += row.outputTokens;
          total.promptCount += row.promptCount;
          totalsByDay[row.dayLocal] = total;
        }
      }
    });
    if (!dayHasInWindowRow) {
      oldDays.push(day);
    }
  });
  return { rows, totalsByDay, oldDays };
}

function composeText(marker: string, id: string): string {
  return `[${marker}] generated span content ${id} — never leaves the adapter`;
}

function prepareSourceFile(dir: string, fileName: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, fileName);
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });
  return dbPath;
}

function sortedDayKeys(totals: Record<string, SpanningDayTotal>): string[] {
  return Object.keys(totals).sort();
}

/* ------------------------------------------------------------------ *
 * The opencode-shaped source database (self-contained minimal DDL).
 * ------------------------------------------------------------------ */

/** opencode token figures: pure functions of (dayIndex, rowIndex). */
function opencodeTokens(figure: { dayIndex: number; rowIndex: number }): {
  input: number;
  output: number;
} {
  return {
    input: (figure.dayIndex * 13 + figure.rowIndex * 7) % 400,
    output: (figure.dayIndex * 17 + figure.rowIndex * 11) % 250,
  };
}

export function writeSpanningOpencodeFixture(options: SpanningFixtureOptions): SpanningFixtureInfo {
  const marker = options.marker ?? SPANNING_FIXTURE_MARKER;
  const rowsPer = options.rowsPerSessionPerDay ?? 2;
  const dbPath = prepareSourceFile(options.dir, options.fileName ?? 'span-opencode.db');
  const { rows, totalsByDay, oldDays } = generatedRows(
    'os',
    rowsPer,
    (rowIndex) => rowIndex % 2 === 1,
    opencodeTokens,
    (figure) => (figure.rowIndex % 2 === 1 ? 1 : 0),
  );

  const db = new Database(dbPath);
  try {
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
    const insertSession = db.prepare(
      'INSERT INTO session_v2 (id, directory, agent, model, time_created) VALUES (?, ?, ?, ?, ?)',
    );
    const insertMessage = db.prepare(
      'INSERT INTO session_message (id, session_id, type, time_created, data) VALUES (?, ?, ?, ?, ?)',
    );
    const writeAll = db.transaction(() => {
      SPANNING_SESSIONS.forEach((def, sessionIndex) => {
        insertSession.run(
          spanningSessionId(sessionIndex),
          def.directory,
          def.agent,
          def.model,
          '2025-11-15T01:07:00.000Z',
        );
      });
      for (const row of rows) {
        const def = SPANNING_SESSIONS[row.sessionIndex];
        const data: Record<string, unknown> = {
          agent: def.agent,
          text: composeText(marker, row.id),
        };
        if (!row.isUser) {
          data.model = def.model;
          data.tokens = { input: row.inputTokens, output: row.outputTokens };
        }
        insertMessage.run(
          row.id,
          spanningSessionId(row.sessionIndex),
          row.isUser ? 'user' : 'assistant',
          // BigInt binds as SQLite INTEGER; a JS number would bind as REAL.
          BigInt(row.instantMs),
          JSON.stringify(data),
        );
      }
    });
    writeAll();
  } finally {
    db.close();
  }

  return {
    tool: OPENCODE_TOOL,
    dbPath,
    marker,
    rowsWritten: rows.length,
    totalsByDay,
    inWindowDays: sortedDayKeys(totalsByDay),
    oldDays,
  };
}

/* ------------------------------------------------------------------ *
 * The Agent-tool-shaped source database (self-contained minimal DDL).
 * ------------------------------------------------------------------ */

/** Agent-tool token figures: pure functions of (dayIndex, rowIndex). */
function agentTokens(figure: { dayIndex: number; rowIndex: number }): {
  input: number;
  output: number;
} {
  return {
    input: (figure.dayIndex * 7 + figure.rowIndex * 5) % 300,
    output: (figure.dayIndex * 23 + figure.rowIndex * 9) % 200,
  };
}

/** The count column drives prompt_count exactly (never the 1-default). */
function agentPrompts(figure: { dayIndex: number; rowIndex: number }): number {
  return (figure.rowIndex % 3) + 1;
}

export function writeSpanningAgentToolFixture(options: SpanningFixtureOptions): SpanningFixtureInfo {
  const marker = options.marker ?? SPANNING_FIXTURE_MARKER;
  const rowsPer = options.rowsPerSessionPerDay ?? 2;
  const dbPath = prepareSourceFile(options.dir, options.fileName ?? 'span-agent-tool.db');
  const { rows, totalsByDay, oldDays } = generatedRows(
    'au',
    rowsPer,
    () => false, // aggregate usage rows; the count column drives prompts
    agentTokens,
    agentPrompts,
  );

  const db = new Database(dbPath);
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
    const insertSession = db.prepare(
      `INSERT INTO sessions (id, working_directory, repository, source, profile, agent,
                             tool_names, title, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    // provider stays NULL so the plain model name is stored exactly as
    // given; the count role resolves through request_count, the first
    // present candidate of the merged chain.
    const insertUsage = db.prepare(
      `INSERT INTO session_model_usage (id, session_id, model, provider, task,
                                        input_tokens, cached_input_tokens,
                                        reasoning_input_tokens, output_tokens,
                                        request_count, time_created, time_updated,
                                        prompt, response, content, summary, note)
       VALUES (@id, @sessionId, @model, NULL, @task,
               @inputTokens, NULL, NULL, @outputTokens,
               @requestCount, @created, @updated,
               @prompt, @response, @content, @summary, @note)`,
    );
    const writeAll = db.transaction(() => {
      SPANNING_SESSIONS.forEach((def, sessionIndex) => {
        insertSession.run(
          spanningSessionId(sessionIndex),
          def.directory,
          'fixture-repo-alpha',
          'cli',
          'default',
          def.agent,
          'edit',
          composeText(marker, `title-${def.key}`),
          composeText(marker, `note-${def.key}`),
        );
      });
      for (const row of rows) {
        const def = SPANNING_SESSIONS[row.sessionIndex];
        insertUsage.run({
          id: row.id,
          sessionId: spanningSessionId(row.sessionIndex),
          model: def.model,
          task: def.taskColumn.replaceAll('{{MARKER}}', marker),
          inputTokens: row.inputTokens,
          outputTokens: row.outputTokens,
          requestCount: row.promptCount,
          // INTEGER epoch millis: time_updated is the preferred instant and
          // lands in usage_event verbatim (toISOString text shape).
          created: BigInt(row.instantMs - 60 * 60 * 1000),
          updated: BigInt(row.instantMs),
          prompt: composeText(marker, `${row.id}-prompt`),
          response: composeText(marker, `${row.id}-response`),
          content: composeText(marker, `${row.id}-content`),
          summary: composeText(marker, `${row.id}-summary`),
          note: composeText(marker, `${row.id}-note`),
        });
      }
    });
    writeAll();
  } finally {
    db.close();
  }

  const rowIdsBySession: Record<number, string[]> = {};
  for (const row of rows) {
    (rowIdsBySession[row.sessionIndex] ??= []).push(row.id);
  }
  return {
    tool: AGENT_TOOL,
    dbPath,
    marker,
    rowsWritten: rows.length,
    totalsByDay,
    inWindowDays: sortedDayKeys(totalsByDay),
    oldDays,
    rowIdsBySession,
  };
}

/* ------------------------------------------------------------------ *
 * The Chat-tool-shaped source database (self-contained minimal DDL,
 * written into the US-18 fixture builder's own chat_message shape).
 * ------------------------------------------------------------------ */

/** Chat-tool token figures: pure functions of (dayIndex, rowIndex). */
function chatTokens(figure: { dayIndex: number; rowIndex: number }): {
  input: number;
  output: number;
} {
  return {
    input: (figure.dayIndex * 11 + figure.rowIndex * 13) % 350,
    output: (figure.dayIndex * 19 + figure.rowIndex * 13) % 220,
  };
}

/**
 * The third spanning source shape (US-15 registry × US-18 adapter): the
 * per-message chat_message table as the US-18 Chat-tool fixture builder
 * writes it (full inventory columns, the affinity-less bait columns),
 * holding THIS generator's rows. The builder's canonical rows belong to the
 * US-18 canonical window and are replaced wholesale, so every stored row
 * and every expected total come from the same generatedRows arithmetic —
 * never a hand-copied number.
 *
 * Row-shape decisions keeping every registry-relative assertion exact:
 *  - every row carries a NATURAL id (the adapter's natural-bypass), so no
 *    fold and a stable (tool, source_id) across re-reads — the aged-row
 *    set-difference re-yields every row unchanged;
 *  - created_at is whole epoch milliseconds physically written as INTEGER
 *    (BigInt), so toInstantParts stores the exact toISOString() text shape
 *    with no truncated/rescaled flag, and the window set-difference
 *    compares stable text;
 *  - usage is a plain JSON object on EVERY row (the first chain key of each
 *    side; user rows carry the usable zero pair) — no row is absent,
 *    malformed or brace-baited, so the Chat-tool contributes 0 to every
 *    success-only summary suffix (tokens_missing / usage_skipped /
 *    model_fallbacks / instant flags / rows_folded stay empty);
 *  - role is exactly 'user' (prompt 1) or 'assistant' (prompt 0), and the
 *    plain model name is stored as given.
 * The marker bait lives only in the never-selected content columns
 * (content/output/status_history/error/context_summary/meta).
 */
export function writeSpanningChatToolFixture(options: SpanningFixtureOptions): SpanningFixtureInfo {
  const marker = options.marker ?? SPANNING_FIXTURE_MARKER;
  const rowsPer = options.rowsPerSessionPerDay ?? 2;
  const fileName = options.fileName ?? 'span-chat-tool.db';
  const { rows, totalsByDay, oldDays } = generatedRows(
    'cu',
    rowsPer,
    (rowIndex) => rowIndex % 2 === 1, // user rows prompt; assistant rows carry the tokens
    chatTokens,
    (figure) => (figure.rowIndex % 2 === 1 ? 1 : 0),
  );

  // The table comes from the US-18 builder itself (inventory DDL and the
  // WAL-mode creation included); its canonical rows are removed below.
  const base = writeChatToolFixture({ dir: options.dir, fileName, marker, usageCount: 0 });
  const dbPath = base.dbPath;
  base.close();

  const db = new Database(dbPath);
  try {
    db.pragma('journal_mode = DELETE'); // sibling parity: no live -wal here
    db.exec('DELETE FROM chat_message');
    const insert = db.prepare(
      `INSERT INTO chat_message (
         id, chat_id, user_id, role, parent_id, content, output, model_id,
         files, sources, embeds, done, status_history, error, usage,
         created_at, updated_at, context_summary, meta
       ) VALUES (
         @id, @chatId, @userId, @role, NULL, @content, @output, @modelId,
         NULL, NULL, NULL, 1, @statusHistory, @error, @usage,
         @created, @updated, @contextSummary, @meta
       )`,
    );
    const writeAll = db.transaction(() => {
      for (const row of rows) {
        const def = SPANNING_SESSIONS[row.sessionIndex];
        insert.run({
          id: row.id,
          chatId: spanningSessionId(row.sessionIndex),
          userId: 'usr_fixture_generated',
          role: row.isUser ? 'user' : 'assistant',
          content: composeText(marker, `${row.id}-content`),
          output: composeText(marker, `${row.id}-output`),
          modelId: def.model,
          statusHistory: composeText(marker, `${row.id}-status`),
          error: composeText(marker, `${row.id}-error`),
          usage: JSON.stringify({
            prompt_tokens: row.inputTokens,
            completion_tokens: row.outputTokens,
          }),
          // INTEGER epoch millis: the Chat-tool's only instant role, stored
          // verbatim in the toISOString() text shape the set-difference uses.
          created: BigInt(row.instantMs),
          updated: null, // volatile column: no adapter role reads it
          contextSummary: composeText(marker, `${row.id}-summary`),
          meta: JSON.stringify({ note: composeText(marker, `${row.id}-meta`) }),
        });
      }
    });
    writeAll();
  } finally {
    db.close();
  }

  return {
    tool: CHAT_TOOL,
    dbPath,
    marker,
    rowsWritten: rows.length,
    totalsByDay,
    inWindowDays: sortedDayKeys(totalsByDay),
    oldDays,
  };
}

/* ------------------------------------------------------------------ *
 * Registry-driven build: one source shape per registered adapter.
 * ------------------------------------------------------------------ */

const SPANNING_BUILDERS: Record<string, SpanningBuilder> = {
  [OPENCODE_TOOL]: writeSpanningOpencodeFixture,
  [AGENT_TOOL]: writeSpanningAgentToolFixture,
  [CHAT_TOOL]: writeSpanningChatToolFixture,
};

/**
 * The spanning builder for one registered tool. A third adapter joining
 * ADAPTER_FACTORIES gains its source shape here (the US-18 pass), exactly
 * where the merged fixture builders gained theirs.
 */
export function spanningBuilderFor(tool: string): SpanningBuilder {
  const builder = SPANNING_BUILDERS[tool];
  if (builder === undefined) {
    throw new Error(
      `no spanning fixture builder for tool "${tool}"; add its source shape to SPANNING_BUILDERS`,
    );
  }
  return builder;
}

/** The tools the spanning generator can build a source database for. */
export const SPANNING_TOOLS = Object.keys(SPANNING_BUILDERS);

/* ------------------------------------------------------------------ *
 * Rules-v1/v2 copies for the AC-3 re-import. Generated under a temp
 * root; backend/config/task-rules.json itself is never edited.
 * ------------------------------------------------------------------ */

/** The extra rule rules-v2 appends to the END of the v1 (== merged) list. */
export const SPANNING_RULES_V2_EXTRA: TaskRule = {
  taskType: 'Planning/design',
  match: { agent: ['general'] },
};

/**
 * rules-v1: a generated copy of the versioned repo config — the rules the
 * stored rows were classified under "before" (AC-3).
 */
export function spanningRulesV1(): TaskRulesConfig {
  const loaded = loadTaskRulesConfig(defaultTaskRulesConfigPath());
  return JSON.parse(JSON.stringify(loaded)) as TaskRulesConfig;
}

/** rules-v2: v1 with the extra rule appended (first-match-wins keeps the rest). */
export function spanningRulesV2(): TaskRulesConfig {
  const v1 = spanningRulesV1();
  return { ...v1, rules: [...v1.rules, SPANNING_RULES_V2_EXTRA] };
}
