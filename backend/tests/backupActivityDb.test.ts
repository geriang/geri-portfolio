import fs from 'fs';
import os from 'os';
import path from 'path';
import { createHash } from 'crypto';
import Database from 'better-sqlite3';
import {
  BACKUP_DESTINATION_ENV,
  BACKUP_FILE_PREFIX,
  BACKUP_FILE_SUFFIX,
  BACKUP_NAME_PATTERN,
  BACKUP_RETENTION,
  COMPOSE_BACKUP_MOUNT_PATH,
  backupCopyName,
  resolveBackupDestination,
  runBackupStep,
} from '../src/import/backupActivityDb';
import { openActivityDb } from '../src/import/activityDb';
import { SEED_TO_DAY, seedActivityDb } from './fixtures/activitySeed';

/**
 * US-21 step-level tests (AC-2 plus the gate half of AC-1): the destination
 * resolver's precedence table, the settled copy name, the eight-run retention
 * prune over the step's OWN files only, the integrity gate that keeps an
 * unverified copy out of retention, and the "no destination configured" arm
 * that returns undefined and touches nothing.
 *
 * Every database and destination lives under a `fs.mkdtempSync` temp root, one
 * case directory per test, and `ACTIVITY_BACKUP_DIR` is set/restored per test
 * and never left set at file end (the merged `withActivityDb` discipline).
 * Generated fixture data only (the activitySeed precedent).
 */

/** Bait for the files THIS file writes; it must stay inside them. */
const MARKER = 'MK-us21-step-4b1f7c08';
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us21-step-'));

const ENV_KEYS = [BACKUP_DESTINATION_ENV, 'ACTIVITY_DB_PATH'] as const;

/** Set/clear the destination env var with save/restore around the body. */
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

let counter = 0;

/** One isolated case directory: its own live db plus its own destination. */
function makeCase(options: { seed?: boolean; destination?: boolean } = {}) {
  const dir = path.join(tmpRoot, `case-${counter++}`);
  fs.mkdirSync(dir, { recursive: true });
  const liveDbPath = path.join(dir, 'live.db');
  if (options.seed !== false) {
    const facts = seedActivityDb({ dbPath: liveDbPath, days: 5, rowsPerDay: 2, runs: 'success' });
    expect(facts.rows.length).toBeGreaterThan(0);
  }
  const destination = path.join(dir, 'copies');
  if (options.destination !== false) {
    fs.mkdirSync(destination, { recursive: true });
  }
  return { dir, liveDbPath, destination };
}

/** The step's own names under `dir`, ascending — what pruning may consider. */
function ownNames(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter((name) => BACKUP_NAME_PATTERN.test(name))
    .sort();
}

/** name => sha256, for the byte-identity snapshots. */
function snapshotFiles(dir: string): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (const name of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isFile()) {
      snapshot[name] = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    }
  }
  return snapshot;
}

/** sha256 of the live database's MAIN file only (never its sidecars). */
function liveDbHash(liveDbPath: string): string {
  return fs.existsSync(liveDbPath)
    ? createHash('sha256').update(fs.readFileSync(liveDbPath)).digest('hex')
    : 'absent';
}

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * (a) The destination resolver's precedence table.
 * ------------------------------------------------------------------ */

describe('resolveBackupDestination: option > env > compose mount > disabled', () => {
  test('an explicit destinationDir option wins over the env var and the mount', () => {
    const { destination, liveDbPath } = makeCase();
    void liveDbPath;
    const envDir = path.join(tmpRoot, 'env-dir-unused');
    const resolved = resolveBackupDestination({
      destinationDir: destination,
      env: { [BACKUP_DESTINATION_ENV]: envDir },
      mountProbe: () => true,
    });
    expect(resolved).toBe(destination);
  });

  test('a non-empty ACTIVITY_BACKUP_DIR wins over the compose mount probe', () => {
    const { destination } = makeCase({ seed: false });
    expect(
      resolveBackupDestination({
        env: { [BACKUP_DESTINATION_ENV]: destination },
        mountProbe: () => true,
      }),
    ).toBe(destination);
  });

  test('the compose contract mount is used when the probe says it is present', () => {
    const probed: string[] = [];
    const resolved = resolveBackupDestination({
      env: {},
      mountProbe: (candidate) => {
        probed.push(candidate);
        return true;
      },
    });
    expect(resolved).toBe(COMPOSE_BACKUP_MOUNT_PATH);
    expect(probed).toEqual([COMPOSE_BACKUP_MOUNT_PATH]);
  });

  test('nothing configured means disabled: undefined, not a failure', () => {
    expect(resolveBackupDestination({ env: {}, mountProbe: () => false })).toBeUndefined();
  });

  test('an empty-string env var counts as unset, and so does an empty option', () => {
    expect(
      resolveBackupDestination({ env: { [BACKUP_DESTINATION_ENV]: '' }, mountProbe: () => false }),
    ).toBeUndefined();
    expect(
      resolveBackupDestination({ destinationDir: '', env: {}, mountProbe: () => false }),
    ).toBeUndefined();
    // An empty option still falls through to the env var.
    const { destination } = makeCase({ seed: false });
    expect(
      resolveBackupDestination({ destinationDir: '', env: { [BACKUP_DESTINATION_ENV]: destination } }),
    ).toBe(destination);
  });

  test('process.env is the default source and the default probe reads the file system', () => {
    const { destination } = makeCase({ seed: false });
    withEnv({ [BACKUP_DESTINATION_ENV]: destination }, () => {
      expect(resolveBackupDestination()).toBe(destination);
    });
    // No compose mount exists on the test machine, so the default probe
    // disables the feature there; in compose the mount IS the contract.
    withEnv({}, () => {
      const mounted =
        fs.existsSync(COMPOSE_BACKUP_MOUNT_PATH) &&
        fs.statSync(COMPOSE_BACKUP_MOUNT_PATH).isDirectory();
      expect(resolveBackupDestination()).toBe(mounted ? COMPOSE_BACKUP_MOUNT_PATH : undefined);
    });
  });
});

/* ------------------------------------------------------------------ *
 * (b) The settled copy name.
 * ------------------------------------------------------------------ */

describe('backupCopyName: fixed-width UTC stamp + zero-padded run id', () => {
  test('the name shape is the settled activity-<UTC stamp>-<run id>.db', () => {
    const name = backupCopyName(42, new Date('2026-11-27T16:00:00.000Z'));
    expect(name).toBe(`${BACKUP_FILE_PREFIX}20261127T160000Z-000042${BACKUP_FILE_SUFFIX}`);
    expect(name).toMatch(BACKUP_NAME_PATTERN);
  });

  test('the stamp is UTC and every field is zero-padded to a fixed width', () => {
    // 00:07:09Z on the first day of a month/year, with a millisecond fraction
    // that must not reach the name.
    const name = backupCopyName(7, new Date('2027-01-01T00:07:09.500Z'));
    expect(name).toBe(`${BACKUP_FILE_PREFIX}20270101T000709Z-000007${BACKUP_FILE_SUFFIX}`);
  });

  test('lexicographic name order equals chronological order across date boundaries', () => {
    const instants = [
      { runId: 3, when: '2026-12-31T23:59:59.000Z' },
      { runId: 1, when: '2026-01-01T00:00:00.000Z' },
      { runId: 5, when: '2026-02-28T23:59:58.000Z' },
      { runId: 9, when: '2027-01-01T00:00:01.000Z' },
      { runId: 7, when: '2026-12-31T23:59:58.000Z' },
      // one second wide, and a same-second pair the run id separates.
      { runId: 11, when: '2026-11-27T16:00:00.000Z' },
      { runId: 2, when: '2026-11-27T16:00:00.000Z' },
    ];
    const chronological = [...instants].sort(
      (a, b) => Date.parse(a.when) - Date.parse(b.when) || a.runId - b.runId,
    );
    const byName = instants.map((entry) => backupCopyName(entry.runId, new Date(entry.when))).sort();
    expect(byName).toEqual(
      chronological.map((entry) => backupCopyName(entry.runId, new Date(entry.when))),
    );
  });

  test('a run id past the pad width keeps its digits and matches the pattern', () => {
    expect(backupCopyName(1234567, new Date('2026-11-27T16:00:00.000Z'))).toMatch(BACKUP_NAME_PATTERN);
  });
});

/* ------------------------------------------------------------------ *
 * (c) AC-2: eight runs, seven copies, the step's own files only.
 * ------------------------------------------------------------------ */

describe('AC-2: eight sequential runs keep the seven newest own copies', () => {
  test(
    'runs 1-7 prune nothing; after run 8 exactly seven names remain, the oldest absent, the newest present',
    async () => {
      const { liveDbPath, destination } = makeCase();
      // Names the step did not create: never deleted, never listed for
      // pruning, never counted.
      const foreign = ['notes.txt', 'activity.db', 'activity-evil.db'];
      for (const name of foreign) {
        fs.writeFileSync(path.join(destination, name), `generated foreign file ${MARKER}`);
      }
      const foreignHashes = snapshotFiles(destination);

      const created: string[] = [];
      for (let index = 0; index < 8; index += 1) {
        const runId = index + 1;
        const when = new Date(Date.UTC(2026, 10, 20 + index, 12, 0, 0));
        const outcome = await runBackupStep({
          activityDbPath: liveDbPath,
          destinationDir: destination,
          runId,
          now: () => when,
        });
        expect(outcome).toEqual({ ok: true, fileName: backupCopyName(runId, when) });
        const fileName = (outcome as { ok: true; fileName: string }).fileName;
        created.push(fileName);

        const present = ownNames(destination);
        if (runId <= BACKUP_RETENTION) {
          // Count ≤ 7: nothing pruned, newest present.
          expect(present).toEqual(created.slice());
        } else {
          expect(present).toHaveLength(BACKUP_RETENTION);
          expect(present).not.toContain(created[0]); // the oldest was pruned
          expect(present).toContain(fileName); // the newest is present
          expect(present).toEqual(created.slice(created.length - BACKUP_RETENTION));
        }
        // Foreign names survive every prune, byte-identical, and are not
        // counted: the listing is exactly the own copies plus the foreign set.
        const nowSnapshot = snapshotFiles(destination);
        for (const name of foreign) {
          expect(nowSnapshot[name]).toBe(foreignHashes[name]);
        }
        expect(Object.keys(nowSnapshot).sort()).toEqual([...present, ...foreign].sort());
      }
    },
    120_000,
  );

  test('a copy that fails the integrity gate is unlinked and holds no retention slot', async () => {
    const { liveDbPath, destination } = makeCase();
    // Fill retention with verified copies first, then a doctored copy must not
    // displace the newest of them.
    for (let runId = 1; runId <= BACKUP_RETENTION; runId += 1) {
      const when = new Date(Date.UTC(2026, 10, runId, 9, 0, 0));
      expect(
        (await runBackupStep({ activityDbPath: liveDbPath, destinationDir: destination, runId, now: () => when }))
          ?.ok,
      ).toBe(true);
    }
    const before = ownNames(destination);
    expect(before).toHaveLength(BACKUP_RETENTION);

    const spy = jest.spyOn(Database.prototype, 'backup').mockImplementation((target: string) => {
      fs.writeFileSync(target, `this is not a sqlite database ${MARKER}`);
      return Promise.resolve({ totalPages: 0, remainingPages: 0 });
    });
    try {
      const liveBefore = liveDbHash(liveDbPath);
      const outcome = await runBackupStep({
        activityDbPath: liveDbPath,
        destinationDir: destination,
        runId: 99,
        now: () => new Date('2026-11-27T16:00:00.000Z'),
      });
      expect(outcome).toEqual({ ok: false, kind: 'integrity_failed' });
      // The bad copy is gone and the seven good copies are untouched.
      expect(ownNames(destination)).toEqual(before);
      expect(spy).toHaveBeenCalledTimes(1);
      // The live database was opened read-only: its main file never changed.
      expect(liveDbHash(liveDbPath)).toBe(liveBefore);
    } finally {
      spy.mockRestore();
    }
  }, 120_000);

  test('the step never creates the destination: a missing directory is a kind, not a mkdir', async () => {
    const { liveDbPath, dir } = makeCase({ destination: false });
    const missing = path.join(dir, 'copies');
    const outcome = await runBackupStep({
      activityDbPath: liveDbPath,
      destinationDir: missing,
      runId: 1,
    });
    expect(outcome).toEqual({ ok: false, kind: 'destination_missing' });
    expect(fs.existsSync(missing)).toBe(false);
  }, 120_000);

  test('a verified copy opens read-only with integrity_check ok and carries the seeded rows', async () => {
    const { liveDbPath, destination } = makeCase();
    const liveBefore = liveDbHash(liveDbPath);
    const outcome = await runBackupStep({
      activityDbPath: liveDbPath,
      destinationDir: destination,
      runId: 1,
      now: () => new Date(`${SEED_TO_DAY}T04:00:00Z`),
    });
    expect(outcome).toEqual({ ok: true, fileName: 'activity-20261127T040000Z-000001.db' });
    // The destination holds exactly the one verified copy, as ONE file (the
    // step removed the sidecars its own read-only opens created).
    expect(fs.readdirSync(destination)).toEqual(['activity-20261127T040000Z-000001.db']);
    const copyPath = path.join(destination, 'activity-20261127T040000Z-000001.db');
    const copy = openActivityDb({ path: copyPath, readonly: true });
    try {
      expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
      const days = copy
        .prepare('SELECT day_local, SUM(input_tokens) AS total FROM usage_event GROUP BY day_local ORDER BY day_local')
        .all() as Array<{ day_local: string; total: number }>;
      expect(days.length).toBeGreaterThan(0);
      for (const row of days) expect(row.total).toBeGreaterThan(0);
    } finally {
      copy.close();
    }
    // The live database's main file is untouched: the step only ever opened
    // it read-only (its own read-only opens may leave -wal/-shm sidecars,
    // exactly as the api's read-only readers do; the step never deletes them).
    expect(liveDbHash(liveDbPath)).toBe(liveBefore);
  }, 120_000);
});

/* ------------------------------------------------------------------ *
 * (e) The disabled arm: no destination, nothing to guarantee, nothing touched.
 * ------------------------------------------------------------------ */

describe('runBackupStep with no destination configured', () => {
  test('returns undefined and touches nothing (no throw, no copy, no live write)', async () => {
    const { dir, liveDbPath, destination } = makeCase();
    const liveBefore = liveDbHash(liveDbPath);
    fs.rmSync(destination, { recursive: true, force: true }); // nothing may be created
    let outcome: unknown = 'sentinel-not-called';
    await withEnvAsync({ [BACKUP_DESTINATION_ENV]: '' }, async () => {
      outcome = await runBackupStep({
        activityDbPath: liveDbPath,
        runId: 5,
        destinationDir: undefined,
        beforeBackup: () => {
          throw new Error(`the seam must never run when the step is disabled ${MARKER}`);
        },
      });
    });
    expect(outcome).toBeUndefined();
    expect(fs.existsSync(destination)).toBe(false);
    expect(liveDbHash(liveDbPath)).toBe(liveBefore);
  }, 120_000);

  test('an unopenable live database is a kind, never a throw', async () => {
    const { dir, destination } = makeCase({ seed: false });
    const outcome = await runBackupStep({
      activityDbPath: path.join(dir, 'no-such-live.db'),
      destinationDir: destination,
      runId: 6,
    });
    expect(outcome).toEqual({ ok: false, kind: 'backup_error' });
    expect(fs.readdirSync(destination)).toEqual([]);
  }, 120_000);
});
