import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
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

/**
 * US-18 adapter tests (task 3 extends this file): schema resolution and the
 * fail-closed errors, the column-list query with no content column,
 * copy-before-read (ADR-6) with the WAL sidecar, the eight counters per call,
 * both whole-column fail-closed rules and the fold. Nothing is mocked; only
 * generated data.
 */

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'us18-adapter-'));

/** The canonical build shared by the canonical assertions (closed in afterAll). */
const fixture: ChatFixtureInfo = writeChatToolFixture({ dir: path.join(tmpDir, 'canonical') });

afterAll(() => {
  fixture.close();
  fs.rmSync(tmpDir, { recursive: true });
});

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
