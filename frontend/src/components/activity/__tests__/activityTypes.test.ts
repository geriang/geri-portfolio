/**
 * US-6 task 5: allow-list parser suite. The generated fixture is the only
 * payload source; unknown keys at any level, wrong types and the half-null
 * range must all parse to `null` (AC-6 support).
 */
import {
  ACTIVITY_METADATA_KEYS,
  ACTIVITY_ROW_KEYS,
  ACTIVITY_TOP_LEVEL_KEYS,
  parseActivityPayload,
} from '../activityTypes';
import {
  FIXTURE_FROM_DAY,
  FIXTURE_TO_DAY,
  fixturePayload,
  stalePayloadFixture,
  earlyDataFixture,
} from '../__fixtures__/activityFixture';
import { daysBetween } from '../dayGrid';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('parseActivityPayload', () => {
  test('accepts the valid fixture payload', () => {
    const parsed = parseActivityPayload(clone(fixturePayload()));
    expect(parsed).not.toBeNull();
    expect(parsed!.metadata).toEqual(fixturePayload().metadata);
    expect(parsed!.rows).toEqual(fixturePayload().rows);
  });

  test('accepts the valid empty payload (from/to both null, rows [])', () => {
    const empty = clone(fixturePayload());
    empty.metadata.from = null;
    empty.metadata.to = null;
    empty.metadata.asOfDate = null;
    empty.metadata.lastUpdated = null;
    empty.metadata.taskTypes = [];
    empty.metadata.models = [];
    empty.metadata.tools = [];
    empty.rows = [];
    const parsed = parseActivityPayload(empty);
    expect(parsed).not.toBeNull();
    expect(parsed!.rows).toEqual([]);
    expect(parsed!.metadata.from).toBeNull();
    expect(parsed!.metadata.to).toBeNull();
  });

  test('rejects non-object inputs', () => {
    for (const input of [null, undefined, 42, 'metadata', [], true]) {
      expect(parseActivityPayload(input)).toBeNull();
    }
  });

  test('rejects an unknown key at every level', () => {
    const top = clone(fixturePayload());
    (top as unknown as Record<string, unknown>).extra = 'MK-activity-bait';
    expect(parseActivityPayload(top)).toBeNull();

    const meta = clone(fixturePayload());
    (meta.metadata as unknown as Record<string, unknown>).extra = 'MK-activity-bait';
    expect(parseActivityPayload(meta)).toBeNull();

    const row = clone(fixturePayload());
    (row.rows[0] as unknown as Record<string, unknown>).extra = 'MK-activity-bait';
    expect(parseActivityPayload(row)).toBeNull();
  });

  test('rejects a missing key at every level', () => {
    const top = clone(fixturePayload()) as unknown as Record<string, unknown>;
    delete top.rows;
    expect(parseActivityPayload(top)).toBeNull();

    const meta = clone(fixturePayload());
    delete (meta.metadata as unknown as Record<string, unknown>).timeZone;
    expect(parseActivityPayload(meta)).toBeNull();

    const row = clone(fixturePayload());
    delete (row.rows[0] as unknown as Record<string, unknown>).tool;
    expect(parseActivityPayload(row)).toBeNull();
  });

  test('rejects bad value types at metadata and row level', () => {
    const badTimezone = clone(fixturePayload());
    badTimezone.metadata.timeZone = 42 as unknown as string;
    expect(parseActivityPayload(badTimezone)).toBeNull();

    const badModels = clone(fixturePayload());
    badModels.metadata.models = ['ok', 7] as unknown as string[];
    expect(parseActivityPayload(badModels)).toBeNull();

    const badRowsType = clone(fixturePayload());
    badRowsType.rows = { not: 'an array' } as unknown as typeof badRowsType.rows;
    expect(parseActivityPayload(badRowsType)).toBeNull();

    const stringTokens = clone(fixturePayload());
    stringTokens.rows[0].input_tokens = '100' as unknown as number;
    expect(parseActivityPayload(stringTokens)).toBeNull();

    const negativeTokens = clone(fixturePayload());
    negativeTokens.rows[0].output_tokens = -1;
    expect(parseActivityPayload(negativeTokens)).toBeNull();

    const fractionalTokens = clone(fixturePayload());
    fractionalTokens.rows[0].prompt_count = 1.5;
    expect(parseActivityPayload(fractionalTokens)).toBeNull();

    const nullRowField = clone(fixturePayload());
    nullRowField.rows[0].task_type = null as unknown as string;
    expect(parseActivityPayload(nullRowField)).toBeNull();
  });

  test('rejects an invalid from/to pair', () => {
    const half = clone(fixturePayload());
    half.metadata.to = null;
    expect(parseActivityPayload(half)).toBeNull();

    const inverted = clone(fixturePayload());
    inverted.metadata.from = FIXTURE_TO_DAY;
    inverted.metadata.to = FIXTURE_FROM_DAY;
    expect(parseActivityPayload(inverted)).toBeNull();

    const malformed = clone(fixturePayload());
    malformed.metadata.from = '2026-2-30';
    expect(parseActivityPayload(malformed)).toBeNull();

    const paddedWrong = clone(fixturePayload());
    paddedWrong.metadata.from = '2026-11-27';
    paddedWrong.metadata.to = '2026-11-27';
    expect(parseActivityPayload(paddedWrong)).not.toBeNull();
    paddedWrong.metadata.from = '2026-11-01';
    paddedWrong.metadata.to = 'not-a-date';
    expect(parseActivityPayload(paddedWrong)).toBeNull();
  });

  test('keeps a row whose day_local is malformed (the grid drops it, not the parser)', () => {
    const withBadDay = clone(fixturePayload());
    withBadDay.rows[0].day_local = 'MK-activity-not-a-date';
    const parsed = parseActivityPayload(withBadDay);
    expect(parsed).not.toBeNull();
    expect(parsed!.rows[0].day_local).toBe('MK-activity-not-a-date');
  });

  test('allow-list constants mirror the US-4 contract', () => {
    expect([...ACTIVITY_TOP_LEVEL_KEYS]).toEqual(['metadata', 'rows']);
    expect([...ACTIVITY_METADATA_KEYS]).toEqual([
      'timeZone',
      'asOfDate',
      'lastUpdated',
      'from',
      'to',
      'taskTypes',
      'models',
      'tools',
    ]);
    expect([...ACTIVITY_ROW_KEYS]).toEqual([
      'day_local',
      'tool',
      'model',
      'task_type',
      'input_tokens',
      'output_tokens',
      'prompt_count',
    ]);
  });

  /*
   * US-11 task 13: the two new fixtures are contract payloads, not test
   * bait — both must parse, keep the allow-listed shape at every level,
   * and carry no marker text anywhere (the marker lives only in the
   * never-rendered fixture fields of markerFixture, never in these).
   */
  test('the US-11 stale-cached fixture parses with yesterday-dated metadata', () => {
    const parsed = parseActivityPayload(clone(stalePayloadFixture()));
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed!).sort()).toEqual([...ACTIVITY_TOP_LEVEL_KEYS].sort());
    expect(Object.keys(parsed!.metadata).sort()).toEqual([...ACTIVITY_METADATA_KEYS].sort());
    for (const row of parsed!.rows) {
      expect(Object.keys(row).sort()).toEqual([...ACTIVITY_ROW_KEYS].sort());
    }
    // range end minus one day, on both metadata fields (the AC-6 quote date).
    expect(parsed!.metadata.asOfDate).toBe('2026-11-26');
    expect(parsed!.metadata.lastUpdated).toBe('2026-11-26T15:30:00.000Z');
    expect(JSON.stringify(parsed)).not.toContain('MK-');
  });

  test('the US-11 early-data fixtures parse with the requested first-active-day distance', () => {
    for (const days of [40, 200] as const) {
      const parsed = parseActivityPayload(clone(earlyDataFixture(days)));
      expect(parsed).not.toBeNull();
      expect(Object.keys(parsed!.metadata).sort()).toEqual([...ACTIVITY_METADATA_KEYS].sort());
      for (const row of parsed!.rows) {
        expect(Object.keys(row).sort()).toEqual([...ACTIVITY_ROW_KEYS].sort());
      }
      // first active day sits exactly `days` before the as-of date,
      // measured with the same helper the band model uses.
      const firstActive = parsed!.rows.map(r => r.day_local).sort()[0];
      expect(daysBetween(firstActive, parsed!.metadata.asOfDate as string)).toBe(days);
      expect(JSON.stringify(parsed)).not.toContain('MK-');
    }
  });
});
