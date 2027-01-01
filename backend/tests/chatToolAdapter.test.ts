import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import {
  CHAT_TOOL,
  CHAT_COLUMN_CANDIDATES,
  ChatResolvedSchema,
  ChatToolAdapter,
  ChatToolAdapterError,
  MESSAGE_TABLE_CANDIDATES,
  buildSourceQuery,
  resolveSourceSchema,
} from '../src/import/adapters/chatToolAdapter';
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
import { writeAgentToolFixture } from './fixtures/agentToolDb';
import { writeOpencodeFixture } from './fixtures/opencodeDb';

/**
 * US-18 adapter tests: schema resolution and the fail-closed errors, the
 * column-list query with no content column, copy-before-read (ADR-6) with the
 * WAL sidecar, the per-call counters (D-S1), both whole-column fail-closed
 * rules (the merged instant rule and D-U3) and the settled-grain fold.
 * Nothing is mocked but the SQLite open audit; only generated data.
 */

interface MockOpen {
  path: string;
  options?: unknown;
}

/**
 * Every SQLite open recorded by a thin constructor wrapper (the US-17
 * pattern): proves the read-only open and the "never open the live source"
 * rule from the adapter's own arguments.
 */
jest.mock('better-sqlite3', () => {
  type Ctor = (new (p: string, o?: unknown) => unknown) & { prototype: unknown };
  const actual = jest.requireActual('better-sqlite3') as unknown as Ctor;
  const store: MockOpen[] = [];
  (globalThis as { __us18Opens?: MockOpen[] }).__us18Opens = store;
  function MockDatabase(this: unknown, p: string, o?: unknown): unknown {
    store.push({ path: String(p), options: o });
    return new actual(p, o);
  }
  MockDatabase.prototype = actual.prototype;
  return MockDatabase;
});

const mockOpens: MockOpen[] =
  (globalThis as { __us18Opens?: MockOpen[] }).__us18Opens ?? [];

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'us18-adapter-'));

/** The canonical build shared by the canonical assertions (closed in afterAll). */
const fixture: ChatFixtureInfo = writeChatToolFixture({ dir: path.join(tmpDir, 'canonical') });

/** Paths the adapter asks the filesystem to copy (audited per test). */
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
  fixture.close();
  jest.restoreAllMocks();
  fs.rmSync(tmpDir, { recursive: true });
});

function adapterFor(dbPath: string): ChatToolAdapter {
  return new ChatToolAdapter({ sourceDbPath: dbPath, tempRootHint: tmpDir });
}

function openProbe(dbFile: string): Database.Database {
  return new Database(dbFile);
}

function probeFile(name: string): string {
  return path.join(tmpDir, `${name}-${Math.random().toString(36).slice(2)}.db`);
}

/* ------------------------------------------------------------------ *
 * Task-1 smoke: the generated fixture satisfies the canonical contract
 * ------------------------------------------------------------------ */

describe('fixture: the generated WAL database matches the canonical contract', () => {
  test('the -wal sidecar physically exists while the writer is held open', () => {
    expect(fs.existsSync(fixture.dbPath)).toBe(true);
    expect(fs.existsSync(`${fixture.dbPath}-wal`)).toBe(true);
  });

  test('the table carries ALL inventory columns (never-selected is a real property)', () => {
    const db = new Database(fixture.dbPath, { readonly: true });
    try {
      const names = (
        db.prepare('PRAGMA table_info(chat_message)').all() as Array<{ name: string }>
      ).map((column) => column.name);
      expect(names).toEqual([
        'id',
        'chat_id',
        'user_id',
        'role',
        'parent_id',
        'content',
        'output',
        'model_id',
        'files',
        'sources',
        'embeds',
        'done',
        'status_history',
        'error',
        'usage',
        'created_at',
        'updated_at',
        'context_summary',
        'meta',
      ]);
      // The marker bait really is in the content-bearing columns the SELECT
      // must never name (AC-6's bait is planted, not imaginary).
      const bait = db
        .prepare(
          'SELECT COUNT(*) AS n FROM chat_message WHERE content LIKE ? OR "output" LIKE ? OR status_history LIKE ? OR error LIKE ? OR context_summary LIKE ? OR meta LIKE ?',
        )
        .get(
          `%${CHAT_FIXTURE_MARKER}%`,
          `%${CHAT_FIXTURE_MARKER}%`,
          `%${CHAT_FIXTURE_MARKER}%`,
          `%${CHAT_FIXTURE_MARKER}%`,
          `%${CHAT_FIXTURE_MARKER}%`,
          `%${CHAT_FIXTURE_MARKER}%`,
        ) as { n: number };
      expect(bait.n).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });

  test('the builder facts reconcile with the named-row plan', () => {
    // 13 single events + the one folded msg_dup_a/msg_dup_b event.
    const singles = Object.keys(CHAT_FACTS).sort();
    expect(singles).toEqual([
      'msg_brace',
      'msg_cache_only',
      'msg_defrole',
      'msg_dup_c',
      'msg_edge_in',
      'msg_missing_note',
      'msg_oa_assist',
      'msg_oa_user',
      'msg_ol_assist',
      'msg_ol_user',
      'msg_strad_eve',
      'msg_strad_morn',
      'msg_grow',
    ].sort());
    expect(fixture.expectedEvents).toBe(singles.length + 1);
    expect(fixture.messageRows).toBe(CANONICAL_CHAT_FACTS.messageRows);
    expect(fixture.expectedSkipped).toBe(1); // msg_norole: no usable model
    expect(fixture.expectedUsageSkipped).toBe(1); // msg_bad_usage: malformed TEXT
    expect(fixture.expectedTokenMissing).toBe(4);
    expect(fixture.expectedFolded).toBe(1);
    expect(fixture.expectedModelFallbacks).toBe(1);
    expect(fixture.expectedPromptCountDefaults).toBe(1);
    expect(fixture.expectedUnresolved).toBe(1);
    expect(fixture.expectedTruncated).toBe(1);
    expect(fixture.days).toEqual(['2026-11-24', '2026-11-25', '2026-11-26']);
    // The rescaled tally is derived: every yielded event whose instant came
    // through the epoch-seconds band — all but the two TEXT straddle rows.
    const bandEvents =
      Object.values(CHAT_FACTS).filter((fact) => fact.instantRescaled).length + 1; // + the dup fold
    expect(fixture.expectedRescaled).toBe(bandEvents);
  });

  test('token-missing rows are exactly the named four (AC-2 groundwork)', () => {
    const missing = Object.values(CHAT_FACTS)
      .filter((fact) => fact.tokenMissing)
      .map((fact) => fact.label)
      .sort();
    expect(missing).toEqual(['msg_grow', 'msg_missing_note', 'msg_oa_user', 'msg_ol_user']);
    expect(fixture.expectedTokenMissing).toBe(missing.length);
  });

  test('the excluded rows carry no facts, the folded pair pins one event', () => {
    for (const id of CHAT_EXCLUDED_IDS) {
      expect(CHAT_FACTS[id]).toBeUndefined();
    }
    expect(EXPECTED_DUP_EVENT.inputTokens).toBe(15);
    expect(EXPECTED_DUP_EVENT.outputTokens).toBe(35);
    expect(EXPECTED_DUP_EVENT.promptCount).toBe(0);
    expect(EXPECTED_DUP_EVENT.sourceId).toMatch(/^derived:[0-9a-f]{32}$/);
    expect(GROW_FACT.sourceId).toMatch(/^derived:[0-9a-f]{32}$/);
    expect(GROWN_USAGE_TEXT).toContain('999');
  });

  test('the canonical window is the merged inclusive/exclusive pair', () => {
    expect(CANONICAL_CHAT_WINDOW).toEqual({
      sinceUtc: '2026-11-24T00:00:00Z',
      untilUtc: '2026-11-28T00:00:00Z',
    });
  });
});

/* ------------------------------------------------------------------ *
 * Schema resolution (task 3)
 * ------------------------------------------------------------------ */

describe('tool name and the pinned source column contract', () => {
  test('the tool name is the aliased one from the spec', () => {
    expect(CHAT_TOOL).toBe('chat-tool');
    expect(MESSAGE_TABLE_CANDIDATES[0]).toBe('chat_message');
  });

  test('the column candidate chains are exactly the design-pinned ones', () => {
    expect(CHAT_COLUMN_CANDIDATES).toEqual({
      id: ['id'],
      chatId: ['chat_id', 'chatId', 'conversation_id'],
      role: ['role', 'message_role'],
      modelId: ['model_id', 'modelId', 'model'],
      usage: ['usage', 'token_usage', 'usage_json'],
      timeCreated: ['created_at', 'time_created', 'created_time'],
    });
  });

  test('no candidate names a folder/tag/chat-metadata column (AC-3 review check, automated)', () => {
    const names = [
      ...MESSAGE_TABLE_CANDIDATES,
      ...Object.values(CHAT_COLUMN_CANDIDATES).flat(),
    ];
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(name.toLowerCase()).not.toContain('folder');
      expect(name.toLowerCase()).not.toContain('tag');
      expect(name.toLowerCase()).not.toContain('meta');
    }
  });

  test('no candidate names a content column or the volatile/identity columns', () => {
    const forbidden = [
      'content',
      'output',
      'files',
      'sources',
      'embeds',
      'status_history',
      'error',
      'context_summary',
      'user_id',
      'parent_id',
      'updated_at',
    ];
    const candidates = Object.values(CHAT_COLUMN_CANDIDATES).flat();
    for (const column of forbidden) {
      expect(candidates).not.toContain(column);
    }
  });
});

describe('resolveSourceSchema (canonical fixture)', () => {
  const db = new Database(fixture.dbPath, { readonly: true });
  const schema = resolveSourceSchema(db);
  afterAll(() => db.close());

  test('resolves the message table and every role onto its physical column', () => {
    expect(schema.messageTable).toBe('chat_message');
    expect(schema.columns).toEqual({
      id: 'id',
      chatId: 'chat_id',
      role: 'role',
      modelId: 'model_id',
      usage: 'usage',
      timeCreated: 'created_at',
    });
  });

  test('the built SELECT is the pinned column list — never SELECT *, no WHERE, no JOIN', () => {
    const sql = buildSourceQuery(schema);
    expect(sql).toBe(
      'SELECT m."id" AS "id", m."chat_id" AS "chatId", m."role" AS "role", ' +
        'm."model_id" AS "modelId", m."usage" AS "usage", m."created_at" AS "createdAt" ' +
        'FROM "chat_message" m ORDER BY m.rowid ASC',
    );
    expect(sql).not.toMatch(/SELECT \*/);
    expect(sql).not.toMatch(/\bWHERE\b/i);
    expect(sql).not.toMatch(/\bJOIN\b/i);
    expect(sql).toMatch(/ORDER BY m\.rowid ASC$/);
  });

  test('the SELECT names no content column (AC-6 diff check, automated)', () => {
    const sql = buildSourceQuery(schema);
    for (const column of [
      '"content"',
      '"output"',
      '"files"',
      '"sources"',
      '"embeds"',
      '"status_history"',
      '"error"',
      '"context_summary"',
      '"user_id"',
      '"parent_id"',
      '"updated_at"',
    ]) {
      expect(sql).not.toContain(column);
    }
  });

  test('an optional role missing from the table resolves to undefined, not an error', () => {
    // A probe table without id/role: the required roles carry the table alone.
    const file = probeFile('probe-optional');
    const probe = openProbe(file);
    probe.exec(
      'CREATE TABLE chat_message (chat_id TEXT, model_id TEXT, usage TEXT, created_at INTEGER);',
    );
    const resolved = resolveSourceSchema(probe);
    probe.close();
    expect(resolved.columns.chatId).toBe('chat_id');
    expect(resolved.columns.id).toBeUndefined();
    expect(resolved.columns.role).toBeUndefined();
    const sql = buildSourceQuery(resolved);
    expect(sql).not.toContain('"role"');
    expect(sql).toContain('"chat_id" AS "chatId"');
  });
});

describe('resolveSourceSchema fails closed on other databases', () => {
  test('an unrelated database names the candidates looked for and the table count only', () => {
    const file = probeFile('probe-notes');
    const probe = openProbe(file);
    probe.exec('CREATE TABLE notes_on_things (label TEXT, note TEXT);');
    probe.prepare('INSERT INTO notes_on_things (label, note) VALUES (?, ?)').run('x', CHAT_FIXTURE_MARKER);
    probe.close();

    let message = '';
    try {
      const db = new Database(file, { readonly: true });
      try {
        resolveSourceSchema(db);
        fail('expected a throw');
      } finally {
        db.close();
      }
    } catch (err) {
      expect(err).toBeInstanceOf(ChatToolAdapterError);
      message = (err as Error).message;
    }
    expect(message).toContain('chat_message');
    expect(message).toContain('tables present: 1');
    expect(message).not.toContain(CHAT_FIXTURE_MARKER);
    expect(message).not.toContain('notes_on_things'); // table NAMES of the probe are not echoed
  });

  test('a table named like the message table but without the required roles fails naming the roles', () => {
    const file = probeFile('probe-missing-roles');
    const probe = openProbe(file);
    probe.exec('CREATE TABLE chat_message (id TEXT, chat_id TEXT, content TEXT);');
    probe.close();
    let message = '';
    try {
      const db = new Database(file, { readonly: true });
      try {
        resolveSourceSchema(db);
        fail('expected a throw');
      } finally {
        db.close();
      }
    } catch (err) {
      expect(err).toBeInstanceOf(ChatToolAdapterError);
      message = (err as Error).message;
    }
    expect(message).toContain('chat_message');
    expect(message).toContain('model_id');
    expect(message).toContain('usage');
    expect(message).toContain('created_at');
    expect(message).not.toContain('content');
  });

  test('the Agent-tool fixture database is refused before any row is read', () => {
    const agent = writeAgentToolFixture({ dir: path.join(tmpDir, 'agent-db') });
    expect(() => adapterFor(agent.dbPath).readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc)).toThrow(
      ChatToolAdapterError,
    );
  });

  test('the opencode fixture database is refused before any row is read', () => {
    const opencode = writeOpencodeFixture({ dir: path.join(tmpDir, 'opencode-db') });
    expect(() => adapterFor(opencode.dbPath).readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc)).toThrow(
      ChatToolAdapterError,
    );
  });

  test('a hostile table name is treated as unresolved, never run as SQL', () => {
    const file = probeFile('probe-hostile');
    const probe = openProbe(file);
    probe.exec("CREATE TABLE \"chat_message'dropper\" (chat_id TEXT);");
    probe.exec('CREATE TABLE chat_message__ok (chat_id TEXT);');
    probe.close();
    expect(() => {
      const db = new Database(file, { readonly: true });
      try {
        resolveSourceSchema(db);
      } finally {
        db.close();
      }
    }).toThrow(ChatToolAdapterError);
  });
});

/* ------------------------------------------------------------------ *
 * The read loop: counters, fold, copy-before-read
 * ------------------------------------------------------------------ */

describe('readEvents (canonical fixture): one event per id, eight counters per call', () => {
  const adapter = adapterFor(fixture.dbPath);
  const events = adapter.readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc);

  test('yields exactly the planned events with honest task-less records', () => {
    expect(events).toHaveLength(fixture.expectedEvents);
    for (const record of events) {
      expect(record.metadata).toEqual({});
      expect('taskType' in record).toBe(false);
    }
  });

  test('the D-S1 counters carry the canonical values after one call', () => {
    expect(adapter.modelFallbackCount).toBe(fixture.expectedModelFallbacks);
    expect(adapter.unresolvedInstantCount).toBe(fixture.expectedUnresolved);
    expect(adapter.instantTruncationCount).toBe(fixture.expectedTruncated);
    expect(adapter.instantRescaleCount).toBe(fixture.expectedRescaled);
    expect(adapter.foldedRowCount).toBe(fixture.expectedFolded);
    expect(adapter.tokenMissingCount).toBe(fixture.expectedTokenMissing);
    expect(adapter.usageSkippedCount).toBe(fixture.expectedUsageSkipped);
    expect(adapter.skippedRowCount).toBe(fixture.expectedSkipped);
    expect(adapter.promptCountDefaultCount).toBe(fixture.expectedPromptCountDefaults);
  });

  test('every counter resets at the top of the next call (no double tally)', () => {
    const again = adapter.readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc);
    expect(again).toHaveLength(fixture.expectedEvents);
    expect(adapter.tokenMissingCount).toBe(fixture.expectedTokenMissing);
    expect(adapter.usageSkippedCount).toBe(fixture.expectedUsageSkipped);
    expect(adapter.foldedRowCount).toBe(fixture.expectedFolded);
    expect(adapter.unresolvedInstantCount).toBe(fixture.expectedUnresolved);
    expect(adapter.instantRescaleCount).toBe(fixture.expectedRescaled);
  });

  test('the settled-grain fold holds the SUMMED dup pair under one derived id', () => {
    const dup = events.find((record) => record.sourceId === EXPECTED_DUP_EVENT.sourceId);
    expect(dup).toBeDefined();
    expect(dup!.inputTokens).toBe(EXPECTED_DUP_EVENT.inputTokens);
    expect(dup!.outputTokens).toBe(EXPECTED_DUP_EVENT.outputTokens);
    expect(dup!.promptCount).toBe(EXPECTED_DUP_EVENT.promptCount);
    expect(dup!.model).toBe('llm-omega');
    // msg_dup_c is one second later: a genuinely distinct event, never folded.
    const dupC = events.find((record) => record.sourceId === CHAT_FACTS.msg_dup_c.sourceId);
    expect(dupC).toBeDefined();
    expect(dupC!.inputTokens).toBe(1);
    expect(dupC!.outputTokens).toBe(2);
  });

  test('the window edges are inclusive since and exclusive until', () => {
    const ids = events.map((record) => record.sourceId);
    expect(ids).toContain(CHAT_FACTS.msg_edge_in.sourceId);
    expect(ids).not.toContain('msg_edge_out');
    expect(ids).not.toContain('msg_old');
  });

  test('copy-before-read: the copy audit shows the db and its -wal only, opened readonly', () => {
    const local = adapterFor(fixture.dbPath);
    const opensBefore = mockOpens.length;
    local.readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc);
    expect(copySources).toContain(fixture.dbPath);
    expect(copySources).toContain(`${fixture.dbPath}-wal`);
    expect(copySources.some((source) => source.endsWith('-shm'))).toBe(false);
    const callOpens = mockOpens.slice(opensBefore);
    expect(callOpens.length).toBeGreaterThan(0);
    for (const open of callOpens) {
      expect(open.options).toEqual({ readonly: true });
      expect(open.path).not.toBe(fixture.dbPath); // the live source is never opened by SQLite
      expect(open.path.startsWith(tmpDir)).toBe(true);
    }
    // The temp copy dir is cleaned up in finally.
    const leftovers = fs
      .readdirSync(tmpDir)
      .filter((name) => name.startsWith('usage-src-') && !name.includes('.'));
    expect(leftovers).toEqual([]);
  });

  test('an unparseable window bound fails the run instead of importing everything', () => {
    const local = adapterFor(fixture.dbPath);
    expect(() => local.readEvents('not-an-instant', CANONICAL_CHAT_WINDOW.untilUtc)).toThrow(
      ChatToolAdapterError,
    );
    expect(() => local.readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, 'nope')).toThrow(ChatToolAdapterError);
  });
});

/* ------------------------------------------------------------------ *
 * The two whole-column fail-closed rules
 * ------------------------------------------------------------------ */

describe('the D-U3 whole-column usage rule fails closed, loudly, values-free', () => {
  const unusable = writeChatToolFixture({
    dir: path.join(tmpDir, 'all-unusable'),
    allUsageUnusable: true,
  });

  test('every row present-but-unusable: run fails naming table, column, counts and TYPE set', () => {
    const local = adapterFor(unusable.dbPath);
    let message = '';
    try {
      local.readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc);
      fail('expected a throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ChatToolAdapterError);
      message = (err as Error).message;
    }
    expect(message).toContain('chat_message');
    expect(message).toContain('usage');
    expect(message).toMatch(/of \d+ rows/);
    expect(message).toContain('string(len');
    expect(message).not.toContain(CHAT_FIXTURE_MARKER);
  });

  test('the rule fires at every window width (census is over every read row, pre-window)', () => {
    const local = adapterFor(unusable.dbPath);
    expect(() => local.readEvents('2026-11-26T00:00:00Z', '2026-11-27T00:00:00Z')).toThrow(
      ChatToolAdapterError,
    );
    const empty = adapterFor(unusable.dbPath);
    expect(() => empty.readEvents('2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z')).toThrow(
      ChatToolAdapterError,
    );
  });

  test('a mixed NULL/garbage column continues (NULL rows are usable-shape rows)', () => {
    // The canonical build mixes NULL (msg_oa_user) and garbage (msg_bad_usage):
    // that run succeeds (asserted above); pin that the rule did NOT fire by
    // checking the skip counter equals the single named bad row.
    const local = adapterFor(fixture.dbPath);
    const records = local.readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc);
    expect(records.length).toBe(fixture.expectedEvents);
    expect(local.usageSkippedCount).toBe(1);
  });

  afterAll(() => unusable.close());
});

describe('an all-NULL usage column is the tolerated shape, not corruption (D-U3 asymmetry)', () => {
  const allNull = writeChatToolFixture({ dir: path.join(tmpDir, 'all-null'), allUsageNull: true });

  test('the run succeeds and reports the missingness as a tally, not a refusal', () => {
    const local = adapterFor(allNull.dbPath);
    const records = local.readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc);
    expect(records.length).toBe(allNull.expectedEvents);
    // tokenMissing is row-level (pre-fold): every in-window yielded row.
    expect(local.tokenMissingCount).toBe(allNull.expectedTokenMissing);
    expect(local.tokenMissingCount).toBeGreaterThan(0);
    expect(local.usageSkippedCount).toBe(0);
    for (const record of records) {
      expect(record.inputTokens).toBe(0);
      expect(record.outputTokens).toBe(0);
    }
  });

  afterAll(() => allNull.close());
});

describe('the merged instant whole-column rule stays alive', () => {
  test('no row carries a resolvable instant: fail closed naming counts and TYPEs only', () => {
    const file = probeFile('probe-bad-instants');
    const probe = openProbe(file);
    probe.exec('CREATE TABLE chat_message (id TEXT, chat_id TEXT, role TEXT, model_id TEXT, usage TEXT, created_at);');
    const insert = probe.prepare(
      'INSERT INTO chat_message (id, chat_id, role, model_id, usage, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insert.run('a', 'cht_x', 'assistant', 'llm-a', '{"prompt_tokens":1}', 1.5);
    insert.run('b', 'cht_x', 'assistant', 'llm-b', '{"prompt_tokens":2}', 'no designator text');
    probe.close();
    let message = '';
    try {
      adapterFor(file).readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc);
      fail('expected a throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ChatToolAdapterError);
      message = (err as Error).message;
    }
    expect(message).toContain('chat_message');
    expect(message).toContain('instant');
    expect(message).toContain('2 of 2');
    expect(message).not.toContain('no designator text');
  });
});

/* ------------------------------------------------------------------ *
 * Other-column drift still fails loudly
 * ------------------------------------------------------------------ */

describe('a malformed usage chain value fails the whole read (drift is loud)', () => {
  test('the row error names table, row label, column, key and TYPE — never the value', () => {
    const file = probeFile('probe-drift');
    const probe = openProbe(file);
    probe.exec('CREATE TABLE chat_message (id TEXT, chat_id TEXT, role TEXT, model_id TEXT, usage TEXT, created_at);');
    const insert = probe.prepare(
      'INSERT INTO chat_message (id, chat_id, role, model_id, usage, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insert.run('good', 'cht_x', 'assistant', 'llm-a', '{"prompt_tokens":1}', 1795658400);
    insert.run('x'.repeat(80), 'cht_x', 'assistant', 'llm-b', `{"prompt_tokens":"${CHAT_FIXTURE_MARKER}"}`, 1795658401);
    probe.close();

    let message = '';
    try {
      adapterFor(file).readEvents(CANONICAL_CHAT_WINDOW.sinceUtc, CANONICAL_CHAT_WINDOW.untilUtc);
      fail('expected a throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ChatToolAdapterError);
      message = (err as Error).message;
    }
    expect(message).toContain('chat_message');
    expect(message).toContain('prompt_tokens');
    expect(message).toContain('string(len');
    expect(message).not.toContain(CHAT_FIXTURE_MARKER);
    // The over-long unsafe id is reduced to value TYPES in the label.
    expect(message).not.toContain('x'.repeat(80));
  });
});
