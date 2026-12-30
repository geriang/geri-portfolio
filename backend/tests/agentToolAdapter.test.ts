import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import {
  AGENT_TOOL,
  AgentToolAdapter,
  AgentToolAdapterError,
  COLUMN_CANDIDATES,
  CONTENT_COLUMN_NAMES,
  ResolvedSchema,
  SESSION_TABLE_CANDIDATES,
  USAGE_TABLE_CANDIDATES,
  buildSourceQuery,
  isSafeIdentifier,
  resolveSourceSchema,
} from '../src/import/adapters/agentToolAdapter';
import { initActivitySchema, openActivityDb } from '../src/import/activityDb';
import { RawUsageRecord } from '../src/import/types';
import { loadTaskRulesConfig } from '../src/import/taskRules';
import { deriveSourceId } from '../src/import/adapters/agentToolMap';
import {
  AGENT_FIXTURE_MARKER,
  BAD_INSTANT_IDS,
  CANONICAL_AGENT_WINDOW,
  EPOCH_SECONDS_INSTANT_IDS,
  EXPECTED_ROWS,
  REAL_INSTANT_IDS,
  badParseModelText,
  writeAgentToolFixture,
} from './fixtures/agentToolDb';
import { writeOpencodeFixture } from './fixtures/opencodeDb';

/**
 * US-17 adapter tests: schema resolution and fail-closed errors, the
 * column-list query, copy-before-read (ADR-6) and the read-only guarantee
 * (AC-5). US-24 re-expresses the instant-drift rows of the last section as
 * skip-with-signal (an unresolvable instant tallies
 * `unresolvedInstantCount` and the run continues) and adds the whole-column
 * fail-closed rule; other-column drift (REAL tokens) still fails loudly.
 * US-25 widens the accept-set with the epoch-seconds band: the former
 * epoch-seconds drift rows become window-excluded RESCALED rows (own
 * `instantRescaleCount` signal), while a new below-floor numeric row keeps
 * the skip-with-signal pin.
 */

interface MockOpen {
  path: string;
  options?: unknown;
}

/**
 * Every SQLite open in this file, recorded by a thin constructor wrapper. It is
 * stashed on globalThis because the factory runs while the imports above are
 * still being evaluated. This is what proves the read-only open and the
 * "never open the live source" rule from the adapter's own arguments: a mode-bit
 * proof would be weak here, where the harness user can bypass file modes.
 */
jest.mock('better-sqlite3', () => {
  type Ctor = (new (p: string, o?: unknown) => unknown) & { prototype: unknown };
  const actual = jest.requireActual('better-sqlite3') as unknown as Ctor;
  const store: MockOpen[] = [];
  (globalThis as { __us17Opens?: MockOpen[] }).__us17Opens = store;
  function MockDatabase(this: unknown, p: string, o?: unknown): unknown {
    store.push({ path: String(p), options: o });
    return new actual(p, o);
  }
  MockDatabase.prototype = actual.prototype;
  return MockDatabase;
});

const mockOpens: MockOpen[] =
  (globalThis as { __us17Opens?: MockOpen[] }).__us17Opens ?? [];

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'us17-adapter-'));
const config = loadTaskRulesConfig();

/**
 * Every path the adapter asks the filesystem to copy. copySourceDatabase is the
 * only code that turns a source path into something SQLite may open, so auditing
 * fs.copyFileSync shows exactly which files the run touches (AC-5).
 */
const copySources: string[] = [];
const realCopyFileSync = fs.copyFileSync;

beforeAll(() => {
  jest.spyOn(fs, 'copyFileSync').mockImplementation(((src: fs.PathLike, dest: fs.PathLike) => {
    copySources.push(String(src));
    return realCopyFileSync(src, dest);
  }) as typeof fs.copyFileSync);
});

beforeEach(() => {
  copySources.length = 0;
});

afterAll(() => {
  jest.restoreAllMocks();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function adapterFor(dbPath: string) {
  return new AgentToolAdapter({ sourceDbPath: dbPath, tempRootHint: tmpDir, rulesConfig: config });
}

function open(usageTable: string, columns: string[], rows: unknown[][] = []): Database.Database {
  const dbFile = path.join(tmpDir, `probe-${Math.random().toString(36).slice(2)}.db`);
  const db = new Database(dbFile);
  db.exec(
    `CREATE TABLE ${usageTable} (${columns
      .map((c) => `"${c}"`)
      .join(', ')});`,
  );
  for (const row of rows) {
    db.prepare(
      `INSERT INTO ${usageTable} (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${columns
        .map(() => '?')
        .join(', ')})`,
    ).run(...row);
  }
  return db;
}

/* ------------------------------------------------------------------ *
 * Schema resolution
 * ------------------------------------------------------------------ */
describe('tool name and table candidates', () => {
  test('the tool name is the aliased one from the spec', () => {
    expect(AGENT_TOOL).toBe('agent-tool');
    expect(USAGE_TABLE_CANDIDATES[0]).toBe('session_model_usage');
    expect(SESSION_TABLE_CANDIDATES).toEqual(['sessions', 'session']);
  });

  test('no candidate name is a known tool or a real tool directory name', () => {
    const joined = [...CONTENT_COLUMN_NAMES, ...Object.keys(COLUMN_CANDIDATES)].join(' ');
    expect(joined).not.toMatch(/opencode|codex|claude|cursor|aider|continue|cline|copilot/i);
  });
});

describe('resolveSourceSchema (canonical fixture)', () => {
  const dir = path.join(tmpDir, 'canonical');
  const { dbPath } = writeAgentToolFixture({ dir });
  const db = new Database(dbPath, { readonly: true });
  const schema = resolveSourceSchema(db);
  afterAll(() => db.close());

  test('resolves the usage table and every role', () => {
    expect(schema.usageTable).toBe('session_model_usage');
    const required: string[] = [
      'id',
      'sessionId',
      'model',
      'provider',
      'task',
      'inputTokens',
      'cachedInput',
      'reasoningInput',
      'outputTokens',
      'requestCount',
      'timeCreated',
      'timeUpdated',
    ];
    for (const field of required) {
      expect(schema.usageColumns[field as keyof typeof schema.usageColumns]).toBeDefined();
    }
  });

  test('resolves the session table and its classifier metadata roles', () => {
    expect(schema.sessionTable).toBe('sessions');
    expect(schema.sessionKeyColumn).toBe('id');
    expect(schema.sessionColumns).toEqual({
      directory: 'working_directory',
      repository: 'repository',
      source: 'source',
      profile: 'profile',
      agent: 'agent',
      tools: 'tool_names',
    });
  });

  test('no content column is resolved onto any role', () => {
    const resolved = [...Object.values(schema.usageColumns), ...Object.values(schema.sessionColumns)];
    for (const column of resolved) {
      expect(CONTENT_COLUMN_NAMES).not.toContain(column);
    }
  });

  test('the built SELECT names no content column and orders by rowid', () => {
    const sql = buildSourceQuery(schema);
    for (const column of CONTENT_COLUMN_NAMES) {
      // The fixture's sessions table has a title/note column; neither may appear.
      expect(sql).not.toMatch(new RegExp(`\\b${column}\\b`));
    }
    expect(sql).toMatch(/ORDER BY u\.rowid ASC$/);
    expect(sql).not.toMatch(/SELECT \*/);
  });

  test('the roles alias to physical names, quoted', () => {
    const sql = buildSourceQuery(schema);
    expect(sql).toContain('"working_directory" AS "s_directory"');
    expect(sql).toContain('"tool_names" AS "s_tools"');
    expect(sql).toContain('FROM "session_model_usage" u');
    expect(sql).toContain('LEFT JOIN "sessions" s ON s."id" = u."session_id"');
  });
});

describe('resolveSourceSchema (alternative and drifted schemas)', () => {
  test('accepts the alternative column names', () => {
    const db = open('model_usage', [
      'session_id',
      'model',
      'prompt_tokens',
      'completion_tokens',
      'cache_read_tokens',
      'message_count',
      'created_at',
      'updated_at',
    ]);
    const schema = resolveSourceSchema(db);
    db.close();
    expect(schema.usageColumns).toEqual({
      sessionId: 'session_id',
      model: 'model',
      provider: undefined,
      task: undefined,
      inputTokens: 'prompt_tokens',
      cachedInput: 'cache_read_tokens',
      reasoningInput: undefined,
      outputTokens: 'completion_tokens',
      requestCount: 'message_count',
      timeCreated: 'created_at',
      timeUpdated: 'updated_at',
    });
    expect(schema.sessionTable).toBeNull();
  });

  test('a run against a schema with only one instant column still works', () => {
    const dir = path.join(tmpDir, 'single-instant');
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = path.join(dir, 'alt.db');
    const db = new Database(dbFile);
    db.exec(
      'CREATE TABLE session_usage (session_id TEXT, model TEXT, prompt_tokens INTEGER, completion_tokens INTEGER, last_seen TEXT);',
    );
    db.prepare(
      'INSERT INTO session_usage (session_id, model, prompt_tokens, completion_tokens, last_seen) VALUES (?,?,?,?,?)',
    ).run('s1', 'llm-x', 11, 22, '2026-11-26T10:00:00Z');
    db.close();

    const records = adapterFor(dbFile).readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      inputTokens: 11,
      outputTokens: 22,
      promptCount: 1,
      model: 'llm-x',
    });
  });

  test('a missing required column fails with an error naming the roles (fail closed)', () => {
    const db = open('session_model_usage', ['session_id', 'model', 'output_tokens', 'time_updated']);
    expect(() => resolveSourceSchema(db)).toThrow(AgentToolAdapterError);
    expect(() => resolveSourceSchema(db)).toThrow(/missing required columns: inputTokens/);
    db.close();
  });

  test('no instant column at all fails closed', () => {
    const db = open('session_model_usage', ['session_id', 'model', 'input_tokens', 'output_tokens']);
    expect(() => resolveSourceSchema(db)).toThrow(
      /time_updated or time_created \(looked for time_updated, updated_at/,
    );
    db.close();
  });

  test('a fresh activity.db is refused, with no rows written (wrong-path negative)', () => {
    const dir = path.join(tmpDir, 'activity-db');
    fs.mkdirSync(dir, { recursive: true });
    const scratch = path.join(dir, 'activity.db');
    const activity = openActivityDb({ path: scratch });
    initActivitySchema(activity);
    activity.close();

    let message = '';
    try {
      adapterFor(scratch).readEvents(
        CANONICAL_AGENT_WINDOW.sinceUtc,
        CANONICAL_AGENT_WINDOW.untilUtc,
      );
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('no per-session-per-model usage table found');
    expect(message).toMatch(/tables present: \d+/);
    expect(message).not.toContain(AGENT_FIXTURE_MARKER);

    const check = openActivityDb({ path: scratch, readonly: true });
    expect(check.prepare('SELECT COUNT(*) AS c FROM usage_event').get()).toEqual({ c: 0 });
    check.close();
  });

  test('the opencode fixture is the wrong database and is refused', () => {
    const dir = path.join(tmpDir, 'opencode');
    const { dbPath } = writeOpencodeFixture({ dir, marker: AGENT_FIXTURE_MARKER });
    let message = '';
    try {
      adapterFor(dbPath).readEvents(
        CANONICAL_AGENT_WINDOW.sinceUtc,
        CANONICAL_AGENT_WINDOW.untilUtc,
      );
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('no per-session-per-model usage table found');
    expect(message).not.toContain(AGENT_FIXTURE_MARKER);
  });

  test('a session table without a join key degrades to no metadata, not a failure', () => {
    const dir = path.join(tmpDir, 'no-join-key');
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = path.join(dir, 'nokey.db');
    const db = new Database(dbFile);
    db.exec(
      'CREATE TABLE session_model_usage (session_id TEXT, model TEXT, input_tokens INTEGER, output_tokens INTEGER, time_updated TEXT);',
    );
    db.exec('CREATE TABLE sessions (label TEXT, directory TEXT, agent TEXT);');
    db.prepare(
      'INSERT INTO session_model_usage (session_id, model, input_tokens, output_tokens, time_updated) VALUES (?,?,?,?,?)',
    ).run('s1', 'llm-x', 1, 2, '2026-11-26T10:00:00Z');
    db.close();

    const records = adapterFor(dbFile).readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toHaveLength(1);
    expect(records[0].metadata).toEqual({});
  });

  test('a quote-bearing table name from sqlite_master is never interpolated', () => {
    const dir = path.join(tmpDir, 'hostile-table');
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = path.join(dir, 'hostile.db');
    const db = new Database(dbFile);
    // SQLite's own escape for a quote inside an identifier: the physical name
    // really is  sessions"x  in sqlite_master, and it is not a safe identifier.
    db.exec('CREATE TABLE "sessions""x" (id TEXT, directory TEXT);');
    db.exec(
      'CREATE TABLE session_model_usage (session_id TEXT, model TEXT, input_tokens INTEGER, ' +
        'output_tokens INTEGER, time_updated TEXT);',
    );
    db.prepare(
      'INSERT INTO session_model_usage (session_id, model, input_tokens, output_tokens, time_updated) ' +
        'VALUES (?,?,?,?,?)',
    ).run('s1', 'llm-x', 4, 5, '2026-11-26T10:00:00Z');
    db.close();

    expect(isSafeIdentifier('sessions"x')).toBe(false);
    // The lookalike is not the `sessions` candidate, so the run simply has no
    // session metadata; nothing is interpolated into SQL.
    const records = adapterFor(dbFile).readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toHaveLength(1);
    expect(records[0].metadata).toEqual({});
    const check = new Database(dbFile, { readonly: true });
    expect(check.prepare('SELECT COUNT(*) AS c FROM session_model_usage').get()).toEqual({ c: 1 });
    check.close();
  });

  test('a quote-bearing column name leaves its role unresolved instead of running SQL', () => {
    const dir = path.join(tmpDir, 'hostile-column');
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = path.join(dir, 'hostile-column.db');
    const db = new Database(dbFile);
    db.exec(
      'CREATE TABLE session_model_usage (session_id TEXT, model TEXT, "input_tokens""x" INTEGER, ' +
        'output_tokens INTEGER, time_updated TEXT);',
    );
    db.prepare(
      'INSERT INTO session_model_usage (session_id, model, "input_tokens""x", output_tokens, time_updated) ' +
        'VALUES (?,?,?,?,?)',
    ).run('s1', 'llm-x', 4, 5, '2026-11-26T10:00:00Z');
    db.close();

    let message = '';
    try {
      adapterFor(dbFile).readEvents(
        CANONICAL_AGENT_WINDOW.sinceUtc,
        CANONICAL_AGENT_WINDOW.untilUtc,
      );
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('missing required columns: inputTokens');
    expect(message).not.toContain('"x');
    const check = new Database(dbFile, { readonly: true });
    expect(check.prepare('SELECT COUNT(*) AS c FROM session_model_usage').get()).toEqual({ c: 1 });
    check.close();
  });

  test('isSafeIdentifier allows plain names only', () => {
    expect(isSafeIdentifier('sessions')).toBe(true);
    expect(isSafeIdentifier('_a1')).toBe(true);
    for (const bad of ['s"', 's;--', 'a b', 'a-b', '1a', 'é', '', 'a.b', '"a"']) {
      expect(isSafeIdentifier(bad)).toBe(false);
    }
  });

  test('buildSourceQuery refuses a resolved name that is not a plain SQL name', () => {
    const schema: ResolvedSchema = {
      usageTable: 'session_model_usage',
      sessionTable: null,
      usageColumns: { sessionId: 'session_id', model: 'model', inputTokens: 'in', outputTokens: 'out' },
      sessionColumns: {},
      sessionKeyColumn: null,
    };
    expect(() => buildSourceQuery({ ...schema, usageColumns: { ...schema.usageColumns, timeCreated: 'a b' } })).toThrow(
      /not a plain SQL name/,
    );
  });
});

/* ------------------------------------------------------------------ *
 * US-27: the extended request-count candidate chain (AC-2, AC-3).
 * ------------------------------------------------------------------ */
describe('US-27 request-count candidate chain (AC-2, AC-3)', () => {
  const baseColumns = ['session_id', 'model', 'input_tokens', 'output_tokens', 'time_updated'];
  const baseRow = ['s_us27', 'llm-us27', 11, 22, '2026-11-26T05:00:00Z'];

  test('the pinned chain ends with the new request-count candidate (AC-3)', () => {
    expect([...COLUMN_CANDIDATES.requestCount]).toEqual([
      'request_count',
      'message_count',
      'prompt_count',
      'turn_count',
      'api_call_count',
    ]);
  });

  test('a table carrying only api_call_count resolves the count role to it', () => {
    const db = open('session_model_usage', [...baseColumns, 'api_call_count'], [[...baseRow, 9]]);
    const schema = resolveSourceSchema(db);
    expect(schema.usageColumns.requestCount).toBe('api_call_count');
    const dbPath = db.name;
    db.close();
    // The resolved candidate feeds the count: prompt_count 9, no default signal.
    const adapter = adapterFor(dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records.map((record) => record.promptCount)).toEqual([9]);
    expect(adapter.promptCountDefaultCount).toBe(0);
  });

  test('api_call_count beside turn_count: the chain order picks turn_count (AC-3)', () => {
    // Values differ on the rows (turn_count 3, api_call_count 42), so the
    // winner is observable in the stored prompt_count, not just the schema.
    const db = open(
      'session_model_usage',
      [...baseColumns, 'api_call_count', 'turn_count'],
      [[...baseRow, 42, 3]],
    );
    const schema = resolveSourceSchema(db);
    expect(schema.usageColumns.requestCount).toBe('turn_count');
    const dbPath = db.name;
    db.close();
    const adapter = adapterFor(dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records.map((record) => record.promptCount)).toEqual([3]);
    expect(adapter.promptCountDefaultCount).toBe(0);
  });

  test('api_call_count beside request_count: request_count wins, the canonical shape is unchanged (AC-3)', () => {
    const db = open(
      'session_model_usage',
      ['id', ...baseColumns, 'request_count', 'api_call_count'],
      [['u_canonical_shape', ...baseRow, 3, 42]],
    );
    const schema = resolveSourceSchema(db);
    expect(schema.usageColumns.requestCount).toBe('request_count');
    const dbPath = db.name;
    db.close();
    const adapter = adapterFor(dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records.map((record) => record.promptCount)).toEqual([3]);
  });

  test('a hostile count-candidate name is never returned; resolution falls through (AC-3)', () => {
    // SQLite's own escape for a quote inside an identifier: the physical name
    // really is  request_count"x  in sqlite_master — not a safe identifier,
    // so firstPresent skips it and the chain resolves to the next candidate.
    expect(isSafeIdentifier('request_count"x')).toBe(false);
    const db = open(
      'session_model_usage',
      [...baseColumns, 'request_count""x', 'api_call_count'],
      [[...baseRow, 999, 9]],
    );
    const schema = resolveSourceSchema(db);
    expect(schema.usageColumns.requestCount).toBe('api_call_count');
    const sql = buildSourceQuery(schema);
    db.close();
    // The hostile name never reaches SQL: the SELECT names the safe candidate only.
    expect(sql).not.toContain('"x');
    expect(sql).toContain('"api_call_count" AS "requestCount"');
  });

  test('a hostile-only count candidate leaves the role unresolved: the run keeps the documented fallback', () => {
    expect(isSafeIdentifier('api_call_count"x')).toBe(false);
    const db = open('session_model_usage', [...baseColumns, 'api_call_count""x'], [[...baseRow, 999]]);
    const schema = resolveSourceSchema(db);
    expect(schema.usageColumns.requestCount).toBeUndefined();
    const dbPath = db.name;
    db.close();
    const adapter = adapterFor(dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    // No resolvable count column at all is the AC-2 fallback shape, not a failure.
    expect(records.map((record) => record.promptCount)).toEqual([1]);
    expect(adapter.promptCountDefaultCount).toBe(1);
  });

  test('a whole table with no candidate count column defaults every event to 1 and signals each (AC-2)', () => {
    // The ses_nocount pin widened to the whole table: no chain member exists,
    // so every yielded event takes the documented prompt_count = 1 and the
    // default-count signal counts exactly the yielded events. (Folded NULL-
    // count rows are pinned separately: each row contributes its documented 1
    // to the fold sum — see the foldMapped units.)
    const db = open('session_model_usage', ['id', ...baseColumns], [
      ['nc_a', 's_nc1', 'llm-a', 1, 2, '2026-11-26T01:00:00Z'],
      ['nc_b', 's_nc2', 'llm-b', 3, 4, '2026-11-26T02:00:00Z'],
      ['nc_c', 's_nc3', 'llm-c', 5, 6, '2026-11-26T03:00:00Z'],
      ['nc_d', 's_nc4', 'llm-d', 7, 8, '2026-11-26T04:00:00Z'],
    ]);
    const dbPath = db.name;
    db.close();
    const adapter = adapterFor(dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toHaveLength(4);
    for (const record of records) {
      expect(record.promptCount).toBe(1);
    }
    expect(adapter.promptCountDefaultCount).toBe(records.length);
    // Reset-per-call: an identical second read reports the same four, not an
    // accumulating eight.
    adapter.readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc);
    expect(adapter.promptCountDefaultCount).toBe(records.length);
  });
});

/* ------------------------------------------------------------------ *
 * US-27: malformed request-count values fail the run loudly (AC-4).
 * ------------------------------------------------------------------ */
describe('US-27 malformed count values fail closed (AC-4 adapter half)', () => {
  const baseColumns = ['id', 'session_id', 'model', 'input_tokens', 'output_tokens', 'time_updated'];
  const rowValues = ['u_bad_count', 's_us27', 'llm-us27', 11, 22, '2026-11-26T05:00:00Z'];
  const cases: Array<{ label: string; value: unknown; typeText: string; banned: string[] }> = [
    {
      label: 'non-numeric text',
      value: `text-${AGENT_FIXTURE_MARKER}`,
      typeText: 'string(len',
      banned: [AGENT_FIXTURE_MARKER, 'text-'],
    },
    {
      label: 'BLOB',
      value: Buffer.from(`blob ${AGENT_FIXTURE_MARKER}`),
      typeText: 'object',
      banned: [AGENT_FIXTURE_MARKER],
    },
    { label: 'negative number', value: -3, typeText: 'number', banned: ['-3'] },
    { label: 'fractional number', value: 2.5, typeText: 'number', banned: ['2.5'] },
  ];
  for (const one of cases) {
    test(`a ${one.label} in the resolved api_call_count column throws naming table, role label and TYPE only`, () => {
      const db = open('session_model_usage', [...baseColumns, 'api_call_count'], [
        [...rowValues, one.value],
      ]);
      const dbPath = db.name;
      db.close();
      const adapter = adapterFor(dbPath);
      let message = 'readEvents returned without throwing';
      expect(() =>
        adapter.readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc),
      ).toThrow(AgentToolAdapterError);
      try {
        adapter.readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc);
      } catch (err) {
        message = (err as Error).message;
      }
      // The merged contract line: table + row label + role label + value TYPE.
      expect(message).toContain('session_model_usage');
      expect(message).toContain('request_count must be an integer >= 0');
      expect(message).toContain(`got ${one.typeText}`);
      // Only the ROLE label names the column — never the physical candidate
      // name, never a raw value, never the marker bait.
      expect(message).not.toContain('api_call_count');
      for (const banned of one.banned) {
        expect(message).not.toContain(banned);
      }
      // The loud fail never silently defaults: no event was counted at all.
      expect(adapter.promptCountDefaultCount).toBe(0);
    });
  }
});

/* ------------------------------------------------------------------ *
 * Copy-before-read and read-only guarantees (AC-9)
 * ------------------------------------------------------------------ */
describe('copy-before-read (ADR-6, AC-9)', () => {
  test('only the configured database and its -wal sidecar are ever copied', () => {
    const dir = path.join(tmpDir, 'copy-audit');
    const info = writeAgentToolFixture({ dir });
    fs.writeFileSync(`${info.dbPath}-wal`, 'generated wal bytes');

    const adapter = adapterFor(info.dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records.length).toBeGreaterThan(0);

    // The audit sees the source and its -wal sidecar, nothing else, and the
    // live source is never opened read-write (proved separately below).
    expect([...new Set(copySources)].sort()).toEqual(
      [info.dbPath, `${info.dbPath}-wal`].sort(),
    );
    // The decoy database named in a session's working_directory was never
    // copied, so SQLite never had a chance to open it.
    expect(copySources).not.toContain(info.decoyPath);
  });

  test('a run with no sidecar copies only the database file itself', () => {
    const dir = path.join(tmpDir, 'copy-audit-plain');
    const { dbPath } = writeAgentToolFixture({ dir });
    const adapter = adapterFor(dbPath);
    adapter.readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc);
    expect([...new Set(copySources)]).toEqual([dbPath]);
  });

  test('SQLite is only ever handed the copy, and only with a read-only open', () => {
    const dir = path.join(tmpDir, 'readonly');
    const info = writeAgentToolFixture({ dir });
    // Only the opens this run performs: building the fixture opened these files
    // read-write earlier in the file, and that is the fixture's business.
    const from = mockOpens.length;
    adapterFor(info.dbPath).readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    const during = mockOpens.slice(from);
    // Every open whose path is the temp copy carries {readonly:true}; dropping
    // that option in the adapter makes this fail.
    const copyOpens = during.filter((open) => open.path.includes(`${path.sep}usage-src-`));
    expect(copyOpens.length).toBeGreaterThan(0);
    for (const open of copyOpens) {
      expect(open.options).toEqual({ readonly: true });
    }
    // AC-5's stronger half: the live source and the decoy named in a session row
    // are never passed to SQLite at all, only to fs.
    const opened = during.map((open) => open.path);
    expect(opened).not.toContain(info.dbPath);
    expect(opened).not.toContain(`${info.dbPath}-wal`);
    expect(opened).not.toContain(info.decoyPath);
  });

  test('a chmod 0444 source (no write lock available) imports successfully', () => {
    const dir = path.join(tmpDir, 'locked');
    const { dbPath } = writeAgentToolFixture({ dir });
    fs.chmodSync(dbPath, 0o444);
    try {
      const records = adapterFor(dbPath).readEvents(
        CANONICAL_AGENT_WINDOW.sinceUtc,
        CANONICAL_AGENT_WINDOW.untilUtc,
      );
      expect(records.length).toBeGreaterThan(0);
    } finally {
      fs.chmodSync(dbPath, 0o644);
    }
  });

  test('the temp copy is removed after the run', () => {
    const dir = path.join(tmpDir, 'cleanup');
    const { dbPath } = writeAgentToolFixture({ dir });
    const before = fs.readdirSync(tmpDir);
    adapterFor(dbPath).readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc);
    const after = fs.readdirSync(tmpDir);
    expect(after.filter((name) => !before.includes(name))).toEqual([]);
  });

  test('the temp copy is removed even when a row fails', () => {
    const dir = path.join(tmpDir, 'cleanup-fail');
    const { dbPath } = writeAgentToolFixture({ dir, withBadRows: true });
    const before = fs.readdirSync(tmpDir);
    expect(() =>
      adapterFor(dbPath).readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc),
    ).toThrow(AgentToolAdapterError);
    const after = fs.readdirSync(tmpDir);
    expect(after.filter((name) => !before.includes(name))).toEqual([]);
  });

  test('a missing source database fails with a clear error', () => {
    const missing = path.join(tmpDir, 'does-not-exist.db');
    expect(() => adapterFor(missing).readEvents(...Object.values(CANONICAL_AGENT_WINDOW))).toThrow(
      /source database not found/,
    );
  });
});

/* ------------------------------------------------------------------ *
 * Unresolvable instants skip with a signal; other-column drift fails loudly
 * (US-24 AC-3/AC-4, US-17 AC-5 for the token/model cases).
 * ------------------------------------------------------------------ */
describe('instant and token drift in the window (AC-5 / US-24)', () => {
  /**
   * One drift row per database: rows are read in rowid order and a drift row in
   * a non-instant column aborts the run, so those drift kinds need their own
   * file to name their own row and column. US-24 instant drift does not abort —
   * it skips and tallies — but keeping one drift per file stays clean.
   */
  function driftDb(name: string, bad: { id: string; column: string; value: unknown }): string {
    const dir = path.join(tmpDir, `drift-${name}`);
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = path.join(dir, 'drift.db');
    const db = new Database(dbFile);
    db.exec(
      // The instant columns are untyped, as in the fixture: a TEXT-affinity
      // column would silently turn an integer epoch into text.
      'CREATE TABLE session_model_usage (id TEXT, session_id TEXT, model TEXT, input_tokens INTEGER, ' +
        'cached_input_tokens INTEGER, reasoning_input_tokens INTEGER, output_tokens INTEGER, ' +
        'request_count INTEGER, time_created, time_updated);',
    );
    const insert = db.prepare(
      'INSERT INTO session_model_usage (id, session_id, model, input_tokens, cached_input_tokens, ' +
        'reasoning_input_tokens, output_tokens, request_count, time_created, time_updated) ' +
        'VALUES (?,?,?,?,?,?,?,?,?,?)',
    );
    insert.run(
      'good',
      's_good',
      'llm-x',
      1,
      null,
      null,
      2,
      1,
      '2026-11-26T09:00:00Z',
      '2026-11-26T10:00:00Z',
    );
    const columns = {
      input_tokens: 4,
      output_tokens: 6,
      time_updated: '2026-11-26T11:00:00Z',
    } as Record<string, unknown>;
    columns[bad.column] = bad.value;
    insert.run(
      bad.id,
      `s_${bad.id}`,
      'llm-x',
      columns.input_tokens,
      null,
      null,
      columns.output_tokens,
      1,
      '2026-11-26T10:30:00Z',
      columns.time_updated,
    );
    db.close();
    return dbFile;
  }

  const run = (dbFile: string) =>
    adapterFor(dbFile).readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc);

  /** Read through ONE adapter instance so its counters survive the call. */
  const runWith = (dbFile: string) => {
    const adapter = adapterFor(dbFile);
    const read = () =>
      adapter.readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc);
    return { adapter, read };
  };

  function messageFrom(dbFile: string): string {
    try {
      run(dbFile);
    } catch (err) {
      return (err as Error).message;
    }
    throw new Error(`expected ${dbFile} to fail the run`);
  }

  test('epoch seconds in an instant column RESOLVES and is window-excluded (US-25 flip)', () => {
    const dbFile = driftDb('seconds', { id: 'u_bad_seconds', column: 'time_updated', value: 1_770_000_000 });
    const { adapter, read } = runWith(dbFile);
    const records = read();
    // The good row imports; the band row resolves to 2026-02-02T02:40:00.000Z
    // and is window-excluded — US-24 tallied it unresolved, US-25 must not.
    expect(records.map((record) => record.sourceId)).toEqual(['good']);
    expect(records.some((record) => record.sourceId === 'u_bad_seconds')).toBe(false);
    expect(adapter.unresolvedInstantCount).toBe(0);
    expect(adapter.instantTruncationCount).toBe(0);
    expect(adapter.instantRescaleCount).toBe(0); // window-excluded rows are never yielded
    // Reset per call: a second read does not conjure a tally for it either.
    read();
    expect(adapter.unresolvedInstantCount).toBe(0);
    expect(adapter.instantRescaleCount).toBe(0);
  });

  test('a window covering February 2026 yields the band row with the rescale signal', () => {
    const dbFile = driftDb('seconds-covered', {
      id: 'u_bad_seconds',
      column: 'time_updated',
      value: 1_770_000_000,
    });
    const adapter = adapterFor(dbFile);
    const records = adapter.readEvents('2026-02-01T00:00:00Z', '2026-02-03T00:00:00Z');
    // Only the band row lands in this window — the 'good' November row's
    // instant falls outside it.
    expect(records.map((record) => record.sourceId)).toEqual(['u_bad_seconds']);
    expect(records.find((record) => record.sourceId === 'u_bad_seconds')?.occurredAtUtc).toBe(
      '2026-02-02T02:40:00.000Z',
    );
    expect(adapter.unresolvedInstantCount).toBe(0);
    expect(adapter.instantRescaleCount).toBe(1);
    expect(adapter.instantTruncationCount).toBe(0); // the scale loses no fraction (D-1)
  });

  test('the u_bad_i_seconds shape (seconds WITH a fraction) rescales too, never truncates', () => {
    const dbFile = driftDb('seconds-frac', {
      id: 'u_bad_i_seconds',
      column: 'time_updated',
      value: 1_770_000_000.5,
    });
    const { adapter, read } = runWith(dbFile);
    // Canonical window: resolved to 2026-02-02T02:40:00.500Z → window-excluded,
    // absent from the unresolved tally (the flipped row of AC-3).
    expect(read().map((record) => record.sourceId)).toEqual(['good']);
    expect(adapter.unresolvedInstantCount).toBe(0);
    // Covering window: yielded, rescaled once, truncated NEVER (its × 1000 is
    // exact — the deliberately pinned D-1 corollary that keeps the two
    // signals independent).
    const covering = adapterFor(dbFile);
    const records = covering.readEvents('2026-02-01T00:00:00Z', '2026-02-03T00:00:00Z');
    expect(records.map((record) => record.sourceId)).toContain('u_bad_i_seconds');
    expect(records.find((record) => record.sourceId === 'u_bad_i_seconds')?.occurredAtUtc).toBe(
      '2026-02-02T02:40:00.500Z',
    );
    expect(covering.unresolvedInstantCount).toBe(0);
    expect(covering.instantRescaleCount).toBe(1);
    expect(covering.instantTruncationCount).toBe(0);
  });

  test('a below-floor number skips the row and tallies (u_bad_i_subfloor shape)', () => {
    const dbFile = driftDb('subfloor', {
      id: 'u_bad_i_subfloor',
      column: 'time_updated',
      value: 1.5,
    });
    const { adapter, read } = runWith(dbFile);
    const records = read();
    expect(records.map((record) => record.sourceId)).toEqual(['good']);
    expect(records.some((record) => record.sourceId === 'u_bad_i_subfloor')).toBe(false);
    expect(adapter.unresolvedInstantCount).toBe(1);
    expect(adapter.instantRescaleCount).toBe(0);
    read();
    expect(adapter.unresolvedInstantCount).toBe(1); // reset per call, no double count
  });

  test('the whole-column error names the below-floor numeric TYPE, never the value', () => {
    // The skip-path half of the types-only promise: a column whose every
    // preferred instant is a below-floor number fails closed naming `number`.
    const dir = path.join(tmpDir, 'all-subfloor');
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = path.join(dir, 'subfloor.db');
    const db = new Database(dbFile);
    db.exec(
      'CREATE TABLE session_model_usage (id TEXT, session_id TEXT, model TEXT, input_tokens INTEGER, ' +
        'output_tokens INTEGER, time_updated);',
    );
    const insert = db.prepare(
      'INSERT INTO session_model_usage (id, session_id, model, input_tokens, output_tokens, time_updated) ' +
        'VALUES (?,?,?,?,?,?)',
    );
    insert.run('a', 's1', 'llm-x', 1, 2, 1.5);
    insert.run('b', 's2', 'llm-x', 3, 4, 2.5);
    db.close();
    let message = '';
    try {
      adapterFor(dbFile).readEvents(
        CANONICAL_AGENT_WINDOW.sinceUtc,
        CANONICAL_AGENT_WINDOW.untilUtc,
      );
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('no row carried a resolvable instant');
    expect(message).toContain('(2 of 2 rows had an unusable value; types: number)');
    expect(message).not.toContain('1.5');
    expect(message).not.toContain('2.5');
  });

  test('the epoch-seconds pins yield their rescale/truncate flag pairs', () => {
    // Same one-drift-per-file pattern as driftDb(): each pin is counted alone.
    const integralFile = driftDb('epoch-integral', {
      id: 'u_epoch_probe_i',
      column: 'time_updated',
      value: 1_795_716_000,
    });
    const integral = adapterFor(integralFile);
    expect(integral.readEvents(...Object.values(CANONICAL_AGENT_WINDOW))).toHaveLength(2);
    expect(integral.instantRescaleCount).toBe(1);
    expect(integral.instantTruncationCount).toBe(0); // rescale signal only (D-1)
    const fractionalFile = driftDb('epoch-fractional', {
      id: 'u_epoch_probe_f',
      column: 'time_updated',
      value: 1_795_708_799.4007,
    });
    const fractional = adapterFor(fractionalFile);
    const records = fractional.readEvents(...Object.values(CANONICAL_AGENT_WINDOW));
    expect(records).toHaveLength(2);
    expect(
      records.find((record) => record.sourceId === 'u_epoch_probe_f')?.occurredAtUtc,
    ).toBe('2026-11-26T15:59:59.400Z');
    expect(fractional.instantRescaleCount).toBe(1);
    expect(fractional.instantTruncationCount).toBe(1); // rescaled AND truncated (D-1)
  });

  test('a BLOB instant skips the row naming value type object (US-24)', () => {
    const dbFile = driftDb('blob', {
      id: 'u_bad_i_blob',
      column: 'time_updated',
      value: Buffer.from('not-an-instant'),
    });
    const { adapter, read } = runWith(dbFile);
    expect(read().map((record) => record.sourceId)).toEqual(['good']);
    expect(adapter.unresolvedInstantCount).toBe(1);
  });

  test('a REAL token value aborts the run and names the row and column', () => {
    const dbFile = driftDb('real-token', {
      id: 'u_bad_real_token',
      column: 'input_tokens',
      value: 1.5,
    });
    const message = messageFrom(dbFile);
    expect(message).toContain('u_bad_real_token');
    expect(message).toContain('input_tokens must be an integer >= 0, got number');
  });

  test('an instant without a UTC designator skips the row and tallies (US-24)', () => {
    const dbFile = driftDb('no-designator', {
      id: 'u_bad_no_designator',
      column: 'time_updated',
      value: '2026-11-26 11:00:00',
    });
    const { adapter, read } = runWith(dbFile);
    const records = read();
    expect(records.map((record) => record.sourceId)).toEqual(['good']);
    expect(adapter.unresolvedInstantCount).toBe(1);
    // The unresolvable value is stored nowhere the run can reach: no record,
    // no thrown error (the run succeeds) — AC-4's skip-path half.
    expect(JSON.stringify(records)).not.toContain('2026-11-26 11:00:00');
  });

  test('the whole opt-in drift fixture still aborts — on the REAL-token row (NFR-5)', () => {
    const dir = path.join(tmpDir, 'bad-rows');
    const { dbPath } = writeAgentToolFixture({ dir, withBadRows: true });
    const message = messageFrom(dbPath);
    // US-25: u_bad_seconds now resolves (to 2026-02-02, window-excluded), so
    // the only skipped drift row left is the designator-less one; the first
    // drift the run still meets is the REAL input_tokens row. It names the row
    // and never echoes a value.
    expect(message).toContain('usage row u_bad_real_token');
    expect(message).toContain('input_tokens must be an integer >= 0, got number');
    expect(message).not.toContain(AGENT_FIXTURE_MARKER);
  });

  test('an out-of-window malformed row cannot break future runs (AC-5 / ADR-6)', () => {
    const dir = path.join(tmpDir, 'bad-out-of-window');
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = path.join(dir, 'out.db');
    const db = new Database(dbFile);
    db.exec(
      'CREATE TABLE session_model_usage (id TEXT, session_id TEXT, model TEXT, input_tokens REAL, ' +
        'output_tokens INTEGER, time_updated TEXT);',
    );
    const insert = db.prepare(
      'INSERT INTO session_model_usage (id, session_id, model, input_tokens, output_tokens, time_updated) ' +
        'VALUES (?,?,?,?,?,?)',
    );
    insert.run('good', 's1', 'llm-x', 1, 2, '2026-11-26T10:00:00Z');
    // Rows whose token figures would fail mapping, but whose (resolvable)
    // instant puts them outside the window: the window test runs on the
    // resolved instant before mapping, so they are skipped instead of
    // poisoning every later run.
    insert.run('ancient', 's2', 'llm-x', 1.5, 4, '2020-01-01T00:00:00Z');
    insert.run('future', 's3', 'llm-x', 2.5, 6, '2030-01-01T00:00:00Z');
    db.close();

    const records = run(dbFile);
    expect(records).toHaveLength(1);
    expect(records[0].sourceId).toBe('good');
  });

  test('a row whose model text carries the marker still fails without echoing it', () => {
    // The bait lives in the model value AND the token figure is drift, so the
    // row label and the message must both stay content-free.
    const dir = path.join(tmpDir, 'drift-marker-model');
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = path.join(dir, 'drift.db');
    const db = new Database(dbFile);
    db.exec(
      'CREATE TABLE session_model_usage (id TEXT, session_id TEXT, model TEXT, input_tokens REAL, ' +
        'output_tokens INTEGER, time_updated TEXT);',
    );
    db.prepare(
      'INSERT INTO session_model_usage (id, session_id, model, input_tokens, output_tokens, time_updated) ' +
        'VALUES (?,?,?,?,?,?)',
    ).run(null, badParseModelText(AGENT_FIXTURE_MARKER), 'llm-x', 2.5, 3, '2026-11-26T10:00:00Z');
    db.close();

    const message = messageFrom(dbFile);
    expect(message).toContain('AgentToolMapError');
    expect(message).toContain('input_tokens must be an integer >= 0, got number');
    expect(message).toContain('row(session string(len');
    expect(message).not.toContain(AGENT_FIXTURE_MARKER);
  });

  test('an unresolvable instant is skipped whatever the window (US-24 replaces the promise)', () => {
    const dir = path.join(tmpDir, 'bad-instant-out-of-window');
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = path.join(dir, 'out.db');
    const db = new Database(dbFile);
    db.exec(
      'CREATE TABLE session_model_usage (id TEXT, session_id TEXT, model TEXT, input_tokens INTEGER, ' +
        'output_tokens INTEGER, time_updated TEXT);',
    );
    const insert = db.prepare(
      'INSERT INTO session_model_usage (id, session_id, model, input_tokens, output_tokens, time_updated) ' +
        'VALUES (?,?,?,?,?,?)',
    );
    insert.run('good', 's1', 'llm-x', 1, 2, '2026-11-26T10:00:00Z');
    insert.run('ancient', 's2', 'llm-x', 3, 4, '2020-01-01 00:00:00');
    db.close();

    // The US-17 promise ("window-checked before mapping") is replaced, not
    // patched: resolution precedes the window test, and the unresolvable row is
    // skipped with the same tally at ANY window — it can no longer break a run.
    for (const window of [
      CANONICAL_AGENT_WINDOW,
      { sinceUtc: '2019-01-01T00:00:00Z', untilUtc: '2031-01-01T00:00:00Z' },
    ]) {
      const adapter = adapterFor(dbFile);
      const records = adapter.readEvents(window.sinceUtc, window.untilUtc);
      expect(records.map((record) => record.sourceId)).toContain('good');
      expect(records.map((record) => record.sourceId)).not.toContain('ancient');
      expect(adapter.unresolvedInstantCount).toBe(1);
    }
  });

  test('the canonical pins: truncated and rescaled yields exact, zero unresolved (AC-1/AC-2)', () => {
    const dir = path.join(tmpDir, 'real-pins');
    const { dbPath } = writeAgentToolFixture({ dir });
    const adapter = adapterFor(dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    const ids = records.map((record) => record.sourceId);
    expect(ids).toContain(REAL_INSTANT_IDS.integral);
    expect(ids).toContain(REAL_INSTANT_IDS.fractional);
    expect(ids).toContain(EPOCH_SECONDS_INSTANT_IDS.integral);
    expect(ids).toContain(EPOCH_SECONDS_INSTANT_IDS.fractional);
    // Exactly the two fractional rows (u_real_fractional + u_epoch_fractional)
    // are truncated, and exactly the two ses_epoch pins rescale: the integral
    // millisecond pin carries no signal of any kind and the integral
    // epoch-seconds pin reports rescale only.
    expect(adapter.instantTruncationCount).toBe(2);
    expect(adapter.instantRescaleCount).toBe(2);
    expect(adapter.unresolvedInstantCount).toBe(0);
    // Reset per call for ALL THREE instant counters (design test-strategy row):
    // a second read does not accumulate the same truncated or rescaled row.
    adapter.readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc);
    expect(adapter.instantTruncationCount).toBe(2);
    expect(adapter.instantRescaleCount).toBe(2);
    expect(adapter.unresolvedInstantCount).toBe(0);
  });

  test('an empty usage table keeps the US-17 success-with-0 behaviour (fail-closed guard)', () => {
    // The whole-column rule requires unresolvedInstantCount > 0, so a table
    // with no rows at all stays a success, not a failure (error-table row
    // "Empty usage table (0 rows)").
    const dir = path.join(tmpDir, 'empty-table');
    const { dbPath } = writeAgentToolFixture({ dir });
    const writer = new Database(dbPath);
    writer.exec('DELETE FROM session_model_usage;');
    writer.close();
    const adapter = adapterFor(dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toEqual([]);
    expect(adapter.unresolvedInstantCount).toBe(0);
    expect(adapter.instantTruncationCount).toBe(0);
  });

  test('withBadInstants: the three unresolvable skip, the flipped row is window-excluded (AC-3)', () => {
    const dir = path.join(tmpDir, 'with-bad-instants');
    const info = writeAgentToolFixture({ dir, withBadInstants: true });
    const adapter = adapterFor(info.dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toHaveLength(info.expectedEvents);
    // Exactly three rows are unresolved (text, BLOB, the below-floor numeric);
    // u_bad_i_seconds is NOT among them — its instant resolves to February
    // 2026, outside this window, so it is window-excluded, not skipped.
    expect(adapter.unresolvedInstantCount).toBe(info.expectedUnresolved);
    expect(adapter.unresolvedInstantCount).toBe(3);
    expect(adapter.instantTruncationCount).toBe(info.expectedTruncated);
    expect(adapter.instantRescaleCount).toBe(info.expectedRescaled);
    // Skipped via the instant tally, not the model-skip tally: only u_rollup.
    expect(adapter.skippedRowCount).toBe(1);
    const ids = records.map((record) => record.sourceId);
    for (const bad of Object.values(BAD_INSTANT_IDS)) {
      expect(ids).not.toContain(bad);
    }
    // A window covering February 2026 proves the flip: u_bad_i_seconds is a
    // yielded, rescaled row there, while the three skips stay skipped.
    const wide = adapterFor(info.dbPath);
    const wideRecords = wide.readEvents('2026-02-01T00:00:00Z', '2026-02-03T00:00:00Z');
    expect(wideRecords.map((record) => record.sourceId)).toContain(BAD_INSTANT_IDS.seconds);
    expect(wide.unresolvedInstantCount).toBe(3); // window-independent tally
    expect(wide.instantRescaleCount).toBe(1); // only the flipped row rescales here
  });

  test('allEpochSeconds: the wholly rescaled column succeeds and never trips fail closed (AC-4)', () => {
    const dir = path.join(tmpDir, 'all-epoch-seconds');
    const info = writeAgentToolFixture({ dir, allEpochSeconds: true });
    const adapter = adapterFor(info.dbPath);
    let records: RawUsageRecord[] = [];
    // The fail-closed error is never thrown: a rescaled row counts as a
    // resolved row, so the whole-column rule stays untouched.
    expect(() => {
      records = adapter.readEvents(
        CANONICAL_AGENT_WINDOW.sinceUtc,
        CANONICAL_AGENT_WINDOW.untilUtc,
      );
    }).not.toThrow();
    expect(records.length).toBe(info.expectedEvents);
    expect(records.length).toBeGreaterThan(0);
    expect(adapter.unresolvedInstantCount).toBe(0);
    expect(adapter.instantRescaleCount).toBe(records.length); // every yielded row rescaled
    expect(adapter.instantTruncationCount).toBe(info.expectedTruncated); // derived
    // Reset per call.
    adapter.readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc);
    expect(adapter.instantRescaleCount).toBe(records.length);
    expect(adapter.unresolvedInstantCount).toBe(0);
  });

  test('withFirstBadInstant: the physically first row cannot block the run (AC-3)', () => {
    const dir = path.join(tmpDir, 'with-first-bad');
    const info = writeAgentToolFixture({ dir, withFirstBadInstant: true });
    const adapter = adapterFor(info.dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toHaveLength(info.expectedEvents);
    expect(adapter.unresolvedInstantCount).toBe(1);
    expect(records.map((record) => record.sourceId)).not.toContain(BAD_INSTANT_IDS.first);
  });

  test('allInstantsUnusable: the whole-column rule fails closed, counts and types only (AC-3)', () => {
    const dir = path.join(tmpDir, 'all-instants-unusable');
    const info = writeAgentToolFixture({ dir, allInstantsUnusable: true });
    let message = '';
    let thrown: unknown;
    try {
      adapterFor(info.dbPath).readEvents(
        CANONICAL_AGENT_WINDOW.sinceUtc,
        CANONICAL_AGENT_WINDOW.untilUtc,
      );
    } catch (err) {
      thrown = err;
      message = (err as Error).message;
    }
    expect(thrown).toBeInstanceOf(AgentToolAdapterError);
    expect(message).toContain(
      'usage table "session_model_usage": no row carried a resolvable instant',
    );
    expect(message).toContain(`(${info.usageRows} of ${info.usageRows} rows had an unusable value`);
    expect(message).toContain('types: string(len');
    // Never a value, never the marker the unusable instants carry inside.
    expect(message).not.toContain(AGENT_FIXTURE_MARKER);
    expect(message).not.toContain('2026-11-26 09:00:00');
  });
});

/* ------------------------------------------------------------------ *
 * US-26: the same-basis fold and its foldedRowCount signal.
 * ------------------------------------------------------------------ */
describe('same-basis fold (US-26)', () => {
  test('the canonical run folds the ses_dup pair: expectedEvents records, foldedRowCount 1', () => {
    const dir = path.join(tmpDir, 'fold-canonical');
    const info = writeAgentToolFixture({ dir });
    const adapter = adapterFor(info.dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toHaveLength(info.expectedEvents);
    expect(info.expectedFolded).toBe(1);
    expect(adapter.foldedRowCount).toBe(info.expectedFolded);
    // Reset per call (like every other signal): a second identical read
    // reports the same single fold, not an accumulating two.
    adapter.readEvents(CANONICAL_AGENT_WINDOW.sinceUtc, CANONICAL_AGENT_WINDOW.untilUtc);
    expect(adapter.foldedRowCount).toBe(info.expectedFolded);
    // The yielded events are distinct identities: nothing was silently
    // merged away on top of the counted fold.
    const ids = records.map((record) => record.sourceId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('the folded ses_dup record carries the summed tokens, later instant, summed prompt_count', () => {
    const dir = path.join(tmpDir, 'fold-dup');
    const info = writeAgentToolFixture({ dir });
    const records = adapterFor(info.dbPath).readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    const expected = EXPECTED_ROWS['ses_dup|llm-epsilon'];
    const sourceId = deriveSourceId('ses_dup', 'llm-epsilon', {
      billing: expected.billing,
      task: expected.task,
    });
    const folded = records.filter((record) => record.sourceId === sourceId);
    expect(folded).toHaveLength(1);
    expect(folded[0].inputTokens).toBe(90); // 10 + 80
    expect(folded[0].outputTokens).toBe(110); // 20 + 90
    expect(folded[0].occurredAtUtc).toBe('2026-11-26T06:00:00Z'); // later instant
    // US-27: the count-column values are summed across the folded rows
    // (1 + 5); last-read was 5. The matching EXPECTED_ROWS fact flips with
    // the fixture variant work.
    expect(folded[0].promptCount).toBe(6);
  });

  test('two hand-built rows sharing a NATURAL id fold the same way (one identity written twice)', () => {
    const db = open('session_model_usage', [
      'id',
      'session_id',
      'model',
      'input_tokens',
      'output_tokens',
      'request_count',
      'provider',
      'task',
      'time_created',
      'time_updated',
    ], [
      ['nat_dup', 'ses_nat', 'llm-nat', 5, 6, 1, null, null,
        '2026-11-26T01:00:00Z', '2026-11-26T02:00:00Z'],
      ['nat_dup', 'ses_nat', 'llm-nat', 7, 8, 4, null, null,
        '2026-11-26T01:00:00Z', '2026-11-26T03:00:00Z'],
    ]);
    const dbPath = db.name;
    db.close();
    const adapter = adapterFor(dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toHaveLength(1);
    expect(records[0].sourceId).toBe('nat_dup');
    expect(records[0].inputTokens).toBe(12);
    expect(records[0].outputTokens).toBe(14);
    expect(records[0].occurredAtUtc).toBe('2026-11-26T03:00:00Z');
    // US-27: one identity written twice sums its counts like its tokens (1 + 4).
    expect(records[0].promptCount).toBe(5);
    expect(adapter.foldedRowCount).toBe(1);
  });

  test('the fold leaves the fail-closed and skip tallies alone', () => {
    // withBadInstants-class run: three skips plus the one canonical fold.
    const dir = path.join(tmpDir, 'fold-with-bad');
    const info = writeAgentToolFixture({ dir, withBadInstants: true });
    const adapter = adapterFor(info.dbPath);
    const records = adapter.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(records).toHaveLength(info.expectedEvents);
    expect(adapter.unresolvedInstantCount).toBe(3);
    expect(adapter.skippedRowCount).toBe(1);
    expect(adapter.foldedRowCount).toBe(1);
    // allEpochSeconds: every yielded row is a rescaled REAL band row and the
    // fold's OR keeps the surviving ses_dup entry rescaled, so the rescale
    // tally counts the folded entry once.
    const secondsDir = path.join(tmpDir, 'fold-all-seconds');
    const seconds = writeAgentToolFixture({ dir: secondsDir, allEpochSeconds: true });
    const wide = adapterFor(seconds.dbPath);
    const wideRecords = wide.readEvents(
      CANONICAL_AGENT_WINDOW.sinceUtc,
      CANONICAL_AGENT_WINDOW.untilUtc,
    );
    expect(wideRecords).toHaveLength(seconds.expectedEvents);
    expect(wide.foldedRowCount).toBe(1);
    expect(wide.instantRescaleCount).toBe(wideRecords.length);
  });
});
