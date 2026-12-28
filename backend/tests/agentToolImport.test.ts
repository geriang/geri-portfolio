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
import { deriveSourceId } from '../src/import/adapters/agentToolMap';
import { initActivitySchema, openActivityDb } from '../src/import/activityDb';
import { runImport } from '../src/import/runImport';
import { loadTaskRulesConfig } from '../src/import/taskRules';
import { main } from '../src/import/cli';
import {
  AGENT_FIXTURE_MARKER,
  CANONICAL_AGENT_WINDOW,
  EXPECTED_ROWS,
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
        expected.idKind === 'natural' ? key : deriveSourceId(key.split('|')[0], expected.model);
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
    expect(rows.filter((row) => row.source_id.startsWith('derived:'))).toHaveLength(2);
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
    // US-24 grows the two OPTIONAL instant suffixes only because the canonical
    // fixture now stores a truncated REAL row (instant-drift consequence — the
    // one stdout-regex edit the US-17 suite confinement review flagged).
    expect(lines[0]).toMatch(
      /^import:success tools=agent-tool window=\d{4}-\d{2}-\d{2}T[\d:.]+Z\/\d{4}-\d{2}-\d{2}T[\d:.]+Z events_seen=\d+ events_written=\d+ days=[\d,.-]* model_fallbacks=\d+( instants_unresolved=\d+)?( instants_truncated=\d+)?$/,
    );
    expect(lines[0]).toMatch(/ model_fallbacks=1 instants_truncated=1$/);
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
    expect(out[0]).toContain('events_written=17');
    expect(out[0]).toContain('days=2026-11-24,2026-11-26,2026-11-27');
    // US-24: the REAL-instant run reports its truncation on the line; there is
    // nothing unresolved, so no instants_unresolved= suffix appears at all.
    expect(out[0]).toMatch(/ model_fallbacks=1 instants_truncated=1$/);
    expect(out[0]).not.toMatch(/ instants_unresolved=/);
    expect(out[0]).not.toContain(AGENT_FIXTURE_MARKER);
    expect(err).toEqual([]);
  });
});
