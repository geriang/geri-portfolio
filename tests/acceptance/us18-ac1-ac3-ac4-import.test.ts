import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { runImport } from '../../backend/src/import/runImport';
import { ChatToolAdapter } from '../../backend/src/import/adapters/chatToolAdapter';
import {
  CHAT_COLUMN_CANDIDATES,
  MESSAGE_TABLE_CANDIDATES,
} from '../../backend/src/import/adapters/chatToolAdapter';
import { MODEL_FALLBACK } from '../../backend/src/import/modelNormalise';
import { loadTaskRulesConfig } from '../../backend/src/import/taskRules';
import {
  CANONICAL_CHAT_WINDOW,
  ChatFixtureInfo,
  writeChatToolFixture,
} from '../../backend/tests/fixtures/chatToolDb';

/**
 * US-18 acceptance tests (AC-1, AC-3, AC-4) — written independently of the
 * adapter's own helpers: every expected per-day total is recomputed HERE,
 * from the physical fixture rows, using sqlite json_extract over the JSON
 * usage column and the +8h (Asia/Singapore, whole-hours-only zone) day
 * offset. Nothing from chatToolMap/agentToolMap is imported: if the adapter
 * and this file agree, two independent derivations agree.
 *
 * The key chains mirrored below are the story's own: the spec pins the input
 * chain prompt_tokens -> input_tokens -> prompt_eval_count -> prompt_token,
 * the output chain completion_tokens -> output_tokens -> eval_count ->
 * response_tokens -> response_token, the cache hit/miss pair summed ONLY when
 * the input chain is empty, and the prompt rule user-role -> 1 with the
 * default-with-signal (unusable role -> 1).
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us18-acc14-'));
const config = loadTaskRulesConfig();
const envBackup: Record<string, string | undefined> = {
  ACTIVITY_DB_PATH: process.env.ACTIVITY_DB_PATH,
  TASK_RULES_CONFIG_PATH: process.env.TASK_RULES_CONFIG_PATH,
  ACTIVITY_TIMEZONE: process.env.ACTIVITY_TIMEZONE,
};

let dbCounter = 0;
const freshActivityPath = () => path.join(tmpRoot, `activity-${dbCounter++}.db`);

const WINDOW = { sinceUtc: '2026-11-24T00:00:00Z', untilUtc: '2026-11-28T00:00:00Z' };
const NOW = () => new Date('2026-11-28T00:00:00Z');

const fixture: ChatFixtureInfo = writeChatToolFixture({ dir: path.join(tmpRoot, 'source') });

afterAll(() => {
  try {
    fixture.close();
  } catch {
    /* already closed */
  }
  for (const [key, value] of Object.entries(envBackup)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function importChat(activityPath: string) {
  return runImport({
    adapters: [new ChatToolAdapter({ sourceDbPath: fixture.dbPath, tempRootHint: tmpRoot })],
    activityDbPath: activityPath,
    window: WINDOW,
    rulesConfig: config,
    now: NOW,
  });
}

/* ------------------------------------------------------------------ *
 * Independent source-of-truth: read the fixture's physical rows through
 * sqlite itself (json_extract + the +8h local-day offset), never the
 * adapter's rule functions.
 * ------------------------------------------------------------------ */

interface SourceRow {
  id: string | null;
  chat_id: string;
  role: string | null;
  model_id: string | null;
  usage: string | null;
  created_at: number | string;
  input: number;
  output: number;
  prompt: number;
  day: string;
  model: string;
}

const IN_CHAIN = ['prompt_tokens', 'input_tokens', 'prompt_eval_count', 'prompt_token'];
const OUT_CHAIN = [
  'completion_tokens',
  'output_tokens',
  'eval_count',
  'response_tokens',
  'response_token',
];
const CACHE_KEYS = ['prompt_cache_hit_tokens', 'prompt_cache_miss_tokens'];

function chainExpr(keys: readonly string[]): string {
  return keys.map((k) => `json_extract(usage, '$.${k}')`).join(', ');
}

/**
 * Read every chat_message row with in-sqlite token/day arithmetic.
 * The usage column may hold malformed TEXT (json_extract would throw), so
 * every extraction is guarded by typeof/json_valid; created_at may be epoch
 * seconds (INTEGER/REAL) or an ISO TEXT instant, so both classes are turned
 * into unix seconds before the +8h Asia/Singapore day is taken.
 */
function sourceRows(): SourceRow[] {
  const chainIn = chainExpr(IN_CHAIN);
  const db = new Database(fixture.dbPath, { readonly: true });
  try {
    const usable = `typeof(usage) = 'text' AND json_valid(usage) = 1`;
    const rows = db
      .prepare(
        `SELECT
           id, chat_id, role, model_id, usage, created_at,
           (CASE WHEN ${usable}
                 THEN COALESCE(${chainIn},
                   (CASE WHEN COALESCE(${chainIn}) IS NULL
                         THEN COALESCE(json_extract(usage, '$.${CACHE_KEYS[0]}'), 0)
                            + COALESCE(json_extract(usage, '$.${CACHE_KEYS[1]}'), 0)
                         ELSE NULL END),
                   0)
                 ELSE 0 END) AS input,
           (CASE WHEN ${usable}
                 THEN COALESCE(${chainExpr(OUT_CHAIN)}, 0)
                 ELSE 0 END) AS output,
           (CASE WHEN typeof(usage) = 'text' AND json_valid(usage) = 0 THEN 1 ELSE 0 END) AS bad_usage,
           (CASE WHEN model_id IS NULL OR trim(model_id) = '' THEN 1 ELSE 0 END) AS bad_model,
           date(
             (CASE WHEN typeof(created_at) IN ('integer', 'real') THEN created_at
                   WHEN typeof(created_at) = 'text'
                     THEN CAST(strftime('%s', substr(created_at, 1, 19)) AS INTEGER)
                   ELSE NULL END),
             'unixepoch', '+8 hours') AS day,
           (CASE WHEN lower(trim(role)) = 'user' THEN 1
                 WHEN role IS NULL OR trim(role) = '' THEN 1
                 ELSE 0 END) AS prompt
         FROM chat_message ORDER BY rowid ASC`
      )
      .all() as Array<Omit<SourceRow, 'model'> & { bad_usage: number; bad_model: number }>;
    return rows.map((row) => ({
      ...row,
      model:
        row.model_id !== null && row.model_id.trim() !== '' && !row.model_id.includes('{')
          ? row.model_id
          : MODEL_FALLBACK,
    }));
  } finally {
    db.close();
  }
}

/** Resolve the stored instant to unix ms independently of the adapter's parser. */
function rowInstantMs(value: number | string): number {
  if (typeof value === 'number') {
    return Math.trunc(value * 1000); // epoch seconds -> ms, sub-ms fraction truncated
  }
  return Date.parse(value);
}

/** Rows the story's rules exclude (never stored) — each exclusion re-derived
 * from the physical row here, not copied from any test helper. */
function storableRows(rows: SourceRow[]): SourceRow[] {
  const sinceMs = Date.parse(WINDOW.sinceUtc);
  const untilMs = Date.parse(WINDOW.untilUtc);
  return rows.filter((row) => {
    const instantMs = rowInstantMs(row.created_at);
    if (!Number.isFinite(instantMs) || instantMs < 1e12 || instantMs > 1e14) {
      return false; // unresolvable instant (epoch-seconds band)
    }
    if (instantMs < sinceMs || instantMs >= untilMs) {
      return false; // window: inclusive since, exclusive until
    }
    if (row.bad_model === 1) {
      return false; // skipped for want of a usable model
    }
    if (row.bad_usage === 1) {
      return false; // skipped for a present-but-unusable usage value
    }
    return true;
  });
}

interface DayTotals {
  [day: string]: { input: number; output: number; prompt: number };
}

/**
 * Independent per-day totals. Folding rows onto a shared derived id can only
 * merge rows of the same chat/model/instant — always the same local day —
 * so per-day sums are fold-invariant and need no knowledge of the id basis.
 */
function independentTotals(rows: SourceRow[]): DayTotals {
  const totals: DayTotals = {};
  for (const row of rows) {
    const held = totals[row.day] ?? { input: 0, output: 0, prompt: 0 };
    held.input += row.input;
    held.output += row.output;
    held.prompt += row.prompt;
    totals[row.day] = held;
  }
  return totals;
}

function storedTotals(activityPath: string): DayTotals {
  const db = new Database(activityPath, { readonly: true });
  try {
    const rows = db
      .prepare(
        `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
                SUM(prompt_count) AS prompt
         FROM usage_event WHERE tool = 'chat-tool' GROUP BY day_local ORDER BY day_local`
      )
      .all() as Array<{ day: string; input: number; output: number; prompt: number }>;
    const totals: DayTotals = {};
    for (const row of rows) {
      totals[row.day] = { input: row.input, output: row.output, prompt: row.prompt };
    }
    return totals;
  } finally {
    db.close();
  }
}

function storedEvents(activityPath: string, chatId: string): Array<Record<string, unknown>> {
  const db = new Database(activityPath, { readonly: true });
  try {
    return db
      .prepare(
        `SELECT tool, source_id, occurred_at_utc, day_local, input_tokens, output_tokens,
                prompt_count, model, task_type
         FROM usage_event WHERE tool = 'chat-tool' AND source_id = ? ORDER BY source_id`
      )
      .all(chatId) as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const physical = sourceRows();
const stored = storableRows(physical);

describe('US-18 AC-1: per-day token sums from the JSON usage column', () => {
  const activityPath = freshActivityPath();
  const run = importChat(activityPath);

  it('the run succeeds over every in-window row', () => {
    expect(run.status).toBe('success');
    expect(physical.length).toBeGreaterThan(0);
    expect(stored.length).toBeGreaterThan(0);
  });

  it('per-day SUM(input_tokens)/SUM(output_tokens) equal sums recomputed via sqlite json_extract over the source rows', () => {
    expect(storedTotals(activityPath)).toEqual(independentTotals(stored));
  });

  it('the named OpenAI-style row stores its prompt_tokens/completion_tokens with its model reference', () => {
    const raw = physical.find((row) => row.id === 'msg_oa_assist');
    expect(raw).toBeDefined();
    expect(raw!.input).toBe(100); // read by sqlite json_extract from $.prompt_tokens
    expect(raw!.output).toBe(30);
    const events = storedEvents(activityPath, 'msg_oa_assist');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      tool: 'chat-tool',
      input_tokens: 100,
      output_tokens: 30,
      model: 'acme/llm-alpha',
      day_local: raw!.day,
      task_type: 'Uncategorised',
    });
  });

  it('the named Ollama-style row stores its prompt_eval_count/eval_count with its model reference', () => {
    const raw = physical.find((row) => row.id === 'msg_ol_assist');
    expect(raw).toBeDefined();
    expect(raw!.input).toBe(200); // $.prompt_eval_count
    expect(raw!.output).toBe(50); // $.eval_count
    const events = storedEvents(activityPath, 'msg_ol_assist');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      tool: 'chat-tool',
      input_tokens: 200,
      output_tokens: 50,
      model: 'acme/llm-gamma:latest',
      day_local: raw!.day,
      task_type: 'Uncategorised',
    });
  });

  it('the straddling pair sits ±1 s of Asia/Singapore midnight on two different days', () => {
    const eve = physical.find((row) => row.id === 'msg_strad_eve');
    const morn = physical.find((row) => row.id === 'msg_strad_morn');
    expect(eve).toBeDefined();
    expect(morn).toBeDefined();
    // 23:59:59 / 00:00:00 local (UTC+8): pinned ±1 s of local midnight.
    // The fixture stores this pair as TEXT ISO instants (a contract shape);
    // resolve both classes to ms here rather than asserting one storage class.
    expect(rowInstantMs(eve!.created_at)).toBe(Date.parse('2026-11-25T15:59:59Z'));
    expect(rowInstantMs(morn!.created_at)).toBe(Date.parse('2026-11-25T16:00:00Z'));
    expect(eve!.day).toBe('2026-11-25');
    expect(morn!.day).toBe('2026-11-26');
    const db = new Database(activityPath, { readonly: true });
    try {
      const rows = db
        .prepare(
          `SELECT occurred_at_utc, day_local FROM usage_event WHERE tool = 'chat-tool'`
        )
        .all() as Array<{ occurred_at_utc: string; day_local: string }>;
      const eveMs = Date.parse('2026-11-25T15:59:59Z');
      const mornMs = Date.parse('2026-11-25T16:00:00Z');
      const pair = rows
        .map((row) => ({ ms: Date.parse(row.occurred_at_utc), day: row.day_local }))
        .filter((row) => row.ms === eveMs || row.ms === mornMs)
        .sort((a, b) => a.ms - b.ms);
      expect(pair).toHaveLength(2);
      expect(pair[1].ms - pair[0].ms).toBe(1000); // pinned ±1 s of local midnight
      expect(pair[0].day).toBe('2026-11-25');
      expect(pair[1].day).toBe('2026-11-26');
    } finally {
      db.close();
    }
  });
});

describe('US-18 AC-4: per-day prompt sums equal an independent user-role count', () => {
  const activityPath = freshActivityPath();
  importChat(activityPath);

  it('per-day SUM(prompt_count) equals the independently counted prompt-bearing rows', () => {
    const totals = storedTotals(activityPath);
    const expected = independentTotals(stored);
    for (const day of Object.keys(expected)) {
      expect(totals[day]?.prompt).toBe(expected[day].prompt);
    }
    // The rule bites: some prompt-bearing rows exist, and user-role rows are
    // exactly those counted (trim+case-folded 'user', plus the default row).
    const userRows = stored.filter((row) => row.role !== null && row.role.trim().toLowerCase() === 'user');
    expect(userRows.length).toBeGreaterThan(0);
    const defaulted = stored.filter((row) => row.role === null || row.role.trim() === '');
    expect(defaulted.length).toBeGreaterThan(0);
  });
});

describe('US-18 AC-3: every stored event is honestly Uncategorised', () => {
  const activityPath = freshActivityPath();
  importChat(activityPath);

  it('every chat-tool event carries the classifier Uncategorised fallback', () => {
    const db = new Database(activityPath, { readonly: true });
    try {
      const odd = db
        .prepare(
          `SELECT COUNT(*) AS n FROM usage_event WHERE tool = 'chat-tool' AND task_type != 'Uncategorised'`
        )
        .get() as { n: number };
      expect(odd.n).toBe(0);
      const total = db
        .prepare(`SELECT COUNT(*) AS n FROM usage_event WHERE tool = 'chat-tool'`)
        .get() as { n: number };
      expect(total.n).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });

  it('no folder/tag/meta column appears among the adapter column candidates', () => {
    const allCandidates = [
      ...MESSAGE_TABLE_CANDIDATES,
      ...Object.values(CHAT_COLUMN_CANDIDATES).flat(),
    ];
    expect(allCandidates.length).toBeGreaterThan(0);
    for (const candidate of allCandidates) {
      const lowered = candidate.toLowerCase();
      expect(lowered).not.toContain('folder');
      expect(lowered).not.toContain('tag');
      expect(lowered).not.toContain('meta');
    }
  });
});
