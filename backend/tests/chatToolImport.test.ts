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

