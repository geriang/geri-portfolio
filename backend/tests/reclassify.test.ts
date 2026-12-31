import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import Database from 'better-sqlite3';
import { ADAPTER_FACTORIES } from '../src/import/cli';
import { openActivityDb, initActivitySchema } from '../src/import/activityDb';
import { main } from '../src/import/reclassifyCli';
import {
  SPANNING_FIXTURE_MARKER,
  SPANNING_UNTIL_UTC,
  SpanningFixtureInfo,
  spanningRulesV1,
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
 * AC-3 / AC-8 (task 6) land below.
 * ------------------------------------------------------------------ */
