import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import express from 'express';
import request from 'supertest';
import Database from 'better-sqlite3';
import { createActivityRouter } from '../src/activity/activityRouter';
import { OpenCodeAdapter } from '../src/import/adapters/opencodeAdapter';
import { AGENT_TOOL, AgentToolAdapter } from '../src/import/adapters/agentToolAdapter';
import { CHAT_TOOL, ChatToolAdapter } from '../src/import/adapters/chatToolAdapter';
import {
  CHAT_COLUMN_CANDIDATES,
  MESSAGE_TABLE_CANDIDATES,
} from '../src/import/adapters/chatToolAdapter';
import {
  classifyUsage,
  parseUsageObject,
  resolveModel,
  resolvePromptCount,
  resolveUsageTokens,
} from '../src/import/adapters/chatToolMap';
import { toInstantParts } from '../src/import/adapters/agentToolMap';
import { DEFAULT_TIMEZONE, toDayLocal } from '../src/import/dayLocal';
import { openActivityDb } from '../src/import/activityDb';
import { runImport } from '../src/import/runImport';
import { loadTaskRulesConfig } from '../src/import/taskRules';
import { main } from '../src/import/cli';
import {
  CANONICAL_CHAT_FACTS,
  CANONICAL_CHAT_WINDOW,
  CHAT_EXCLUDED_IDS,
  CHAT_FACTS,
  CHAT_FIXTURE_MARKER,
  ChatFixtureInfo,
  EXPECTED_DUP_EVENT,
  GROWN_USAGE_TEXT,
  GROW_FACT,
  writeChatToolFixture,
} from './fixtures/chatToolDb';
import { writeAgentToolFixture, AGENT_FIXTURE_MARKER } from './fixtures/agentToolDb';
import { writeOpencodeFixture, DEFAULT_FIXTURE_MARKER } from './fixtures/opencodeDb';

/**
 * US-18 integration suite (AC-1…AC-7): the literal story command over the
 * generated Chat-tool fixture, per-day sums compared against totals this
 * file recomputes row-by-row from the source rows, the token-missing and
 * usage-skip tallies, the honest 'Uncategorised' task type, re-run and
 * overlap idempotency with the growing-row pin, a raw-byte marker scan on
 * success AND on an injected failure, and three-tool coexistence behind the
 * GET /activity handler. Nothing is mocked but io; only generated data.
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us18-import-'));
const backendRoot = path.join(__dirname, '..');
const config = loadTaskRulesConfig();

const envBackup: Record<string, string | undefined> = {
  ACTIVITY_DB_PATH: process.env.ACTIVITY_DB_PATH,
  TASK_RULES_CONFIG_PATH: process.env.TASK_RULES_CONFIG_PATH,
  ACTIVITY_TIMEZONE: process.env.ACTIVITY_TIMEZONE,
};

let dbCounter = 0;
const freshActivityPath = () => path.join(tmpRoot, `activity-${dbCounter++}.db`);

const WINDOW = { ...CANONICAL_CHAT_WINDOW };

/** Fixed run instant so import_run stamps are deterministic. */
const NOW = () => new Date('2026-11-28T00:00:00Z');

const chatAdapterFor = (dbPath: string) =>
  new ChatToolAdapter({ sourceDbPath: dbPath, tempRootHint: tmpRoot });
const agentAdapterFor = (dbPath: string) =>
  new AgentToolAdapter({ sourceDbPath: dbPath, tempRootHint: tmpRoot, rulesConfig: config });
const opencodeAdapterFor = (dbPath: string) =>
  new OpenCodeAdapter({ sourceDbPath: dbPath, tempRootHint: tmpRoot });

function runChat(activityPath: string, sourcePath: string, window = WINDOW, failAfter?: number) {
  return runImport({
    adapters: [chatAdapterFor(sourcePath)],
    activityDbPath: activityPath,
    window,
    rulesConfig: config,
    now: NOW,
    ...(failAfter === undefined ? {} : { failAfter }),
  });
}

interface EventRow {
  tool: string;
  source_id: string;
  occurred_at_utc: string;
  day_local: string;
  input_tokens: number;
  output_tokens: number;
  prompt_count: number;
  model: string;
  task_type: string;
}

function readEvents(activityPath: string, tool = CHAT_TOOL): EventRow[] {
  const db = openActivityDb({ path: activityPath, readonly: true });
  try {
    return db
      .prepare(
        `SELECT tool, source_id, occurred_at_utc, day_local, input_tokens, output_tokens,
                prompt_count, model, task_type
         FROM usage_event WHERE tool = ? ORDER BY source_id`,
      )
      .all(tool) as EventRow[];
  } finally {
    db.close();
  }
}

interface DayTotal {
  day: string;
  input: number;
  output: number;
  prompts: number;
}

function perDayTotals(activityPath: string, tool = CHAT_TOOL): DayTotal[] {
  const db = openActivityDb({ path: activityPath, readonly: true });
  try {
    return db
      .prepare(
        `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
                SUM(prompt_count) AS prompts
         FROM usage_event WHERE tool = ? GROUP BY day_local ORDER BY day_local`,
      )
      .all(tool) as DayTotal[];
  } finally {
    db.close();
  }
}

function storedErrors(activityPath: string): string[] {
  const db = openActivityDb({ path: activityPath, readonly: true });
  try {
    return (db.prepare('SELECT error FROM import_run').all() as Array<{ error: string | null }>)
      .map((row) => row.error)
      .filter((value): value is string => value !== null);
  } finally {
    db.close();
  }
}

/** AC-6: every marker must be absent from the database file and its sidecars. */
function scanForMarkers(activityPath: string, markers: readonly string[]): string[] {
  const hits: string[] = [];
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${activityPath}${suffix}`;
    if (!fs.existsSync(file)) continue;
    const bytes = fs.readFileSync(file).toString('latin1');
    for (const marker of markers) {
      if (bytes.includes(marker)) hits.push(`${path.basename(file)}:${marker}`);
    }
  }
  return hits;
}

/** in-process main() with ACTIVITY_DB_PATH pointed at a scratch database. */
function runMain(activityPath: string, args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  process.env.ACTIVITY_DB_PATH = activityPath;
  try {
    const code = main(args, {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    });
    return { code, out, err };
  } finally {
    delete process.env.ACTIVITY_DB_PATH;
  }
}

/** The literal spawned command from the story, mirroring the US-17 suite. */
function npmRun(args: string[], env: Record<string, string | undefined>) {
  const merged: Record<string, string | undefined> = { ...process.env, ...env };
  for (const [key, value] of Object.entries(merged)) {
    if (value === undefined) delete merged[key];
  }
  return spawnSync('npm', ['run', '--silent', 'import:usage', '--', ...args], {
    cwd: backendRoot,
    encoding: 'utf8',
    env: merged,
    timeout: 120_000,
  });
}

/**
 * The independent per-day totals: this file re-reads every chat_message row
 * from the SOURCE file and folds the sums row-by-row through the shared rule
 * functions, so the comparison against the stored GROUP BY totals is a real
 * second computation, not a copy of the builder's plan (AC-1, AC-4).
 */
function independentTotals(sourcePath: string, window = WINDOW): Map<string, DayTotal> {
  const db = new Database(sourcePath, { readonly: true });
  const totals = new Map<string, DayTotal>();
  try {
    const rows = db
      .prepare(
        'SELECT id, chat_id, role, model_id, usage, created_at FROM chat_message ORDER BY rowid ASC',
      )
      .all() as Array<Record<string, unknown>>;
    const since = Date.parse(window.sinceUtc);
    const until = Date.parse(window.untilUtc);
    for (const row of rows) {
      let parts;
      try {
        parts = toInstantParts(row.created_at, 'created_at');
      } catch {
        continue; // unresolvable: the adapter skips it too
      }
      const at = Date.parse(parts.iso);
      if (at < since || at >= until) continue;
      const model = resolveModel({ modelId: row.model_id });
      if (model === null) continue; // model-less: skipped, contributes nothing
      const fate = classifyUsage(row.usage);
      if (fate === 'unusable') continue; // skipped, contributes nothing
      let input = 0;
      let output = 0;
      if (fate === 'ok') {
        const tokens = resolveUsageTokens(
          parseUsageObject(row.usage),
          String(row.id ?? row.chat_id ?? 'row'),
        );
        input = tokens.input;
        output = tokens.output;
      }
      const prompt = resolvePromptCount({ role: row.role }, String(row.id ?? 'row'));
      const day = toDayLocal(parts.iso, DEFAULT_TIMEZONE);
      const held = totals.get(day) ?? { day, input: 0, output: 0, prompts: 0 };
      held.input += input;
      held.output += output;
      held.prompts += prompt.promptCount;
      totals.set(day, held);
    }
    return totals;
  } finally {
    db.close();
  }
}

function asSortedDayRows(totals: Map<string, DayTotal>): DayTotal[] {
  return [...totals.values()].sort((a, b) => a.day.localeCompare(b.day));
}

const fixture: ChatFixtureInfo = writeChatToolFixture({ dir: path.join(tmpRoot, 'canonical') });
const allMarkers = [CHAT_FIXTURE_MARKER, AGENT_FIXTURE_MARKER, DEFAULT_FIXTURE_MARKER];

afterAll(() => {
  for (const [key, value] of Object.entries(envBackup)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fixture.close();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * Task 4 gate: the canonical summary line (AC-1 literal command,
 * AC-8 regression shape) — the two new suffixes print last.
 * ------------------------------------------------------------------ */

const CANONICAL_LINE_TAIL =
  ' model_fallbacks=1 instants_unresolved=1 instants_truncated=1 instants_rescaled=12' +
  ' rows_folded=1 tokens_missing=4 usage_skipped=1';

const CANONICAL_LINE_REGEX =
  /^import:success tools=chat-tool window=\d{4}-\d{2}-\d{2}T[\d:.]+Z\/\d{4}-\d{2}-\d{2}T[\d:.]+Z events_seen=\d+ events_written=\d+ days=[\d,.-]* model_fallbacks=\d+( instants_unresolved=\d+)?( instants_truncated=\d+)?( instants_rescaled=\d+)?( rows_folded=\d+)?( tokens_missing=\d+)?( usage_skipped=\d+)?$/;

describe('the canonical summary line carries the two new usage suffixes last (task 4)', () => {
  test('the spawned literal command exits 0 with one marker-free summary line', () => {
    const activity = freshActivityPath();
    const result = npmRun(
      ['--tool', CHAT_TOOL, '--db', fixture.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4'],
      { ACTIVITY_DB_PATH: activity },
    );
    expect(result.status).toBe(0);
    const lines = result.stdout.split('\n').filter((line) => line.trim() !== '');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(CANONICAL_LINE_REGEX);
    expect(lines[0].endsWith(CANONICAL_LINE_TAIL)).toBe(true);
    expect(lines[0]).toContain(`events_seen=${fixture.expectedEvents}`);
    expect(lines[0]).toContain(`events_written=${fixture.expectedEvents}`);
    expect(lines[0]).not.toContain(CHAT_FIXTURE_MARKER);
    expect(result.stderr).not.toContain(CHAT_FIXTURE_MARKER);
    expect(scanForMarkers(activity, allMarkers)).toEqual([]);
  }, 180_000);

  test('in-process main returns 0 and prints the canonical tail', () => {
    const activity = freshActivityPath();
    const run = runMain(activity, [
      '--tool',
      CHAT_TOOL,
      '--db',
      fixture.dbPath,
      '--now',
      '2026-11-28T00:00:00Z',
      '--window-days',
      '4',
    ]);
    expect(run.code).toBe(0);
    expect(run.out).toHaveLength(1);
    expect(run.out[0]).toMatch(CANONICAL_LINE_REGEX);
    expect(run.out[0].endsWith(CANONICAL_LINE_TAIL)).toBe(true);
    expect(run.out[0]).toContain('days=2026-11-24,2026-11-25,2026-11-26');
    expect(run.out[0]).not.toContain(CHAT_FIXTURE_MARKER);
    expect(run.err).toEqual([]);
  });

  test('runImport sums the two counters duck-typed, numbers only (NFR-5)', () => {
    const activity = freshActivityPath();
    const summary = runChat(activity, fixture.dbPath);
    expect(summary.status).toBe('success');
    expect(summary.tools).toEqual([CHAT_TOOL]);
    expect(summary.eventsSeen).toBe(CANONICAL_CHAT_FACTS.expectedEvents);
    expect(summary.eventsWritten).toBe(CANONICAL_CHAT_FACTS.expectedEvents);
    expect(summary.tokensMissing).toBe(4);
    expect(summary.usageSkipped).toBe(1);
    expect(summary.modelFallbacks).toBe(1);
    expect(summary.instantsUnresolved).toBe(1);
    expect(summary.instantsTruncated).toBe(1);
    expect(summary.instantsRescaled).toBe(12);
    expect(summary.rowsFolded).toBe(1);
    expect(summary.days).toEqual(['2026-11-24', '2026-11-25', '2026-11-26']);
    // Numbers only: the summary never carries source text (NFR-5).
    expect(JSON.stringify(summary)).not.toContain(CHAT_FIXTURE_MARKER);
  });

  test('an adapter without the new counters keeps its line suffix-free (duck-typed 0)', () => {
    const activity = freshActivityPath();
    const summary = runImport({
      adapters: [agentAdapterFor(writeAgentToolFixture({ dir: path.join(tmpRoot, 'line-agent') }).dbPath)],
      activityDbPath: activity,
      window: WINDOW,
      rulesConfig: config,
      now: NOW,
    });
    expect(summary.status).toBe('success');
    // AgentToolAdapter carries neither tokenMissingCount nor usageSkippedCount.
    expect(summary.tokensMissing).toBe(0);
    expect(summary.usageSkipped).toBe(0);
    const run = runMain(activity.replace(/\.db$/, '-line.db'), [
      '--tool',
      AGENT_TOOL,
      '--db',
      path.join(tmpRoot, 'line-agent', 'agent-tool.db'),
      '--now',
      '2026-11-28T00:00:00Z',
      '--window-days',
      '4',
    ]);
    expect(run.code).toBe(0);
    expect(run.out[0]).not.toMatch(/ tokens_missing=/);
    expect(run.out[0]).not.toMatch(/ usage_skipped=/);
  });
});

/* ------------------------------------------------------------------ *
 * AC-1: the rows one run writes, individually named rows, per-day sums
 * and the straddling pair. AC-4: per-day prompt sums.
 * ------------------------------------------------------------------ */

describe('a single import writes the mapped rows (AC-1)', () => {
  const activity = freshActivityPath();
  const summary = runChat(activity, fixture.dbPath);
  const rows = readEvents(activity);

  test('the run reports success over the fixture counts', () => {
    expect(summary.status).toBe('success');
    expect(summary.tools).toEqual([CHAT_TOOL]);
    expect(summary.eventsSeen).toBe(fixture.expectedEvents);
    expect(summary.eventsWritten).toBe(fixture.expectedEvents);
    expect(rows).toHaveLength(fixture.expectedEvents);
  });

  test('the OpenAI-style row msg_oa_assist is individually correct', () => {
    const row = rows.find((event) => event.source_id === 'msg_oa_assist');
    expect(row).toBeDefined();
    expect({
      tool: row?.tool,
      day_local: row?.day_local,
      input_tokens: row?.input_tokens,
      output_tokens: row?.output_tokens,
      prompt_count: row?.prompt_count,
      model: row?.model,
      task_type: row?.task_type,
    }).toEqual({
      tool: CHAT_TOOL,
      day_local: '2026-11-26',
      input_tokens: 100,
      output_tokens: 30, // total_tokens 130 and the detail objects stay unread
      prompt_count: 0,
      model: 'acme/llm-alpha',
      task_type: 'Uncategorised',
    });
    expect(row?.source_id).toBe('msg_oa_assist'); // natural-id bypass, verbatim
  });

  test('the Ollama-style row msg_ol_assist is individually correct', () => {
    const row = rows.find((event) => event.source_id === 'msg_ol_assist');
    expect(row).toBeDefined();
    expect({
      day_local: row?.day_local,
      input_tokens: row?.input_tokens,
      output_tokens: row?.output_tokens,
      model: row?.model,
      task_type: row?.task_type,
    }).toEqual({
      day_local: '2026-11-26',
      input_tokens: 200,
      output_tokens: 50, // eval keys; approximate_total stays unread
      model: 'acme/llm-gamma:latest',
      task_type: 'Uncategorised',
    });
  });

  test('the cache-breakdown row sums hit+miss only because the chain is empty', () => {
    const row = rows.find((event) => event.source_id === 'msg_cache_only');
    expect({
      input_tokens: row?.input_tokens,
      output_tokens: row?.output_tokens,
      prompt_count: row?.prompt_count,
    }).toEqual({ input_tokens: 100, output_tokens: 25, prompt_count: 0 });
  });

  test('every stored value is honest: integers, no braces, fixed timezone days', () => {
    for (const row of rows) {
      expect(row.tool).toBe(CHAT_TOOL);
      expect(row.occurred_at_utc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
      expect(row.day_local).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isInteger(row.input_tokens)).toBe(true);
      expect(Number.isInteger(row.output_tokens)).toBe(true);
      expect(Number.isInteger(row.prompt_count)).toBe(true);
      expect(row.model).not.toMatch(/[{}]/);
      expect(row.source_id === GROW_FACT.sourceId ||
        row.source_id === EXPECTED_DUP_EVENT.sourceId ||
        row.source_id.startsWith('derived:') ||
        CHAT_FACTS[row.source_id] !== undefined).toBe(true);
    }
  });

  test('per-day token sums equal the totals recomputed row-by-row in this file (AC-1)', () => {
    const expected = asSortedDayRows(independentTotals(fixture.dbPath));
    expect(expected.length).toBeGreaterThan(0);
    const stored = perDayTotals(activity);
    expect(stored).toEqual(expected.map((row) => ({
      day: row.day,
      input: row.input,
      output: row.output,
      prompts: row.prompts,
    })));
  });

  test('the straddling pair lands ±1 s of local midnight on two days', () => {
    const eve = rows.find((event) => event.source_id === 'msg_strad_eve');
    const morn = rows.find((event) => event.source_id === 'msg_strad_morn');
    // 23:59:59 and 00:00:00 Asia/Singapore — one second apart, on two days.
    expect({
      occurred_at_utc: eve?.occurred_at_utc,
      day_local: eve?.day_local,
      input_tokens: eve?.input_tokens,
      output_tokens: eve?.output_tokens,
    }).toEqual({
      occurred_at_utc: '2026-11-25T15:59:59Z', // 23:59:59 SGT
      day_local: '2026-11-25',
      input_tokens: 7,
      output_tokens: 14,
    });
    expect({
      occurred_at_utc: morn?.occurred_at_utc,
      day_local: morn?.day_local,
      input_tokens: morn?.input_tokens,
      output_tokens: morn?.output_tokens,
    }).toEqual({
      occurred_at_utc: '2026-11-25T16:00:00Z', // 00:00:00 the next local day
      day_local: '2026-11-26',
      input_tokens: 8,
      output_tokens: 16,
    });
    expect(eve?.occurred_at_utc).toBe(CHAT_FACTS.msg_strad_eve.occurredAtUtc);
    expect(morn?.occurred_at_utc).toBe(CHAT_FACTS.msg_strad_morn.occurredAtUtc);
    const eveMs = Date.parse(String(eve?.occurred_at_utc));
    const mornMs = Date.parse(String(morn?.occurred_at_utc));
    expect(mornMs - eveMs).toBe(1000); // the ±1 s pin around local midnight
  });

  test('the excluded rows are all absent: window edges, skips and skips', () => {
    const ids = rows.map((row) => row.source_id);
    for (const excluded of CHAT_EXCLUDED_IDS) {
      expect(ids).not.toContain(excluded);
    }
    expect(ids).toContain(CHAT_FACTS.msg_edge_in.sourceId);
  });

  test('the folded dup pair is ONE summed event and msg_dup_c stays separate', () => {
    const dup = rows.find((event) => event.source_id === EXPECTED_DUP_EVENT.sourceId);
    expect({
      input_tokens: dup?.input_tokens,
      output_tokens: dup?.output_tokens,
      prompt_count: dup?.prompt_count,
      model: dup?.model,
      day_local: dup?.day_local,
      task_type: dup?.task_type,
    }).toEqual({
      input_tokens: EXPECTED_DUP_EVENT.inputTokens,
      output_tokens: EXPECTED_DUP_EVENT.outputTokens,
      prompt_count: EXPECTED_DUP_EVENT.promptCount,
      model: EXPECTED_DUP_EVENT.model,
      day_local: EXPECTED_DUP_EVENT.dayLocal,
      task_type: 'Uncategorised',
    });
    expect(dup?.source_id).toMatch(/^derived:[0-9a-f]{32}$/);
    const dupC = rows.find((event) => event.source_id === CHAT_FACTS.msg_dup_c.sourceId);
    expect({ input_tokens: dupC?.input_tokens, output_tokens: dupC?.output_tokens }).toEqual({
      input_tokens: 1,
      output_tokens: 2,
    });
    // Nothing else on earth carries either derived id.
    expect(rows.filter((row) => row.source_id.startsWith('derived:'))).toHaveLength(4);
  });

  test('the NULL-role row takes the default prompt 1 with both instant flags', () => {
    const row = rows.find((event) => event.source_id === CHAT_FACTS.msg_defrole.sourceId);
    expect({
      input_tokens: row?.input_tokens,
      output_tokens: row?.output_tokens,
      prompt_count: row?.prompt_count,
      day_local: row?.day_local,
      occurred_at_utc: row?.occurred_at_utc,
      task_type: row?.task_type,
    }).toEqual({
      input_tokens: 12,
      output_tokens: 3,
      prompt_count: 1,
      day_local: '2026-11-26',
      occurred_at_utc: '2026-11-26T15:59:59.400Z', // rescaled ×1000, truncated toward zero
      task_type: 'Uncategorised',
    });
  });
});

describe('the prompts measure reads from the user-role rows (AC-4)', () => {
  const activity = freshActivityPath();
  runChat(activity, fixture.dbPath);

  test('per-day SUM(prompt_count) equals the in-test prompt-bearing row count', () => {
    // The canonical window holds exactly three user rows plus the yielded
    // NULL-role default row — all on the local day 2026-11-26.
    const db = new Database(fixture.dbPath, { readonly: true });
    let expected = 0;
    const perDay = new Map<string, number>();
    try {
      const rows = db
        .prepare("SELECT role, created_at FROM chat_message WHERE role = 'user'")
        .all() as Array<{ role: string; created_at: unknown }>;
      for (const row of rows) {
        const parts = toInstantParts(row.created_at, 'created_at');
        const day = toDayLocal(parts.iso, DEFAULT_TIMEZONE);
        if (day < WINDOW.sinceUtc.slice(0, 10) || day > '2026-11-27') continue;
        expected += 1;
        perDay.set(day, (perDay.get(day) ?? 0) + 1);
      }
    } finally {
      db.close();
    }
    expect(expected).toBe(3); // msg_oa_user, msg_ol_user, msg_missing_note
    const stored = perDayTotals(activity);
    expect(stored.find((row) => row.day === '2026-11-26')?.prompts).toBe(4); // + msg_defrole
    for (const row of stored) {
      if (row.day !== '2026-11-26') expect(row.prompts).toBe(0);
    }
    expect(perDay.get('2026-11-26')).toBe(3);
  });
});

/* ------------------------------------------------------------------ *
 * AC-2: token-less row tolerates, malformed row skips, whole column
 * fails closed; the all-NULL column does not.
 * ------------------------------------------------------------------ */

describe('missing tokens tolerate, malformed usage skips, a broken column fails closed (AC-2)', () => {
  const activity = freshActivityPath();
  const adapter = chatAdapterFor(fixture.dbPath);
  const summary = runImport({
    adapters: [adapter],
    activityDbPath: activity,
    window: WINDOW,
    rulesConfig: config,
    now: NOW,
  });
  const rows = readEvents(activity);

  test('the token-less row yields prompt-only 0/0 and is tallied, never silently skipped', () => {
    const row = rows.find((event) => event.source_id === 'msg_missing_note');
    expect({
      input_tokens: row?.input_tokens,
      output_tokens: row?.output_tokens,
      prompt_count: row?.prompt_count,
      task_type: row?.task_type,
    }).toEqual({ input_tokens: 0, output_tokens: 0, prompt_count: 1, task_type: 'Uncategorised' });
    expect(adapter.tokenMissingCount).toBe(fixture.expectedTokenMissing);
    expect(summary.tokensMissing).toBe(4);
    // The named four are all present in the stored rows.
    for (const id of ['msg_oa_user', 'msg_ol_user', 'msg_missing_note', GROW_FACT.sourceId]) {
      expect(rows.map((event) => event.source_id)).toContain(id);
    }
  });

  test('the malformed-usage row is skipped with the numeric tally while the run continues', () => {
    expect(rows.map((event) => event.source_id)).not.toContain('msg_bad_usage');
    expect(adapter.usageSkippedCount).toBe(1);
    expect(summary.usageSkipped).toBe(1);
    expect(summary.status).toBe('success');
    expect(summary.eventsWritten).toBe(fixture.expectedEvents);
    // The run continued: the rows after msg_bad_usage are all there.
    expect(rows.map((event) => event.source_id)).toContain(CHAT_FACTS.msg_dup_c.sourceId);
  });

  test('the whole-column unusable variant fails the run closed: 0 written, non-zero exit', () => {
    const unusable = writeChatToolFixture({
      dir: path.join(tmpRoot, 'ac2-unusable'),
      allUsageUnusable: true,
    });
    const failed = freshActivityPath();
    const run = runChat(failed, unusable.dbPath);
    expect(run.status).toBe('failed');
    expect(run.eventsWritten).toBe(0);
    expect(readEvents(failed)).toHaveLength(0);

    const errors = storedErrors(failed);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('ChatToolAdapterError');
    expect(errors[0]).toContain('chat_message');
    expect(errors[0]).toContain('usage');
    expect(errors[0]).toMatch(/of \d+ rows/);
    expect(errors[0]).toContain('string(len');
    expect(errors[0]).not.toContain(unusable.marker);

    // The exit-code half: main() returns non-zero, stderr stays content-free.
    const mainRun = runMain(freshActivityPath(), [
      '--tool',
      CHAT_TOOL,
      '--db',
      unusable.dbPath,
      '--now',
      '2026-11-28T00:00:00Z',
      '--window-days',
      '4',
    ]);
    expect(mainRun.code).not.toBe(0);
    expect(mainRun.out).toHaveLength(1);
    expect(mainRun.out[0]).toMatch(/^import:failed tools=chat-tool /);
    expect(mainRun.err.join('\n')).toContain('ChatToolAdapterError');
    expect(mainRun.err.join('\n')).not.toContain(unusable.marker);
    unusable.close();
  });

  test('the all-NULL column variant succeeds — NULL is a legitimate shape', () => {
    const allNull = writeChatToolFixture({
      dir: path.join(tmpRoot, 'ac2-allnull'),
      allUsageNull: true,
    });
    const activity2 = freshActivityPath();
    const run = runChat(activity2, allNull.dbPath);
    expect(run.status).toBe('success');
    expect(run.eventsWritten).toBe(allNull.expectedEvents);
    expect(run.tokensMissing).toBe(allNull.expectedTokenMissing);
    expect(run.usageSkipped).toBe(0);
    expect(storedErrors(activity2)).toEqual([]);
    allNull.close();
  });

  test('the CLI prints the numeric tallies on the line, values-free', () => {
    const mainRun = runMain(freshActivityPath(), [
      '--tool',
      CHAT_TOOL,
      '--db',
      fixture.dbPath,
      '--now',
      '2026-11-28T00:00:00Z',
      '--window-days',
      '4',
    ]);
    expect(mainRun.code).toBe(0);
    expect(mainRun.out[0]).toMatch(/ tokens_missing=4 usage_skipped=1$/);
    expect(mainRun.out.join('\n')).not.toContain(CHAT_FIXTURE_MARKER);
  });
});

/* ------------------------------------------------------------------ *
 * AC-3: every stored task_type is the classifier's own fallback, and
 * no candidate names a folder/tag/meta column.
 * ------------------------------------------------------------------ */

describe('every Chat-tool event is honestly Uncategorised and folder/tag stay unread (AC-3)', () => {
  const activity = freshActivityPath();
  runChat(activity, fixture.dbPath);

  test('every stored task_type is Uncategorised — supplied by the classifier, not the adapter', () => {
    const rows = readEvents(activity);
    expect(rows.length).toBe(fixture.expectedEvents);
    for (const row of rows) {
      expect(row.task_type).toBe('Uncategorised');
    }
    // The adapter record itself carries no task value at all.
    const records = chatAdapterFor(fixture.dbPath).readEvents(WINDOW.sinceUtc, WINDOW.untilUtc);
    for (const record of records) {
      expect('taskType' in record).toBe(false);
      expect(record.metadata).toEqual({});
    }
  });

  test('no candidate string names a folder, tag or meta column (the review check, automated)', () => {
    const names = [
      ...MESSAGE_TABLE_CANDIDATES,
      ...Object.values(CHAT_COLUMN_CANDIDATES).flat(),
    ];
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const lower = name.toLowerCase();
      expect(lower).not.toContain('folder');
      expect(lower).not.toContain('tag');
      expect(lower).not.toContain('meta');
    }
  });
});

/* ------------------------------------------------------------------ *
 * AC-5: idempotency — re-run, overlap, growing row, uniqueness pins.
 * ------------------------------------------------------------------ */

describe('re-runs and overlapping windows change nothing (AC-5)', () => {
  function snapshot(activityPath: string) {
    const db = openActivityDb({ path: activityPath, readonly: true });
    try {
      const count = (db.prepare('SELECT COUNT(*) AS c FROM usage_event').get() as { c: number }).c;
      const totals = db
        .prepare(
          `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output,
                  SUM(prompt_count) AS prompts
           FROM usage_event GROUP BY day_local ORDER BY day_local`,
        )
        .all();
      const pairs = (
        db
          .prepare(
            `SELECT COUNT(*) AS total,
                    COUNT(DISTINCT tool || source_id) AS distinct_pairs
             FROM usage_event`,
          )
          .get() as { total: number; distinct_pairs: number }
      );
      return { count, totals, pairs };
    } finally {
      db.close();
    }
  }

  /** A private build so the growing-row mutation cannot disturb the others. */
  function growFixture(name: string): ChatFixtureInfo {
    return writeChatToolFixture({ dir: path.join(tmpRoot, name) });
  }

  test('the same window twice keeps COUNT(*) and every per-day SUM at delta 0', () => {
    const source = growFixture('ac5-same');
    const activity = freshActivityPath();
    runChat(activity, source.dbPath);
    const before = snapshot(activity);
    const again = runChat(activity, source.dbPath);
    expect(again.status).toBe('success');
    expect(snapshot(activity)).toEqual(before);
    expect(again.eventsSeen).toBe(again.eventsWritten);
    source.close();
  });

  test('an overlapping shifted window changes COUNT(*) and every SUM by 0', () => {
    const source = growFixture('ac5-overlap');
    const activity = freshActivityPath();
    runChat(activity, source.dbPath);
    const before = snapshot(activity);
    const shifted = runChat(activity, source.dbPath, {
      sinceUtc: '2026-11-23T00:00:00Z',
      untilUtc: '2026-11-27T00:00:00Z',
    });
    expect(shifted.status).toBe('success');
    expect(snapshot(activity)).toEqual(before);
    // The derived ids stay stable across re-reads of unchanged rows.
    const again = runChat(activity, source.dbPath, {
      sinceUtc: '2026-11-25T00:00:00Z',
      untilUtc: '2026-11-28T00:00:00Z',
    });
    expect(again.status).toBe('success');
    expect(snapshot(activity)).toEqual(before);
    source.close();
  });

  test('the growing row keeps its derived id and updates in place', () => {
    const source = growFixture('ac5-grow');
    const activity = freshActivityPath();
    runChat(activity, source.dbPath);
    const before = readEvents(activity).find((row) => row.source_id === GROW_FACT.sourceId);
    expect(before).toBeDefined();
    expect({ i: before?.input_tokens, o: before?.output_tokens }).toEqual({ i: 0, o: 0 });

    // Fill the usage on the SOURCE between runs (assistant rows gain usage
    // when the generation completes) — the volatile values stay out of the id.
    const writer = new Database(source.dbPath);
    try {
      const info = writer
        .prepare('UPDATE chat_message SET usage = ? WHERE id IS NULL AND chat_id = ?')
        .run(GROWN_USAGE_TEXT, GROW_FACT.chatId);
      expect(info.changes).toBe(1);
    } finally {
      writer.close();
    }

    const after = runChat(activity, source.dbPath);
    expect(after.status).toBe('success');
    const grown = readEvents(activity).find((row) => row.source_id === GROW_FACT.sourceId);
    expect({ i: grown?.input_tokens, o: grown?.output_tokens, p: grown?.prompt_count }).toEqual({
      i: 999,
      o: 99,
      p: 0,
    });
    // COUNT(*) unchanged: the row updated in place under the SAME derived id.
    const db = openActivityDb({ path: activity, readonly: true });
    try {
      const count = (db.prepare('SELECT COUNT(*) AS c FROM usage_event').get() as { c: number }).c;
      expect(count).toBe(fixture.expectedEvents);
    } finally {
      db.close();
    }
    source.close();
  });

  test('post-run UNIQUE(tool, source_id) holds and seen equals written', () => {
    const source = growFixture('ac5-unique');
    const activity = freshActivityPath();
    const run = runChat(activity, source.dbPath);
    expect(run.status).toBe('success');
    const snap = snapshot(activity);
    expect(snap.pairs.total).toBe(snap.pairs.distinct_pairs);
    expect(snap.count).toBe(fixture.expectedEvents);
    expect(run.eventsSeen).toBe(run.eventsWritten);
    source.close();
  });
});

/* ------------------------------------------------------------------ *
 * AC-6: the marker byte scan — canonical success run AND an injected
 * failure — over db bytes + sidecars, import_run.error, stdout/stderr.
 * ------------------------------------------------------------------ */

describe('no content marker survives anywhere, on success or injected failure (AC-6)', () => {
  test('the canonical successful run leaves no marker in any artifact', () => {
    const activity = freshActivityPath();
    const run = runChat(activity, fixture.dbPath);
    expect(run.status).toBe('success');
    expect(scanForMarkers(activity, allMarkers)).toEqual([]);
    expect(storedErrors(activity)).toEqual([]);
    const mainRun = runMain(freshActivityPath(), [
      '--tool',
      CHAT_TOOL,
      '--db',
      fixture.dbPath,
      '--now',
      '2026-11-28T00:00:00Z',
      '--window-days',
      '4',
    ]);
    expect(mainRun.code).toBe(0);
    expect(mainRun.out.join('\n')).not.toContain(CHAT_FIXTURE_MARKER);
    expect(mainRun.err.join('\n')).not.toContain(CHAT_FIXTURE_MARKER);
    // The bait phrases themselves are content columns only: check a sample.
    const bytes = fs.readFileSync(activity).toString('latin1');
    expect(bytes).not.toContain('never leaves the source');
  });

  test('an injected-failure run (failAfter seam) leaves 0 rows and no marker', () => {
    const activity = freshActivityPath();
    const run = runChat(activity, fixture.dbPath, WINDOW, 5);
    expect(run.status).toBe('failed');
    expect(run.eventsWritten).toBe(0);
    expect(readEvents(activity)).toHaveLength(0);
    expect(scanForMarkers(activity, allMarkers)).toEqual([]);
    const errors = storedErrors(activity);
    expect(errors).toHaveLength(1);
    expect(errors[0]).not.toContain(CHAT_FIXTURE_MARKER);

    // The same failure through the CLI: one stdout line, sanitized stderr,
    // non-zero exit, nothing content-bearing on either stream.
    const mainRun = runMain(freshActivityPath(), [
      '--tool',
      CHAT_TOOL,
      '--db',
      fixture.dbPath,
      '--now',
      '2026-11-28T00:00:00Z',
      '--window-days',
      '4',
      '--fail-after',
      '5',
    ]);
    expect(mainRun.code).not.toBe(0);
    expect(mainRun.out).toHaveLength(1);
    expect(mainRun.out[0]).toMatch(/^import:failed tools=chat-tool /);
    expect(mainRun.err.join('\n')).not.toContain(CHAT_FIXTURE_MARKER);
  });

  test('the fail-closed D-U3 error names table, column, counts and TYPE only', () => {
    const unusable = writeChatToolFixture({
      dir: path.join(tmpRoot, 'ac6-unusable'),
      allUsageUnusable: true,
    });
    const activity = freshActivityPath();
    const run = runChat(activity, unusable.dbPath);
    expect(run.status).toBe('failed');
    const error = storedErrors(activity).join('\n');
    // Every new message is values-free: the table and the column are named,
    // the counts are numeric, the TYPE set carries string(len …) shapes only.
    expect(error).toMatch(/chat_message/);
    expect(error).toMatch(/column "usage"/);
    expect(error).toMatch(/string\(len/);
    expect(error).not.toContain(unusable.marker);
    expect(scanForMarkers(activity, allMarkers)).toEqual([]);
    unusable.close();
  });
});

/* ------------------------------------------------------------------ *
 * AC-7: three tools coexist as one merged series behind GET /activity.
 * ------------------------------------------------------------------ */

describe('the Chat-tool coexists with the two merged tools behind GET /activity (AC-7)', () => {
  const W = { sinceUtc: '2026-11-24T00:00:00Z', untilUtc: '2026-11-28T00:00:00Z' };
  const agent = writeAgentToolFixture({ dir: path.join(tmpRoot, 'ac7-agent') });
  const opencode = writeOpencodeFixture({ dir: path.join(tmpRoot, 'ac7-opencode') });

  function solo<T>(tool: string, sourcePath: string, make: () => T) {
    const activity = freshActivityPath();
    const run = runImport({
      adapters: [make() as never],
      activityDbPath: activity,
      window: W,
      rulesConfig: config,
      now: NOW,
    });
    expect(run.status).toBe('success');
    const db = openActivityDb({ path: activity, readonly: true });
    try {
      return {
        activity,
        totals: db
          .prepare(
            `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output
             FROM usage_event WHERE tool = ? GROUP BY day_local ORDER BY day_local`,
          )
          .all(tool) as DayTotal[],
      };
    } finally {
      db.close();
    }
  }

  const soloChat = solo(CHAT_TOOL, fixture.dbPath, () => chatAdapterFor(fixture.dbPath));
  const soloAgent = solo(AGENT_TOOL, agent.dbPath, () => agentAdapterFor(agent.dbPath));
  const soloOpencode = solo('opencode', opencode.dbPath, () => opencodeAdapterFor(opencode.dbPath));

  const together = freshActivityPath();
  const run = runImport({
    adapters: [
      opencodeAdapterFor(opencode.dbPath),
      agentAdapterFor(agent.dbPath),
      chatAdapterFor(fixture.dbPath),
    ],
    activityDbPath: together,
    window: W,
    rulesConfig: config,
    now: NOW,
  });

  test('one run over all three adapters writes all three tools under one schema', () => {
    expect(run.status).toBe('success');
    const db = openActivityDb({ path: together, readonly: true });
    try {
      const tools = (db.prepare('SELECT DISTINCT tool FROM usage_event').all() as Array<{ tool: string }>)
        .map((row) => row.tool)
        .sort();
      expect(tools).toEqual([AGENT_TOOL, CHAT_TOOL, 'opencode']);
    } finally {
      db.close();
    }
    expect(scanForMarkers(together, allMarkers)).toEqual([]);
  });

  test('combined per-day totals equal the sum of the three tools solo totals', () => {
    const byDay = new Map<string, { input: number; output: number }>();
    for (const source of [soloChat, soloAgent, soloOpencode]) {
      for (const row of source.totals) {
        const held = byDay.get(row.day) ?? { input: 0, output: 0 };
        held.input += row.input;
        held.output += row.output;
        byDay.set(row.day, held);
      }
    }
    const expected = [...byDay.entries()]
      .map(([day, sums]) => ({ day, ...sums }))
      .sort((a, b) => a.day.localeCompare(b.day));
    const db = openActivityDb({ path: together, readonly: true });
    try {
      const combined = db
        .prepare(
          `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output
           FROM usage_event GROUP BY day_local ORDER BY day_local`,
        )
        .all() as Array<{ day: string; input: number; output: number }>;
      expect(combined).toEqual(expected);
      expect(combined.length).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });

  test('GET /activity metadata lists the Chat-tool among its tools', async () => {
    const app = express();
    app.use('/activity', createActivityRouter({ dbPath: together }));
    const res = await request(app).get('/activity?from=2026-11-24&to=2026-12-31');
    expect(res.status).toBe(200);
    expect(res.body.metadata.tools).toContain(CHAT_TOOL);
    expect(res.body.metadata.taskTypes).toContain('Uncategorised');
    expect(res.text).not.toContain(CHAT_FIXTURE_MARKER);
    expect(JSON.stringify(res.body)).not.toContain(CHAT_FIXTURE_MARKER);
  });
});

/* ------------------------------------------------------------------ *
 * Sanity at volume: 20 000 generated message rows import bounded.
 * ------------------------------------------------------------------ */

describe('a bulk fixture imports well inside the budget', () => {
  test('20k message rows import in under 30 seconds', () => {
    const bulk = writeChatToolFixture({ dir: path.join(tmpRoot, 'bulk'), usageCount: 20_000 });
    const activity = freshActivityPath();
    const started = Date.now();
    const run = runChat(activity, bulk.dbPath);
    const elapsed = Date.now() - started;
    expect(run.status).toBe('success');
    expect(run.eventsSeen).toBeGreaterThan(20_000);
    expect(elapsed).toBeLessThan(30_000);
    bulk.close();
  }, 120_000);
});
