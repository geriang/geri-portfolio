import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import crypto from 'crypto';
import {
  AGENT_TOOL,
  MIN_EPOCH_MILLIS,
  MIN_EPOCH_SECONDS,
  AgentToolMapError,
  GrainExtra,
  MappedRow,
  deriveGrainSegment,
  deriveSourceId,
  describeRow,
  foldMapped,
  mapRow,
  readNonNegativeInt,
  resolveInstant,
  resolveInstantParts,
  resolveModel,
  resolvePromptCount,
  resolveTaskType,
  resolveTokens,
  describeInstantValue,
  toInstantIso,
  toInstantParts,
  toMetadata,
  UsageRow,
} from '../src/import/adapters/agentToolMap';
import { RawUsageRecord } from '../src/import/types';
import { toDayLocal } from '../src/import/dayLocal';
import { loadTaskRulesConfig } from '../src/import/taskRules';
import {
  AGENT_FIXTURE_DIRS,
  AGENT_FIXTURE_RULE_AGENT,
  AGENT_FIXTURE_MARKER,
  BAD_INSTANT_IDS,
  BAD_ROW_IDS,
  EPOCH_SECONDS_INSTANT_IDS,
  EXPECTED_ROWS,
  EXCLUDED_ROW_IDS,
  GRAIN_FACTS,
  GRAIN_SESSION_ID,
  REAL_INSTANT_IDS,
  STRADDLE_FACTS,
  writeAgentToolFixture,
} from './fixtures/agentToolDb';

/**
 * US-17 unit tests over the pure mapping module: instants, tokens with the
 * never-additive breakdown rule, prompt count, model shapes, metadata
 * allow-list, ADR-4 task typing and the derived-id stability/merge limit.
 * Nothing is mocked; the fixture supplies the marker bait.
 */

const config = loadTaskRulesConfig();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'us17-map-'));

const ms = (...utcArgs: Parameters<typeof Date.UTC>) => Date.UTC(...utcArgs);

function row(overrides: Partial<UsageRow> = {}): UsageRow {
  return {
    id: 'r1',
    sessionId: 'ses_x',
    model: 'llm-x',
    inputTokens: 10,
    outputTokens: 20,
    requestCount: 3,
    timeCreated: '2026-11-26T01:00:00Z',
    timeUpdated: '2026-11-26T02:00:00Z',
    ...overrides,
  };
}

/** Capture the thrown message, so facade-vs-parts throws can be compared. */
function captureThrow(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('expected the call to throw');
}

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * Task 2 verification: the generated fixture is what we think it is.
 * ------------------------------------------------------------------ */
describe('generated fixture (task 2 smoke)', () => {
  const dir = path.join(tmpDir, 'fixture');
  const info = writeAgentToolFixture({ dir });

  test('writes the contract tables and reports its own counts', () => {
    expect(fs.existsSync(info.dbPath)).toBe(true);
    expect(fs.existsSync(info.decoyPath)).toBe(true);
    expect(path.basename(info.dbPath)).toBe('agent-tool.db');
    // US-24 added the two canonical REAL pins and US-25 the two epoch-seconds
    // pins; US-26 added the grain pair (5 rows) and the straddle trio (3 rows)
    // (19 + 2 + 2 + 5 + 3 rows, 16 + 1 + 1 + 2 sessions).
    expect(info.usageRows).toBe(31);
    expect(info.sessions).toBe(20);
    expect(info.inWindowRows).toBe(28);
    expect(info.expectedSkipped).toBe(1);
    expect(info.expectedEvents).toBe(27);
    expect(info.expectedTruncated).toBe(2);
    expect(info.expectedRescaled).toBe(2);
    expect(info.expectedUnresolved).toBe(0);
    expect(info.expectedFolded).toBe(1);
    expect(info.opencodeMessages).toBe(0);
  });

  test('the US-26 pair facts carry distinct widened-basis ids', () => {
    // Five same-(session, model) rows, five distinct derived ids; the NULL-
    // basis row keeps the exact merged 3-part hash (segments omitted).
    expect(GRAIN_FACTS).toHaveLength(5);
    const grainIds = GRAIN_FACTS.map((fact) => fact.sourceId);
    expect(new Set(grainIds).size).toBe(5);
    for (const fact of GRAIN_FACTS) {
      expect(fact.sourceId).toBe(
        deriveSourceId(GRAIN_SESSION_ID, fact.model, { billing: fact.billing, task: fact.task }),
      );
      expect(fact.taskType).toBe('Uncategorised');
    }
    const nullBasis = GRAIN_FACTS.find((fact) => fact.billing === null && fact.task === null);
    expect(nullBasis?.sourceId).toBe(deriveSourceId(GRAIN_SESSION_ID, nullBasis?.model));
    // Three straddle rows, three distinct ids, two local days.
    expect(STRADDLE_FACTS).toHaveLength(3);
    const stradIds = STRADDLE_FACTS.map((fact) => fact.sourceId);
    expect(new Set(stradIds).size).toBe(3);
    expect([...new Set(STRADDLE_FACTS.map((fact) => fact.dayLocal))].sort()).toEqual([
      '2026-11-26',
      '2026-11-27',
    ]);
  });

  test('the canonical expectations cover every in-window row and exclude the rest', () => {
    for (const id of EXCLUDED_ROW_IDS) {
      expect(EXPECTED_ROWS[id]).toBeUndefined();
    }
    expect(EXPECTED_ROWS['u_edge_since'].dayLocal).toBe('2026-11-24');
    expect(EXPECTED_ROWS['ses_cross|llm-beta'].dayLocal).toBe('2026-11-27');
    expect(EXPECTED_ROWS[REAL_INSTANT_IDS.integral].dayLocal).toBe('2026-11-27');
    expect(EXPECTED_ROWS[REAL_INSTANT_IDS.fractional].dayLocal).toBe('2026-11-26');
    expect(EXPECTED_ROWS[EPOCH_SECONDS_INSTANT_IDS.integral].dayLocal).toBe('2026-11-27');
    expect(EXPECTED_ROWS[EPOCH_SECONDS_INSTANT_IDS.fractional].dayLocal).toBe('2026-11-26');
    expect(Object.keys(EXPECTED_ROWS)).toHaveLength(19);
  });

  test('marker bait sits in the content columns only', () => {
    // A content column carries the bait; the metadata columns never do.
    expect(AGENT_FIXTURE_MARKER).toMatch(/^MK-agent-content-/);
    expect(AGENT_FIXTURE_DIRS.alphaSrc).not.toContain(AGENT_FIXTURE_MARKER);
    expect(AGENT_FIXTURE_RULE_AGENT).not.toContain(AGENT_FIXTURE_MARKER);
    expect(BAD_ROW_IDS.seconds).toBe('u_bad_seconds');
    expect(BAD_INSTANT_IDS.first).toBe('u_bad_i_first');
  });
});

/* ------------------------------------------------------------------ *
 * Task 2 verification: the US-24 REAL pins and bad-instant variants.
 * ------------------------------------------------------------------ */
describe('US-24 fixture pins and variants (task 2 smoke)', () => {
  const dir = path.join(tmpDir, 'us24-variant');

  test('the two REAL pins are physically REAL and named distinctly', () => {
    const info = writeAgentToolFixture({ dir, fileName: 'real.db' });
    expect(REAL_INSTANT_IDS).toEqual({ integral: 'u_real_integral', fractional: 'u_real_fractional' });
    expect(info.expectedTruncated).toBe(2);
    const db = new Database(info.dbPath, { readonly: true });
    try {
      const storage = (id: string): string =>
        (db
          .prepare('SELECT typeof(time_updated) AS t FROM session_model_usage WHERE id = ?')
          .get(id) as { t: string }).t;
      // Both are REAL storage, not an accident of binding: the integral one is
      // CAST(? AS REAL), so Number.isInteger would accept the wrong shape only.
      expect(storage(REAL_INSTANT_IDS.integral)).toBe('real');
      expect(storage(REAL_INSTANT_IDS.fractional)).toBe('real');
    } finally {
      db.close();
    }
  });

  test('withBadInstants writes four unresolvable preferred instants', () => {
    const info = writeAgentToolFixture({ dir, fileName: 'bad-inst.db', withBadInstants: true });
    // US-25: text, BLOB and the below-floor numeric stay unresolvable;
    // u_bad_i_seconds now resolves into the band and is window-excluded.
    expect(info.expectedUnresolved).toBe(3);
    // The canonical in-window usable count is unchanged by the skip rows.
    expect(info.inWindowRows).toBe(28);
    const db = new Database(info.dbPath, { readonly: true });
    try {
      const storage = (id: string): string =>
        (db
          .prepare('SELECT typeof(time_updated) AS t FROM session_model_usage WHERE id = ?')
          .get(id) as { t: string }).t;
      // Designator-less text, the formerly-seconds REAL fraction (now a
      // resolved row), a BLOB, and the plain below-floor number (REAL).
      expect(storage(BAD_INSTANT_IDS.text)).toBe('text');
      expect(storage(BAD_INSTANT_IDS.seconds)).toBe('real');
      expect(storage(BAD_INSTANT_IDS.blob)).toBe('blob');
      expect(storage(BAD_INSTANT_IDS.subFloor)).toBe('real');
    } finally {
      db.close();
    }
  });

  test('withFirstBadInstant puts the bad row at the lowest rowid', () => {
    const info = writeAgentToolFixture({ dir, fileName: 'first.db', withFirstBadInstant: true });
    expect(info.expectedUnresolved).toBe(1);
    const db = new Database(info.dbPath, { readonly: true });
    try {
      const first = db
        .prepare('SELECT id FROM session_model_usage ORDER BY rowid ASC LIMIT 1')
        .get() as { id: string };
      expect(first.id).toBe(BAD_INSTANT_IDS.first);
    } finally {
      db.close();
    }
  });

  test('allInstantsUnusable makes every row report expectedUnresolved rows', () => {
    const info = writeAgentToolFixture({ dir, fileName: 'all-bad.db', allInstantsUnusable: true });
    expect(info.expectedUnresolved).toBe(info.usageRows);
    expect(info.expectedUnresolved).toBeGreaterThan(0);
    expect(info.expectedTruncated).toBe(0);
    const db = new Database(info.dbPath, { readonly: true });
    try {
      const bad = db
        .prepare("SELECT COUNT(*) AS c FROM session_model_usage WHERE typeof(time_updated) = 'text'")
        .get() as { c: number };
      expect(bad.c).toBe(info.usageRows);
    } finally {
      db.close();
    }
  });
});

/* ------------------------------------------------------------------ *
 * Task 2 verification: the US-25 epoch-seconds pins and variants.
 * ------------------------------------------------------------------ */
describe('US-25 fixture pins and variants (task 2 smoke)', () => {
  const dir = path.join(tmpDir, 'us25-variant');

  test('the two epoch-seconds pins are physically REAL and named distinctly', () => {
    const info = writeAgentToolFixture({ dir, fileName: 'epoch.db' });
    expect(EPOCH_SECONDS_INSTANT_IDS).toEqual({
      integral: 'u_epoch_integral',
      fractional: 'u_epoch_fractional',
    });
    // Distinct (session, model) keys the merge cannot collapse: one session
    // (ses_epoch) but different models, plus distinct natural ids.
    const db = new Database(info.dbPath, { readonly: true });
    try {
      const storage = (id: string): string =>
        (db
          .prepare('SELECT typeof(time_updated) AS t FROM session_model_usage WHERE id = ?')
          .get(id) as { t: string }).t;
      // Both are REAL storage, not an accident of binding: CAST(? AS REAL) of
      // an integral (the wrong-reason shape Number.isInteger would accept) and
      // of a ~10-digit value carrying a fraction (the live-data shape).
      expect(storage(EPOCH_SECONDS_INSTANT_IDS.integral)).toBe('real');
      expect(storage(EPOCH_SECONDS_INSTANT_IDS.fractional)).toBe('real');
      const models = db
        .prepare('SELECT model FROM session_model_usage WHERE session_id = ?')
        .all('ses_epoch') as Array<{ model: string }>;
      expect(models.map((row) => row.model).sort()).toEqual(['llm-sigma', 'llm-tau']);
    } finally {
      db.close();
    }
  });

  test('the drift facts are derived from the written rows across all variants', () => {
    // canonical / withBadInstants / withFirstBadInstant / allInstantsUnusable
    // / allEpochSeconds.
    const canonical = writeAgentToolFixture({ dir, fileName: 'facts-canonical.db' });
    const badInstants = writeAgentToolFixture({
      dir,
      fileName: 'facts-bad-instants.db',
      withBadInstants: true,
    });
    const firstBad = writeAgentToolFixture({
      dir,
      fileName: 'facts-first-bad.db',
      withFirstBadInstant: true,
    });
    const allUnusable = writeAgentToolFixture({
      dir,
      fileName: 'facts-all-unusable.db',
      allInstantsUnusable: true,
    });
    const allSeconds = writeAgentToolFixture({
      dir,
      fileName: 'facts-all-seconds.db',
      allEpochSeconds: true,
    });
    // Two fractional rows (one per scale) are stored truncated; the two band
    // pins rescale; the whole-column variants hold the fail-closed / mirror
    // facts the design's item 2 and item 3 pin.
    expect([
      canonical.expectedTruncated,
      badInstants.expectedTruncated,
      firstBad.expectedTruncated,
      allUnusable.expectedTruncated,
      allSeconds.expectedTruncated,
    ]).toEqual([2, 2, 2, 0, 1]);
    expect([
      canonical.expectedRescaled,
      badInstants.expectedRescaled,
      firstBad.expectedRescaled,
      allUnusable.expectedRescaled,
    ]).toEqual([2, 2, 2, 0]);
    // allEpochSeconds: every yielded row is a physically REAL band value, so
    // the rescale tally equals the yielded-row count and nothing is unresolved.
    expect(allSeconds.expectedRescaled).toBe(allSeconds.expectedEvents);
    expect(allSeconds.expectedRescaled).toBeGreaterThan(0);
    expect(allSeconds.expectedUnresolved).toBe(0);
    expect([
      canonical.expectedUnresolved,
      badInstants.expectedUnresolved,
      firstBad.expectedUnresolved,
      allUnusable.expectedUnresolved,
      allSeconds.expectedUnresolved,
    ]).toEqual([0, 3, 1, allUnusable.usageRows, 0]);
  });

  test('allEpochSeconds rewrites every instant into the band as REAL', () => {
    const info = writeAgentToolFixture({ dir, fileName: 'all-epoch.db', allEpochSeconds: true });
    const db = new Database(info.dbPath, { readonly: true });
    try {
      const census = db
        .prepare(
          'SELECT typeof(time_updated) AS storage, COUNT(*) AS c FROM session_model_usage GROUP BY 1',
        )
        .all() as Array<{ storage: string; c: number }>;
      expect(census).toEqual([{ storage: 'real', c: info.usageRows }]);
      const inBand = db
        .prepare(
          'SELECT COUNT(*) AS c FROM session_model_usage WHERE time_updated >= 1000000000 AND time_updated < 100000000000',
        )
        .get() as { c: number };
      expect(inBand.c).toBe(info.usageRows);
      // The rewritten band pins keep their own scale: u_epoch_integral is the
      // same ~10-digit value it started as (resolved ms / 1000, never the raw
      // band value divided again).
      const integral = db
        .prepare('SELECT time_updated AS v FROM session_model_usage WHERE id = ?')
        .get(EPOCH_SECONDS_INSTANT_IDS.integral) as { v: number };
      expect(integral.v).toBe(1_795_716_000);
    } finally {
      db.close();
    }
  });
});

/* ------------------------------------------------------------------ */
describe('toInstantIso / toInstantParts (NFR-11 day boundaries start here)', () => {
  test('TEXT instant with a UTC designator is returned as-is', () => {
    expect(toInstantIso('2026-11-26T15:59:59Z', 'time_updated')).toBe('2026-11-26T15:59:59Z');
    expect(toInstantIso('2026-11-26T23:59:59+08:00', 'time_updated')).toBe(
      '2026-11-26T23:59:59+08:00',
    );
  });

  test('INTEGER epoch millis (number or bigint) become an ISO UTC instant', () => {
    expect(toInstantIso(ms(2026, 10, 26, 16, 0, 5), 'time_updated')).toMatch(
      /^2026-11-26T16:00:05(\.0+)?Z$/,
    );
    expect(toInstantIso(BigInt(ms(2026, 10, 26, 16, 0, 5)), 'time_updated')).toMatch(
      /^2026-11-26T16:00:05(\.0+)?Z$/,
    );
  });

  test('an epoch value below the epoch-seconds floor fails as seconds-not-milliseconds', () => {
    expect(MIN_EPOCH_MILLIS).toBe(100_000_000_000);
    // US-25: the 10⁹ … 10¹¹ band now RESOLVES as epoch seconds (see the band
    // describe below); the anti-1970 guard keeps its bite below the floor.
    expect(MIN_EPOCH_SECONDS).toBe(1_000_000_000);
    expect(() => toInstantIso(1.5, 'time_updated')).toThrow(AgentToolMapError);
    expect(() => toInstantIso(1.5, 'time_updated')).toThrow(/seconds, not milliseconds/);
    expect(() => toInstantIso(-5, 'time_updated')).toThrow(/seconds, not milliseconds/);
  });

  test('an instant without a UTC designator fails, naming the column and value type', () => {
    expect(() => toInstantIso('2026-11-26 08:00:00', 'time_updated')).toThrow(
      /time_updated: expected an ISO-8601 instant with a UTC designator/,
    );
    expect(() => toInstantIso('2026-11-26', 'time_updated')).toThrow(/time_updated/);
  });

  test('non-numeric and out-of-range instants fail loudly', () => {
    // US-24 widened the accept-set: 1.5 no longer fails as "integer epoch
    // millis"; it truncates toward zero to 1, below MIN, so it now reads as
    // seconds-not-milliseconds. Non-numeric and out-of-range values are drift.
    expect(() => toInstantIso(1.5, 'time_updated')).toThrow(/seconds, not milliseconds/);
    expect(() => toInstantIso(true, 'time_updated')).toThrow(/got boolean/);
    expect(() => toInstantIso(null, 'time_updated')).toThrow(/got null/);
    expect(() => toInstantIso(9_000_000_000_000_000, 'time_updated')).toThrow(/out of range/);
  });

  test('error text carries a value type or length, never the source value (NFR-5)', () => {
    const secret = 'do-not-echo-this-value';
    let message = '';
    try {
      toInstantIso(secret, 'time_updated');
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('string(len');
    expect(message).not.toContain(secret);
  });
});

/* ------------------------------------------------------------------ *
 * US-24: the widened parts parser (AC-1/AC-2 mapping half, AC-3 parser layer).
 * ------------------------------------------------------------------ */
describe('toInstantParts (US-24 widened accept-set)', () => {
  test('TEXT instant with a UTC designator is returned as-is, never truncated', () => {
    expect(toInstantParts('2026-11-26T15:59:59Z', 'time_updated')).toEqual({
      iso: '2026-11-26T15:59:59Z',
      truncated: false,
      rescaled: false,
    });
    expect(toInstantParts('2026-11-26T23:59:59+08:00', 'time_updated')).toEqual({
      iso: '2026-11-26T23:59:59+08:00',
      truncated: false,
      rescaled: false,
    });
  });

  test('an integral REAL (or bigint) stores its exact value with no truncation signal', () => {
    expect(toInstantParts(1_770_000_000_000, 'time_updated')).toEqual({
      iso: '2026-02-02T02:40:00.000Z',
      truncated: false,
      rescaled: false,
    });
    expect(toInstantParts(BigInt(1_770_000_000_000), 'time_updated')).toEqual({
      iso: '2026-02-02T02:40:00.000Z',
      truncated: false,
      rescaled: false,
    });
  });

  test('a fractional REAL truncates toward zero and reports the truncation', () => {
    // The exact u_real_fractional shape: +400.75 stores .400, not .401.
    const base = Date.UTC(2026, 10, 26, 15, 59, 59);
    expect(toInstantParts(base + 400.75, 'time_updated')).toEqual({
      iso: '2026-11-26T15:59:59.400Z',
      truncated: true,
      rescaled: false,
    });
    expect(toInstantParts(base + 999.999, 'time_updated')).toEqual({
      iso: '2026-11-26T15:59:59.999Z',
      truncated: true,
      rescaled: false,
    });
  });

  test('truncation is Math.trunc, not ceil: MIN + 0.4 lands exactly on MIN', () => {
    expect(toInstantParts(MIN_EPOCH_MILLIS + 0.4, 'time_updated')).toEqual({
      iso: new Date(MIN_EPOCH_MILLIS).toISOString(),
      truncated: true,
      rescaled: false,
    });
  });

  test('a value below the millisecond floor only after truncation reads as seconds (US-25 flip)', () => {
    // US-24 pinned MIN_EPOCH_MILLIS - 0.4 as unresolvable; US-25 puts the
    // 10⁹ … 10¹¹ band on the epoch-seconds path instead (see below).
    expect(toInstantParts(MIN_EPOCH_MILLIS - 0.4, 'time_updated')).toEqual({
      iso: new Date(99_999_999_999_600).toISOString(),
      truncated: false,
      rescaled: true,
    });
  });

  test('the negative side truncates toward zero, naming the type never the value', () => {
    let message = '';
    try {
      toInstantParts(-1_770_000_000.5, 'time_updated');
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/time_updated: epoch value looks like seconds, not milliseconds/);
    expect(message).toContain('got number');
    expect(message).not.toContain('1770000000.5');
  });

  test('NaN and ±Infinity are unresolvable, naming the value type', () => {
    expect(() => toInstantParts(Number.NaN, 'time_updated')).toThrow(
      /time_updated: expected finite epoch millis, got number/,
    );
    expect(() => toInstantParts(Number.POSITIVE_INFINITY, 'time_updated')).toThrow(/got number/);
    expect(() => toInstantParts(Number.NEGATIVE_INFINITY, 'time_updated')).toThrow(/got number/);
  });

  test('BLOB-shaped, boolean, null and object values fail naming the type only', () => {
    expect(() => toInstantParts(Buffer.from('not-an-instant'), 'time_updated')).toThrow(
      /time_updated: expected an ISO-8601 string or numeric epoch millis, got object/,
    );
    expect(() => toInstantParts(true, 'c')).toThrow(/got boolean/);
    expect(() => toInstantParts(null, 'c')).toThrow(/got null/);
    expect(() => toInstantParts({}, 'c')).toThrow(/got object/);
  });

  test('the toInstantIso facade delegates: same iso, same throw', () => {
    for (const value of [
      '2026-11-26T15:59:59Z',
      1_770_000_000_000,
      Date.UTC(2026, 10, 26, 15, 59, 59) + 400.75,
      BigInt(1_770_000_000_000),
    ]) {
      expect(toInstantIso(value, 'time_updated')).toBe(toInstantParts(value, 'time_updated').iso);
    }
    for (const value of [Number.NaN, 'nope', -5, true]) {
      const direct = captureThrow(() => toInstantIso(value, 'time_updated'));
      const parts = captureThrow(() => toInstantParts(value, 'time_updated'));
      expect(direct).toBe(parts);
    }
  });
});

/* ------------------------------------------------------------------ *
 * US-25: the epoch-seconds band (AC-1, decisions D-1/D-2/D-3).
 * ------------------------------------------------------------------ */
describe('toInstantParts (US-25 epoch-seconds band)', () => {
  test('exactly MIN_EPOCH_SECONDS rescales; one below still throws', () => {
    expect(MIN_EPOCH_SECONDS).toBe(1_000_000_000);
    expect(toInstantParts(1_000_000_000, 'time_updated')).toEqual({
      iso: '2001-09-09T01:46:40.000Z',
      truncated: false,
      rescaled: true,
    });
    expect(() => toInstantParts(999_999_999, 'time_updated')).toThrow(
      /seconds, not milliseconds/,
    );
    // The throw names the column and the value TYPE only (NFR-5).
    let message = '';
    try {
      toInstantParts(999_999_999, 'time_updated');
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('got number');
    expect(message).not.toContain('999999999');
  });

  test('MIN_EPOCH_MILLIS-minus-δ rescales; exactly MIN_EPOCH_MILLIS takes the millisecond path', () => {
    expect(toInstantParts(MIN_EPOCH_MILLIS - 0.4, 'time_updated')).toEqual({
      iso: new Date(99_999_999_999_600).toISOString(),
      truncated: false,
      rescaled: true,
    });
    // Half-open at the top (D-3): the millisecond path is untouched at exactly
    // MIN_EPOCH_MILLIS, rescaled false.
    expect(toInstantParts(MIN_EPOCH_MILLIS, 'time_updated')).toEqual({
      iso: '1973-03-03T09:46:40.000Z',
      truncated: false,
      rescaled: false,
    });
  });

  test('the band test is signed: −2 × 10⁹ stays outside the band and throws', () => {
    expect(() => toInstantParts(-2_000_000_000, 'time_updated')).toThrow(
      /seconds, not milliseconds/,
    );
    expect(() => toInstantParts(-1_770_000_000.5, 'time_updated')).toThrow(
      /seconds, not milliseconds/,
    );
  });

  test('a bigint band value converts numerically first, as the merged parser does', () => {
    expect(toInstantParts(BigInt(1_795_716_000), 'time_updated')).toEqual({
      iso: '2026-11-26T18:00:00.000Z',
      truncated: false,
      rescaled: true,
    });
  });

  test('the D-1 flag pairs: rescale counts, truncation only for a lost fraction', () => {
    // Integral band value: the scale loses nothing — rescale signal only.
    expect(toInstantParts(1_795_716_000, 'time_updated')).toEqual({
      iso: '2026-11-26T18:00:00.000Z',
      truncated: false,
      rescaled: true,
    });
    // The live-data shape: a fraction — rescaled AND truncated.
    expect(toInstantParts(1_795_708_799.4007, 'time_updated')).toEqual({
      iso: '2026-11-26T15:59:59.400Z',
      truncated: true,
      rescaled: true,
    });
    // Deliberately pinned corollary: 1_770_000_000.5 × 1000 is exact, so this
    // row is rescaled WITHOUT being truncated — the two signals are independent.
    expect(toInstantParts(1_770_000_000.5, 'time_updated')).toEqual({
      iso: '2026-02-02T02:40:00.500Z',
      truncated: false,
      rescaled: true,
    });
  });

  test('scale-then-trunc is the contract: trunc-then-scale would store a different millisecond', () => {
    const parts = toInstantParts(1_795_708_799.4007, 'time_updated');
    // scale-then-trunc keeps the fraction the live rows carry …
    expect(parts.iso).toBe('2026-11-26T15:59:59.400Z');
    // … while trunc-then-scale (Math.trunc(v) × 1000) would discard it first.
    expect(parts.iso).not.toBe(new Date(Math.trunc(1_795_708_799.4007) * 1000).toISOString());
    expect(new Date(Math.trunc(1_795_708_799.4007) * 1000).toISOString()).toBe(
      '2026-11-26T15:59:59.000Z',
    );
  });

  test('a rescaled seconds value within ±1 s of the Asia/Singapore boundary keeps its day_local', () => {
    // The fractional band pin's instant sits 0.6 s BEFORE the boundary that
    // starts local 2026-11-27 (2026-11-26T16:00:00Z): a rounding-up parser
    // would visibly flip the day (NFR-11, the US-24 millisecond-pins' position
    // re-pinned at the seconds scale).
    const before = toInstantParts(1_795_708_799.4007, 'time_updated').iso;
    expect(before).toBe('2026-11-26T15:59:59.400Z');
    expect(toDayLocal(before, 'Asia/Singapore')).toBe('2026-11-26');
    expect(toDayLocal('2026-11-26T16:00:00Z', 'Asia/Singapore')).toBe('2026-11-27');
    // The integral band pin stores 2026-11-26T18:00:00.000Z: two hours past
    // local midnight, pinning the no-fraction-lost case on the next day.
    expect(toDayLocal(toInstantParts(1_795_716_000, 'time_updated').iso, 'Asia/Singapore')).toBe(
      '2026-11-27',
    );
  });
});

describe('resolveInstantParts (presence-preference, no silent sibling fallback)', () => {
  test('prefers timeUpdated and reports its truncation', () => {
    const parts = resolveInstantParts({
      timeUpdated: Date.UTC(2026, 10, 26, 15, 59, 59) + 400.75,
      timeCreated: '2026-11-26T15:00:00Z',
    });
    expect(parts).toEqual({ iso: '2026-11-26T15:59:59.400Z', truncated: true, rescaled: false });
  });

  test('falls back to timeCreated only when timeUpdated is ABSENT', () => {
    expect(resolveInstantParts({ timeUpdated: null, timeCreated: '2026-11-26T04:00:00Z' })).toEqual({
      iso: '2026-11-26T04:00:00Z',
      truncated: false,
      rescaled: false,
    });
    expect(resolveInstantParts({ timeCreated: '2026-11-26T04:00:00Z' }).iso).toBe(
      '2026-11-26T04:00:00Z',
    );
  });

  test('a present-but-unresolvable timeUpdated skips the row, never the sibling value', () => {
    // The preferred column is the row's stated last activity: silently
    // importing timeCreated here would move the row to a day it never was on.
    const row = { timeUpdated: '2026-11-26 11:00:00', timeCreated: '2026-11-26T11:00:00Z' };
    expect(() => resolveInstantParts(row)).toThrow(
      /time_updated: expected an ISO-8601 instant with a UTC designator/,
    );
    expect(() => resolveInstant(row)).toThrow(/time_updated/);
  });

  test('no instant at all fails, naming the row', () => {
    expect(() => resolveInstantParts({ id: 'r1' })).toThrow(/r1: no instant/);
    expect(() => resolveInstantParts({ id: 'r1', timeUpdated: null, timeCreated: null })).toThrow(
      /no instant/,
    );
  });

  test('the resolveInstant facade delegates to the parts API', () => {
    const row: UsageRow = { timeUpdated: 1_770_000_000_000, timeCreated: null };
    expect(resolveInstant(row)).toBe(resolveInstantParts(row).iso);
  });
});

describe('describeInstantValue (types only, for the fail-closed error)', () => {
  test('names the preferred instant value TYPE, never the value', () => {
    expect(describeInstantValue({ timeUpdated: '2026-11-26 11:00:00 do-not-echo' })).toBe(
      'string(len 31)',
    );
    expect(describeInstantValue({ timeUpdated: 1_770_000_000.5 })).toBe('number');
    expect(describeInstantValue({ timeUpdated: Buffer.from('x') })).toBe('object');
    // Preference is presence-based: falls to timeCreated exactly like the parser.
    expect(describeInstantValue({ timeUpdated: null, timeCreated: 5 })).toBe('number');
    expect(describeInstantValue({})).toBe('absent');
  });
});

describe('resolveInstant', () => {
  test('prefers the last activity over the first', () => {
    expect(resolveInstant(row({ timeUpdated: '2026-11-26T05:00:00Z' }))).toBe(
      '2026-11-26T05:00:00Z',
    );
  });

  test('falls back to time_created when time_updated is absent', () => {
    expect(resolveInstant(row({ timeUpdated: null, timeCreated: '2026-11-26T04:00:00Z' }))).toBe(
      '2026-11-26T04:00:00Z',
    );
  });

  test('no instant at all fails, naming the row', () => {
    expect(() => resolveInstant(row({ timeUpdated: null, timeCreated: null }))).toThrow(
      /no instant/,
    );
  });
});

describe('readNonNegativeInt and resolveTokens', () => {
  test('NULL means absent, integers pass, bigints pass', () => {
    expect(readNonNegativeInt(null, 'input_tokens', 'r')).toBeNull();
    expect(readNonNegativeInt(undefined, 'input_tokens', 'r')).toBeNull();
    expect(readNonNegativeInt(42, 'input_tokens', 'r')).toBe(42);
    expect(readNonNegativeInt(BigInt(4_000_000_000_000), 'input_tokens', 'r')).toBe(4_000_000_000_000);
  });

  test('REAL, negative, string and boolean token values fail naming the column and type', () => {
    expect(() => readNonNegativeInt(1.5, 'input_tokens', 'r1')).toThrow(
      /r1: input_tokens must be an integer >= 0, got number/,
    );
    expect(() => readNonNegativeInt(-1, 'output_tokens', 'r1')).toThrow(/output_tokens/);
    expect(() => readNonNegativeInt('12', 'output_tokens', 'r1')).toThrow(/got string\(len 2\)/);
    expect(() => readNonNegativeInt(false, 'request_count', 'r1')).toThrow(/got boolean/);
  });

  test('the cache and reasoning breakdowns are NEVER added to a total', () => {
    expect(
      resolveTokens(
        row({ inputTokens: 100, cachedInput: 60, reasoningInput: 20, outputTokens: 40 }),
        'u_breakdown',
      ),
    ).toEqual({ input: 100, output: 40 });
  });

  test('a NULL total is 0 even with breakdown figures present', () => {
    expect(
      resolveTokens(
        row({ inputTokens: null, cachedInput: 60, reasoningInput: 20, outputTokens: 40 }),
        'u_breakdown_only',
      ),
    ).toEqual({ input: 0, output: 40 });
    expect(
      resolveTokens(
        row({ inputTokens: null, cachedInput: null, reasoningInput: null, outputTokens: null }),
        'r',
      ),
    ).toEqual({ input: 0, output: 0 });
  });

  test('a bad breakdown value is still refused (drift is never silent)', () => {
    expect(() =>
      resolveTokens(row({ inputTokens: 10, cachedInput: 1.5 }), 'r'),
    ).toThrow(/cached_input_tokens must be an integer >= 0/);
    expect(() =>
      resolveTokens(row({ inputTokens: 10, reasoningInput: 'many' }), 'r'),
    ).toThrow(/reasoning_input_tokens must be an integer >= 0/);
  });
});

describe('resolvePromptCount', () => {
  test('the count column value wins', () => {
    expect(resolvePromptCount(row({ requestCount: 7 }), 'u_count')).toEqual({
      promptCount: 7,
      defaulted: false,
    });
  });

  test('absent count defaults to 1 and reports the default', () => {
    expect(resolvePromptCount(row({ requestCount: null }), 'u_nocount')).toEqual({
      promptCount: 1,
      defaulted: true,
    });
    expect(resolvePromptCount(row({ requestCount: undefined }), 'u_nocount')).toEqual({
      promptCount: 1,
      defaulted: true,
    });
  });

  test('a bad count value fails rather than defaulting', () => {
    expect(() => resolvePromptCount(row({ requestCount: 'many' }), 'r1')).toThrow(
      /request_count must be an integer >= 0/,
    );
  });
});

describe('resolveModel (US-23 plus provider join plus brace guard)', () => {
  test('a plain name is stored as given', () => {
    expect(resolveModel(row({ model: 'llm-alpha', provider: null }))).toBe('llm-alpha');
  });

  test('a plain name without a slash gains the provider prefix', () => {
    expect(resolveModel(row({ model: 'llm-x', provider: 'acme' }))).toBe('acme/llm-x');
  });

  test('a plain name that already carries a provider is left alone', () => {
    expect(resolveModel(row({ model: 'vend/llm-y', provider: 'acme' }))).toBe('vend/llm-y');
  });

  test('a JSON descriptor string becomes provider/id', () => {
    expect(resolveModel(row({ model: '{"id":"llm-y","providerID":"vend"}', provider: null }))).toBe(
      'vend/llm-y',
    );
  });

  test('an unusable descriptor becomes the fixed fallback and keeps no braces', () => {
    const marker = AGENT_FIXTURE_MARKER;
    const bad = resolveModel(row({ model: `{"id":"llm-y","note":"${marker}`, provider: null }));
    expect(bad).toBe('unknown');
    expect(bad).not.toContain(marker);
    expect(bad).not.toMatch(/[{}]/);
  });

  test('a numeric model value is drift and becomes the fixed fallback', () => {
    expect(resolveModel(row({ model: 42, provider: null }))).toBe('unknown');
  });

  test('a row with no model at all is skipped, not defaulted', () => {
    expect(resolveModel(row({ model: null }))).toBeNull();
    expect(resolveModel(row({ model: undefined }))).toBeNull();
    expect(resolveModel(row({ model: '   ' }))).toBeNull();
  });

  test('the brace guard catches any residue before it could be stored', () => {
    expect(resolveModel(row({ model: 'weird{name}', provider: null }))).toBe('unknown');
  });
});

describe('toMetadata', () => {
  test('exactly the allow-list keys whose value is a non-empty trimmed string', () => {
    const metadata = toMetadata(
      row({ task: ' review/testing ' }),
      {
        directory: ' /fixture/projects/alpha ',
        repository: 'fixture-repo-alpha',
        source: 'cli',
        profile: 'default',
        agent: AGENT_FIXTURE_RULE_AGENT,
        tools: 'edit,read',
      },
    );
    expect(Object.keys(metadata).sort()).toEqual([
      'agent',
      'directory',
      'profile',
      'repository',
      'source',
      'task',
      'tools',
    ]);
    expect(metadata.directory).toBe('/fixture/projects/alpha');
    expect(metadata.task).toBe('review/testing');
  });

  test('absent, blank and non-string values omit the key', () => {
    const metadata = toMetadata(row({ task: '   ' }), {
      directory: null,
      repository: undefined,
      source: 7,
      profile: '',
      agent: '  ',
      tools: 'edit',
    });
    expect(metadata).toEqual({ tools: 'edit' });
  });

  test('no command or title key is ever invented', () => {
    const metadata = toMetadata(row({ task: 'internal-mode-7' }), {});
    expect(Object.keys(metadata)).not.toContain('command');
    expect(Object.keys(metadata)).not.toContain('title');
    expect(Object.keys(metadata)).toEqual(['task']);
    expect(toMetadata(row(), {})).toEqual({});
  });
});

describe('resolveTaskType (AC-6)', () => {
  test('the ADR-4 rules keep authority over the task column', () => {
    const metadata = {
      task: 'Review/testing',
      agent: AGENT_FIXTURE_RULE_AGENT,
      directory: AGENT_FIXTURE_DIRS.alphaSrc,
    };
    // Rule 6/12 match on agent+directory, so classify decided and no preset is set.
    expect(resolveTaskType(metadata, 'Review/testing', config)).toEqual({});
  });

  test('a task value naming a configured member gains the config spelling', () => {
    expect(resolveTaskType({}, ' coding/implementation ', config)).toEqual({
      taskType: 'Coding/implementation',
    });
    expect(resolveTaskType({}, 'REVIEW/TESTING', config)).toEqual({
      taskType: 'Review/testing',
    });
    expect(resolveTaskType({}, 'uncategorised', config)).toEqual({
      taskType: 'Uncategorised',
    });
  });

  test('a task value outside the configured list sets nothing (FR-14)', () => {
    expect(resolveTaskType({}, 'internal-mode-7', config)).toEqual({});
    expect(resolveTaskType({}, '', config)).toEqual({});
    expect(resolveTaskType({}, null, config)).toEqual({});
    expect(resolveTaskType({}, 42, config)).toEqual({});
  });
});

describe('deriveSourceId (ADR-3)', () => {
  test('the id is derived: plus 32 hex characters', () => {
    const id = deriveSourceId('ses_dup', 'llm-epsilon');
    expect(id).toMatch(/^derived:[0-9a-f]{32}$/);
  });

  test('the same session and model always yield the same id', () => {
    expect(deriveSourceId('ses_dup', 'llm-epsilon')).toBe(deriveSourceId('ses_dup', 'llm-epsilon'));
  });

  test('session or model differences change the id', () => {
    expect(deriveSourceId('ses_dup', 'llm-epsilon')).not.toBe(deriveSourceId('ses_dup', 'llm-zeta'));
    expect(deriveSourceId('ses_dup', 'llm-epsilon')).not.toBe(deriveSourceId('ses_cross', 'llm-epsilon'));
  });

  test('the tool name is part of the basis', () => {
    expect(deriveSourceId('ses_dup', 'llm-epsilon')).not.toBe(
      deriveSourceId(`${AGENT_TOOL}|ses_dup`, 'llm-epsilon'),
    );
  });
});

/* ------------------------------------------------------------------ *
 * US-26: the widened derived-id basis (AC-4's unit half) and the fold.
 * ------------------------------------------------------------------ */
describe('deriveGrainSegment (US-26 basis normalization)', () => {
  test('a usable string is returned trimmed and lower-cased', () => {
    expect(deriveGrainSegment('prov-a')).toBe('prov-a');
    expect(deriveGrainSegment('  Prov-A  ')).toBe('prov-a');
    expect(deriveGrainSegment('\tMODE-A\n')).toBe('mode-a');
    expect(deriveGrainSegment(' MiXeD Case ')).toBe('mixed case');
  });

  test('case and padding drift keeps one identity (the drift-absorption rule)', () => {
    expect(deriveGrainSegment(' Prov-A ')).toBe(deriveGrainSegment('prov-a'));
    expect(deriveGrainSegment('PROV-A')).toBe(deriveGrainSegment('prov-a'));
    expect(deriveGrainSegment('mode-A')).toBe(deriveGrainSegment(' MODE-a '));
  });

  test('NULL, empty and whitespace-only values return null (imported with the column omitted)', () => {
    expect(deriveGrainSegment(null)).toBeNull();
    expect(deriveGrainSegment(undefined)).toBeNull();
    expect(deriveGrainSegment('')).toBeNull();
    expect(deriveGrainSegment('   ')).toBeNull();
    expect(deriveGrainSegment('\t\n ')).toBeNull();
  });

  test('a non-string is never String()-coerced: number, bigint, BLOB, boolean, object → null', () => {
    // The anti-coercion trio: a number 7, a bigint 7n and the text '7' must not
    // share a segment, and BLOB bytes may never reach a hash input.
    expect(deriveGrainSegment(7)).toBeNull();
    expect(deriveGrainSegment(7.5)).toBeNull();
    expect(deriveGrainSegment(BigInt(7))).toBeNull();
    expect(deriveGrainSegment(Buffer.from('prov-a'))).toBeNull();
    expect(deriveGrainSegment(true)).toBeNull();
    expect(deriveGrainSegment(false)).toBeNull();
    expect(deriveGrainSegment({ billing: 'prov-a' })).toBeNull();
    expect(deriveGrainSegment(['prov-a'])).toBeNull();
    expect(deriveGrainSegment(Symbol('prov-a'))).toBeNull();
    // A non-string never equals any string's segment, not even its own text.
    expect(deriveGrainSegment(7)).not.toBe(deriveGrainSegment('7'));
    expect(deriveGrainSegment(BigInt(7))).not.toBe(deriveGrainSegment('7'));
    expect(deriveGrainSegment(Buffer.from('prov-a'))).not.toBe(deriveGrainSegment('prov-a'));
  });
});

describe('deriveSourceId (US-26 widened basis, AC-4 unit half)', () => {
  const base = 'ses_grain_probe';
  const modelOf = 'acme/llm-omega';

  /** Independent recomputation of the documented hash (the test must not reuse the module). */
  function mergedHash(basis: string): string {
    return `derived:${crypto.createHash('sha256').update(basis, 'utf8').digest('hex').slice(0, 32)}`;
  }

  test('a row with no usable segment hashes the exact merged 3-part string (AC-6 compat pin)', () => {
    // The literal is the merged US-17/24/25 id of this (session, model) pair,
    // pinned independently of the module under test.
    const sessionId = 'ses_dup';
    const model = 'llm-epsilon';
    const mergedLiteral = 'derived:754428eddaf711e79ed0bc8df26a1cb2';
    expect(deriveSourceId(sessionId, model)).toBe(mergedLiteral);
    expect(deriveSourceId(sessionId, model, {})).toBe(mergedLiteral);
    expect(deriveSourceId(sessionId, model, { billing: undefined, task: undefined })).toBe(
      mergedLiteral,
    );
    // An unusable basis value omits its segment, so it too keeps the merged id.
    expect(deriveSourceId(sessionId, model, { billing: null, task: null })).toBe(mergedLiteral);
    expect(deriveSourceId(sessionId, model, { billing: '  ', task: 7 })).toBe(mergedLiteral);
    expect(deriveSourceId(sessionId, model)).toBe(mergedHash(`${AGENT_TOOL}|${sessionId}|${model}`));
  });

  test('the segments are appended in the fixed order b= then t=', () => {
    const extra: GrainExtra = { billing: 'prov-a', task: 'mode-a' };
    expect(deriveSourceId(base, modelOf, extra)).toBe(
      mergedHash(`${AGENT_TOOL}|${base}|${modelOf}|b=prov-a|t=mode-a`),
    );
    // Object-key order cannot reorder the basis: the labels fix the position.
    expect(deriveSourceId(base, modelOf, { task: 'mode-a', billing: 'prov-a' })).toBe(
      deriveSourceId(base, modelOf, extra),
    );
    // One segment alone keeps its own label in front of the model-only basis.
    expect(deriveSourceId(base, modelOf, { billing: 'prov-a' })).toBe(
      mergedHash(`${AGENT_TOOL}|${base}|${modelOf}|b=prov-a`),
    );
    expect(deriveSourceId(base, modelOf, { task: 'mode-a' })).toBe(
      mergedHash(`${AGENT_TOOL}|${base}|${modelOf}|t=mode-a`),
    );
    // t= alone is not the same as b= alone.
    expect(deriveSourceId(base, modelOf, { task: 'mode-a' })).not.toBe(
      deriveSourceId(base, modelOf, { billing: 'mode-a' }),
    );
  });

  test('a billing value and a task value that look alike hash apart (labelled segments)', () => {
    expect(deriveSourceId(base, modelOf, { billing: 'x' })).not.toBe(
      deriveSourceId(base, modelOf, { task: 'x' }),
    );
    expect(deriveSourceId(base, modelOf, { billing: 'prov-a', task: 'prov-a' })).not.toBe(
      deriveSourceId(base, modelOf, { billing: 'prov-a', task: 'mode-a' }),
    );
    // And a labelled segment never equals the bare segment, nor a joined pair.
    expect(deriveSourceId(base, modelOf, { billing: 'x' })).not.toBe(
      deriveSourceId(base, modelOf, { billing: 'b=x' }),
    );
    expect(deriveSourceId(base, modelOf, { billing: 'a', task: 'b' })).not.toBe(
      deriveSourceId(base, modelOf, { billing: 'a|b' }),
    );
  });

  test('same-basis quadruples: identical basis → identical id (stability half of AC-4)', () => {
    const quadruples: Array<[GrainExtra, GrainExtra]> = [
      [{ billing: 'prov-a', task: 'mode-a' }, { billing: 'PROV-A', task: ' Mode-A ' }],
      [{ billing: 'prov-a', task: null }, { billing: 'prov-a ', task: undefined }],
      [{ billing: null, task: 'mode-b' }, { billing: Buffer.from('x'), task: 'MODE-B' }],
      [{ billing: null, task: null }, { billing: 7, task: true }],
    ];
    for (const [left, right] of quadruples) {
      expect(deriveSourceId(base, modelOf, left)).toBe(deriveSourceId(base, modelOf, right));
    }
  });

  test('same-basis quadruples: distinct basis → distinct id (distinctness half of AC-4)', () => {
    const basis: GrainExtra[] = [
      { billing: 'prov-a', task: 'mode-a' },
      { billing: 'prov-a', task: 'mode-b' },
      { billing: 'prov-b', task: 'mode-a' },
      { billing: 'prov-b', task: 'mode-b' },
      { billing: null, task: null },
    ];
    const ids = basis.map((extra) => deriveSourceId(base, modelOf, extra));
    expect(new Set(ids).size).toBe(ids.length);
    // The all-NULL basis is the segment-free one, so it keeps the merged-grain
    // id; the four segment-carrying bases are all distinct from it.
    const segmentFree = deriveSourceId(base, modelOf);
    expect(ids[4]).toBe(segmentFree);
    expect(ids.slice(0, 4)).not.toContain(segmentFree);
    // Every pair of the fixture's five-row grain is a distinct basis.
    for (const [index, left] of ids.entries()) {
      for (const [other, right] of ids.entries()) {
        if (index !== other) {
          expect(left).not.toBe(right);
        }
      }
    }
  });

  test('one same-basis pair never collides across different sessions or models', () => {
    const extra: GrainExtra = { billing: 'prov-a', task: 'mode-a' };
    expect(deriveSourceId('ses_a', 'acme/llm-omega', extra)).not.toBe(
      deriveSourceId('ses_b', 'acme/llm-omega', extra),
    );
    expect(deriveSourceId('ses_a', 'acme/llm-omega', extra)).not.toBe(
      deriveSourceId('ses_a', 'acme/llm-omega2', extra),
    );
    // A row whose basis is a session-or-model looking string stays distinct too.
    expect(deriveSourceId('ses_a', 'acme/llm-omega', { billing: 'ses_b' })).not.toBe(
      deriveSourceId('ses_a', 'acme/llm-omega', { task: 'ses_b' }),
    );
  });

  test('the basis excludes tokens, counters and instants (the growing-row rule, FR-17)', () => {
    // Same basis, whatever the record's token/instant fields later become.
    const first = deriveSourceId(base, modelOf, { billing: 'prov-a', task: 'mode-a' });
    const second = deriveSourceId(base, modelOf, { billing: 'prov-a', task: 'mode-a' });
    expect(first).toBe(second);
  });
});

describe('foldMapped (US-26 aggregation fold, decision D-G4)', () => {
  /** Build a MappedRow through the real mapper, then override what a test needs. */
  function mapped(overrides: {
    record?: Partial<RawUsageRecord>;
    straddlesMidnight?: boolean;
    usedPromptCountDefault?: boolean;
    instantTruncated?: boolean;
    instantRescaled?: boolean;
  } = {}): MappedRow {
    const base = mapRow(
      {
        id: null,
        sessionId: 'ses_fold_probe',
        model: 'acme/llm-omega',
        inputTokens: 10,
        cachedInput: null,
        reasoningInput: null,
        outputTokens: 20,
        requestCount: 1,
        timeCreated: '2026-11-26T05:00:00Z',
        timeUpdated: '2026-11-26T05:30:00Z',
      },
      { directory: AGENT_FIXTURE_DIRS.delta },
      config,
    );
    if (base === null) {
      throw new Error('expected the probe row to map');
    }
    return {
      record: { ...base.record, ...overrides.record },
      straddlesMidnight: overrides.straddlesMidnight ?? base.straddlesMidnight,
      usedPromptCountDefault: overrides.usedPromptCountDefault ?? base.usedPromptCountDefault,
      instantTruncated: overrides.instantTruncated ?? base.instantTruncated,
      instantRescaled: overrides.instantRescaled ?? base.instantRescaled,
    };
  }

  test('the tokens of both rows are SUMMED — no row loses its tokens (AC-1 rule layer)', () => {
    const target = mapped({ record: { inputTokens: 110, outputTokens: 210 } });
    const incoming = mapped({ record: { inputTokens: 120, outputTokens: 220 } });
    const folded = foldMapped(target, incoming);
    expect(folded.record.inputTokens).toBe(230);
    expect(folded.record.outputTokens).toBe(430);
    // Four rows fold by running the fold over the stream, rowid order.
    let running = mapped({ record: { inputTokens: 10, outputTokens: 20 } });
    for (const [input, output] of [[1, 2], [3, 4], [5, 6]] as Array<[number, number]>) {
      running = foldMapped(running, mapped({ record: { inputTokens: input, outputTokens: output } }));
    }
    expect({ in: running.record.inputTokens, out: running.record.outputTokens }).toEqual({
      in: 19,
      out: 32,
    });
  });

  test('the later instant wins, whichever side it sits on, and mixed offsets compare correctly', () => {
    const early = mapped({ record: { occurredAtUtc: '2026-11-26T05:30:00Z' } });
    const late = mapped({ record: { occurredAtUtc: '2026-11-26T06:00:00Z' } });
    expect(foldMapped(early, late).record.occurredAtUtc).toBe('2026-11-26T06:00:00Z');
    // Reversed argument order yields the same instant (order-independent fold).
    expect(foldMapped(late, early).record.occurredAtUtc).toBe('2026-11-26T06:00:00Z');
    // Mixed-offset ISO text is compared by instant, not by text: +08:00 local
    // 14:30 is 06:30Z, later than both Z rows, whichever side it is passed on.
    const offsetLater = mapped({ record: { occurredAtUtc: '2026-11-26T14:30:00+08:00' } });
    expect(foldMapped(early, offsetLater).record.occurredAtUtc).toBe('2026-11-26T14:30:00+08:00');
    expect(foldMapped(offsetLater, early).record.occurredAtUtc).toBe('2026-11-26T14:30:00+08:00');
    // +08:00 local 13:00 is 05:00Z, earlier than both.
    const offsetEarlier = mapped({ record: { occurredAtUtc: '2026-11-26T13:00:00+08:00' } });
    expect(foldMapped(offsetEarlier, early).record.occurredAtUtc).toBe('2026-11-26T05:30:00Z');
    expect(foldMapped(early, offsetEarlier).record.occurredAtUtc).toBe('2026-11-26T05:30:00Z');
    // Two spellings of ONE instant (05:30Z == local 13:30+08:00) stay one
    // instant in either order, so a fold can never invent a later local day.
    const sameInstantOtherOffset = mapped({ record: { occurredAtUtc: '2026-11-26T13:30:00+08:00' } });
    expect(Date.parse(foldMapped(early, sameInstantOtherOffset).record.occurredAtUtc)).toBe(
      Date.parse('2026-11-26T05:30:00Z'),
    );
    expect(Date.parse(foldMapped(sameInstantOtherOffset, early).record.occurredAtUtc)).toBe(
      Date.parse('2026-11-26T05:30:00Z'),
    );
    // The instant the fold stores is text of the LATER row, unchanged.
    expect(foldMapped(early, late).record.occurredAtUtc).toBe(late.record.occurredAtUtc);
  });

  test('metadata and the preset task type come from the last row read, prompt_count is SUMMED', () => {
    const target = mapped({
      record: {
        promptCount: 1,
        metadata: { task: 'mode-a' },
        taskType: 'Uncategorised',
      },
    });
    const incoming = mapped({
      record: {
        promptCount: 5,
        metadata: { task: 'mode-b', directory: AGENT_FIXTURE_DIRS.beta },
        taskType: 'Planning/design',
      },
    });
    const folded = foldMapped(target, incoming);
    // US-27: prompt_count is summed across the folded rows, like the tokens.
    expect(folded.record.promptCount).toBe(6); // 1 + 5
    expect(folded.record.metadata).toEqual({ task: 'mode-b', directory: AGENT_FIXTURE_DIRS.beta });
    expect(folded.record.taskType).toBe('Planning/design');
    // Reversed: metadata and the preset still come from the other row, and the
    // prompt sum is order-independent (5 + 1).
    const reversed = foldMapped(incoming, target);
    expect(reversed.record.promptCount).toBe(6); // 5 + 1
    expect(reversed.record.metadata).toEqual({ task: 'mode-a' });
    expect(reversed.record.taskType).toBe('Uncategorised');
  });

  test('a NULL-count row contributes its documented 1 to the summed prompt_count (US-27)', () => {
    // Both rows go through the real mapper so the default 1 comes from
    // resolvePromptCount's documented NULL rule, not from a hand-set override.
    const probe = (requestCount: unknown): MappedRow => {
      const base = mapRow(
        {
          id: null,
          sessionId: 'ses_fold_probe',
          model: 'acme/llm-omega',
          inputTokens: 10,
          cachedInput: null,
          reasoningInput: null,
          outputTokens: 20,
          requestCount,
          timeCreated: '2026-11-26T05:00:00Z',
          timeUpdated: '2026-11-26T05:30:00Z',
        },
        { directory: AGENT_FIXTURE_DIRS.delta },
        config,
      );
      if (base === null) {
        throw new Error('expected the probe row to map');
      }
      return base;
    };
    const nullCount = probe(null);
    const valued = probe(4);
    expect(nullCount.usedPromptCountDefault).toBe(true);
    expect(valued.usedPromptCountDefault).toBe(false);
    // One full basis (same session and model, no segments): the fold is legal.
    expect(nullCount.record.sourceId).toBe(valued.record.sourceId);
    const folded = foldMapped(nullCount, valued);
    expect(folded.record.promptCount).toBe(5); // 1 (documented NULL default) + 4
    expect(folded.usedPromptCountDefault).toBe(true); // OR-ed across the two rows
    // The sum is order-independent and the flag ORs in both directions.
    const reversed = foldMapped(valued, nullCount);
    expect(reversed.record.promptCount).toBe(5); // 4 + 1
    expect(reversed.usedPromptCountDefault).toBe(true);
    // Neither input record was mutated by the fold.
    expect(nullCount.record.promptCount).toBe(1);
    expect(valued.record.promptCount).toBe(4);
  });

  test('an unset preset on the last row falls back to the target\'s own task type', () => {
    const target = mapped({ record: { taskType: 'Review/testing' } });
    const incoming = mapped({ record: {} });
    expect(incoming.record.taskType).toBeUndefined();
    expect(foldMapped(target, incoming).record.taskType).toBe('Review/testing');
    // And when neither row has one, the key stays absent (never an empty string).
    const neither = foldMapped(mapped({ record: {} }), mapped({ record: {} }));
    expect('taskType' in neither.record).toBe(false);
  });

  test('the four drift booleans are OR-ed across the two rows', () => {
    const flags = ['straddlesMidnight', 'usedPromptCountDefault', 'instantTruncated', 'instantRescaled'] as const;
    for (const flag of flags) {
      const onTarget = { [flag]: true } as Record<(typeof flags)[number], boolean>;
      const onIncoming = { [flag]: true } as Record<(typeof flags)[number], boolean>;
      // true on either side → true; false on both → false.
      expect(foldMapped(mapped(onTarget), mapped({}))[flag]).toBe(true);
      expect(foldMapped(mapped({}), mapped(onIncoming))[flag]).toBe(true);
      // Reversed argument order gives the same answer.
      expect(foldMapped(mapped({}), mapped(onTarget))[flag]).toBe(true);
      expect(foldMapped(mapped(onIncoming), mapped({}))[flag]).toBe(true);
    }
    expect([
      foldMapped(mapped({}), mapped({})).straddlesMidnight,
      foldMapped(mapped({}), mapped({})).usedPromptCountDefault,
      foldMapped(mapped({}), mapped({})).instantTruncated,
      foldMapped(mapped({}), mapped({})).instantRescaled,
    ]).toEqual([false, false, false, false]);
  });

  test('a row with no preset and no signals folds into one plain Uncategorised event', () => {
    // The ses_dup shape: same basis, one row earlier, one later.
    const first = mapped({
      record: {
        sourceId: deriveSourceId('ses_dup', 'llm-epsilon'),
        inputTokens: 10,
        outputTokens: 20,
        promptCount: 1,
        model: 'llm-epsilon',
        occurredAtUtc: '2026-11-26T05:30:00Z',
        metadata: { task: `internal-${AGENT_FIXTURE_MARKER}-mode` },
      },
    });
    const second = mapped({
      record: {
        sourceId: deriveSourceId('ses_dup', 'llm-epsilon'),
        inputTokens: 80,
        outputTokens: 90,
        promptCount: 5,
        model: 'llm-epsilon',
        occurredAtUtc: '2026-11-26T06:00:00Z',
        metadata: { task: `internal-${AGENT_FIXTURE_MARKER}-mode` },
      },
    });
    const folded = foldMapped(first, second);
    expect({
      inputTokens: folded.record.inputTokens,
      outputTokens: folded.record.outputTokens,
      promptCount: folded.record.promptCount,
      model: folded.record.model,
      occurredAtUtc: folded.record.occurredAtUtc,
      sourceId: folded.record.sourceId,
    }).toEqual({
      inputTokens: 90,
      outputTokens: 110,
      // US-27: the fold sums the count-column values (1 + 5); last-read was 5.
      promptCount: 6,
      model: 'llm-epsilon',
      occurredAtUtc: '2026-11-26T06:00:00Z',
      sourceId: deriveSourceId('ses_dup', 'llm-epsilon'),
    });
  });

  test('neither input is mutated: a NEW record object comes back (freeze-style check)', () => {
    const target = mapped({ record: { inputTokens: 10, outputTokens: 20, promptCount: 1 } });
    const incoming = mapped({
      record: {
        inputTokens: 80,
        outputTokens: 90,
        promptCount: 5,
        taskType: 'Planning/design',
        occurredAtUtc: '2026-11-26T06:00:00Z',
      },
      instantTruncated: true,
    });
    Object.freeze(target.record);
    Object.freeze(target);
    Object.freeze(incoming.record);
    Object.freeze(incoming);
    const snapshotTarget = JSON.stringify(target);
    const snapshotIncoming = JSON.stringify(incoming);

    const folded = foldMapped(target, incoming);

    expect(JSON.stringify(target)).toBe(snapshotTarget);
    expect(JSON.stringify(incoming)).toBe(snapshotIncoming);
    expect(folded).not.toBe(target);
    expect(folded).not.toBe(incoming);
    expect(folded.record).not.toBe(target.record);
    expect(folded.record).not.toBe(incoming.record);
    // The fold produced its own figures, not the last-read row's ones.
    expect(folded.record.inputTokens).toBe(90);
    expect(folded.record.outputTokens).toBe(110);
  });

  test('mismatched source ids throw AgentToolMapError naming NO values (NFR-5)', () => {
    const one = mapped({ record: { sourceId: 'derived:aaaa0000bbbb1111cccc2222dddd3333' } });
    const other = mapped({ record: { sourceId: 'derived:ffff0000eeee1111dddd2222cccc3333' } });
    expect(() => foldMapped(one, other)).toThrow(AgentToolMapError);
    let message = 'folded without throwing';
    try {
      foldMapped(one, other);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).not.toContain('aaaa0000bbbb1111cccc2222dddd3333');
    expect(message).not.toContain('ffff0000eeee1111dddd2222cccc3333');
    expect(message).not.toContain('derived:');
    // Reversed order throws the same way.
    expect(() => foldMapped(other, one)).toThrow(AgentToolMapError);
  });
});

describe('mapRow', () => {
  test('maps a full row to a RawUsageRecord', () => {
    const mapped = mapRow(
      row({
        id: 'u_case',
        task: ' planning/design ',
        inputTokens: 100,
        cachedInput: 60,
        reasoningInput: 20,
        outputTokens: 40,
        requestCount: 2,
      }),
      { directory: AGENT_FIXTURE_DIRS.beta },
      config,
    );
    expect(mapped).not.toBeNull();
    expect(mapped?.record).toEqual({
      sourceId: 'u_case',
      occurredAtUtc: '2026-11-26T02:00:00Z',
      inputTokens: 100,
      outputTokens: 40,
      promptCount: 2,
      model: 'llm-x',
      metadata: { task: 'planning/design', directory: '/fixture/projects/beta' },
      taskType: 'Planning/design',
    });
    expect(mapped?.usedPromptCountDefault).toBe(false);
    expect(mapped?.instantTruncated).toBe(false);
  });

  test('instantTruncated flags only a stored sub-millisecond fraction (US-24)', () => {
    const fractional = mapRow(
      row({ timeUpdated: Date.UTC(2026, 10, 26, 15, 59, 59) + 400.75 }),
      {},
      config,
    );
    expect(fractional?.record.occurredAtUtc).toBe('2026-11-26T15:59:59.400Z');
    expect(fractional?.instantTruncated).toBe(true);
    expect(fractional?.instantRescaled).toBe(false);
    const integral = mapRow(row({ timeUpdated: Date.UTC(2026, 10, 26, 16, 0, 0) }), {}, config);
    expect(integral?.record.occurredAtUtc).toBe('2026-11-26T16:00:00.000Z');
    expect(integral?.instantTruncated).toBe(false);
    expect(mapRow(row(), {}, config)?.instantTruncated).toBe(false);
  });

  test('instantRescaled flags a row stored from the epoch-seconds band (US-25)', () => {
    const integral = mapRow(row({ timeUpdated: 1_795_716_000 }), {}, config);
    expect(integral?.record.occurredAtUtc).toBe('2026-11-26T18:00:00.000Z');
    expect(integral?.instantRescaled).toBe(true);
    expect(integral?.instantTruncated).toBe(false);
    const fractional = mapRow(row({ timeUpdated: 1_795_708_799.4007 }), {}, config);
    expect(fractional?.record.occurredAtUtc).toBe('2026-11-26T15:59:59.400Z');
    expect(fractional?.instantRescaled).toBe(true);
    expect(fractional?.instantTruncated).toBe(true);
    expect(mapRow(row(), {}, config)?.instantRescaled).toBe(false);
  });

  test('an id-less row gains the derived id while a natural id is kept verbatim', () => {
    const derived = mapRow(row({ id: null }), {}, config);
    expect(derived?.record.sourceId).toBe(deriveSourceId('ses_x', 'llm-x'));
    const natural = mapRow(row({ id: ' u_natural ' }), {}, config);
    expect(natural?.record.sourceId).toBe(' u_natural ');
  });

  test('the merge limit: two rows of one session and model share one source id', () => {
    const first = mapRow(
      row({ id: null, inputTokens: 10, timeUpdated: '2026-11-26T05:30:00Z' }),
      {},
      config,
    );
    const second = mapRow(
      row({ id: null, inputTokens: 80, timeUpdated: '2026-11-26T06:00:00Z' }),
      {},
      config,
    );
    expect(first?.record.sourceId).toBe(second?.record.sourceId);
    expect(first?.record.inputTokens).toBe(10);
  });

  test('a row without a model returns null so the caller skips it', () => {
    expect(mapRow(row({ model: null }), {}, config)).toBeNull();
  });

  test('a row without a session id fails, naming the row and the value type', () => {
    expect(() => mapRow(row({ sessionId: null, id: null, model: 'llm-x' }), {}, config)).toThrow(
      AgentToolMapError,
    );
    expect(() => mapRow(row({ sessionId: null, id: 'r', model: 'llm-x' }), {}, config)).toThrow(
      /session_id must be a non-empty string, got null/,
    );
  });

  test('straddlesMidnight marks a row whose first and last activity differ by day', () => {
    const crossing = mapRow(
      row({
        id: null,
        sessionId: 'ses_cross',
        model: 'llm-beta',
        timeCreated: ms(2026, 10, 26, 15, 59, 0),
        timeUpdated: ms(2026, 10, 26, 16, 0, 5),
      }),
      {},
      config,
    );
    // An INTEGER instant is normalised through Date#toISOString, so the
    // millisecond field appears; the day is what matters (NFR-11).
    expect(crossing?.record.occurredAtUtc).toMatch(/^2026-11-26T16:00:05/);
    expect(crossing?.straddlesMidnight).toBe(true);
    const sameDay = mapRow(row(), {}, config);
    expect(sameDay?.straddlesMidnight).toBe(false);
  });

  test('a malformed sibling timestamp does not fail the informational straddle count', () => {
    const mapped = mapRow(row({ timeCreated: '2026-11-26 08:00:00' }), {}, config);
    expect(mapped?.record.occurredAtUtc).toBe('2026-11-26T02:00:00Z');
    expect(mapped?.straddlesMidnight).toBe(false);
  });

  test('a yielded record never carries marker text (AC-2, adapter-output half)', () => {
    const mapped = mapRow(row({ model: `{"id":"llm-y","note":"${AGENT_FIXTURE_MARKER}` }), {}, config);
    const json = JSON.stringify(mapped);
    expect(mapped?.record.model).toBe('unknown');
    expect(json).not.toContain(AGENT_FIXTURE_MARKER);
  });

  test('describeRow names a conservative natural id, else value types only', () => {
    expect(describeRow(row({ id: 'u_x' }))).toBe('u_x');
    expect(describeRow(row({ id: 'a.b:c-d_1' }))).toBe('a.b:c-d_1');
    expect(describeRow(row({ id: null, sessionId: 'ses_x', model: 'llm-x' }))).toBe(
      'row(session string(len 5) model string(len 5))',
    );
    // A key-shaped id is nameable; anything with prose shape is not.
    expect(describeRow(row({ id: `note ${AGENT_FIXTURE_MARKER}` }))).not.toContain(
      AGENT_FIXTURE_MARKER,
    );
  });
});
