import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import Database from 'better-sqlite3';
import { OpenCodeAdapter } from '../src/import/adapters/opencodeAdapter';
import {
  AGENT_TOOL,
  AgentToolAdapter,
} from '../src/import/adapters/agentToolAdapter';
import {
  deriveSourceId,
  resolveInstantParts,
  resolveModel,
  resolvePromptCount,
} from '../src/import/adapters/agentToolMap';
import { toDayLocal } from '../src/import/dayLocal';
import { initActivitySchema, openActivityDb } from '../src/import/activityDb';
import { runImport } from '../src/import/runImport';
import { loadTaskRulesConfig } from '../src/import/taskRules';
import { main } from '../src/import/cli';
import {
  AGENT_COUNT_VARIANTS,
  AGENT_FIXTURE_MARKER,
  BAD_INSTANT_IDS,
  CANONICAL_AGENT_WINDOW,
  EPOCH_SECONDS_INSTANT_IDS,
  EXPECTED_ROWS,
  GRAIN_FACTS,
  GRAIN_SESSION_ID,
  REAL_INSTANT_IDS,
  STRADDLE_FACTS,
  STRADDLE_SESSION_ID,
  writeAgentToolFixture,
} from './fixtures/agentToolDb';
import { writeOpencodeFixture, DEFAULT_FIXTURE_MARKER } from './fixtures/opencodeDb';

/**
 * US-17 integration suite (AC-1..AC-6): a full `runImport` over the generated
 * Agent-tool fixture, the same window twice and an overlapping window, both
 * real adapters together, the import_run record, exit codes, the one-line
 * stdout, and a raw-byte scan of the activity database for every marker.
 * Nothing is mocked; only generated data.
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us17-import-'));
const backendRoot = path.join(__dirname, '..');
const config = loadTaskRulesConfig();

const envBackup: Record<string, string | undefined> = {
  ACTIVITY_DB_PATH: process.env.ACTIVITY_DB_PATH,
  TASK_RULES_CONFIG_PATH: process.env.TASK_RULES_CONFIG_PATH,
  ACTIVITY_TIMEZONE: process.env.ACTIVITY_TIMEZONE,
};

let dbCounter = 0;
const freshActivityPath = () => path.join(tmpRoot, `activity-${dbCounter++}.db`);

const WINDOW = { ...CANONICAL_AGENT_WINDOW };

/** Fixed run instant so import_run stamps are deterministic. */
const NOW = () => new Date('2026-11-28T00:00:00Z');

const agentAdapterFor = (dbPath: string) =>
  new AgentToolAdapter({ sourceDbPath: dbPath, tempRootHint: tmpRoot, rulesConfig: config });

function runAgent(activityPath: string, sourcePath: string, window = WINDOW) {
  return runImport({
    adapters: [agentAdapterFor(sourcePath)],
    activityDbPath: activityPath,
    window,
    rulesConfig: config,
    now: NOW,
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

function readEvents(activityPath: string): EventRow[] {
  const db = openActivityDb({ path: activityPath, readonly: true });
  try {
    return db
      .prepare(
        `SELECT tool, source_id, occurred_at_utc, day_local, input_tokens, output_tokens,
                prompt_count, model, task_type
         FROM usage_event ORDER BY tool, source_id`,
      )
      .all() as EventRow[];
  } finally {
    db.close();
  }
}

function dailyTotals(activityPath: string): Array<{ day: string; tokens: number; prompts: number }> {
  const db = openActivityDb({ path: activityPath, readonly: true });
  try {
    return db
      .prepare(
        `SELECT day_local AS day, SUM(input_tokens) + SUM(output_tokens) AS tokens,
                SUM(prompt_count) AS prompts
         FROM usage_event GROUP BY day_local ORDER BY day_local`,
      )
      .all() as Array<{ day: string; tokens: number; prompts: number }>;
  } finally {
    db.close();
  }
}

function tableInfo(activityPath: string): string[] {
  const db = openActivityDb({ path: activityPath, readonly: true });
  try {
    return (
      db.prepare("PRAGMA table_info(usage_event)").all() as Array<{ name: string }>
    ).map((column) => column.name);
  } finally {
    db.close();
  }
}

/** AC-2: every marker must be absent from the database file and its sidecars. */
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

const fixture = writeAgentToolFixture({ dir: path.join(tmpRoot, 'source') });
const opencode = writeOpencodeFixture({ dir: path.join(tmpRoot, 'opencode') });
/** One file carrying both tools' tables, for the combined-file coexistence run. */
const combined = writeAgentToolFixture({
  dir: path.join(tmpRoot, 'combined'),
  withOpencodeTables: true,
});
/** Fixed window that also covers the opencode fixture's canonical rows. */
const BOTH_WINDOW = { sinceUtc: '2026-11-24T00:00:00Z', untilUtc: '2026-11-28T00:00:00Z' };

afterAll(() => {
  for (const [key, value] of Object.entries(envBackup)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * (a) AC-1: the rows a single run writes
 * ------------------------------------------------------------------ */
describe('a single import writes the mapped rows (AC-1)', () => {
  const activity = freshActivityPath();
  const summary = runAgent(activity, fixture.dbPath);
  const rows = readEvents(activity);

  test('the run reports success over the fixture counts', () => {
    expect(summary.status).toBe('success');
    expect(summary.tools).toEqual([AGENT_TOOL]);
    expect(summary.eventsSeen).toBe(fixture.expectedEvents);
    expect(summary.eventsWritten).toBe(fixture.expectedEvents);
    expect(rows).toHaveLength(fixture.expectedEvents);
  });

  test('every row carries the tool and the nine story-named columns', () => {
    for (const row of rows) {
      expect(row.tool).toBe(AGENT_TOOL);
      expect(typeof row.source_id).toBe('string');
      expect(row.occurred_at_utc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
      expect(row.day_local).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isInteger(row.input_tokens)).toBe(true);
      expect(Number.isInteger(row.output_tokens)).toBe(true);
      expect(Number.isInteger(row.prompt_count)).toBe(true);
      expect(row.model).not.toMatch(/[{}]/);
      expect(config.taskTypes).toContain(row.task_type);
    }
  });

  test('each handcrafted row matches the fixture expectations', () => {
    const byId = new Map(rows.map((row) => [row.source_id, row]));
    for (const [key, expected] of Object.entries(EXPECTED_ROWS)) {
      const sourceId =
        expected.idKind === 'natural'
          ? key
          : deriveSourceId(key.split('|')[0], expected.model, {
              billing: expected.billing,
              task: expected.task,
            });
      const row = byId.get(sourceId);
      expect(row).toBeDefined();
      expect({
        day_local: row?.day_local,
        input_tokens: row?.input_tokens,
        output_tokens: row?.output_tokens,
        prompt_count: row?.prompt_count,
        model: row?.model,
        task_type: row?.task_type,
      }).toEqual({
        day_local: expected.dayLocal,
        input_tokens: expected.inputTokens,
        output_tokens: expected.outputTokens,
        prompt_count: expected.promptCount,
        model: expected.model,
        task_type: expected.taskType,
      });
    }
  });

  test('id-less rows are keyed derived:<32 hex>, natural ids verbatim', () => {
    for (const row of rows) {
      if (row.source_id.startsWith('derived:')) {
        expect(row.source_id).toMatch(/^derived:[0-9a-f]{32}$/);
      } else {
        expect(EXPECTED_ROWS[row.source_id]?.idKind).toBe('natural');
      }
    }
    expect(rows.filter((row) => row.source_id.startsWith('derived:'))).toHaveLength(10);
  });

  test('a session spanning Asia/Singapore midnight lands on both days', () => {
    const cross = rows.filter((row) => row.source_id.startsWith('derived:')).map((row) => row.day_local);
    const alpha = rows.find((row) => row.source_id === 'u_cross_alpha');
    expect(alpha?.day_local).toBe('2026-11-26');
    expect(cross).toContain('2026-11-27');
    // The two rows of the crossing session sit one day apart.
    expect(summary.days).toContain('2026-11-26');
    expect(summary.days).toContain('2026-11-27');
  });

  test('out-of-window and model-less rows are absent', () => {
    const ids = rows.map((row) => row.source_id);
    expect(ids).not.toContain('u_old');
    expect(ids).not.toContain('u_rollup');
    // The row whose last activity is exactly `until` is excluded.
    expect(rows.some((row) => row.input_tokens === 3 && row.output_tokens === 4)).toBe(false);
  });

  test('the window edges are inclusive since and exclusive until', () => {
    const edge = rows.find((row) => row.source_id === 'u_edge_since');
    expect(edge?.day_local).toBe('2026-11-24');
    expect(edge?.occurred_at_utc).toMatch(/^2026-11-24T00:00:00/);
  });

  test('a derived row keeps its id when the same run is repeated', () => {
    const again = runAgent(activity, fixture.dbPath);
    expect(again.status).toBe('success');
    expect(readEvents(activity)).toEqual(rows);
  });

  test('no marker reaches the activity database (AC-2, file half)', () => {
    expect(scanForMarkers(activity, [AGENT_FIXTURE_MARKER, DEFAULT_FIXTURE_MARKER])).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * (b) AC-3: idempotence across repeated and overlapping windows
 * ------------------------------------------------------------------ */
describe('repeated and overlapping runs change nothing (AC-3)', () => {
  /**
   * Overlaps the canonical window but covers exactly the same events: every
   * fixture row's resolved instant lies between these two bounds, so a run over
   * it can add and change nothing.
   */
  const OVERLAP_WINDOW = { sinceUtc: '2026-11-23T00:00:00Z', untilUtc: '2026-11-27T00:00:00Z' };

  /** A database with one canonical run already in it, plus its snapshot. */
  function primed() {
    const activity = freshActivityPath();
    runAgent(activity, fixture.dbPath);
    return {
      activity,
      count: readEvents(activity).length,
      totals: dailyTotals(activity),
    };
  }

  test('the same window twice keeps count and totals', () => {
    const { activity, count, totals } = primed();
    runAgent(activity, fixture.dbPath);
    expect(readEvents(activity)).toHaveLength(count);
    expect(dailyTotals(activity)).toEqual(totals);
  });

  test('an overlapping shifted window changes count and totals by 0', () => {
    const { activity, count, totals } = primed();
    const run = runAgent(activity, fixture.dbPath, OVERLAP_WINDOW);
    expect(run.status).toBe('success');
    expect(readEvents(activity)).toHaveLength(count);
    expect(dailyTotals(activity)).toEqual(totals);
  });

  test('a narrower window inside the first neither adds nor deletes rows', () => {
    const { activity, count, totals } = primed();
    runAgent(activity, fixture.dbPath, { sinceUtc: '2026-11-25T00:00:00Z', untilUtc: '2026-11-27T00:00:00Z' });
    expect(readEvents(activity)).toHaveLength(count);
    expect(dailyTotals(activity)).toEqual(totals);
  });
});

/* ------------------------------------------------------------------ *
 * (c) AC-3 / FR-15: coexisting with opencode rows
 * ------------------------------------------------------------------ */
describe('Agent-tool rows coexist with opencode rows (FR-15)', () => {
  const soloAgent = freshActivityPath();
  const soloOpencode = freshActivityPath();
  const together = freshActivityPath();
  const oneFile = freshActivityPath();

  runImport({
    adapters: [agentAdapterFor(fixture.dbPath)],
    activityDbPath: soloAgent,
    window: BOTH_WINDOW,
    rulesConfig: config,
    now: NOW,
  });
  runImport({
    adapters: [new OpenCodeAdapter({ sourceDbPath: opencode.dbPath, tempRootHint: tmpRoot })],
    activityDbPath: soloOpencode,
    window: BOTH_WINDOW,
    rulesConfig: config,
    now: NOW,
  });
  const run = runImport({
    adapters: [
      new OpenCodeAdapter({ sourceDbPath: opencode.dbPath, tempRootHint: tmpRoot }),
      agentAdapterFor(fixture.dbPath),
    ],
    activityDbPath: together,
    window: BOTH_WINDOW,
    rulesConfig: config,
    now: NOW,
  });

  test('both tools land in the one table under the one schema', () => {
    expect(run.status).toBe('success');
    const rows = readEvents(together);
    const tools = [...new Set(rows.map((row) => row.tool))].sort();
    expect(tools).toEqual([AGENT_TOOL, 'opencode']);
    expect(tableInfo(together)).toEqual(tableInfo(soloAgent));
  });

  test('per-day figures combine across tools', () => {
    const agentTotals = new Map(dailyTotals(soloAgent).map((row) => [row.day, row]));
    const opencodeTotals = new Map(dailyTotals(soloOpencode).map((row) => [row.day, row]));
    const expectedDays = [...new Set([...agentTotals.keys(), ...opencodeTotals.keys()])].sort();
    const expected = expectedDays.map((day) => ({
      day,
      tokens: (agentTotals.get(day)?.tokens ?? 0) + (opencodeTotals.get(day)?.tokens ?? 0),
      prompts: (agentTotals.get(day)?.prompts ?? 0) + (opencodeTotals.get(day)?.prompts ?? 0),
    }));
    expect(dailyTotals(together)).toEqual(expected);
    expect(dailyTotals(together).length).toBeGreaterThan(0);
  });

  test('both tools in one physical file also coexist', () => {
    const combinedRun = runImport({
      adapters: [
        new OpenCodeAdapter({ sourceDbPath: combined.dbPath, tempRootHint: tmpRoot }),
        agentAdapterFor(combined.dbPath),
      ],
      activityDbPath: oneFile,
      window: BOTH_WINDOW,
      rulesConfig: config,
      now: NOW,
    });
    expect(combinedRun.status).toBe('success');
    const tools = [...new Set(readEvents(oneFile).map((row) => row.tool))].sort();
    expect(tools).toEqual([AGENT_TOOL, 'opencode']);
    expect(scanForMarkers(oneFile, [AGENT_FIXTURE_MARKER, DEFAULT_FIXTURE_MARKER])).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * (d) AC-4: the import_run record and the failure path
 * ------------------------------------------------------------------ */
describe('import_run records every run (AC-4)', () => {
  test('a success run records stamps, status and both counters', () => {
    const activity = freshActivityPath();
    runAgent(activity, fixture.dbPath);
    const db = openActivityDb({ path: activity, readonly: true });
    try {
      const runs = db
        .prepare('SELECT started_at, finished_at, status, events_seen, events_written, error FROM import_run')
        .all() as Array<{
        started_at: string;
        finished_at: string;
        status: string;
        events_seen: number;
        events_written: number;
        error: string | null;
      }>;
      expect(runs).toHaveLength(1);
      expect(runs[0].status).toBe('success');
      expect(runs[0].started_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(runs[0].finished_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(runs[0].events_seen).toBe(fixture.expectedEvents);
      expect(runs[0].events_written).toBe(fixture.expectedEvents);
      expect(runs[0].error).toBeNull();
    } finally {
      db.close();
    }
  });

  test('a drift row keeps its source text out of the stored error line', () => {
    // The fixture's drift rows are the failure; the marker sits in the content
    // columns and in one model value, and import_run.error is a STORED value, so
    // neither may appear there.
    const activity = freshActivityPath();
    const drifting = writeAgentToolFixture({
      dir: path.join(tmpRoot, 'drift-source'),
      withBadRows: true,
    });
    const run = runAgent(activity, drifting.dbPath);
    expect(run.status).toBe('failed');
    expect(readEvents(activity)).toHaveLength(0);

    const db = openActivityDb({ path: activity, readonly: true });
    try {
      const stored = db.prepare("SELECT error FROM import_run WHERE status = 'failed'").all() as Array<{
        error: string | null;
      }>;
      expect(stored).toHaveLength(1);
      expect(stored[0].error).toContain('AgentToolAdapterError');
      expect(stored[0].error).not.toContain(AGENT_FIXTURE_MARKER);
    } finally {
      db.close();
    }
    expect(scanForMarkers(activity, [AGENT_FIXTURE_MARKER])).toEqual([]);
  });

  test('an unrelated database path fails closed with no usage rows and a sanitized error', () => {
    const activity = freshActivityPath();
    // Seed it as a real activity database so the run row can exist at all.
    const seed = openActivityDb({ path: activity });
    initActivitySchema(seed);
    seed.close();
    const wrongSource = path.join(tmpRoot, 'unrelated-source.db');
    const unrelated = new Database(wrongSource);
    unrelated.exec('CREATE TABLE unrelated_things (label TEXT, note TEXT);');
    unrelated.prepare('INSERT INTO unrelated_things (label, note) VALUES (?, ?)').run(
      'x',
      AGENT_FIXTURE_MARKER,
    );
    unrelated.close();

    const run = runAgent(activity, wrongSource);
    expect(run.status).toBe('failed');
    expect(run.eventsWritten).toBe(0);
    expect(readEvents(activity)).toHaveLength(0);

    const db = openActivityDb({ path: activity, readonly: true });
    try {
      const failed = db
        .prepare("SELECT status, error FROM import_run WHERE status = 'failed'")
        .all() as Array<{ status: string; error: string | null }>;
      expect(failed).toHaveLength(1);
      expect(failed[0].error).toBeTruthy();
      expect(failed[0].error).toContain('AgentToolAdapterError');
      expect(failed[0].error).not.toContain(AGENT_FIXTURE_MARKER);
    } finally {
      db.close();
    }
  });
});

/* ------------------------------------------------------------------ *
 * (e) AC-2: raw-byte scan of a completed run
 * ------------------------------------------------------------------ */
describe('no content text survives in the activity database (AC-2)', () => {
  test('the completed database and its sidecars contain no marker', () => {
    const activity = freshActivityPath();
    const run = runImport({
      adapters: [
        new OpenCodeAdapter({ sourceDbPath: opencode.dbPath, tempRootHint: tmpRoot }),
        agentAdapterFor(fixture.dbPath),
      ],
      activityDbPath: activity,
      window: BOTH_WINDOW,
      rulesConfig: config,
      now: NOW,
    });
    expect(run.status).toBe('success');
    expect(fs.existsSync(activity)).toBe(true);
    expect(scanForMarkers(activity, [AGENT_FIXTURE_MARKER, DEFAULT_FIXTURE_MARKER])).toEqual([]);
    // The bait phrases themselves are content columns only: check a sample.
    const bytes = fs.readFileSync(activity).toString('latin1');
    expect(bytes).not.toContain('never leaves the adapter');
  });
});

/* ------------------------------------------------------------------ *
 * (f) sanity at volume
 * ------------------------------------------------------------------ */
describe('a bulk fixture imports well inside the budget', () => {
  test('20k usage rows import in under 30 seconds', () => {
    const bulk = writeAgentToolFixture({
      dir: path.join(tmpRoot, 'bulk'),
      usageCount: 20_000,
    });
    const activity = freshActivityPath();
    const started = Date.now();
    const run = runAgent(activity, bulk.dbPath);
    const elapsed = Date.now() - started;
    expect(run.status).toBe('success');
    expect(run.eventsSeen).toBeGreaterThan(20_000);
    expect(elapsed).toBeLessThan(30_000);
  }, 120_000);
});

/* ------------------------------------------------------------------ *
 * (g) AC-1's literal command and AC-4/AC-5 exit codes
 * ------------------------------------------------------------------ */
describe('spawned npm run --silent import:usage --tool agent-tool', () => {
  const npmRun = (args: string[], env: Record<string, string | undefined>) => {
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
  };

  test('exits 0 with one marker-free summary line on stdout', () => {
    const activity = freshActivityPath();
    const result = npmRun(
      ['--tool', AGENT_TOOL, '--db', fixture.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4'],
      { ACTIVITY_DB_PATH: activity },
    );
    expect(result.status).toBe(0);
    const lines = result.stdout.split('\n').filter((line) => line.trim() !== '');
    expect(lines).toHaveLength(1);
    // The US-23 numeric suffix is part of the contract line and carries no text;
    // the fixture guarantees exactly one fallback row (the unparseable descriptor).
    // US-24 grew the two OPTIONAL instant suffixes and US-25 the third
    // (instants_rescaled) only because the canonical fixture now stores a
    // truncated REAL row and two rescaled epoch-seconds rows (instant-drift
    // consequences — the stdout-regex edits the US-17 suite confinement review
    // flagged, extended per the US-24 OQ-1 classification). US-26 appends the
    // fourth optional suffix (rows_folded), printed last and only when > 0.
    expect(lines[0]).toMatch(
      /^import:success tools=agent-tool window=\d{4}-\d{2}-\d{2}T[\d:.]+Z\/\d{4}-\d{2}-\d{2}T[\d:.]+Z events_seen=\d+ events_written=\d+ days=[\d,.-]* model_fallbacks=\d+( instants_unresolved=\d+)?( instants_truncated=\d+)?( instants_rescaled=\d+)?( rows_folded=\d+)?$/,
    );
    expect(lines[0]).toMatch(
      / model_fallbacks=1 instants_truncated=2 instants_rescaled=2 rows_folded=1$/,
    );
    expect(lines[0]).toContain(`events_seen=${fixture.expectedEvents}`);
    expect(lines[0]).not.toContain(AGENT_FIXTURE_MARKER);
    expect(result.stderr).not.toContain(AGENT_FIXTURE_MARKER);
  }, 180_000);

  test('an unrelated source database exits non-zero with a sanitized stderr line', () => {
    const activity = freshActivityPath();
    const wrong = path.join(tmpRoot, 'cli-wrong.db');
    const db = new Database(wrong);
    db.exec('CREATE TABLE notes_on_things (label TEXT, note TEXT);');
    db.prepare('INSERT INTO notes_on_things (label, note) VALUES (?, ?)').run('x', AGENT_FIXTURE_MARKER);
    db.close();

    const result = npmRun(['--tool', AGENT_TOOL, '--db', wrong, '--now', '2026-11-28T00:00:00Z'], {
      ACTIVITY_DB_PATH: activity,
    });
    expect(result.status).not.toBe(0);
    const lines = result.stdout.split('\n').filter((line) => line.trim() !== '');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^import:failed tools=agent-tool /);
    expect(result.stderr).toContain('AgentToolAdapterError');
    expect(result.stderr).not.toContain(AGENT_FIXTURE_MARKER);
    expect(readEvents(activity)).toHaveLength(0);
  }, 180_000);

  test('in-process main returns 0 for the literal story command', () => {
    const activity = freshActivityPath();
    const out: string[] = [];
    const err: string[] = [];
    process.env.ACTIVITY_DB_PATH = activity;
    let code: number;
    try {
      code = main(
        ['--tool', AGENT_TOOL, '--db', fixture.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4'],
        { out: (line) => out.push(line), err: (line) => err.push(line) },
      );
    } finally {
      delete process.env.ACTIVITY_DB_PATH;
    }
    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('events_written=27');
    expect(out[0]).toContain('days=2026-11-24,2026-11-26,2026-11-27');
    // US-24/US-25: the canonical run reports both instant signals on the
    // line; there is nothing unresolved, so no instants_unresolved= suffix
    // appears at all. US-26 appends the fold tally last.
    expect(out[0]).toMatch(
      / model_fallbacks=1 instants_truncated=2 instants_rescaled=2 rows_folded=1$/,
    );
    expect(out[0]).not.toMatch(/ instants_unresolved=/);
    expect(out[0]).not.toContain(AGENT_FIXTURE_MARKER);
    expect(err).toEqual([]);
  });

  test('in-process main omits the instants_rescaled= suffix when no row rescales', () => {
    // Same window, but with the two epoch-seconds pins deleted: the only
    // signal left is the one REAL truncation.
    const activity = freshActivityPath();
    const bare = writeAgentToolFixture({ dir: path.join(tmpRoot, 'no-epoch-pins') });
    const db = new Database(bare.dbPath);
    try {
      db.prepare("DELETE FROM session_model_usage WHERE session_id = 'ses_epoch'").run();
    } finally {
      db.close();
    }
    const out: string[] = [];
    const err: string[] = [];
    process.env.ACTIVITY_DB_PATH = activity;
    let code: number;
    try {
      code = main(
        ['--tool', AGENT_TOOL, '--db', bare.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4'],
        { out: (line) => out.push(line), err: (line) => err.push(line) },
      );
    } finally {
      delete process.env.ACTIVITY_DB_PATH;
    }
    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('events_written=25');
    expect(out[0]).toMatch(/ instants_truncated=1 rows_folded=1$/);
    expect(out[0]).not.toMatch(/ instants_rescaled=/);
    expect(err).toEqual([]);
  });

  test('in-process main omits the rows_folded= suffix when no row folds', () => {
    // Same window, but with the second ses_dup row deleted: every yielded row
    // keeps a distinct basis, so there is no fold to report at all.
    const activity = freshActivityPath();
    const bare = writeAgentToolFixture({ dir: path.join(tmpRoot, 'no-fold-rows') });
    const db = new Database(bare.dbPath);
    try {
      db.prepare(
        'DELETE FROM session_model_usage WHERE session_id = ? AND id IS NULL AND input_tokens = 80',
      ).run('ses_dup');
    } finally {
      db.close();
    }
    const out: string[] = [];
    const err: string[] = [];
    process.env.ACTIVITY_DB_PATH = activity;
    let code: number;
    try {
      code = main(
        ['--tool', AGENT_TOOL, '--db', bare.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4'],
        { out: (line) => out.push(line), err: (line) => err.push(line) },
      );
    } finally {
      delete process.env.ACTIVITY_DB_PATH;
    }
    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).not.toMatch(/ rows_folded=/);
    expect(err).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * US-24 integration: the two REAL pins row-by-row (AC-1, AC-2).
 * ------------------------------------------------------------------ */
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

describe('the two REAL instant pins import row-by-row (AC-1, AC-2)', () => {
  const activity = freshActivityPath();
  const adapter = agentAdapterFor(fixture.dbPath);
  const summary = runImport({
    adapters: [adapter],
    activityDbPath: activity,
    window: WINDOW,
    rulesConfig: config,
    now: NOW,
  });
  const rows = readEvents(activity);

  test('the source pins are REAL storage, not an accident of binding', () => {
    const db = new Database(fixture.dbPath, { readonly: true });
    try {
      const typeOf = (id: string): string =>
        (db
          .prepare('SELECT typeof(time_updated) AS t FROM session_model_usage WHERE id = ?')
          .get(id) as { t: string }).t;
      expect(typeOf(REAL_INSTANT_IDS.integral)).toBe('real');
      expect(typeOf(REAL_INSTANT_IDS.fractional)).toBe('real');
    } finally {
      db.close();
    }
  });

  test('the integral REAL pin stores its exact millisecond value (AC-2)', () => {
    const row = rows.find((event) => event.source_id === REAL_INSTANT_IDS.integral);
    expect(row).toBeDefined();
    const expected = EXPECTED_ROWS[REAL_INSTANT_IDS.integral];
    expect({
      tool: row?.tool,
      source_id: row?.source_id,
      occurred_at_utc: row?.occurred_at_utc,
      day_local: row?.day_local,
      input_tokens: row?.input_tokens,
      output_tokens: row?.output_tokens,
      prompt_count: row?.prompt_count,
      model: row?.model,
      task_type: row?.task_type,
    }).toEqual({
      tool: AGENT_TOOL,
      source_id: REAL_INSTANT_IDS.integral,
      occurred_at_utc: '2026-11-26T16:00:00.000Z',
      day_local: expected.dayLocal, // Asia/Singapore midnight boundary -> 2026-11-27
      input_tokens: expected.inputTokens,
      output_tokens: expected.outputTokens,
      prompt_count: expected.promptCount,
      model: expected.model,
      task_type: expected.taskType,
    });
  });

  test('the fractional REAL pin stores the value truncated toward zero (AC-1)', () => {
    const row = rows.find((event) => event.source_id === REAL_INSTANT_IDS.fractional);
    expect(row).toBeDefined();
    const expected = EXPECTED_ROWS[REAL_INSTANT_IDS.fractional];
    expect({
      tool: row?.tool,
      source_id: row?.source_id,
      occurred_at_utc: row?.occurred_at_utc,
      day_local: row?.day_local,
      input_tokens: row?.input_tokens,
      output_tokens: row?.output_tokens,
      prompt_count: row?.prompt_count,
      model: row?.model,
      task_type: row?.task_type,
    }).toEqual({
      tool: AGENT_TOOL,
      source_id: REAL_INSTANT_IDS.fractional,
      // +400.75 truncated toward zero to .400, and its Singapore day stays
      // 2026-11-26 (the instant sits 0.6 s before local midnight — NFR-11).
      occurred_at_utc: '2026-11-26T15:59:59.400Z',
      day_local: expected.dayLocal,
      input_tokens: expected.inputTokens,
      output_tokens: expected.outputTokens,
      prompt_count: expected.promptCount,
      model: expected.model,
      task_type: expected.taskType,
    });
  });

  test('the truncation signal counts exactly the fractional rows (AC-1/AC-2)', () => {
    expect(adapter.instantTruncationCount).toBe(2);
    expect(adapter.unresolvedInstantCount).toBe(0);
    expect(summary.instantsTruncated).toBe(2);
    expect(summary.instantsUnresolved).toBe(0);
    // US-25: the same canonical run rescales exactly its two epoch-seconds
    // pins, and no row is both unresolved and rescaled.
    expect(adapter.instantRescaleCount).toBe(2);
    expect(summary.instantsRescaled).toBe(2);
  });
});

/* ------------------------------------------------------------------ *
 * US-24 integration: unresolvable instants skip; the column fails closed.
 * ------------------------------------------------------------------ */
describe('unresolvable instants skip and the whole column fails closed (AC-3)', () => {
  test('withBadInstants: every other row imports, status success, exit 0', () => {
    const info = writeAgentToolFixture({ dir: path.join(tmpRoot, 'ac3-bad'), withBadInstants: true });
    const activity = freshActivityPath();
    const adapter = agentAdapterFor(info.dbPath);
    const run = runImport({
      adapters: [adapter],
      activityDbPath: activity,
      window: WINDOW,
      rulesConfig: config,
      now: NOW,
    });
    expect(run.status).toBe('success');
    expect(run.eventsWritten).toBe(info.expectedEvents);
    expect(adapter.unresolvedInstantCount).toBe(info.expectedUnresolved);
    const ids = readEvents(activity).map((row) => row.source_id);
    for (const bad of Object.values(BAD_INSTANT_IDS)) {
      expect(ids).not.toContain(bad);
    }
    // The exit-code half: main() returns 0 for the same source.
    const mainRun = runMain(freshActivityPath(), [
      '--tool',
      AGENT_TOOL,
      '--db',
      info.dbPath,
      '--now',
      '2026-11-28T00:00:00Z',
      '--window-days',
      '4',
    ]);
    expect(mainRun.code).toBe(0);
    expect(mainRun.out[0]).toMatch(
      / instants_unresolved=3 instants_truncated=2 instants_rescaled=2 rows_folded=1$/,
    );
  });

  test('withFirstBadInstant: the physically-first bad row still yields a success run', () => {
    const info = writeAgentToolFixture({
      dir: path.join(tmpRoot, 'ac3-first'),
      withFirstBadInstant: true,
    });
    const activity = freshActivityPath();
    const adapter = agentAdapterFor(info.dbPath);
    const run = runImport({
      adapters: [adapter],
      activityDbPath: activity,
      window: WINDOW,
      rulesConfig: config,
      now: NOW,
    });
    expect(run.status).toBe('success');
    expect(run.eventsWritten).toBe(info.expectedEvents);
    expect(adapter.unresolvedInstantCount).toBe(info.expectedUnresolved);
    expect(readEvents(activity).map((row) => row.source_id)).not.toContain(BAD_INSTANT_IDS.first);
  });

  test('allInstantsUnusable: fail closed with 0 rows, non-zero exit, types-only error', () => {
    const info = writeAgentToolFixture({
      dir: path.join(tmpRoot, 'ac3-all'),
      allInstantsUnusable: true,
    });
    const activity = freshActivityPath();
    const run = runImport({
      adapters: [agentAdapterFor(info.dbPath)],
      activityDbPath: activity,
      window: WINDOW,
      rulesConfig: config,
      now: NOW,
    });
    expect(run.status).toBe('failed');
    expect(run.eventsWritten).toBe(0);
    expect(readEvents(activity)).toHaveLength(0);

    const errors = storedErrors(activity);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('AgentToolAdapterError');
    expect(errors[0]).toContain('no row carried a resolvable instant');
    expect(errors[0]).toContain(`${info.usageRows} of ${info.usageRows} rows`);
    expect(errors[0]).toContain('string(len');
    // The error names table/counts/types only — never a value or the marker.
    expect(errors[0]).not.toContain(AGENT_FIXTURE_MARKER);
    expect(errors[0]).not.toContain('2026-11-26 09:00:00');

    const mainRun = runMain(freshActivityPath(), [
      '--tool',
      AGENT_TOOL,
      '--db',
      info.dbPath,
      '--now',
      '2026-11-28T00:00:00Z',
      '--window-days',
      '4',
    ]);
    expect(mainRun.code).not.toBe(0);
  });
});

/* ------------------------------------------------------------------ *
 * US-24 integration (AC-4): the instant-carried marker survives nowhere.
 * ------------------------------------------------------------------ */
describe('marker bait carried inside an instant value reaches no artifact (AC-4)', () => {
  const info = writeAgentToolFixture({ dir: path.join(tmpRoot, 'ac4'), withBadInstants: true });
  const activity = freshActivityPath();
  const adapter = agentAdapterFor(info.dbPath);
  runImport({
    adapters: [adapter],
    activityDbPath: activity,
    window: WINDOW,
    rulesConfig: config,
    now: NOW,
  });
  // A main() run over the same source so stdout/stderr are captured too.
  const mainActivity = freshActivityPath();
  const mainRun = runMain(mainActivity, [
    '--tool',
    AGENT_TOOL,
    '--db',
    info.dbPath,
    '--now',
    '2026-11-28T00:00:00Z',
    '--window-days',
    '4',
  ]);

  test('the marker inside the bad instant values is in no database byte (AC-4)', () => {
    // u_bad_i_text carries AGENT_FIXTURE_MARKER inside its time_updated value;
    // it is skipped, so the bait must appear in neither file nor sidecars.
    expect(adapter.unresolvedInstantCount).toBe(info.expectedUnresolved);
    expect(scanForMarkers(activity, [AGENT_FIXTURE_MARKER])).toEqual([]);
    expect(scanForMarkers(mainActivity, [AGENT_FIXTURE_MARKER])).toEqual([]);
  });

  test('stdout and stderr carry only numeric suffixes, never the marker (AC-4)', () => {
    expect(mainRun.out.join('\n')).not.toContain(AGENT_FIXTURE_MARKER);
    expect(mainRun.err.join('\n')).not.toContain(AGENT_FIXTURE_MARKER);
    for (const line of mainRun.out) {
      expect(line).toMatch(
        / instants_unresolved=\d+ instants_truncated=\d+ instants_rescaled=\d+ rows_folded=\d+$/,
      );
    }
  });

  test('the fail-closed import_run.error is content-free too (AC-4)', () => {
    const unusable = writeAgentToolFixture({
      dir: path.join(tmpRoot, 'ac4-all'),
      allInstantsUnusable: true,
    });
    const failed = freshActivityPath();
    runImport({
      adapters: [agentAdapterFor(unusable.dbPath)],
      activityDbPath: failed,
      window: WINDOW,
      rulesConfig: config,
      now: NOW,
    });
    // The unusable instants carry the marker inside them as well.
    expect(storedErrors(failed).join('\n')).not.toContain(AGENT_FIXTURE_MARKER);
    expect(scanForMarkers(failed, [AGENT_FIXTURE_MARKER])).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * US-24 integration (AC-5): re-reads of the widened parser change nothing.
 * ------------------------------------------------------------------ */
describe('re-running the REAL-instant import changes nothing (AC-5)', () => {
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
      return { count, totals };
    } finally {
      db.close();
    }
  }

  const activity = freshActivityPath();
  runAgent(activity, fixture.dbPath);
  const before = snapshot(activity);

  test('the same window twice leaves COUNT(*) and every per-day SUM unchanged', () => {
    runAgent(activity, fixture.dbPath);
    expect(snapshot(activity)).toEqual(before);
  });

  test('an overlapping shifted window changes COUNT(*) and every SUM by 0', () => {
    // Covers exactly the same events (every fixture instant lies inside it).
    runAgent(activity, fixture.dbPath, {
      sinceUtc: '2026-11-23T00:00:00Z',
      untilUtc: '2026-11-27T00:00:00Z',
    });
    expect(snapshot(activity)).toEqual(before);
  });
});

/* ------------------------------------------------------------------ *
 * US-25 integration (AC-2): the two epoch-seconds pins, row-by-row.
 * ------------------------------------------------------------------ */
describe('the two epoch-seconds pins import row-by-row (AC-2)', () => {
  const activity = freshActivityPath();
  const adapter = agentAdapterFor(fixture.dbPath);
  const summary = runImport({
    adapters: [adapter],
    activityDbPath: activity,
    window: WINDOW,
    rulesConfig: config,
    now: NOW,
  });
  const rows = readEvents(activity);

  test('the epoch-seconds pins are REAL storage in the source file (AC-2)', () => {
    const db = new Database(fixture.dbPath, { readonly: true });
    try {
      const typeOf = (id: string): string =>
        (db
          .prepare('SELECT typeof(time_updated) AS t FROM session_model_usage WHERE id = ?')
          .get(id) as { t: string }).t;
      expect(typeOf(EPOCH_SECONDS_INSTANT_IDS.integral)).toBe('real');
      expect(typeOf(EPOCH_SECONDS_INSTANT_IDS.fractional)).toBe('real');
    } finally {
      db.close();
    }
  });

  test('the integral epoch-seconds pin stores value × 1000 exactly (AC-2)', () => {
    const row = rows.find((event) => event.source_id === EPOCH_SECONDS_INSTANT_IDS.integral);
    expect(row).toBeDefined();
    const expected = EXPECTED_ROWS[EPOCH_SECONDS_INSTANT_IDS.integral];
    expect({
      tool: row?.tool,
      source_id: row?.source_id,
      occurred_at_utc: row?.occurred_at_utc,
      day_local: row?.day_local,
      input_tokens: row?.input_tokens,
      output_tokens: row?.output_tokens,
      prompt_count: row?.prompt_count,
      model: row?.model,
      task_type: row?.task_type,
    }).toEqual({
      tool: AGENT_TOOL,
      source_id: EPOCH_SECONDS_INSTANT_IDS.integral,
      // 1 795 716 000 × 1 000: no fraction is lost, and the instant sits at
      // 18:00 UTC, already on local 2026-11-27 in Asia/Singapore.
      occurred_at_utc: '2026-11-26T18:00:00.000Z',
      day_local: expected.dayLocal,
      input_tokens: expected.inputTokens,
      output_tokens: expected.outputTokens,
      prompt_count: expected.promptCount,
      model: expected.model,
      task_type: expected.taskType,
    });
  });

  test('the fractional epoch-seconds pin stores trunc(value × 1000) (AC-2)', () => {
    const row = rows.find((event) => event.source_id === EPOCH_SECONDS_INSTANT_IDS.fractional);
    expect(row).toBeDefined();
    const expected = EXPECTED_ROWS[EPOCH_SECONDS_INSTANT_IDS.fractional];
    expect({
      tool: row?.tool,
      source_id: row?.source_id,
      occurred_at_utc: row?.occurred_at_utc,
      day_local: row?.day_local,
      input_tokens: row?.input_tokens,
      output_tokens: row?.output_tokens,
      prompt_count: row?.prompt_count,
      model: row?.model,
      task_type: row?.task_type,
    }).toEqual({
      tool: AGENT_TOOL,
      source_id: EPOCH_SECONDS_INSTANT_IDS.fractional,
      // 1 795 708 799.4007 × 1 000 = 1 795 708 799 400.7 ms, truncated to
      // .400 — and 0.6 s before the Asia/Singapore midnight boundary, so the
      // local day stays 2026-11-26 (NFR-11).
      occurred_at_utc: '2026-11-26T15:59:59.400Z',
      day_local: expected.dayLocal,
      input_tokens: expected.inputTokens,
      output_tokens: expected.outputTokens,
      prompt_count: expected.promptCount,
      model: expected.model,
      task_type: expected.taskType,
    });
  });

  test('the canonical run rescales exactly twice; only the fractional pins truncate (AC-2)', () => {
    // Rescale: exactly the two ses_epoch rows. Truncation: exactly the two
    // fractional rows (this run's epoch-seconds fractional pin plus the
    // US-24 millisecond fractional pin, whose exact stored value the US-24
    // describe above pins row-by-row). The integral pins of both pairs carry
    // no signal — the exact 2/2 counts prove no other row rescaled.
    expect(adapter.instantRescaleCount).toBe(2);
    expect(adapter.instantTruncationCount).toBe(2);
    expect(adapter.unresolvedInstantCount).toBe(0);
    expect(summary.instantsRescaled).toBe(2);
    expect(summary.instantsTruncated).toBe(2);
    // (b) The US-24 millisecond pins keep their exact stored values here too.
    const integral = rows.find((event) => event.source_id === REAL_INSTANT_IDS.integral);
    const fractional = rows.find((event) => event.source_id === REAL_INSTANT_IDS.fractional);
    expect(integral?.occurred_at_utc).toBe('2026-11-26T16:00:00.000Z');
    expect(fractional?.occurred_at_utc).toBe('2026-11-26T15:59:59.400Z');
  });
});

/* ------------------------------------------------------------------ *
 * US-25 integration (AC-3, AC-5): the combined bad-instant build.
 * ------------------------------------------------------------------ */
describe('the combined bad-instant build skips the unresolvable rows (AC-3, AC-5)', () => {
  const info = writeAgentToolFixture({
    dir: path.join(tmpRoot, 'us25-ac3'),
    withBadInstants: true,
    withFirstBadInstant: true,
  });
  const activity = freshActivityPath();
  const adapter = agentAdapterFor(info.dbPath);
  const run = runImport({
    adapters: [adapter],
    activityDbPath: activity,
    window: WINDOW,
    rulesConfig: config,
    now: NOW,
  });
  const mainActivity = freshActivityPath();
  const mainRun = runMain(mainActivity, [
    '--tool',
    AGENT_TOOL,
    '--db',
    info.dbPath,
    '--now',
    '2026-11-28T00:00:00Z',
    '--window-days',
    '4',
  ]);
  const ids = readEvents(activity).map((row) => row.source_id);

  test('the designator-less text row is physically first in the usage table', () => {
    const db = new Database(info.dbPath, { readonly: true });
    try {
      const first = (db
        .prepare('SELECT id FROM session_model_usage ORDER BY rowid ASC LIMIT 1')
        .get() as { id: string }).id;
      expect(first).toBe(BAD_INSTANT_IDS.first);
    } finally {
      db.close();
    }
  });

  test('every other row imports, status success, exit 0', () => {
    expect(run.status).toBe('success');
    expect(run.eventsWritten).toBe(info.expectedEvents);
    expect(mainRun.code).toBe(0);
    for (const bad of Object.values(BAD_INSTANT_IDS)) {
      expect(ids).not.toContain(bad);
    }
  });

  test('the four unresolvable rows are tallied; the flipped row never is (AC-3)', () => {
    // text, BLOB, the below-floor numeric and the first row; u_bad_i_seconds
    // resolves into the epoch-seconds band (2026-02-02), so it is
    // window-excluded, NOT tallied — the exact count proves the flip.
    expect(info.expectedUnresolved).toBe(4);
    expect(adapter.unresolvedInstantCount).toBe(info.expectedUnresolved);
  });

  test('the marker bait inside instant values reaches no artifact (AC-5)', () => {
    expect(scanForMarkers(activity, [AGENT_FIXTURE_MARKER])).toEqual([]);
    expect(scanForMarkers(mainActivity, [AGENT_FIXTURE_MARKER])).toEqual([]);
    expect(storedErrors(activity).join('\n')).not.toContain(AGENT_FIXTURE_MARKER);
    expect(storedErrors(mainActivity).join('\n')).not.toContain(AGENT_FIXTURE_MARKER);
    expect(mainRun.out.join('\n')).not.toContain(AGENT_FIXTURE_MARKER);
    expect(mainRun.err.join('\n')).not.toContain(AGENT_FIXTURE_MARKER);
  });
});

/* ------------------------------------------------------------------ *
 * US-25 integration (AC-4): an all-epoch-seconds column never fails closed.
 * ------------------------------------------------------------------ */
describe('an all-epoch-seconds column imports as a success run (AC-4)', () => {
  const info = writeAgentToolFixture({ dir: path.join(tmpRoot, 'us25-ac4'), allEpochSeconds: true });
  const activity = freshActivityPath();
  const adapter = agentAdapterFor(info.dbPath);
  const run = runImport({
    adapters: [adapter],
    activityDbPath: activity,
    window: WINDOW,
    rulesConfig: config,
    now: NOW,
  });

  test('success, rows written, no import_run error anywhere (AC-4)', () => {
    // The fail-closed rule counts a rescaled row as resolved, so a wholly
    // rescaled column is a plain success — the mirror of allInstantsUnusable
    // (whose fail-closed half the US-24 AC-3 test above pins unchanged).
    expect(run.status).toBe('success');
    expect(run.eventsWritten).toBeGreaterThan(0);
    expect(run.eventsWritten).toBe(info.expectedEvents);
    expect(readEvents(activity)).toHaveLength(run.eventsWritten);
    expect(storedErrors(activity)).toEqual([]);
  });

  test('every yielded row rescaled and nothing stayed unresolved (AC-4)', () => {
    expect(adapter.unresolvedInstantCount).toBe(0);
    expect(adapter.instantRescaleCount).toBe(info.expectedRescaled);
    expect(adapter.instantRescaleCount).toBe(info.expectedEvents);
  });
});

/* ------------------------------------------------------------------ *
 * US-25 integration (AC-6): rescaling introduces no new or shifted rows.
 * ------------------------------------------------------------------ */
describe('re-running a build with rescaled and skipped rows changes nothing (AC-6)', () => {
  // The combined build carries both populations: the two epoch-seconds pins
  // rescale on every read, and the unresolvable rows are skipped on every
  // read — neither may shift the stored totals on a re-read.
  const info = writeAgentToolFixture({
    dir: path.join(tmpRoot, 'us25-ac6'),
    withBadInstants: true,
    withFirstBadInstant: true,
  });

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
      return { count, totals };
    } finally {
      db.close();
    }
  }

  const activity = freshActivityPath();
  runAgent(activity, info.dbPath);
  const before = snapshot(activity);

  test('the same window twice leaves COUNT(*) and every per-day SUM unchanged', () => {
    runAgent(activity, info.dbPath);
    expect(snapshot(activity)).toEqual(before);
  });

  test('an overlapping shifted window changes COUNT(*) and every SUM by 0', () => {
    // Covers every stored event of the first run (the skipped and
    // window-excluded bad-instant rows resolve outside both windows and are
    // never written, so the snapshot cannot shift either way).
    runAgent(activity, info.dbPath, {
      sinceUtc: '2026-11-23T00:00:00Z',
      untilUtc: '2026-11-27T00:00:00Z',
    });
    expect(snapshot(activity)).toEqual(before);
  });
});

/* ------------------------------------------------------------------ *
 * US-26 integration: the two canonical pairs at their settled grain.
 * ------------------------------------------------------------------ */
describe('the five-row grain pair imports one event per basis (AC-1)', () => {
  const activity = freshActivityPath();
  const summary = runAgent(activity, fixture.dbPath);
  const rows = readEvents(activity);

  test('each source row is stored under its widened-basis derived id', () => {
    for (const fact of GRAIN_FACTS) {
      const row = rows.find((candidate) => candidate.source_id === fact.sourceId);
      expect(row).toBeDefined();
      expect(row?.tool).toBe(AGENT_TOOL);
      expect(row?.day_local).toBe(fact.dayLocal);
      expect(row?.task_type).toBe('Uncategorised');
    }
    // Five distinct stored events: the settled grain, not one merged row.
    const ids = GRAIN_FACTS.map((fact) => fact.sourceId);
    expect(new Set(ids).size).toBe(5);
    expect(summary.eventsWritten).toBe(fixture.expectedEvents);
  });

  test('the pair per-day sums equal the in-test row-by-row totals', () => {
    const expected = new Map<string, { input: number; output: number }>();
    for (const fact of GRAIN_FACTS) {
      const total = expected.get(fact.dayLocal) ?? { input: 0, output: 0 };
      total.input += fact.inputTokens;
      total.output += fact.outputTokens;
      expected.set(fact.dayLocal, total);
    }
    expect([...expected].map(([day, total]) => [day, total.input, total.output])).toEqual([
      ['2026-11-26', 650, 1150],
    ]);
    const db = openActivityDb({ path: activity, readonly: true });
    try {
      const stored = db
        .prepare(
          `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output
           FROM usage_event WHERE source_id IN (${GRAIN_FACTS.map(() => '?').join(',')})
           GROUP BY day_local ORDER BY day_local`,
        )
        .all(...GRAIN_FACTS.map((fact) => fact.sourceId)) as Array<{
        day: string;
        input: number;
        output: number;
      }>;
      expect(stored).toEqual([{ day: '2026-11-26', input: 650, output: 1150 }]);
    } finally {
      db.close();
    }
  });

  test('the NULL-basis row imports with both segments omitted, never skipped', () => {
    const nullRow = GRAIN_FACTS.find((fact) => fact.label === 'u_grain_nn');
    expect(nullRow).toBeDefined();
    // The omitted-segments id is the exact merged 3-part hash.
    expect(nullRow?.sourceId).toBe(deriveSourceId(GRAIN_SESSION_ID, nullRow?.model));
    const stored = rows.find((row) => row.source_id === nullRow?.sourceId);
    expect(stored).toBeDefined();
    expect({ input: stored?.input_tokens, output: stored?.output_tokens }).toEqual({
      input: 150,
      output: 250,
    });
  });
});

describe('the straddling pair lands on its own local days (AC-2)', () => {
  const activity = freshActivityPath();
  runAgent(activity, fixture.dbPath);

  test('per-day sums: 2026-11-26 gives 15/30 and 2026-11-27 gives 9/18', () => {
    const ids = STRADDLE_FACTS.map((fact) => fact.sourceId);
    const db = openActivityDb({ path: activity, readonly: true });
    try {
      const stored = db
        .prepare(
          `SELECT day_local AS day, SUM(input_tokens) AS input, SUM(output_tokens) AS output
           FROM usage_event WHERE source_id IN (?, ?, ?)
           GROUP BY day_local ORDER BY day_local`,
        )
        .all(...ids) as Array<{ day: string; input: number; output: number }>;
      expect(stored).toEqual([
        { day: '2026-11-26', input: 15, output: 30 },
        { day: '2026-11-27', input: 9, output: 18 },
      ]);
    } finally {
      db.close();
    }
  });

  test('the boundary rows sit exactly ±1 s around local midnight on two UTC dates', () => {
    const byLabel = new Map(STRADDLE_FACTS.map((fact) => [fact.label, fact]));
    expect([...new Set(STRADDLE_FACTS.map((fact) => fact.dayLocal))].sort()).toEqual([
      '2026-11-26',
      '2026-11-27',
    ]);
    const rows = readEvents(activity).filter((row) =>
      STRADDLE_FACTS.some((fact) => fact.sourceId === row.source_id),
    );
    const instants = new Map(rows.map((row) => [row.source_id, row.occurred_at_utc]));
    // 23:59:59 and 00:00:00 Asia/Singapore are 15:59:59Z and 16:00:00Z one UTC
    // day apart from the first row's instant — the aggregation crossed no
    // local-midnight boundary: each row kept its own instant and its own day.
    expect(instants.get(byLabel.get('u_strad_eve')?.sourceId as string)).toBe(
      '2026-11-26T15:59:59Z',
    );
    expect(instants.get(byLabel.get('u_strad_morn')?.sourceId as string)).toBe(
      '2026-11-26T16:00:00Z',
    );
    const utcDates = new Set([...instants.values()].map((iso) => iso.slice(0, 10)));
    expect([...utcDates].sort()).toEqual(['2026-11-25', '2026-11-26']);
    // The one-second neighbours differ by exactly one second across midnight.
    const gap =
      (Date.parse(instants.get(byLabel.get('u_strad_morn')?.sourceId as string) as string) -
        Date.parse(instants.get(byLabel.get('u_strad_eve')?.sourceId as string) as string)) /
      1000;
    expect(gap).toBe(1);
  });
});

describe('folds and grown rows are stable across re-runs (AC-3)', () => {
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
      return { count, totals };
    } finally {
      db.close();
    }
  }

  const activity = freshActivityPath();
  runAgent(activity, fixture.dbPath);
  const before = snapshot(activity);

  test('the same window twice leaves COUNT(*) and every per-day SUM unchanged', () => {
    runAgent(activity, fixture.dbPath);
    expect(snapshot(activity)).toEqual(before);
  });

  test('an overlapping shifted window changes COUNT(*) and every SUM by 0', () => {
    // Covers exactly the same events (every fixture instant lies inside it),
    // including both US-26 pairs: the fold re-folds to the same totals.
    runAgent(activity, fixture.dbPath, {
      sinceUtc: '2026-11-23T00:00:00Z',
      untilUtc: '2026-11-27T00:00:00Z',
    });
    expect(snapshot(activity)).toEqual(before);
  });

  test('a grown pair row updates in place under the same derived id', () => {
    // A fixture copy of its own: the mutation must not leak into the shared
    // canonical fixture the other suites' totals pin.
    const grown = writeAgentToolFixture({ dir: path.join(tmpRoot, 'growing-pair') });
    const grownActivity = freshActivityPath();
    runAgent(grownActivity, grown.dbPath);
    const growing = GRAIN_FACTS.find((fact) => fact.label === 'u_grain_nn');
    expect(growing).toBeDefined();
    const source = new Database(grown.dbPath);
    try {
      source
        .prepare('UPDATE session_model_usage SET input_tokens = 999, output_tokens = 1999 WHERE id IS NULL AND session_id = ? AND input_tokens = 150')
        .run(GRAIN_SESSION_ID);
    } finally {
      source.close();
    }
    runAgent(grownActivity, grown.dbPath);
    const stored = readEvents(grownActivity).filter((row) => row.source_id === growing?.sourceId);
    expect(stored).toHaveLength(1);
    expect({ input: stored[0].input_tokens, output: stored[0].output_tokens }).toEqual({
      input: 999,
      output: 1999,
    });
    // Same id, one row, grown sums: the COUNT did not move.
    expect(snapshot(grownActivity).count).toBe(before.count);
  });
});

describe('the settled-grain upsert never silently folds two yielded events (AC-4)', () => {
  test('COUNT(*) equals COUNT(DISTINCT tool || source_id) after the canonical run', () => {
    const activity = freshActivityPath();
    const summary = runAgent(activity, fixture.dbPath);
    expect(summary.eventsSeen).toBe(summary.eventsWritten);
    const db = openActivityDb({ path: activity, readonly: true });
    try {
      const { total, distinct_ids } = db
        .prepare(
          `SELECT COUNT(*) AS total, COUNT(DISTINCT tool || source_id) AS distinct_ids
           FROM usage_event`,
        )
        .get() as { total: number; distinct_ids: number };
      expect(total).toBe(distinct_ids);
      expect(total).toBe(fixture.expectedEvents);
    } finally {
      db.close();
    }
  });
});

describe('the folded rows task-column bait reaches no artifact (AC-5)', () => {
  test('the canonical line ends with the fold tally and the marker hits nothing', () => {
    const activity = freshActivityPath();
    const out: string[] = [];
    const err: string[] = [];
    process.env.ACTIVITY_DB_PATH = activity;
    let code: number;
    try {
      code = main(
        ['--tool', AGENT_TOOL, '--db', fixture.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4'],
        { out: (line) => out.push(line), err: (line) => err.push(line) },
      );
    } finally {
      delete process.env.ACTIVITY_DB_PATH;
    }
    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(
      / model_fallbacks=1 instants_truncated=2 instants_rescaled=2 rows_folded=1$/,
    );
    // The folded ses_dup rows carry the bait in their task column; the value
    // feeds only the hash and the preset classifier, so it reaches no artifact.
    expect(scanForMarkers(activity, [AGENT_FIXTURE_MARKER])).toEqual([]);
    expect(out.join('\n')).not.toContain(AGENT_FIXTURE_MARKER);
    expect(err.join('\n')).not.toContain(AGENT_FIXTURE_MARKER);
    const db = openActivityDb({ path: activity, readonly: true });
    try {
      const errors = (
        db.prepare('SELECT error FROM import_run').all() as Array<{ error: string | null }>
      ).map((run) => run.error ?? '');
      expect(errors.some((text) => text.includes(AGENT_FIXTURE_MARKER))).toBe(false);
    } finally {
      db.close();
    }
  });
});

/* ------------------------------------------------------------------ *
 * US-27 integration: the request-count column through the full import
 * (AC-1 sums, AC-4 loud fails, AC-5 rename replay).
 * ------------------------------------------------------------------ */

/** One expected event recomputed row-by-row from the fixture's usage table. */
interface SourcePromptFact {
  sourceId: string;
  /** The resolved count values of the rows the settled grain folds together. */
  values: number[];
  rowCount: number;
  promptSum: number;
  dayLocal: string;
}

/**
 * Mirror the adapter's read pipeline with its OWN exported parts — instant,
 * window, model, derived id, documented count default, day — so the expected
 * prompt figures are computed row-by-row over the in-window source rows'
 * column values instead of copied from the builder's fact table. A fold group
 * (one identity read twice) keeps every row's value for the SUM.
 */
function sourcePromptFacts(dbPath: string, countColumn: string): SourcePromptFact[] {
  const db = new Database(dbPath, { readonly: true });
  try {
    const sourceRows = db
      .prepare(
        `SELECT id, session_id, model, provider, task, "${countColumn}" AS count_value,
                time_created, time_updated
         FROM session_model_usage ORDER BY rowid ASC`,
      )
      .all() as Array<{
      id: string | null;
      session_id: string;
      model: string | null;
      provider: string | null;
      task: string | null;
      count_value: unknown;
      time_created: unknown;
      time_updated: unknown;
    }>;
    const since = Date.parse(WINDOW.sinceUtc);
    const until = Date.parse(WINDOW.untilUtc);
    const groups = new Map<string, { values: number[]; instants: string[] }>();
    for (const source of sourceRows) {
      const usage = {
        sessionId: source.session_id,
        model: source.model,
        provider: source.provider,
        task: source.task,
        timeCreated: source.time_created,
        timeUpdated: source.time_updated,
      };
      let parts;
      try {
        parts = resolveInstantParts(usage);
      } catch {
        continue; // unresolvable instant: skipped with a tally, never yielded
      }
      const at = Date.parse(parts.iso);
      if (at < since || at >= until) {
        continue;
      }
      const model = resolveModel(usage);
      if (model === null) {
        continue; // roll-up or drift: skipped, not guessed
      }
      const counted = resolvePromptCount({ requestCount: source.count_value }, 'source-probe');
      const key =
        typeof source.id === 'string' && source.id.trim() !== ''
          ? source.id
          : deriveSourceId(source.session_id, model, {
              billing: source.provider,
              task: source.task,
            });
      const held = groups.get(key) ?? { values: [], instants: [] };
      held.values.push(counted.promptCount);
      held.instants.push(parts.iso);
      groups.set(key, held);
    }
    return [...groups.entries()].map(([sourceId, group]) => {
      const later = group.instants.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
      return {
        sourceId,
        values: group.values,
        rowCount: group.values.length,
        promptSum: group.values.reduce((a, b) => a + b, 0),
        dayLocal: toDayLocal(later, config.timezone),
      };
    });
  } finally {
    db.close();
  }
}

/* ------------------------------------------------------------------ *
 * US-27 (a) AC-1: the api_call_count variant stores request counts.
 * ------------------------------------------------------------------ */
describe('the api_call_count variant stores request counts, not row counts (AC-1)', () => {
  const info = writeAgentToolFixture({
    dir: path.join(tmpRoot, 'us27-ac1'),
    fileName: 'request-count.db',
    countColumns: AGENT_COUNT_VARIANTS.apiCallCount.countColumns,
  });
  const facts = sourcePromptFacts(info.dbPath, 'api_call_count');
  const activity = freshActivityPath();
  const run = runAgent(activity, info.dbPath);
  const rows = readEvents(activity);

  test('the run succeeds over the events the source rows yield', () => {
    expect(run.status).toBe('success');
    expect(run.eventsWritten).toBe(facts.length);
    expect(rows).toHaveLength(facts.length);
    expect(new Set(facts.map((fact) => fact.sourceId)).size).toBe(facts.length);
  });

  test('every stored event carries its column value — the folded pair the SUM of its rows', () => {
    const byId = new Map(rows.map((row) => [row.source_id, row]));
    for (const fact of facts) {
      const row = byId.get(fact.sourceId);
      expect(row).toBeDefined();
      expect(row?.prompt_count).toBe(fact.promptSum);
      expect(row?.day_local).toBe(fact.dayLocal);
    }
    // The settled grain's one fold: two source rows, one event, 1 + 5 —
    // the value is no longer the silent 1 nor the last row read's 5.
    const folded = facts.filter((fact) => fact.rowCount > 1);
    expect(folded).toHaveLength(1);
    expect(folded[0].values).toEqual([1, 5]);
    expect(folded[0].promptSum).toBe(6);
    expect(byId.get(folded[0].sourceId)?.prompt_count).toBe(6);
    // Every event that is 1 is 1 because its source row says 1, nowhere else.
    expect(rows.filter((row) => row.prompt_count === 1).length).toBe(
      facts.filter((fact) => fact.promptSum === 1).length,
    );
  });

  test('the yielded side reports the same figures through the adapter', () => {
    const adapter = agentAdapterFor(info.dbPath);
    const records = adapter.readEvents(WINDOW.sinceUtc, WINDOW.untilUtc);
    expect(records).toHaveLength(facts.length);
    const byId = new Map(records.map((record) => [record.sourceId, record]));
    for (const fact of facts) {
      expect(byId.get(fact.sourceId)?.promptCount).toBe(fact.promptSum);
    }
    expect(adapter.foldedRowCount).toBe(1);
  });

  test('per-day SUM(prompt_count) equals the in-test row-by-row total, never the row count', () => {
    const expected = new Map<string, { prompts: number; events: number }>();
    for (const fact of facts) {
      const acc = expected.get(fact.dayLocal) ?? { prompts: 0, events: 0 };
      acc.prompts += fact.promptSum;
      acc.events += 1;
      expected.set(fact.dayLocal, acc);
    }
    const db = openActivityDb({ path: activity, readonly: true });
    let stored: Array<{ day: string; prompts: number; events: number }>;
    try {
      stored = db
        .prepare(
          `SELECT day_local AS day, SUM(prompt_count) AS prompts, COUNT(*) AS events
           FROM usage_event GROUP BY day_local ORDER BY day_local`,
        )
        .all() as Array<{ day: string; prompts: number; events: number }>;
    } finally {
      db.close();
    }
    // Side one: every per-day SUM equals the in-test row-by-row total.
    expect(stored.map((row) => [row.day, row.prompts, row.events])).toEqual(
      [...expected.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, totals]) => [day, totals.prompts, totals.events]),
    );
    // Side two: the sums are no longer the event count — anywhere a day's
    // SUM still equals its COUNT, every contributing value is the honest 1.
    let totalPrompts = 0;
    let totalEvents = 0;
    for (const day of stored) {
      totalPrompts += day.prompts;
      totalEvents += day.events;
      if (day.prompts === day.events) {
        const dayValues = facts
          .filter((fact) => fact.dayLocal === day.day)
          .flatMap((fact) => fact.values);
        expect(dayValues.every((value) => value === 1)).toBe(true);
      }
    }
    expect(totalPrompts).toBeGreaterThan(totalEvents);
  });
});

/* ------------------------------------------------------------------ *
 * US-27 (b) AC-4: a malformed count value fails the WHOLE import run.
 * ------------------------------------------------------------------ */
describe('a malformed request-count value fails the whole import loudly (AC-4)', () => {
  const npmRun = (args: string[], env: Record<string, string | undefined>) => {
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
  };

  interface CountClass {
    label: string;
    value: unknown;
    typeText: string;
    banned: string[];
  }
  const classes: CountClass[] = [
    {
      label: 'marker-baited text',
      value: `text-${AGENT_FIXTURE_MARKER}`,
      typeText: 'string(len',
      banned: [AGENT_FIXTURE_MARKER, 'text-'],
    },
    {
      label: 'marker-baited BLOB',
      value: Buffer.from(`blob ${AGENT_FIXTURE_MARKER}`),
      typeText: 'object',
      banned: [AGENT_FIXTURE_MARKER],
    },
    { label: 'negative number', value: -3, typeText: 'number', banned: ['-3'] },
    { label: 'fractional number', value: 2.5, typeText: 'number', banned: ['2.5'] },
  ];
  const placements: Array<{ label: string; where: string }> = [
    { label: 'as the physically-first row', where: 'rowid = (SELECT MIN(rowid) FROM session_model_usage)' },
    { label: 'as a mid-window variant row', where: "id = 'u_count'" },
  ];

  classes.forEach((one, classIndex) => {
    placements.forEach((place, placeIndex) => {
      test(`${one.label} ${place.label}: non-zero exit, nothing written, table + role + TYPE only`, () => {
        const info = writeAgentToolFixture({
          dir: path.join(tmpRoot, `us27-ac4-${classIndex}-${placeIndex}`),
          fileName: 'usage.db',
          countColumns: AGENT_COUNT_VARIANTS.apiCallCount.countColumns,
        });
        // Break the resolved count column in the fixture build and keep the
        // original value, so "corrected" means the SAME table repaired.
        const source = new Database(info.dbPath);
        const original = source
          .prepare(`SELECT api_call_count AS v FROM session_model_usage WHERE ${place.where}`)
          .get() as { v: number };
        source
          .prepare(`UPDATE session_model_usage SET api_call_count = ? WHERE ${place.where}`)
          .run(one.value);
        source.close();

        // (i) the spawned import fails the whole run, loudly and marker-free.
        const activity = freshActivityPath();
        const result = npmRun(
          ['--tool', AGENT_TOOL, '--db', info.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4'],
          { ACTIVITY_DB_PATH: activity },
        );
        expect(result.status).not.toBe(0);
        const lines = result.stdout.split('\n').filter((line) => line.trim() !== '');
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/^import:failed tools=agent-tool /);
        expect(result.stderr).toContain('AgentToolAdapterError');
        expect(result.stderr).not.toContain(AGENT_FIXTURE_MARKER);
        expect(readEvents(activity)).toHaveLength(0);
        // Full byte scan of the failed run's database, -wal and -shm included.
        expect(scanForMarkers(activity, [AGENT_FIXTURE_MARKER])).toEqual([]);
        const error = storedErrors(activity).join('\n');
        expect(error).toContain('session_model_usage');
        expect(error).toContain('request_count must be an integer >= 0');
        expect(error).toContain(`got ${one.typeText}`);
        expect(error).not.toContain('api_call_count');
        for (const banned of one.banned) {
          expect(error).not.toContain(banned);
        }

        // (ii) the thrown adapter error keeps the same types-only contract.
        let message = 'readEvents returned without throwing';
        expect(() =>
          agentAdapterFor(info.dbPath).readEvents(WINDOW.sinceUtc, WINDOW.untilUtc),
        ).toThrow(/request_count must be an integer >= 0/);
        try {
          agentAdapterFor(info.dbPath).readEvents(WINDOW.sinceUtc, WINDOW.untilUtc);
        } catch (err) {
          message = (err as Error).message;
        }
        expect(message).toContain('session_model_usage');
        expect(message).toContain('request_count must be an integer >= 0');
        expect(message).toContain(`got ${one.typeText}`);
        expect(message).not.toContain('api_call_count');
        for (const banned of one.banned) {
          expect(message).not.toContain(banned);
        }

        // (iii) the in-process run: failed status, zero rows, clean sidecars.
        const failed = freshActivityPath();
        const run = runAgent(failed, info.dbPath);
        expect(run.status).toBe('failed');
        expect(run.eventsWritten).toBe(0);
        expect(readEvents(failed)).toHaveLength(0);
        expect(scanForMarkers(failed, [AGENT_FIXTURE_MARKER])).toEqual([]);

        // (iv) the SAME table with the value corrected imports every row.
        const repair = new Database(info.dbPath);
        repair
          .prepare(`UPDATE session_model_usage SET api_call_count = ? WHERE ${place.where}`)
          .run(original.v);
        repair.close();
        const repaired = freshActivityPath();
        const again = runAgent(repaired, info.dbPath);
        expect(again.status).toBe('success');
        expect(again.eventsWritten).toBe(info.expectedEvents);
        expect(readEvents(repaired)).toHaveLength(info.expectedEvents);
        // The exit-code half: main() returns 0 for the repaired source and
        // prints the full success line.
        const mainRun = runMain(freshActivityPath(), [
          '--tool', AGENT_TOOL, '--db', info.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4',
        ]);
        expect(mainRun.code).toBe(0);
        expect(mainRun.out).toHaveLength(1);
        expect(mainRun.out[0]).toContain(`events_written=${info.expectedEvents}`);
        expect(mainRun.err).toEqual([]);
        if (classIndex === 0 && placeIndex === 0) {
          // One literal spawned exit-0 too, for the repaired table.
          const spawned = npmRun(
            ['--tool', AGENT_TOOL, '--db', info.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4'],
            { ACTIVITY_DB_PATH: freshActivityPath() },
          );
          expect(spawned.status).toBe(0);
          expect(spawned.stdout).toContain(`events_written=${info.expectedEvents}`);
          expect(spawned.stdout).not.toContain(AGENT_FIXTURE_MARKER);
        }
      }, 180_000);
    });
  });
});

/* ------------------------------------------------------------------ *
 * US-27 (c) AC-5: the rename replay repairs defaulted rows in place.
 * ------------------------------------------------------------------ */
describe('the rename replay corrects the defaulted rows through the upsert (AC-5)', () => {
  const DECOY = 'call_count_v1';
  const info = writeAgentToolFixture({
    dir: path.join(tmpRoot, 'us27-ac5-replay'),
    fileName: 'replay.db',
    countColumns: AGENT_COUNT_VARIANTS.decoy.countColumns,
  });
  // The replay build's pre-fix shape must be literal: with the fold pair
  // still present, the fold would store the SUM of the two defaulted 1s —
  // 2 — and break the "prompt_count 1 everywhere" signature the pre-fix
  // deployments showed. Dropping the pair's first row keeps the identity a
  // single row: the visible 1 -> 5 correction once the rename lands.
  const trim = new Database(info.dbPath);
  const removed = trim
    .prepare(
      "DELETE FROM session_model_usage WHERE session_id = 'ses_dup' AND model = 'llm-epsilon' AND input_tokens = 10",
    )
    .run();
  trim.close();
  if (removed.changes !== 1) {
    throw new Error('the replay build must remove exactly the fold pair first row');
  }
  const activity = freshActivityPath();

  function fullRows(activityPath: string): Array<Record<string, unknown>> {
    const db = openActivityDb({ path: activityPath, readonly: true });
    try {
      return db
        .prepare(
          `SELECT id, tool, source_id, occurred_at_utc, day_local, input_tokens, output_tokens,
                  prompt_count, model, task_type
           FROM usage_event ORDER BY tool, source_id`,
        )
        .all() as Array<Record<string, unknown>>;
    } finally {
      db.close();
    }
  }

  function daySums(activityPath: string): Array<{ day: string; prompts: number; events: number }> {
    const db = openActivityDb({ path: activityPath, readonly: true });
    try {
      return db
        .prepare(
          `SELECT day_local AS day, SUM(prompt_count) AS prompts, COUNT(*) AS events
           FROM usage_event GROUP BY day_local ORDER BY day_local`,
        )
        .all() as Array<{ day: string; prompts: number; events: number }>;
    } finally {
      db.close();
    }
  }

  // The pre-fix state: the count column carries a chain-unknown decoy name,
  // so every stored event takes the documented silent 1 (both live
  // deployments' today-shape, simulated per the approved replay mechanics).
  const firstRun = runAgent(activity, info.dbPath);

  test('the decoy build stores prompt_count 1 everywhere and signals at full tilt', () => {
    expect(firstRun.status).toBe('success');
    expect(firstRun.eventsWritten).toBeGreaterThan(0);
    const adapter = agentAdapterFor(info.dbPath);
    const records = adapter.readEvents(WINDOW.sinceUtc, WINDOW.untilUtc);
    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      expect(record.promptCount).toBe(1);
    }
    // The default-count signal at full tilt: every yielded row fell back.
    expect(adapter.promptCountDefaultCount).toBe(records.length);
    for (const day of daySums(activity)) {
      expect(day.prompts).toBe(day.events); // the SUM = row-count signature
    }
  });

  /**
   * The replay step: RENAME the decoy column to a chain member ON THIS
   * FIXTURE BUILD ONLY (its own directory — the shared canonical fixture is
   * never mutated), making the count resolvable through the extended chain.
   * Idempotent, so every dependent test reaches the same corrected state.
   */
  function renameDecoyColumn(): SourcePromptFact[] {
    const source = new Database(info.dbPath);
    const columns = source
      .prepare('PRAGMA table_info(session_model_usage)')
      .all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === DECOY)) {
      source.exec(`ALTER TABLE session_model_usage RENAME COLUMN "${DECOY}" TO api_call_count;`);
    }
    source.close();
    return sourcePromptFacts(info.dbPath, 'api_call_count');
  }

  const NON_PROMPT_COLUMNS = [
    'id',
    'tool',
    'source_id',
    'occurred_at_utc',
    'day_local',
    'input_tokens',
    'output_tokens',
    'model',
    'task_type',
  ] as const;
  const withoutPrompt = (entry: Record<string, unknown>) =>
    Object.fromEntries(NON_PROMPT_COLUMNS.map((key) => [key, entry[key]]));

  test('the re-run corrects in place: COUNT(*) and every row id unchanged', () => {
    // Snapshot the defaulted state BEFORE the replay, then re-run the same
    // window: the existing upsert must correct every row in place.
    const before = fullRows(activity);
    expect(before.length).toBeGreaterThan(0);
    const facts = renameDecoyColumn();
    const rerun = runAgent(activity, info.dbPath);
    expect(rerun.status).toBe('success');
    const after = fullRows(activity);
    expect(after).toHaveLength(before.length);
    const sums = new Map(facts.map((fact) => [fact.sourceId, fact]));
    for (const [index, row] of after.entries()) {
      // Same row identity, same non-prompt columns, corrected prompt figure.
      expect(row.id).toBe(before[index].id);
      expect(withoutPrompt(row)).toEqual(withoutPrompt(before[index]));
      const expected = sums.get(String(row.source_id));
      expect(expected).toBeDefined();
      expect(row.prompt_count).toBe(expected?.promptSum);
      // The correction is real: it moved from the defaulted 1 everywhere.
      expect(before[index].prompt_count).toBe(1);
    }
  });

  test('per-day SUM(prompt_count) no longer equals the row count', () => {
    const facts = renameDecoyColumn();
    // The correcting re-run of the same window (a no-op once a sibling test
    // already replayed — the upsert changes nothing twice).
    expect(runAgent(activity, info.dbPath).status).toBe('success');
    const totals = daySums(activity);
    expect(totals.length).toBeGreaterThan(0);
    const sum = totals.reduce((acc, day) => acc + day.prompts, 0);
    const events = totals.reduce((acc, day) => acc + day.events, 0);
    expect(sum).toBeGreaterThan(events);
    // Any day still equal is equal honestly: every contributing value is 1.
    for (const day of totals) {
      if (day.prompts === day.events) {
        const dayValues = facts
          .filter((fact) => fact.dayLocal === day.day)
          .flatMap((fact) => fact.values);
        expect(dayValues.every((value) => value === 1)).toBe(true);
      }
    }
  });

  test('a second re-run changes every figure by 0', () => {
    renameDecoyColumn();
    // Reach the corrected state first (a no-op once a sibling test replayed),
    // snapshot every figure, then prove the next re-run moves nothing.
    expect(runAgent(activity, info.dbPath).status).toBe('success');
    const settled = { rows: fullRows(activity), days: daySums(activity) };
    const again = runAgent(activity, info.dbPath);
    expect(again.status).toBe('success');
    expect(fullRows(activity)).toEqual(settled.rows);
    expect(daySums(activity)).toEqual(settled.days);
  });
});
