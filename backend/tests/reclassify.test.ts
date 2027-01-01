import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import Database from 'better-sqlite3';
import request from 'supertest';
import { ADAPTER_FACTORIES } from '../src/import/cli';
import { openActivityDb, initActivitySchema } from '../src/import/activityDb';
import { RECLASSIFY_RUN_MARKER } from '../src/import/runImport';
import { createHardenedActivityApp } from '../src/hardening/publicActivityApp';
import { main } from '../src/import/reclassifyCli';
import {
  SPANNING_FIXTURE_MARKER,
  SPANNING_UNTIL_UTC,
  SPANNING_BULK_ROWS_PER_SESSION,
  SPANNING_SESSIONS,
  SpanningFixtureInfo,
  spanningRulesV1,
  spanningRulesV2,
  spanningBuilderFor,
} from './fixtures/spanningFixtures';

/**
 * US-15 AC-3/AC-4/AC-8: the reclassify command. The refuse tests pin AC-4's
 * refuse-before-touch contract (the rules config is loaded in the CLI before
 * anything opens activity.db); the AC-3 tests pin the task-type-only update
 * arm and the sourcesAged counter; the AC-8 test pins the last-run exclusion.
 * Generated data only; the CLI is driven in-process (side effects are io and
 * the run itself) and through its npm script in a child process where a full
 * ingest would otherwise grow the jest heap (cli.test.ts's spawnSync pattern).
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us15-reclassify-'));
const ENV_KEYS = ['ACTIVITY_DB_PATH', 'TASK_RULES_CONFIG_PATH', 'ACTIVITY_TIMEZONE'] as const;

/** Every registered tool the reclassify must drive (registry-relative). */
const TOOLS = Object.keys(ADAPTER_FACTORIES);
if (TOOLS.length === 0) {
  throw new Error('the adapter registry is empty — nothing to reclassify');
}

function withEnv(
  overrides: Partial<Record<(typeof ENV_KEYS)[number], string>>,
  body: () => void,
): void {
  const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(overrides) as Array<[typeof ENV_KEYS[number], string]>) {
    process.env[key] = value;
  }
  try {
    body();
  } finally {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

interface IoCapture {
  outLines: string[];
  errLines: string[];
  io: { out: (line: string) => void; err: (line: string) => void };
}

function capture(): IoCapture {
  const outLines: string[] = [];
  const errLines: string[] = [];
  return {
    outLines,
    errLines,
    io: { out: (line) => outLines.push(line), err: (line) => errLines.push(line) },
  };
}

let dbCounter = 0;
function freshActivityPath(): string {
  return path.join(tmpRoot, `activity-${dbCounter++}.db`);
}

const backendRoot = path.join(__dirname, '..');

/** Common argv: every registered tool + its source db + the fixed --now. */
function reclassifyArgv(
  sources: Record<string, string>,
  extra: string[] = [],
): string[] {
  const argv: string[] = [];
  for (const tool of TOOLS) argv.push('--tool', tool, '--db', sources[tool]);
  return [...argv, '--now', SPANNING_UNTIL_UTC, ...extra];
}

/** Full ingest runs go through the npm script in a fresh child process. */
function spawnReclassify(
  sources: Record<string, string>,
  dbPath: string,
  extra: string[] = [],
  envOverrides: Partial<Record<(typeof ENV_KEYS)[number], string>> = {},
): IoCapture & { code: number } {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const key of ENV_KEYS) delete env[key];
  env.ACTIVITY_DB_PATH = dbPath;
  env.ACTIVITY_TIMEZONE = 'Asia/Singapore';
  for (const [key, value] of Object.entries(envOverrides)) env[key] = value;
  const result = spawnSync(
    'npm',
    ['run', '--silent', 'import:reclassify', '--', ...reclassifyArgv(sources, extra)],
    { cwd: backendRoot, encoding: 'utf8', env, timeout: 290_000 },
  );
  return {
    code: result.status ?? -1,
    outLines: (result.stdout ?? '').split('\n').filter((line) => line.trim() !== ''),
    errLines: (result.stderr ?? '').split('\n').filter((line) => line.trim() !== ''),
    io: { out: () => undefined, err: () => undefined },
  };
}

/** In-process run (exits before ingest: refusal and flag-contract tests). */
function runInProcess(
  sources: Record<string, string>,
  dbPath: string,
  extra: string[],
  envOverrides: Partial<Record<(typeof ENV_KEYS)[number], string>> = {},
): IoCapture & { code: number } {
  const cap = capture();
  let code = -1;
  withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore', ...envOverrides }, () => {
    code = main(reclassifyArgv(sources, extra), cap.io);
  });
  return { ...cap, code };
}

/* ------------------------------------------------------------------ *
 * Snapshot helpers.
 * ------------------------------------------------------------------ */

interface UsageRow {
  id: number;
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

function usageRows(dbPath: string): UsageRow[] {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db
      .prepare(
        'SELECT id, tool, source_id, occurred_at_utc, day_local, input_tokens, ' +
          'output_tokens, prompt_count, model, task_type FROM usage_event ORDER BY tool, id',
      )
      .all() as UsageRow[];
  } finally {
    db.close();
  }
}

interface ImportRunRow {
  id: number;
  started_at: string;
  finished_at: string | null;
  status: string;
  events_seen: number;
  events_written: number;
  error: string | null;
}

function importRunRows(dbPath: string): ImportRunRow[] {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db
      .prepare(
        'SELECT id, started_at, finished_at, status, events_seen, events_written, error ' +
          'FROM import_run ORDER BY id',
      )
      .all() as ImportRunRow[];
  } finally {
    db.close();
  }
}

/** sha256 over the db file plus any -wal/-shm sidecars. */
function dbFootprintHash(dbPath: string): string {
  const hash = createHash('sha256');
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${dbPath}${suffix}`;
    hash.update(fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from(`absent:${file}`));
  }
  return hash.digest('hex');
}

function writeJson(dir: string, name: string, value: unknown): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
  return file;
}

/* ------------------------------------------------------------------ *
 * Small spanning fixture sources (built once; refuse runs never ingest).
 * ------------------------------------------------------------------ */

function buildSources(dirName: string, rowsPerSessionPerDay: number): {
  sources: Record<string, string>;
  fixtures: Record<string, SpanningFixtureInfo>;
} {
  const sources: Record<string, string> = {};
  const fixtures: Record<string, SpanningFixtureInfo> = {};
  for (const tool of TOOLS) {
    const info = spanningBuilderFor(tool)({
      dir: path.join(tmpRoot, dirName, tool),
      rowsPerSessionPerDay,
    });
    sources[tool] = info.dbPath;
    fixtures[tool] = info;
  }
  return { sources, fixtures };
}

let small: ReturnType<typeof buildSources>;

beforeAll(() => {
  small = buildSources('small', 1);
}, 300_000);

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * AC-4 (task 5): refuse before touching — malformed rules configs.
 * ------------------------------------------------------------------ */

describe('reclassify CLI refuses a malformed rules config (AC-4)', () => {
  test(
    'refuse: unparseable JSON exits 1 with one line naming config file and ' +
      'kind=invalid-json, and the activity.db path is never created',
    () => {
      const configFile = path.join(tmpRoot, 'broken.json');
      fs.writeFileSync(configFile, `{ "version": 1, "taskTypes": [${SPANNING_FIXTURE_MARKER}`);
      const dbPath = freshActivityPath();
      const run = runInProcess(small.sources, dbPath, ['--rules-config', configFile]);
      expect(run.code).toBe(1);
      expect(run.outLines).toEqual([]);
      expect(run.errLines).toHaveLength(1);
      expect(run.errLines[0]).toBe(
        `reclassify:refused config="${configFile}" kind=invalid-json`,
      );
      // NFR-5: nothing from the config content leaks into the printed lines.
      expect(run.errLines.join('\n')).not.toContain(SPANNING_FIXTURE_MARKER);
      expect(fs.existsSync(dbPath)).toBe(false);
    },
    120_000,
  );

  test(
    'refuse: an ADR-4-rejected rule shape exits 1 with kind=invalid-rule-shape',
    () => {
      // Valid JSON, but a rule object the ADR-4 validator rejects outright.
      const configFile = writeJson(tmpRoot, 'bad-shape.json', {
        version: 1,
        timezone: 'Asia/Singapore',
        taskTypes: ['Uncategorised'],
        rules: [42],
      });
      const dbPath = freshActivityPath();
      const run = runInProcess(small.sources, dbPath, ['--rules-config', configFile]);
      expect(run.code).toBe(1);
      expect(run.outLines).toEqual([]);
      expect(run.errLines).toHaveLength(1);
      expect(run.errLines[0]).toBe(
        `reclassify:refused config="${configFile}" kind=invalid-rule-shape`,
      );
      expect(fs.existsSync(dbPath)).toBe(false);
    },
    120_000,
  );

  test(
    'refuse: a taskType outside taskTypes (the ADR-4 list contract) exits 1 ' +
      'with kind=invalid-rule-shape and names only the file, not the value',
    () => {
      const configFile = writeJson(tmpRoot, 'unknown-task-type.json', {
        version: 1,
        timezone: 'Asia/Singapore',
        taskTypes: ['Uncategorised'],
        rules: [{ taskType: `${SPANNING_FIXTURE_MARKER}-type`, match: { agent: ['x'] } }],
      });
      const dbPath = freshActivityPath();
      const run = runInProcess(small.sources, dbPath, ['--rules-config', configFile]);
      expect(run.code).toBe(1);
      expect(run.errLines).toHaveLength(1);
      expect(run.errLines[0]).toBe(
        `reclassify:refused config="${configFile}" kind=invalid-rule-shape`,
      );
      expect(run.errLines.join('')).not.toContain(SPANNING_FIXTURE_MARKER);
      expect(fs.existsSync(dbPath)).toBe(false);
    },
    120_000,
  );

  test(
    'refuse: an unreadable config path exits 1 with kind=unreadable',
    () => {
      const configFile = path.join(tmpRoot, 'never-written.json');
      const dbPath = freshActivityPath();
      const run = runInProcess(small.sources, dbPath, ['--rules-config', configFile]);
      expect(run.code).toBe(1);
      expect(run.errLines).toHaveLength(1);
      expect(run.errLines[0]).toBe(
        `reclassify:refused config="${configFile}" kind=unreadable`,
      );
      expect(fs.existsSync(dbPath)).toBe(false);
    },
    120_000,
  );

  test(
    'refuse: the env TASK_RULES_CONFIG_PATH is honoured when no flag is ' +
      'given — the refusal line names that env path',
    () => {
      const configFile = path.join(tmpRoot, 'env-broken.json');
      fs.writeFileSync(configFile, 'not json at all');
      const dbPath = freshActivityPath();
      const run = runInProcess(small.sources, dbPath, [], {
        TASK_RULES_CONFIG_PATH: configFile,
      });
      expect(run.code).toBe(1);
      expect(run.errLines).toHaveLength(1);
      expect(run.errLines[0]).toBe(
        `reclassify:refused config="${configFile}" kind=invalid-json`,
      );
      expect(fs.existsSync(dbPath)).toBe(false);
    },
    120_000,
  );

  test(
    'refuse: a pre-existing activity.db (rows + run rows) is byte-identical ' +
      'after a refusal, and no import_run row is appended',
    () => {
      // Seed an activity.db the same way the importer lifecycle does.
      const dbPath = freshActivityPath();
      const db = openActivityDb({ path: dbPath });
      initActivitySchema(db);
      db.prepare(
        'INSERT INTO usage_event (tool, source_id, occurred_at_utc, day_local, ' +
          'input_tokens, output_tokens, prompt_count, model, task_type) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(TOOLS[0], 'seed-1', '2026-06-01T01:00:00.000Z', '2026-06-01', 3, 4, 1, 'llm-x', 'Uncategorised');
      db.prepare(
        'INSERT INTO import_run (started_at, finished_at, status, events_seen, ' +
          'events_written, error) VALUES (?, ?, ?, ?, ?, ?)',
      ).run('2026-06-01T01:10:00.000Z', '2026-06-01T01:10:05.000Z', 'success', 1, 1, null);
      db.close();
      const rowsBefore = usageRows(dbPath);
      const runsBefore = importRunRows(dbPath);
      const hashBefore = dbFootprintHash(dbPath);

      const configFile = path.join(tmpRoot, 'refuse-later.json');
      fs.writeFileSync(configFile, '{"version": 1, oops');
      const run = runInProcess(small.sources, dbPath, ['--rules-config', configFile]);
      expect(run.code).toBe(1);
      expect(run.errLines).toHaveLength(1);

      expect(dbFootprintHash(dbPath)).toBe(hashBefore);
      expect(usageRows(dbPath)).toEqual(rowsBefore);
      expect(importRunRows(dbPath)).toEqual(runsBefore);
    },
    120_000,
  );

  test(
    'refuse: a valid config file that merely fails the ACTIVITY_DB_PATH ' +
      'check is a run failure, not a refusal (kind naming stays refusal-only)',
    () => {
      const configFile = writeJson(tmpRoot, 'fine.json', spanningRulesV1());
      const cap = capture();
      const saved = { ...process.env };
      for (const key of ENV_KEYS) delete process.env[key];
      try {
        const argv: string[] = [];
        for (const tool of TOOLS) argv.push('--tool', tool, '--db', small.sources[tool]);
        const code = main(
          [...argv, '--now', SPANNING_UNTIL_UTC, '--rules-config', configFile],
          cap.io,
        );
        expect(code).toBe(1);
      } finally {
        process.env = saved;
      }
      // Config loaded fine; the failure is the missing ACTIVITY_DB_PATH — a
      // run failure, so no reclassify:refused line exists at all.
      expect(cap.errLines.some((line) => line.includes('reclassify:refused'))).toBe(false);
      expect(cap.errLines.join('')).toContain('ACTIVITY_DB_PATH');
    },
    120_000,
  );
});

/* ------------------------------------------------------------------ *
 * Reclassify CLI flag contract (task 5 surface, exits before ingest).
 * ------------------------------------------------------------------ */

describe('reclassify CLI flag contract (exit codes 0 / 1 / 2)', () => {
  test('--rules-config without a value exits 2 with usage', () => {
    const cap = capture();
    const dbPath = freshActivityPath();
    let code = -1;
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      const argv: string[] = [];
      for (const tool of TOOLS) argv.push('--tool', tool, '--db', small.sources[tool]);
      code = main([...argv, '--rules-config', '--now', SPANNING_UNTIL_UTC], cap.io);
    });
    expect(code).toBe(2);
    expect(cap.outLines).toEqual([]);
    expect(cap.errLines.some((line) => line.includes('--rules-config requires a value'))).toBe(true);
    expect(cap.errLines.some((line) => line.includes('usage: import:usage'))).toBe(true);
    expect(fs.existsSync(dbPath)).toBe(false);
  });

  test('unknown tool and unknown flags exit 2 with usage', () => {
    const cap = capture();
    const dbPath = freshActivityPath();
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      expect(main(['--tool', 'nosuch', '--db', small.sources[TOOLS[0]]], cap.io)).toBe(2);
      expect(main(['--frobnicate'], cap.io)).toBe(2);
    });
    expect(cap.outLines).toEqual([]);
    expect(cap.errLines.some((line) => line.includes('reclassify:error unknown tool'))).toBe(true);
  });

  test('bad --window-days and bad --now values exit 1 after a good config', () => {
    const configFile = writeJson(tmpRoot, 'good-rules.json', spanningRulesV1());
    const cap = capture();
    const dbPath = freshActivityPath();
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      for (const bad of ['abc', '0', '-2']) {
        expect(
          main(
            reclassifyArgv(small.sources, ['--rules-config', configFile, '--window-days', bad]),
            cap.io,
          ),
        ).toBe(1);
      }
      expect(
        main(
          reclassifyArgv(small.sources, ['--rules-config', configFile, '--now', 'not-a-date']),
          cap.io,
        ),
      ).toBe(1);
    });
    expect(cap.outLines).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * AC-3 / AC-8 (task 6).
 * ------------------------------------------------------------------ */

/** Spawned backfill run (seeding): the merged CLI with a rules-config env. */
function spawnBackfill(
  sources: Record<string, string>,
  dbPath: string,
  extra: string[] = [],
  envOverrides: Partial<Record<(typeof ENV_KEYS)[number], string>> = {},
): IoCapture & { code: number } {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const key of ENV_KEYS) delete env[key];
  env.ACTIVITY_DB_PATH = dbPath;
  env.ACTIVITY_TIMEZONE = 'Asia/Singapore';
  for (const [key, value] of Object.entries(envOverrides)) env[key] = value;
  const result = spawnSync(
    'npm',
    ['run', '--silent', 'import:backfill', '--', ...reclassifyArgv(sources, extra)],
    { cwd: backendRoot, encoding: 'utf8', env, timeout: 290_000 },
  );
  return {
    code: result.status ?? -1,
    outLines: (result.stdout ?? '').split('\n').filter((line) => line.trim() !== ''),
    errLines: (result.stderr ?? '').split('\n').filter((line) => line.trim() !== ''),
    io: { out: () => undefined, err: () => undefined },
  };
}

describe('reclassify: AC-3 task-type-only update over the spanning fixture', () => {
  const rulesV1File = writeJson(tmpRoot, 'ac3-rules-v1.json', spanningRulesV1());
  const rulesV2File = writeJson(tmpRoot, 'ac3-rules-v2.json', spanningRulesV2());
  const rulesV2 = spanningRulesV2();

  let bulk: ReturnType<typeof buildSources>;
  let dbPath: string;
  let rowsAfterImport: UsageRow[];
  /** The registered tool whose fixture carries physical row ids (agent-shaped). */
  let agentTool: string;

  beforeAll(() => {
    bulk = buildSources('ac3-bulk', SPANNING_BULK_ROWS_PER_SESSION);
    agentTool = TOOLS.find((tool) => bulk.fixtures[tool].rowIdsBySession !== undefined);
    if (agentTool === undefined) {
      throw new Error('no agent-shaped spanning fixture was generated');
    }
    dbPath = freshActivityPath();
    // Seed the stored rows through the merged import path, classified under
    // rules-v1: the same backfill the operator would run first.
    const seed = spawnBackfill(bulk.sources, dbPath, [], {
      TASK_RULES_CONFIG_PATH: rulesV1File,
    });
    expect(seed.code).toBe(0);
    rowsAfterImport = usageRows(dbPath);
    expect(rowsAfterImport.length).toBeGreaterThan(2_000);
  }, 300_000);

  test(
    'AC-3: reclassify under rules-v2 changes task_type and nothing else, ' +
      'keeps every id, and records the tagged run row',
    () => {
      const runsBefore = importRunRows(dbPath);
      expect(runsBefore).toHaveLength(1);
      expect(runsBefore[0].status).toBe('success');

      const wallStart = Date.now();
      const run = spawnReclassify(bulk.sources, dbPath, ['--rules-config', rulesV2File]);
      const elapsed = Date.now() - wallStart;
      expect(run.code).toBe(0);
      expect(run.outLines).toHaveLength(1);
      // First reclassify: nothing aged, so no sources_aged suffix at all.
      expect(run.outLines[0]).not.toContain('sources_aged');
      const printed = / wall_ms=(\d+)$/.exec(run.outLines[0]);
      expect(printed).not.toBeNull();
      expect(Number(printed?.[1])).toBeLessThan(300_000);
      expect(elapsed).toBeLessThan(300_000);

      const rowsAfter = usageRows(dbPath);
      // FR-17: the same (tool, source_id) rows, never twins.
      expect(rowsAfter.map((row) => row.id)).toEqual(rowsAfterImport.map((row) => row.id));
      expect(rowsAfter).toHaveLength(rowsAfterImport.length);

      // Only task_type may differ anywhere.
      let changed = 0;
      for (const [index, before] of rowsAfterImport.entries()) {
        const after = rowsAfter[index];
        expect({ ...after, task_type: before.task_type }).toEqual(before);
        if (after.task_type !== before.task_type) changed += 1;
      }
      expect(changed).toBeGreaterThan(0);

      // The rules-v2 flip landed: a previously-unmatched row of the
      // 'general' session moved from Uncategorised to the extra rule's task
      // type, and a row of the session that matches nothing under BOTH
      // configs stayed Uncategorised. (rowIdsBySession lists ALL physical
      // rows, incl. pre-window ones, so the probes run over stored ids.)
      const generalIds = new Set(bulk.fixtures[agentTool].rowIdsBySession?.[1] ?? []);
      const scribeIds = new Set(bulk.fixtures[agentTool].rowIdsBySession?.[2] ?? []);
      expect(generalIds.size).toBeGreaterThan(0);
      expect(scribeIds.size).toBeGreaterThan(0);
      const generalRow = rowsAfterImport.find((row) => generalIds.has(row.source_id));
      expect(generalRow).toBeDefined();
      const flipped = rowsAfter.find((row) => row.id === generalRow?.id);
      expect(flipped?.task_type).toBe(SPANNING_SESSIONS[1].taskTypeV2);
      expect(generalRow?.task_type).toBe(SPANNING_SESSIONS[1].taskTypeV1);
      const scribeRow = rowsAfterImport.find((row) => scribeIds.has(row.source_id));
      expect(rowsAfter.find((row) => row.id === scribeRow?.id)?.task_type).toBe('Uncategorised');

      // Nothing outside the settled config's taskTypes, and the "Uncategorised"
      // bucket is still reachable (FR-14).
      for (const row of rowsAfter) {
        expect(rulesV2.taskTypes).toContain(row.task_type);
      }
      expect(rowsAfter.some((row) => row.task_type === 'Uncategorised')).toBe(true);

      // The reclassify run row: merged timing metadata + the settled marker.
      const runs = importRunRows(dbPath);
      expect(runs).toHaveLength(2);
      expect(runs[1].status).toBe('success');
      expect(runs[1].error).toBe(RECLASSIFY_RUN_MARKER);
      expect(typeof runs[1].started_at).toBe('string');
      expect(typeof runs[1].finished_at).toBe('string');
      expect(runs[1].events_seen).toBe(rowsAfter.length);
      expect(runs[1].events_written).toBe(rowsAfter.length);
    },
    300_000,
  );

  test(
    'AC-3: a second reclassify run under the same rules changes 0 rows (NFR-7)',
    () => {
      // Bring the stored rows to the rules-v2 state (idempotent: a no-op
      // when the flip above already ran), snapshot, then reclassify again.
      const apply = spawnReclassify(bulk.sources, dbPath, ['--rules-config', rulesV2File]);
      expect(apply.code).toBe(0);
      const runsBefore = importRunRows(dbPath).length;
      const before = usageRows(dbPath);
      const run = spawnReclassify(bulk.sources, dbPath, ['--rules-config', rulesV2File]);
      expect(run.code).toBe(0);
      expect(run.outLines[0]).not.toContain('sources_aged');
      expect(usageRows(dbPath)).toEqual(before);
      const runs = importRunRows(dbPath);
      expect(runs).toHaveLength(runsBefore + 1);
      expect(runs[runs.length - 1].error).toBe(RECLASSIFY_RUN_MARKER);
    },
    300_000,
  );

  test(
    'AC-3: a deleted source row keeps its stored task_type and is counted, ' +
      'as a number only, by sources_aged',
    () => {
      // Idempotent rules-v2 apply first, so the aged row is one whose stored
      // task_type the v2 rules had flipped.
      const apply = spawnReclassify(bulk.sources, dbPath, ['--rules-config', rulesV2File]);
      expect(apply.code).toBe(0);
      const ids = bulk.fixtures[agentTool].rowIdsBySession?.[1];
      expect(ids).toBeDefined();
      const deletedId = ids?.[ids.length - 1];
      expect(deletedId).toBeDefined();
      const storedBefore = usageRows(dbPath).find((row) => row.source_id === deletedId);
      expect(storedBefore).toBeDefined();
      // It is one of the rows the rules-v2 reclassify flipped, so "keeps its
      // stored task_type" is a real assertion about the aged row.
      expect(storedBefore?.task_type).toBe(SPANNING_SESSIONS[1].taskTypeV2);

      const sourceDb = new Database(bulk.fixtures[agentTool].dbPath);
      sourceDb.prepare('DELETE FROM session_model_usage WHERE id = ?').run(deletedId);
      sourceDb.close();

      const run = spawnReclassify(bulk.sources, dbPath, ['--rules-config', rulesV2File]);
      expect(run.code).toBe(0);
      // A bare number and nothing else: no id list, no names.
      expect(run.outLines[0]).toMatch(/ sources_aged=\d+$/);
      expect(run.outLines[0]).toMatch(/ sources_aged=1$/);
      expect(run.outLines[0]).not.toContain(deletedId as string);

      const storedAfter = usageRows(dbPath).find((row) => row.source_id === deletedId);
      expect(storedAfter).toEqual(storedBefore);
    },
    300_000,
  );
});

describe('reclassify: AC-8 the run marker never surfaces as lastUpdated', () => {
  const rulesV1File = writeJson(tmpRoot, 'ac8-rules-v1.json', spanningRulesV1());
  const rulesV2File = writeJson(tmpRoot, 'ac8-rules-v2.json', spanningRulesV2());

  let seed: ReturnType<typeof buildSources>;
  let dbPath: string;
  let seedFinishedAt: string | null;

  beforeAll(() => {
    // Own small fixture: AC-8 pins the handler's exclusion predicate, not
    // the fixture scale (AC-2 covers scale).
    seed = buildSources('ac8', 1);
    dbPath = freshActivityPath();
    const seedRun = spawnBackfill(seed.sources, dbPath, [], {
      TASK_RULES_CONFIG_PATH: rulesV1File,
    });
    expect(seedRun.code).toBe(0);
    const runs = importRunRows(dbPath);
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('success');
    seedFinishedAt = runs[0].finished_at;
    expect(typeof seedFinishedAt).toBe('string');
  }, 300_000);

  test(
    'AC-8: GET /activity metadata.lastUpdated is identical across a ' +
      'successful reclassify, and the summary line stays counts-only',
    async () => {
      const app = createHardenedActivityApp({ dbPath });
      const first = await request(app).get('/activity');
      expect(first.status).toBe(200);
      const lastUpdated = first.body.metadata.lastUpdated;
      // It is the plain SUCCESSFUL import run's finish, not anything else.
      expect(lastUpdated).toBe(seedFinishedAt);

      const run = spawnReclassify(seed.sources, dbPath, ['--rules-config', rulesV2File]);
      expect(run.code).toBe(0);
      const runs = importRunRows(dbPath);
      expect(runs).toHaveLength(2);
      // The precondition for the exclusion: the newest row is the tagged
      // reclassify, and it still does not surface.
      expect(runs[1].error).toBe(RECLASSIFY_RUN_MARKER);

      const second = await request(app).get('/activity');
      expect(second.status).toBe(200);
      expect(second.body.metadata.lastUpdated).toBe(lastUpdated);

      // The printed line names counts only: every trailing suffix after the
      // merged contract line is name=number, and no metadata field name or
      // metadata value (a model name, a task-type name, a run timestamp)
      // appears in the line or its suffixes.
      const merged = /^import:success tools=\S+ window=\S+ events_seen=\d+ events_written=\d+ days=\S*/.exec(
        run.outLines[0],
      );
      expect(merged).not.toBeNull();
      const suffix = run.outLines[0].slice(merged?.[0].length);
      expect(suffix).toMatch(
        /^(?: (?:model_fallbacks|instants_unresolved|instants_truncated|instants_rescaled|wall_ms|sources_aged)=\d+)*$/,
      );
      for (const forbidden of ['lastUpdated', 'asOfDate', 'timeZone', 'taskTypes', 'models=']) {
        expect(run.outLines[0]).not.toContain(forbidden);
      }
      expect(suffix).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
      expect(run.outLines[0]).not.toMatch(/Uncategorised|Planning\/design/);
    },
    300_000,
  );
});

/* ------------------------------------------------------------------ *
 * AC-5 (task 7): marker scans over printed lines, run errors and bytes.
 * ------------------------------------------------------------------ */

/** The fixture marker must appear nowhere the command leaves a trace. */
function assertNoMarkerTrace(
  run: { outLines: string[]; errLines: string[] },
  dbPath: string,
): void {
  const joined = [...run.outLines, ...run.errLines].join('\n');
  expect(joined).not.toContain(SPANNING_FIXTURE_MARKER);
  for (const row of importRunRows(dbPath)) {
    expect(row.error ?? '').not.toContain(SPANNING_FIXTURE_MARKER);
  }
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${dbPath}${suffix}`;
    if (fs.existsSync(file)) {
      expect(fs.readFileSync(file).includes(Buffer.from(SPANNING_FIXTURE_MARKER))).toBe(false);
    }
  }
}

describe('reclassify AC-5: the marker reaches no printed line, no run error, no stored byte', () => {
  const rulesV1File = writeJson(tmpRoot, 'ac5-rules-v1.json', spanningRulesV1());
  const rulesV2File = writeJson(tmpRoot, 'ac5-rules-v2.json', spanningRulesV2());

  let seed: ReturnType<typeof buildSources>;

  beforeAll(() => {
    seed = buildSources('ac5', 1);
  }, 300_000);

  test(
    'success: seeded rows, reclassified run — stdout, stderr, every ' +
      'import_run.error and the whole activity.db footprint stay marker-free',
    () => {
      const dbPath = freshActivityPath();
      const seedRun = spawnBackfill(seed.sources, dbPath, [], {
        TASK_RULES_CONFIG_PATH: rulesV1File,
      });
      expect(seedRun.code).toBe(0);
      assertNoMarkerTrace(seedRun, dbPath);

      const run = spawnReclassify(seed.sources, dbPath, ['--rules-config', rulesV2File]);
      expect(run.code).toBe(0);
      assertNoMarkerTrace(run, dbPath);
      // The skip signal is a bare number when present: name=number shape.
      const aged = / sources_aged=(\d+)$/.exec(run.outLines[0]);
      if (aged !== null) expect(Number(aged[1])).toBeGreaterThanOrEqual(0);
      // And the tagged success row is recorded (marker value, not content).
      const runs = importRunRows(dbPath);
      expect(runs[runs.length - 1].error).toBe(RECLASSIFY_RUN_MARKER);
    },
    300_000,
  );

  test(
    'injected failure (--fail-after): the failed line, the failed run row ' +
      'error (reclassify-prefixed) and the db footprint stay marker-free',
    () => {
      const dbPath = freshActivityPath();
      expect(
        spawnBackfill(seed.sources, dbPath, [], { TASK_RULES_CONFIG_PATH: rulesV1File }).code,
      ).toBe(0);
      const run = spawnReclassify(seed.sources, dbPath, [
        '--rules-config',
        rulesV2File,
        '--fail-after',
        '3',
      ]);
      expect(run.code).toBe(1);
      assertNoMarkerTrace(run, dbPath);
      const runs = importRunRows(dbPath);
      expect(runs).toHaveLength(2);
      expect(runs[1].status).toBe('failed');
      // The runKind prefix is on the sanitized failure error (AC-4 pairing),
      // still carrying no fixture content.
      expect(runs[1].error ?? '').toContain('reclassify: ');
      expect(runs[1].error ?? '').toContain('ImportFailureInjectedError');
      expect(run.outLines[0]).toMatch(/^import:failed tools=/);
    },
    300_000,
  );
});

/* ------------------------------------------------------------------ *
 * In-process ingest wiring: the CLI's own print paths execute inside the
 * jest module registry (the AC-3 scale runs go through the npm script as
 * child processes). Tiny fixture keeps the in-process churn minimal.
 * ------------------------------------------------------------------ */

describe('reclassify in-process ingest (CLI wiring)', () => {
  const rulesV1File = writeJson(tmpRoot, 'wire-rules-v1.json', spanningRulesV1());
  const rulesV2File = writeJson(tmpRoot, 'wire-rules-v2.json', spanningRulesV2());
  let tiny: ReturnType<typeof buildSources>;

  beforeAll(() => {
    tiny = buildSources('wire-tiny', 1);
  }, 300_000);

  test('--tool without --db exits 2 naming the tool, before any config read', () => {
    const cap = capture();
    const dbPath = freshActivityPath();
    let code = -1;
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      code = main(['--tool', TOOLS[0], '--rules-config', rulesV2File], cap.io);
    });
    expect(code).toBe(2);
    expect(cap.outLines).toEqual([]);
    expect(cap.errLines.some((line) => line.includes(`--db <path> is required for --tool ${TOOLS[0]}`))).toBe(true);
    expect(fs.existsSync(dbPath)).toBe(false);
  });

  test('a --db path that does not exist exits 2 naming the path', () => {
    const cap = capture();
    const dbPath = freshActivityPath();
    const missing = path.join(tmpRoot, 'never', 'absent.db');
    let code = -1;
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      code = main(['--tool', TOOLS[0], '--db', missing, '--rules-config', rulesV2File], cap.io);
    });
    expect(code).toBe(2);
    expect(cap.errLines.some((line) => line.includes('--db path not found for'))).toBe(true);
  });

  test('a success run through main() prints the single line with wall_ms and the tagged run row', () => {
    const dbPath = freshActivityPath();
    expect(spawnBackfill(tiny.sources, dbPath, [], { TASK_RULES_CONFIG_PATH: rulesV1File }).code).toBe(0);
    const cap = capture();
    let code = -1;
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      code = main(reclassifyArgv(tiny.sources, ['--rules-config', rulesV2File]), cap.io);
    });
    expect(code).toBe(0);
    expect(cap.outLines).toHaveLength(1);
    expect(cap.outLines[0]).toMatch(/^import:success tools=\S+ window=\S+ events_seen=\d+ events_written=\d+ days=\S* wall_ms=\d+$/);
    expect(cap.errLines).toEqual([]);
    const runs = importRunRows(dbPath);
    expect(runs[runs.length - 1].error).toBe(RECLASSIFY_RUN_MARKER);
  });

  test('an injected failure through main() prints the failed line and the prefixed run error', () => {
    const dbPath = freshActivityPath();
    expect(spawnBackfill(tiny.sources, dbPath, [], { TASK_RULES_CONFIG_PATH: rulesV1File }).code).toBe(0);
    const cap = capture();
    let code = -1;
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      code = main(
        reclassifyArgv(tiny.sources, ['--rules-config', rulesV2File, '--fail-after', '3']),
        cap.io,
      );
    });
    expect(code).toBe(1);
    expect(cap.outLines).toHaveLength(1);
    expect(cap.outLines[0]).toMatch(/^import:failed tools=/);
    expect(cap.outLines[0]).not.toContain('wall_ms');
    expect(cap.errLines.join('\n')).toContain('reclassify:failed run_id=');
    const runs = importRunRows(dbPath);
    expect(runs[runs.length - 1].status).toBe('failed');
    expect(runs[runs.length - 1].error ?? '').toContain('reclassify: ');
  });
});
