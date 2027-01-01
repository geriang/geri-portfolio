import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import Database from 'better-sqlite3';
import { mainWithBackup } from '../src/import/cli';
import { ADAPTER_FACTORIES } from '../src/import/cli';
import { runImport } from '../src/import/runImport';
import { openActivityDb } from '../src/import/activityDb';
import {
  BACKUP_DESTINATION_ENV,
  BACKUP_NAME_PATTERN,
  BACKUP_RETENTION,
} from '../src/import/backupActivityDb';
import { writeOpencodeFixture, type OpencodeFixtureInfo } from './fixtures/opencodeDb';
import { writeAgentToolFixture } from './fixtures/agentToolDb';

/**
 * US-21 entry-level tests: the backup step as the import CLI's entry layer
 * exposes it. AC-1 (one verified copy through SQLite's own online-backup
 * route), AC-3 (a failed run leaves the destination byte-identical), AC-4
 * (both unreachable-destination variants keep the committed import at exit 0
 * and put the numeric signal plus the destination-variable/kind message on
 * the one stdout line), the no-backup-on-reclassify pin and the additive-
 * suffix contract that keeps every healthy line byte-identical.
 *
 * Spawned CLIs follow the merged `cli.test.ts` `spawnSync` pattern (`npm run
 * --silent <script> --`, `--silent` keeps npm's banner off stdout); every
 * spawned environment is built from a clean base with `ACTIVITY_BACKUP_DIR`
 * deleted first, so a stray export in the developer's shell can never leak
 * into a run. Databases and destinations live only under a `mkdtempSync`
 * temp root; the in-process runs set/restore the env vars per test. Generated
 * fixture data only, marker-baited.
 */

const MARKER = 'MK-us21-entry-9e2a5d71';
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us21-entry-'));
const backendRoot = path.join(__dirname, '..');

/** AC-4's settled stdout suffix, pinned character for character. */
const FAILURE_SUFFIX =
  / backups_failed=\d+ backup_failure=ACTIVITY_BACKUP_DIR:(destination_missing|destination_unwritable|integrity_failed|backup_error)$/;

/** Fixed run instant so window/dates are deterministic everywhere. */
const NOW_ISO = '2026-11-27T16:00:00Z';

const ENV_KEYS = ['ACTIVITY_DB_PATH', BACKUP_DESTINATION_ENV, 'TASK_RULES_CONFIG_PATH'] as const;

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

async function withEnvAsync(
  overrides: Partial<Record<(typeof ENV_KEYS)[number], string>>,
  body: () => Promise<void>,
): Promise<void> {
  const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(overrides) as Array<[typeof ENV_KEYS[number], string]>) {
    process.env[key] = value;
  }
  try {
    await body();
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

let counter = 0;
function freshActivityPath(): string {
  return path.join(tmpRoot, `activity-${counter++}.db`);
}

function makeDestination(): string {
  const dir = path.join(tmpRoot, `dest-${counter++}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Spawn one of the importer npm scripts with a CLEAN environment base: the
 * destination variable is deleted before the test's own overrides go in, so
 * no run can be influenced by the developer's shell.
 */
function spawnScript(script: string, argv: readonly string[], env: Record<string, string>): {
  code: number;
  outLines: string[];
  errLines: string[];
  stdout: string;
  stderr: string;
} {
  const merged: Record<string, string | undefined> = { ...process.env };
  for (const key of ENV_KEYS) delete merged[key];
  for (const [key, value] of Object.entries(env)) merged[key] = value;
  for (const [key, value] of Object.entries(merged)) {
    if (value === undefined) delete merged[key];
  }
  const result = spawnSync('npm', ['run', '--silent', script, '--', ...argv], {
    cwd: backendRoot,
    encoding: 'utf8',
    env: merged,
    timeout: 290_000,
  });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return {
    code: result.status ?? -1,
    stdout,
    stderr,
    outLines: stdout.split('\n').filter((line) => line.trim() !== ''),
    errLines: stderr.split('\n').filter((line) => line.trim() !== ''),
  };
}

/** The opencode importer command: the daily path the step belongs to. */
const opencodeArgv = (dbPath: string, extra: readonly string[] = []): string[] => [
  '--tool',
  'opencode',
  '--db',
  dbPath,
  '--now',
  NOW_ISO,
  ...extra,
];

/* ------------------------------------------------------------------ *
 * Snapshot helpers (AC-3's byte identity).
 * ------------------------------------------------------------------ */

function snapshotFiles(dir: string): Record<string, string> {
  if (!fs.existsSync(dir)) return { '<missing>': 'true' };
  const snapshot: Record<string, string> = {};
  for (const name of [...fs.readdirSync(dir)].sort()) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isFile()) {
      snapshot[name] = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    }
  }
  return snapshot;
}

function ownNames(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => BACKUP_NAME_PATTERN.test(name)).sort();
}

interface RunRow {
  id: number;
  status: string;
  finished_at: string | null;
}

function importRunRows(dbPath: string): RunRow[] {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db
      .prepare('SELECT id, status, finished_at FROM import_run ORDER BY id')
      .all() as RunRow[];
  } finally {
    db.close();
  }
}

/** The per-day token totals AC-1 compares between the live db and a copy. */
function perDayInputTokens(dbPath: string): Array<{ day_local: string; total: number }> {
  const db = openActivityDb({ path: dbPath, readonly: true });
  try {
    return db
      .prepare(
        'SELECT day_local, SUM(input_tokens) AS total FROM usage_event GROUP BY day_local ORDER BY day_local',
      )
      .all() as Array<{ day_local: string; total: number }>;
  } finally {
    db.close();
  }
}

/** NFR-5 scan: no absolute path (nor the temp root) in anything the run printed. */
function assertNoPathsIn(run: { outLines: string[]; errLines: string[] }, destination: string): void {
  const printed = [...run.outLines, ...run.errLines].join('\n');
  expect(printed).not.toContain(destination);
  expect(printed).not.toContain(os.tmpdir());
  expect(printed).not.toMatch(/(^|[\s="'])\/(?:[^/\s]+\/){2,}/);
  expect(printed).toMatch(/^import:(success|failed)/);
}

/* ------------------------------------------------------------------ *
 * Fixtures, built once for the file.
 * ------------------------------------------------------------------ */

let fixture: OpencodeFixtureInfo;
let agentAllBad: { dbPath: string };

beforeAll(() => {
  fixture = writeOpencodeFixture({ dir: path.join(tmpRoot, 'fixture'), marker: MARKER });
  agentAllBad = writeAgentToolFixture({
    dir: path.join(tmpRoot, 'agent-all-bad'),
    allInstantsUnusable: true,
  });
}, 290_000);

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * AC-1: one verified copy, written through SQLite's online-backup route.
 * ------------------------------------------------------------------ */

describe('AC-1: a successful import writes exactly one verified copy', () => {
  test('spawned import:usage puts one integrity-ok copy in the destination, per-day sums equal', () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    const run = spawnScript('import:usage', opencodeArgv(fixture.dbPath), {
      ACTIVITY_DB_PATH: dbPath,
      [BACKUP_DESTINATION_ENV]: destination,
    });

    expect(run.code).toBe(0);
    expect(run.outLines).toHaveLength(1);
    // A healthy copy carries neither token: the merged line, byte-identical.
    expect(run.outLines[0]).not.toContain('backups_failed');
    expect(run.outLines[0]).not.toContain('backup_failure');
    expect(run.outLines[0]).toMatch(/^import:success tools=opencode /);

    // Exactly one new file, matching the step's own name pattern, one file each.
    const names = fs.readdirSync(destination).sort();
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(BACKUP_NAME_PATTERN);
    const copyPath = path.join(destination, names[0]);

    // The run row it was copied from is the successful one, and the name
    // carries that run's id.
    const rows = importRunRows(dbPath);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('success');
    expect(names[0]).toContain(`-${String(rows[0].id).padStart(6, '0')}.db`);

    // It opens read-only and answers integrity_check with ok.
    const copy = openActivityDb({ path: copyPath, readonly: true });
    try {
      expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    } finally {
      copy.close();
    }
    // Its per-day token totals equal the live database's at completion time.
    expect(perDayInputTokens(copyPath)).toEqual(perDayInputTokens(dbPath));
    expect(perDayInputTokens(copyPath).length).toBeGreaterThan(0);
  }, 290_000);

  test('the copy comes from better-sqlite3 backup(), never a raw file copy (in-process spy)', async () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    const realBackup = Database.prototype.backup;
    const backupTargets: string[] = [];
    const backupSpy = jest
      .spyOn(Database.prototype, 'backup')
      .mockImplementation(function (this: Database.Database, target: string) {
        backupTargets.push(target);
        return realBackup.call(this, target);
      });
    // The importer's own copy-before-read (the tool databases) legitimately
    // uses the fs copy entry points, so the spies pass through and RECORD:
    // what must never happen is the LIVE activity.db being the source of a
    // raw file copy — the copy is written by SQLite's backup route only.
    const liveSource = path.resolve(dbPath);
    const copyCalls: string[] = [];
    const rawCopyArgs = [
      [fs, 'copyFileSync'] as const,
      [fs, 'cpSync'] as const,
      [fs, 'copyFile'] as const,
    ];
    const copySpies = rawCopyArgs.map(([module, key]) => {
      const real = module[key] as unknown as (...args: unknown[]) => unknown;
      return jest
        .spyOn(module, key)
        .mockImplementation(((...args: unknown[]) => {
          if (typeof args[0] === 'string') copyCalls.push(path.resolve(args[0]));
          return real(...args);
        }) as never);
    });
    const cap = capture();
    try {
      const code = await withEnvCapture(
        { ACTIVITY_DB_PATH: dbPath, [BACKUP_DESTINATION_ENV]: destination },
        cap,
      );
      expect(code).toBe(0);
      // SQLite's own online-backup route ran, exactly once, into the destination.
      expect(backupSpy).toHaveBeenCalledTimes(1);
      expect(backupTargets).toHaveLength(1);
      expect(path.basename(backupTargets[0])).toMatch(BACKUP_NAME_PATTERN);
      expect(path.dirname(backupTargets[0])).toBe(destination);
      // No raw copy ever read the live activity.db as its source.
      expect(copyCalls.includes(liveSource)).toBe(false);
      expect(fs.readdirSync(destination)).toEqual([path.basename(backupTargets[0])]);
      expect(cap.outLines).toHaveLength(1);
      expect(cap.outLines[0]).not.toContain('backups_failed');
    } finally {
      backupSpy.mockRestore();
      for (const spy of copySpies) spy.mockRestore();
    }
  }, 290_000);
});

/** In-process entry run through mainWithBackup, capturing its one stdout line. */
async function withEnvCapture(
  overrides: Partial<Record<(typeof ENV_KEYS)[number], string>>,
  cap: IoCapture,
  argv: readonly string[] = opencodeArgv(fixture.dbPath),
  seams?: { beforeBackup?: () => void },
): Promise<number> {
  let code = -1;
  await withEnvAsync(overrides, async () => {
    code = await mainWithBackup(argv, cap.io, seams);
  });
  return code;
}

/* ------------------------------------------------------------------ *
 * AC-3: a failed run touches no backup.
 * ------------------------------------------------------------------ */

describe('AC-3: a failed import leaves the destination byte-identical', () => {
  test('--fail-after run exits non-zero with the destination snapshot unchanged', () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    // One prior successful run populates the destination.
    expect(
      spawnScript('import:usage', opencodeArgv(fixture.dbPath), {
        ACTIVITY_DB_PATH: dbPath,
        [BACKUP_DESTINATION_ENV]: destination,
      }).code,
    ).toBe(0);
    // Foreign content the step did not create, too.
    fs.writeFileSync(path.join(destination, 'notes.txt'), `generated note ${MARKER}`);
    const before = snapshotFiles(destination);
    expect(Object.keys(before).length).toBeGreaterThanOrEqual(2);

    const run = spawnScript('import:usage', opencodeArgv(fixture.dbPath, ['--fail-after', '3']), {
      ACTIVITY_DB_PATH: dbPath,
      [BACKUP_DESTINATION_ENV]: destination,
    });
    expect(run.code).not.toBe(0);
    expect(run.outLines).toHaveLength(1);
    expect(run.outLines[0]).toMatch(/^import:failed tools=opencode /);
    // No new copy, no pruned copy, no touched names.
    expect(snapshotFiles(destination)).toEqual(before);
    // And a failed line never carries the backup signal.
    expect(run.outLines[0]).not.toContain('backups_failed');
  }, 290_000);

  test('the whole-column fail-closed Agent-tool variant leaves it byte-identical too', () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    expect(
      spawnScript('import:usage', opencodeArgv(fixture.dbPath), {
        ACTIVITY_DB_PATH: dbPath,
        [BACKUP_DESTINATION_ENV]: destination,
      }).code,
    ).toBe(0);
    const before = snapshotFiles(destination);

    // Marker-baited, whole-column unusable instants: the run fails closed.
    const run = spawnScript(
      'import:usage',
      ['--tool', 'agent-tool', '--db', agentAllBad.dbPath, '--now', '2026-11-28T00:00:00Z', '--window-days', '4'],
      { ACTIVITY_DB_PATH: dbPath, [BACKUP_DESTINATION_ENV]: destination },
    );
    expect(run.code).not.toBe(0);
    expect(run.outLines).toHaveLength(1);
    expect(run.outLines[0]).toMatch(/^import:failed tools=agent-tool /);
    expect(snapshotFiles(destination)).toEqual(before);
    expect(run.stdout).not.toContain(MARKER);
    expect(run.outLines[0]).not.toContain('backups_failed');
  }, 290_000);

  test('a failed run with an empty destination still creates nothing there', () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    const run = spawnScript('import:usage', opencodeArgv(fixture.dbPath, ['--fail-after', '1']), {
      ACTIVITY_DB_PATH: dbPath,
      [BACKUP_DESTINATION_ENV]: destination,
    });
    expect(run.code).not.toBe(0);
    expect(fs.readdirSync(destination)).toEqual([]);
  }, 290_000);
});

/* ------------------------------------------------------------------ *
 * AC-4: the destination unreachable, in both injected variants.
 * ------------------------------------------------------------------ */

describe('AC-4(i): the destination goes away between the commit and the backup', () => {
  test('in-process seam rmSync-ing the destination: exit 0, the pinned suffix, the success row', async () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    const cap = capture();
    let seamCalls = 0;
    const code = await withEnvCapture(
      { ACTIVITY_DB_PATH: dbPath, [BACKUP_DESTINATION_ENV]: destination },
      cap,
      opencodeArgv(fixture.dbPath),
      {
        beforeBackup: () => {
          seamCalls += 1;
          fs.rmSync(destination, { recursive: true, force: true });
        },
      },
    );
    // The committed import stands: exit 0, one line, the numeric signal.
    expect(code).toBe(0);
    expect(seamCalls).toBe(1);
    expect(cap.outLines).toHaveLength(1);
    expect(cap.outLines[0]).toMatch(FAILURE_SUFFIX);
    expect(cap.outLines[0]).toMatch(/ backups_failed=1 backup_failure=ACTIVITY_BACKUP_DIR:destination_missing$/);
    // The import_run row is the successful one (the data is on the volume).
    const rows = importRunRows(dbPath);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('success');
    expect(rows[0].finished_at).not.toBeNull();
    // NFR-5: neither the destination path nor the temp root is ever printed.
    assertNoPathsIn({ outLines: cap.outLines, errLines: cap.errLines }, destination);
  }, 290_000);

  test('the spawned equivalent — the env var points at a directory that is not there', () => {
    const dbPath = freshActivityPath();
    const destination = path.join(makeDestination(), 'gone');
    const run = spawnScript('import:usage', opencodeArgv(fixture.dbPath), {
      ACTIVITY_DB_PATH: dbPath,
      [BACKUP_DESTINATION_ENV]: destination,
    });
    expect(run.code).toBe(0);
    expect(run.outLines).toHaveLength(1);
    expect(run.outLines[0]).toMatch(/ backups_failed=1 backup_failure=ACTIVITY_BACKUP_DIR:destination_missing$/);
    expect(run.outLines[0].replace(FAILURE_SUFFIX, '')).toMatch(/^import:success tools=opencode /);
    expect(fs.existsSync(destination)).toBe(false); // the step never creates it
    assertNoPathsIn(run, destination);
  }, 290_000);
});

describe('AC-4(ii): the destination sits under a root the importer cannot write', () => {
  test('a file as the parent directory: exit 0, destination_unwritable, no path in the output', () => {
    const dbPath = freshActivityPath();
    // A path segment that is an existing REGULAR FILE: ENOTDIR for every uid,
    // so the injection is deterministic where chmod cannot strip root's access.
    const blocker = path.join(tmpRoot, `blocker-${counter++}.db`);
    fs.writeFileSync(blocker, `generated blocker file ${MARKER}`);
    const destination = path.join(blocker, 'copies');

    const run = spawnScript('import:usage', opencodeArgv(fixture.dbPath), {
      ACTIVITY_DB_PATH: dbPath,
      [BACKUP_DESTINATION_ENV]: destination,
    });
    expect(run.code).toBe(0);
    expect(run.outLines).toHaveLength(1);
    expect(run.outLines[0]).toMatch(/ backups_failed=1 backup_failure=ACTIVITY_BACKUP_DIR:destination_unwritable$/);
    expect(run.outLines[0].replace(FAILURE_SUFFIX, '')).toMatch(/^import:success tools=opencode /);
    // The blocker is untouched and nothing was created under it.
    expect(fs.statSync(blocker).isFile()).toBe(true);
    const rows = importRunRows(dbPath);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('success');
    assertNoPathsIn(run, destination);
  }, 290_000);

  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const readOnlyRootTest = asRoot ? test.skip : test;
  readOnlyRootTest(
    'a chmod 0o500 root: the same kind, from EACCES (skipped while the suite runs as uid 0)',
    () => {
      const dbPath = freshActivityPath();
      const rootDir = path.join(tmpRoot, `locked-root-${counter++}`);
      fs.mkdirSync(rootDir, { recursive: true });
      const destination = path.join(rootDir, 'copies');
      fs.mkdirSync(destination, { recursive: true });
      fs.chmodSync(destination, 0o500);
      try {
        const run = spawnScript('import:usage', opencodeArgv(fixture.dbPath), {
          ACTIVITY_DB_PATH: dbPath,
          [BACKUP_DESTINATION_ENV]: destination,
        });
        expect(run.code).toBe(0);
        expect(run.outLines).toHaveLength(1);
        expect(run.outLines[0]).toMatch(
          / backups_failed=1 backup_failure=ACTIVITY_BACKUP_DIR:destination_unwritable$/,
        );
        assertNoPathsIn(run, destination);
      } finally {
        fs.chmodSync(destination, 0o700);
      }
    },
    290_000,
  );

  test('the in-process seam variant of an unwritable root keeps exit 0 and the same kind', async () => {
    const dbPath = freshActivityPath();
    const blocker = path.join(tmpRoot, `blocker-${counter++}.db`);
    fs.writeFileSync(blocker, `generated blocker file ${MARKER}`);
    const destination = path.join(blocker, 'copies');
    const cap = capture();
    const code = await withEnvCapture(
      { ACTIVITY_DB_PATH: dbPath, [BACKUP_DESTINATION_ENV]: destination },
      cap,
    );
    expect(code).toBe(0);
    expect(cap.outLines).toHaveLength(1);
    expect(cap.outLines[0]).toMatch(
      / backups_failed=1 backup_failure=ACTIVITY_BACKUP_DIR:destination_unwritable$/,
    );
    expect(importRunRows(dbPath).at(-1)?.status).toBe('success');
    assertNoPathsIn({ outLines: cap.outLines, errLines: cap.errLines }, destination);
  }, 290_000);
});

/* ------------------------------------------------------------------ *
 * The no-backup-on-reclassify pin (NFR-13 / ADR-7).
 * ------------------------------------------------------------------ */

describe('reclassify never triggers the backup step', () => {
  test('a spawned import:reclassify leaves the prepared destination byte-identical', () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    // Seed with a successful daily import, then prepare the destination.
    expect(
      spawnScript('import:usage', opencodeArgv(fixture.dbPath), {
        ACTIVITY_DB_PATH: dbPath,
        [BACKUP_DESTINATION_ENV]: destination,
      }).code,
    ).toBe(0);
    fs.writeFileSync(path.join(destination, 'notes.txt'), `generated note ${MARKER}`);
    const before = snapshotFiles(destination);

    const run = spawnScript('import:reclassify', opencodeArgv(fixture.dbPath), {
      ACTIVITY_DB_PATH: dbPath,
      [BACKUP_DESTINATION_ENV]: destination,
    });
    expect(run.code).toBe(0);
    expect(run.outLines).toHaveLength(1);
    expect(run.outLines[0]).toMatch(/^import:success tools=opencode /);
    expect(run.stdout).not.toContain('backups_failed');
    expect(run.stdout).not.toContain('backup_failure');
    expect(snapshotFiles(destination)).toEqual(before);
  }, 290_000);

  test('a direct runImport({runKind: reclassify}) leaves the destination empty', () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    const tool = Object.keys(ADAPTER_FACTORIES)[0];
    const factory = ADAPTER_FACTORIES[tool];
    withEnv({ ACTIVITY_DB_PATH: dbPath }, () => {
      const summary = runImport({
        adapters: [factory({ sourceDbPath: fixture.dbPath })],
        window: { sinceUtc: '2026-11-20T16:00:00.000Z', untilUtc: NOW_ISO },
        runKind: 'reclassify',
        conflictUpdate: 'taskTypeOnly',
      });
      expect(summary.status).toBe('success');
    });
    // The step provably never sits inside runImport.
    expect(fs.readdirSync(destination)).toEqual([]);
  }, 290_000);
});

/* ------------------------------------------------------------------ *
 * AC-7 half: the suffix is additive and success-only.
 * ------------------------------------------------------------------ */

describe('the additive suffix contract', () => {
  test('a healthy destination: the line is the merged shape and carries no backup token', () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    const run = spawnScript('import:usage', opencodeArgv(fixture.dbPath), {
      ACTIVITY_DB_PATH: dbPath,
      [BACKUP_DESTINATION_ENV]: destination,
    });
    expect(run.code).toBe(0);
    expect(run.stdout.split('\n').filter((line) => line.trim() !== '')).toHaveLength(1);
    expect(run.outLines[0]).toMatch(
      /^import:success tools=opencode window=\d{4}-\d{2}-\d{2}T[\d:.]+Z\/\d{4}-\d{2}-\d{2}T[\d:.]+Z events_seen=\d+ events_written=\d+ days=[\d,.-]*$/,
    );
    expect(run.outLines[0]).not.toMatch(/ backups_failed=| backup_failure=/);
    expect(ownNames(destination)).toHaveLength(1);
  }, 290_000);

  test('the backfill line never carries the backup tokens and writes no copy', () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    const run = spawnScript('import:backfill', opencodeArgv(fixture.dbPath), {
      ACTIVITY_DB_PATH: dbPath,
      [BACKUP_DESTINATION_ENV]: destination,
    });
    expect(run.code).toBe(0);
    expect(run.outLines).toHaveLength(1);
    expect(run.outLines[0]).toMatch(/^import:success tools=opencode /);
    expect(run.outLines[0]).toMatch(/ wall_ms=\d+$/);
    expect(run.outLines[0]).not.toMatch(/ backups_failed=| backup_failure=/);
    expect(fs.readdirSync(destination)).toEqual([]);
  }, 290_000);

  test('the retention ceiling holds across entry-level runs: eight runs, seven copies', () => {
    const dbPath = freshActivityPath();
    const destination = makeDestination();
    for (let attempt = 0; attempt < BACKUP_RETENTION + 1; attempt += 1) {
      expect(
        spawnScript('import:usage', opencodeArgv(fixture.dbPath), {
          ACTIVITY_DB_PATH: dbPath,
          [BACKUP_DESTINATION_ENV]: destination,
        }).code,
      ).toBe(0);
      expect(ownNames(destination)).toHaveLength(Math.min(attempt + 1, BACKUP_RETENTION));
    }
  }, 290_000);
});
