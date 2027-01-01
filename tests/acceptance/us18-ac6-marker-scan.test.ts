import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { runImport } from '../../backend/src/import/runImport';
import { ChatToolAdapter } from '../../backend/src/import/adapters/chatToolAdapter';
import { loadTaskRulesConfig } from '../../backend/src/import/taskRules';
import { writeChatToolFixture } from '../../backend/tests/fixtures/chatToolDb';

/**
 * US-18 AC-6 acceptance: after a success run and an injected-failure run
 * over the marker-baited fixture, the marker appears in NO byte of the
 * activity database (including -wal/-shm sidecars) and in no import_run
 * row — content never leaves the source.
 */

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us18-acc6-'));
const config = loadTaskRulesConfig();
const envBackup: Record<string, string | undefined> = {
  ACTIVITY_DB_PATH: process.env.ACTIVITY_DB_PATH,
  TASK_RULES_CONFIG_PATH: process.env.TASK_RULES_CONFIG_PATH,
  ACTIVITY_TIMEZONE: process.env.ACTIVITY_TIMEZONE,
};

const fixture = writeChatToolFixture({ dir: path.join(tmpRoot, 'source') });
const NOW = () => new Date('2026-11-28T00:00:00Z');
const WINDOW = { sinceUtc: '2026-11-24T00:00:00Z', untilUtc: '2026-11-28T00:00:00Z' };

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

/** Every byte the activity database physically occupies. */
function dbBytes(activityPath: string): Buffer {
  const parts: Buffer[] = [];
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${activityPath}${suffix}`;
    if (fs.existsSync(file)) {
      parts.push(fs.readFileSync(file));
    }
  }
  return Buffer.concat(parts);
}

function importChat(activityPath: string, failAfter?: number): ReturnType<typeof runImport> {
  return runImport({
    adapters: [new ChatToolAdapter({ sourceDbPath: fixture.dbPath, tempRootHint: tmpRoot })],
    activityDbPath: activityPath,
    window: WINDOW,
    rulesConfig: config,
    now: NOW,
    ...(failAfter === undefined ? {} : { failAfter }),
  });
}

describe('US-18 AC-6: no marker byte ever reaches the activity database', () => {
  it('the fixture really carries the marker in its content-bearing columns', () => {
    const src = dbBytes(fixture.dbPath);
    expect(src.includes(Buffer.from(fixture.marker, 'utf8'))).toBe(true);
  });

  it('a successful import leaves zero marker bytes in db/sidecars and no marker in import_run', () => {
    const activityPath = path.join(tmpRoot, `ok-${Math.random().toString(36).slice(2)}.db`);
    const run = importChat(activityPath);
    expect(run.status).toBe('success');
    expect(run.eventsWritten).toBeGreaterThan(0);
    expect(dbBytes(activityPath).includes(Buffer.from(fixture.marker, 'utf8'))).toBe(false);
    const db = new Database(activityPath, { readonly: true });
    try {
      const runs = db.prepare('SELECT status, error FROM import_run').all() as Array<{
        status: string;
        error: string | null;
      }>;
      expect(runs.length).toBeGreaterThan(0);
      for (const row of runs) {
        expect(String(row.error ?? '')).not.toContain(fixture.marker);
      }
      const text = JSON.stringify(
        db.prepare('SELECT * FROM usage_event LIMIT 50').all() as unknown[],
      );
      expect(text).not.toContain(fixture.marker);
    } finally {
      db.close();
    }
  });

  it('an injected-failure run fails closed with a marker-free error record', () => {
    const activityPath = path.join(tmpRoot, `bad-${Math.random().toString(36).slice(2)}.db`);
    const run = importChat(activityPath, 3);
    expect(run.status).toBe('failed');
    expect(run.eventsWritten).toBe(0);
    expect(dbBytes(activityPath).includes(Buffer.from(fixture.marker, 'utf8'))).toBe(false);
    const db = new Database(activityPath, { readonly: true });
    try {
      const rows = db.prepare('SELECT error FROM import_run WHERE status = ?').all('failed') as Array<{
        error: string | null;
      }>;
      expect(rows.length).toBe(1);
      expect(rows[0].error ?? '').not.toContain(fixture.marker);
    } finally {
      db.close();
    }
  });

  it('the adapter temp copies are cleaned up (no stray copies of the baited source)', () => {
    const strays = fs
      .readdirSync(tmpRoot)
      .filter(
        (name) =>
          name !== 'source' &&
          !/^(ok|bad)-[^/]+\.db(-wal|-shm)?$/.test(name) // this file's own databases + sidecars
      );
    // Nothing else may remain: the copy-before-read temp dirs are gone.
    expect(strays).toEqual([]);
  });
});
