import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import Database from 'better-sqlite3';
import { ADAPTER_FACTORIES } from '../src/import/cli';
import { RECLASSIFY_RUN_MARKER, computeBackfillWindow } from '../src/import/runImport';
import { main } from '../src/import/backfillCli';
import {
  SPANNING_FIRST_IN_WINDOW_DAY,
  SPANNING_FIXTURE_MARKER,
  SPANNING_SINCE_UTC,
  SPANNING_UNTIL_UTC,
  SPANNING_BULK_ROWS_PER_SESSION,
  SpanningFixtureInfo,
  spanningBuilderFor,
} from './fixtures/spanningFixtures';

/**
 * US-15 AC-1/AC-2: the backfill command over the generated spanning fixture
 * (rows spread over more than twelve months around a fixed --now). The
 * fixture builder's own per-(tool, day_local) totals — never a read-back of
 * activity.db — are the independent totals every sum compares against.
 * Generated data only; the marker baits every free-text column.
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us15-backfill-'));
const ENV_KEYS = ['ACTIVITY_DB_PATH', 'TASK_RULES_CONFIG_PATH', 'ACTIVITY_TIMEZONE'] as const;

/** Every registered tool the backfill must drive (registry-relative AC-1). */
const TOOLS = Object.keys(ADAPTER_FACTORIES);
if (TOOLS.length === 0) {
  throw new Error('the adapter registry is empty — nothing to backfill');
}

function withEnv(overrides: Partial<Record<(typeof ENV_KEYS)[number], string>>, body: () => void): void {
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
function backfillArgv(
  sources: Record<string, string>,
  extra: string[] = [],
): string[] {
  const argv: string[] = [];
  for (const tool of TOOLS) argv.push('--tool', tool, '--db', sources[tool]);
  return [...argv, '--now', SPANNING_UNTIL_UTC, ...extra];
}

/**
 * Run the backfill through its npm script in a child process, the same way
 * cli.test.ts drives import:usage. Every ingest run then gets a fresh heap:
 * the ingest path builds a per-row day formatter, so a long-lived process
 * that ran every scenario back to back would grow without bound.
 */
function runBackfill(
  sources: Record<string, string>,
  dbPath: string,
  extra: string[] = [],
): IoCapture & { code: number } {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const key of ENV_KEYS) delete env[key];
  env.ACTIVITY_DB_PATH = dbPath;
  env.ACTIVITY_TIMEZONE = 'Asia/Singapore';
  const result = spawnSync(
    'npm',
    ['run', '--silent', 'import:backfill', '--', ...backfillArgv(sources, extra)],
    { cwd: backendRoot, encoding: 'utf8', env, timeout: 290_000 },
  );
  return {
    code: result.status ?? -1,
    outLines: (result.stdout ?? '').split('\n').filter((line) => line.trim() !== ''),
    errLines: (result.stderr ?? '').split('\n').filter((line) => line.trim() !== ''),
    io: { out: () => undefined, err: () => undefined },
  };
}

/* ------------------------------------------------------------------ *
 * Snapshot helpers (read activity.db through a plain read-only handle).
 * ------------------------------------------------------------------ */

interface DayRow {
  day_local: string;
  events: number;
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
}

function groupedTotals(dbPath: string, tool: string): Record<string, DayRow> {
  const db = new Database(dbPath, { readonly: true });
  try {
    const rows = db
      .prepare(
        'SELECT day_local, COUNT(*) AS events, SUM(input_tokens) AS inputTokens, ' +
          'SUM(output_tokens) AS outputTokens, SUM(prompt_count) AS promptCount ' +
          'FROM usage_event WHERE tool = ? GROUP BY day_local ORDER BY day_local',
      )
      .all(tool) as DayRow[];
    return Object.fromEntries(rows.map((row) => [row.day_local, row]));
  } finally {
    db.close();
  }
}

function usageEventCount(dbPath: string): number {
  const db = new Database(dbPath, { readonly: true });
  try {
    return (db.prepare('SELECT COUNT(*) AS count FROM usage_event').get() as { count: number })
      .count;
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

/** The fixture builder's expected totals in the DayRow shape the query returns. */
function expectedDayRows(fixture: SpanningFixtureInfo): Record<string, DayRow> {
  const expected: Record<string, DayRow> = {};
  for (const [day, total] of Object.entries(fixture.totalsByDay)) {
    expected[day] = {
      day_local: day,
      events: total.events,
      inputTokens: total.inputTokens,
      outputTokens: total.outputTokens,
      promptCount: total.promptCount,
    };
  }
  return expected;
}

/** Expected events_seen for a fixture: its in-window rows, from its totals. */
function inWindowRowCount(fixture: SpanningFixtureInfo): number {
  return Object.values(fixture.totalsByDay).reduce((sum, total) => sum + total.events, 0);
}

/* ------------------------------------------------------------------ *
 * Fixtures: the small spanning set (AC-1) and the bulk set (AC-2).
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

let spanning: ReturnType<typeof buildSources>;

beforeAll(() => {
  spanning = buildSources('spanning', 2);
}, 300_000);

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * Smoke (task 3): the CLI and the fixture together, run once.
 * ------------------------------------------------------------------ */

describe('backfill smoke (task 3)', () => {
  test(
    'a first run over every registered tool exits 0',
    () => {
      const run = runBackfill(spanning.sources, freshActivityPath());
      expect(run.code).toBe(0);
      expect(run.outLines).toHaveLength(1);
      expect(run.outLines[0]).toMatch(/^import:success tools=/);
      expect(run.outLines[0]).toMatch(/ wall_ms=\d+$/);
      expect(run.errLines).toEqual([]);
    },
    180_000,
  );
});

/* ------------------------------------------------------------------ *
 * AC-1: default first-run window, exact once-per-row yields, twice = 0.
 * ------------------------------------------------------------------ */

describe('AC-1: twelve-month spanning backfill', () => {
  test(
    'excludes rows older than twelve months (by SGT day), yields every ' +
      'in-window row exactly once, records the run, and a second run changes 0',
    () => {
      // The window itself: computeBackfillWindow pinned against the fixture's
      // own constants (SGT-midnight-anchored calendar months).
      expect(computeBackfillWindow(new Date(SPANNING_UNTIL_UTC), 12)).toEqual({
        sinceUtc: SPANNING_SINCE_UTC,
        untilUtc: SPANNING_UNTIL_UTC,
      });

      const dbPath = freshActivityPath();
      const first = runBackfill(spanning.sources, dbPath);
      expect(first.code).toBe(0);
      expect(first.outLines).toHaveLength(1);
      expect(first.outLines[0]).toContain(`window=${SPANNING_SINCE_UTC}/${SPANNING_UNTIL_UTC}`);

      // Sanity: the fixture really spans more than twelve months.
      expect(spanning.fixtures[TOOLS[0]].oldDays.length).toBeGreaterThan(30);

      for (const tool of TOOLS) {
        const fixture = spanning.fixtures[tool];
        expect(fixture.inWindowDays.length).toBeGreaterThan(360);

        // Every in-window row yielded exactly once: per-day COUNT / token
        // SUM / prompt SUM equal the generator's independent totals.
        expect(groupedTotals(dbPath, tool)).toEqual(expectedDayRows(fixture));

        // Rows older than twelve months (by SGT day) are absent.
        const days = Object.keys(groupedTotals(dbPath, tool));
        expect(days.every((day) => day >= SPANNING_FIRST_IN_WINDOW_DAY)).toBe(true);
        // The generator physically wrote those older rows — they simply did
        // not make it in.
        expect(fixture.oldDays.length).toBeGreaterThan(30);
      }

      // import_run records the run: a success row per merged lifecycle, and
      // a plain import never carries the reclassify marker in error.
      const runs = importRunRows(dbPath);
      expect(runs).toHaveLength(1);
      expect(runs[0].status).toBe('success');
      expect(runs[0].finished_at).not.toBeNull();
      expect(runs[0].error).not.toBe(RECLASSIFY_RUN_MARKER);

      // Running the backfill twice changes COUNT(*) and every per-day
      // GROUP BY day_local SUM by 0.
      const before = Object.fromEntries(
        TOOLS.map((tool) => [tool, groupedTotals(dbPath, tool)]),
      );
      const beforeCount = usageEventCount(dbPath);
      const second = runBackfill(spanning.sources, dbPath);
      expect(second.code).toBe(0);
      for (const tool of TOOLS) {
        expect(groupedTotals(dbPath, tool)).toEqual(before[tool]);
      }
      expect(usageEventCount(dbPath)).toBe(beforeCount);
    },
    300_000,
  );
});

/* ------------------------------------------------------------------ *
 * AC-2: full generated fixture scale, printed wall time inside NFR-3.
 * ------------------------------------------------------------------ */

describe('AC-2: twelve-month backfill at the full fixture scale', () => {
  test(
    'prints a wall time under 300 s on the container clock and the run ' +
      'row carries the merged timing metadata',
    () => {
      const bulk = buildSources('spanning-bulk', SPANNING_BULK_ROWS_PER_SESSION);
      const dbPath = freshActivityPath();
      const wallStart = Date.now();
      const run = runBackfill(bulk.sources, dbPath);
      const elapsed = Date.now() - wallStart;

      expect(run.code).toBe(0);
      expect(run.outLines).toHaveLength(1);
      // The printed wall time (AC-2's "wall time is printed").
      const printed = / wall_ms=(\d+)$/.exec(run.outLines[0]);
      expect(printed).not.toBeNull();
      const wallMs = Number(printed?.[1]);
      expect(Number.isInteger(wallMs)).toBe(true);
      expect(wallMs).toBeLessThan(300_000);
      // NFR-3's budget, measured on the container's own clock.
      expect(elapsed).toBeLessThan(300_000);

      // Bulk scale: thousands of rows per registered tool, not toy counts.
      for (const tool of TOOLS) {
        expect(bulk.fixtures[tool].rowsWritten).toBeGreaterThan(2_000);
      }

      // The import_run row carries the run's timing metadata as merged.
      const runs = importRunRows(dbPath);
      expect(runs).toHaveLength(1);
      expect(runs[0].status).toBe('success');
      expect(typeof runs[0].started_at).toBe('string');
      expect(typeof runs[0].finished_at).toBe('string');
      const expectedSeen = TOOLS.reduce(
        (sum, tool) => sum + inWindowRowCount(bulk.fixtures[tool]),
        0,
      );
      expect(expectedSeen).toBeGreaterThan(2_000);
      expect(runs[0].events_seen).toBe(expectedSeen);
      expect(runs[0].events_written).toBe(expectedSeen);
    },
    300_000,
  );
});

/* ------------------------------------------------------------------ *
 * AC-5 (task 7): marker scans over printed lines, run errors and bytes.
 * ------------------------------------------------------------------ */

/** The fixture marker must appear nowhere the command leaves a trace. */
function assertNoMarkerTrace(run: { outLines: string[]; errLines: string[] }, dbPath: string): void {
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

describe('backfill AC-5: the marker reaches no printed line, no run error, no stored byte', () => {
  test(
    'success run: stdout, stderr, every import_run.error and the whole ' +
      'activity.db footprint stay marker-free',
    () => {
      const dbPath = freshActivityPath();
      const run = runBackfill(spanning.sources, dbPath);
      expect(run.code).toBe(0);
      assertNoMarkerTrace(run, dbPath);
    },
    180_000,
  );

  test(
    'injected failure (--fail-after): the failed summary line, the failed ' +
      'run row error and the db footprint stay marker-free',
    () => {
      const dbPath = freshActivityPath();
      const run = runBackfill(spanning.sources, dbPath, ['--fail-after', '3']);
      expect(run.code).toBe(1);
      assertNoMarkerTrace(run, dbPath);
      // The failure itself is recorded — sanitized, and still marker-free.
      const runs = importRunRows(dbPath);
      expect(runs).toHaveLength(1);
      expect(runs[0].status).toBe('failed');
      expect(runs[0].error ?? '').toContain('ImportFailureInjectedError');
    },
    180_000,
  );
});

/* ------------------------------------------------------------------ *
 * The CLI surface: same flag vocabulary and exit-code contract (AC-6).
 * ------------------------------------------------------------------ */

describe('backfill CLI contract (exit codes 0 / 1 / 2)', () => {
  test('unknown tool exits 2 with usage and writes no activity.db', () => {
    const dbPath = freshActivityPath();
    const cap = capture();
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      expect(main(['--tool', 'nosuch', '--db', spanning.sources[TOOLS[0]]], cap.io)).toBe(2);
    });
    expect(cap.outLines).toEqual([]);
    expect(cap.errLines.some((line) => line.includes('backfill:error unknown tool'))).toBe(true);
    expect(cap.errLines.some((line) => line.includes('usage: import:usage'))).toBe(true);
    expect(fs.existsSync(dbPath)).toBe(false);
  });

  test('missing --db, unreadable --db path and unknown flags exit 2', () => {
    const cap = capture();
    withEnv({ ACTIVITY_DB_PATH: freshActivityPath(), ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      expect(main(['--tool', TOOLS[0]], cap.io)).toBe(2);
      expect(
        main(['--tool', TOOLS[0], '--db', path.join(tmpRoot, 'vanished.db')], cap.io),
      ).toBe(2);
      expect(main(['--frobnicate'], cap.io)).toBe(2);
      expect(main(['--rules-config'], cap.io)).toBe(2); // backfill knows no such flag
    });
    expect(cap.outLines).toEqual([]);
  });

  test('bad --window-days and bad --now values exit 1', () => {
    const cap = capture();
    withEnv({ ACTIVITY_DB_PATH: freshActivityPath(), ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      for (const bad of ['abc', '0', '-2']) {
        expect(main(backfillArgv(spanning.sources, ['--window-days', bad]), cap.io)).toBe(1);
      }
      expect(main(backfillArgv(spanning.sources, ['--now', 'not-a-date']), cap.io)).toBe(1);
    });
    expect(cap.outLines).toEqual([]);
  });

  test(
    'an explicit --window-days runs the merged day-based window',
    () => {
      const dbPath = freshActivityPath();
      const run = runBackfill(spanning.sources, dbPath, ['--window-days', '30']);
      expect(run.code).toBe(0);
      const sinceIso = new Date(Date.parse(SPANNING_UNTIL_UTC) - 30 * 24 * 60 * 60 * 1000).toISOString();
      expect(run.outLines[0]).toContain(`window=${sinceIso}/${SPANNING_UNTIL_UTC}`);
    },
    180_000,
  );

  test('unset ACTIVITY_DB_PATH exits 1 before any run row', () => {
    const cap = capture();
    const saved = { ...process.env };
    for (const key of ENV_KEYS) delete process.env[key];
    try {
      const argv: string[] = [];
      for (const tool of TOOLS) argv.push('--tool', tool, '--db', spanning.sources[tool]);
      expect(main([...argv, '--now', SPANNING_UNTIL_UTC], cap.io)).toBe(1);
    } finally {
      process.env = saved;
    }
    expect(cap.outLines).toEqual([]);
    expect(cap.errLines.join('')).toContain('ACTIVITY_DB_PATH');
  });

  test(
    '--fail-after exits 1: failed summary line without wall_ms, error on stderr',
    () => {
      const dbPath = freshActivityPath();
      const run = runBackfill(spanning.sources, dbPath, ['--fail-after', '3']);
      expect(run.code).toBe(1);
      expect(run.outLines).toHaveLength(1);
      expect(run.outLines[0]).toMatch(/^import:failed tools=/);
      expect(run.outLines[0]).not.toContain('wall_ms');
      expect(run.errLines.join('\n')).toContain('ImportFailureInjectedError');
      const runs = importRunRows(dbPath);
      expect(runs).toHaveLength(1);
      expect(runs[0].status).toBe('failed');
      expect(runs[0].events_written).toBe(0);
    },
    180_000,
  );

  test(
    'the run is registry-reentrant: two consecutive runs both exit 0',
    () => {
      const dbPath = freshActivityPath();
      expect(runBackfill(spanning.sources, dbPath).code).toBe(0);
      expect(runBackfill(spanning.sources, dbPath).code).toBe(0);
    },
    300_000,
  );

  test(
    'the default marker never reaches the printed lines',
    () => {
      const run = runBackfill(spanning.sources, freshActivityPath());
      expect(run.code).toBe(0);
      expect(run.outLines.join('\n')).not.toContain(SPANNING_FIXTURE_MARKER);
      expect(run.errLines.join('\n')).not.toContain(SPANNING_FIXTURE_MARKER);
    },
    180_000,
  );
});

/* ------------------------------------------------------------------ *
 * In-process ingest wiring: the CLI's own success/failure print paths
 * execute inside the jest module registry (the AC-1/AC-2 scale runs go
 * through the npm script as child processes). Tiny fixture, so the
 * in-process formatter churn stays minimal.
 * ------------------------------------------------------------------ */

describe('backfill in-process ingest (CLI wiring)', () => {
  let tiny: ReturnType<typeof buildSources>;

  beforeAll(() => {
    tiny = buildSources('tiny', 1);
  }, 300_000);

  test('a success run through main() prints the single line with wall_ms', () => {
    const dbPath = freshActivityPath();
    const cap = capture();
    let code = -1;
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      code = main(backfillArgv(tiny.sources), cap.io);
    });
    expect(code).toBe(0);
    expect(cap.outLines).toHaveLength(1);
    expect(cap.outLines[0]).toMatch(/^import:success tools=\S+ window=\S+ events_seen=\d+ events_written=\d+ days=\S* wall_ms=\d+$/);
    expect(cap.errLines).toEqual([]);
    const runs = importRunRows(dbPath);
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('success');
    expect(runs[0].error).not.toBe(RECLASSIFY_RUN_MARKER);
  });

  test('an injected failure through main() prints the failed line without wall_ms', () => {
    const dbPath = freshActivityPath();
    const cap = capture();
    let code = -1;
    withEnv({ ACTIVITY_DB_PATH: dbPath, ACTIVITY_TIMEZONE: 'Asia/Singapore' }, () => {
      code = main(backfillArgv(tiny.sources, ['--fail-after', '3']), cap.io);
    });
    expect(code).toBe(1);
    expect(cap.outLines).toHaveLength(1);
    expect(cap.outLines[0]).toMatch(/^import:failed tools=/);
    expect(cap.outLines[0]).not.toContain('wall_ms');
    expect(cap.errLines.join('\n')).toContain('backfill:failed run_id=');
    expect(cap.errLines.join('\n')).toContain('ImportFailureInjectedError');
    const runs = importRunRows(dbPath);
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('failed');
  });
});
