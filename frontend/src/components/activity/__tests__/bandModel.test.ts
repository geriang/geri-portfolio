/**
 * US-11 task 9: band-model resolver unit suite — the whole UX priority table
 * without React. Serves AC-1, AC-3, AC-4, AC-6.
 */
import {
  EARLY_DATA_THRESHOLD_DAYS,
  firstActiveDay,
  isEarlyData,
  resolveBandModel,
} from '../bandModel';
import type { ActivityState } from '../useActivity';
import type { ActivityGroupRow, ActivityPayload } from '../activityTypes';
import { enumerateDays } from '../dayGrid';
import { FIXTURE_FROM_DAY, FIXTURE_TO_DAY } from '../__fixtures__/activityFixture';
import { OFFLINE_NOTICE_LEAD } from '../activityCopy';

/** Hand-built row (approved vocabulary) for the tables. */
function row(day_local: string, prompt_count = 1): ActivityGroupRow {
  return {
    day_local,
    tool: 'fixture-tool-a',
    model: 'example-provider/example-model-a',
    task_type: 'Coding/implementation',
    input_tokens: 60,
    output_tokens: 40,
    prompt_count,
  };
}

function payload(overrides: Partial<ActivityPayload> = {}): ActivityPayload {
  return {
    metadata: {
      timeZone: 'Asia/Singapore',
      asOfDate: FIXTURE_TO_DAY,
      lastUpdated: '2026-11-27T15:30:00.000Z',
      from: FIXTURE_FROM_DAY,
      to: FIXTURE_TO_DAY,
      taskTypes: ['Coding/implementation'],
      models: ['example-provider/example-model-a'],
      tools: ['fixture-tool-a'],
    },
    rows: [row(FIXTURE_TO_DAY), row('2026-01-01')],
    ...overrides,
  };
}

const ready = (p: ActivityPayload, source: 'live' | 'cache'): ActivityState => ({
  status: 'ready',
  payload: p,
  source,
});

/** N days before the fixture as-of day (UTC day maths on validated dates). */
function daysBeforeTo(dayOffset: number): string {
  return enumerateDays('2025-11-27', FIXTURE_TO_DAY)[
    enumerateDays('2025-11-27', FIXTURE_TO_DAY).length - 1 - dayOffset
  ];
}

describe('priority table (UX Band variants, highest match wins)', () => {
  test('loading and unavailable resolve to null — band reserved-empty', () => {
    expect(resolveBandModel({ status: 'loading' })).toBeNull();
    expect(resolveBandModel({ status: 'unavailable' })).toBeNull();
  });

  test('ready + cache → offline, whatever else the payload holds', () => {
    const model = resolveBandModel(ready(payload(), 'cache'));
    expect(model?.variant).toBe('offline');
    // even with rows present: a cached copy always shows the warning notice
    expect((model as { noticeLabel: string }).noticeLabel).toContain(OFFLINE_NOTICE_LEAD);
  });

  test('cache + rows [] still wins as offline (priority 1 over zero-data)', () => {
    const empty = payload({ rows: [] });
    expect(resolveBandModel(ready(empty, 'cache'))?.variant).toBe('offline');
  });

  test('ready live + rows [] → zero-data (priority 3)', () => {
    const model = resolveBandModel(ready(payload({ rows: [] }), 'live'));
    expect(model).toEqual({
      variant: 'zero-data',
      lastUpdatedLabel: 'Last updated 27 Nov 2026, 23:30 (Singapore time)',
    });
  });

  test('ready live + young data → early-data (priority 4)', () => {
    const young = payload({ rows: [row(daysBeforeTo(40)), row(FIXTURE_TO_DAY)] });
    expect(resolveBandModel(ready(young, 'live'))?.variant).toBe('early-data');
  });

  test('ready live + established data → last-updated (priority 5)', () => {
    const old = payload({ rows: [row(daysBeforeTo(200)), row(FIXTURE_TO_DAY)] });
    expect(resolveBandModel(ready(old, 'live'))?.variant).toBe('last-updated');
  });
});

describe('offline noticeLabel composition (§9 verbatim, AC-6 date rule)', () => {
  test('the notice quotes the instant\'s SINGAPORE day, closing period included', () => {
    // 2026-11-27T16:15Z is 28 Nov 2026 in Asia/Singapore — a UTC-date read
    // would wrongly say "27 Nov" and tell stale data fresh.
    const p = payload({ metadata: { ...payload().metadata, lastUpdated: '2026-11-27T16:15:00.000Z' } });
    const model = resolveBandModel(ready(p, 'cache'));
    expect(model).toEqual({
      variant: 'offline',
      noticeLabel:
        'Showing the last saved data. The latest figures could not be loaded right now. Last updated 28 Nov 2026.',
    });
  });

  test('null lastUpdated leaves the lead sentence only — never a fabricated date', () => {
    const p = payload({ metadata: { ...payload().metadata, lastUpdated: null } });
    const model = resolveBandModel(ready(p, 'cache'));
    expect(model).toEqual({ variant: 'offline', noticeLabel: OFFLINE_NOTICE_LEAD });
  });

  test('a garbage lastUpdated string (the parser allows any string) also leaves the lead only', () => {
    const p = payload({ metadata: { ...payload().metadata, lastUpdated: 'not-a-date' } });
    const model = resolveBandModel(ready(p, 'cache'));
    expect((model as { noticeLabel: string }).noticeLabel).toBe(OFFLINE_NOTICE_LEAD);
    expect((model as { noticeLabel: string }).noticeLabel).not.toMatch(/NaN|Invalid Date/);
  });
});

describe('last-updated line (variants 3/4/5)', () => {
  test('composed from the payload instant, zone stated once', () => {
    const p = payload({ metadata: { ...payload().metadata, lastUpdated: '2024-03-12T00:15:00.000Z' } });
    const model = resolveBandModel(ready(p, 'live'));
    expect(model).toEqual({
      variant: 'last-updated',
      lastUpdatedLabel: 'Last updated 12 Mar 2024, 08:15 (Singapore time)',
    });
  });

  test('null instant → lastUpdatedLabel null (no line rendered)', () => {
    const p = payload({ metadata: { ...payload().metadata, lastUpdated: null } });
    expect(resolveBandModel(ready(p, 'live'))).toEqual({
      variant: 'last-updated',
      lastUpdatedLabel: null,
    });
  });
});

describe('firstActiveDay / isEarlyData (UI-8 threshold)', () => {
  test('threshold is 60 days; note shown strictly under it', () => {
    expect(EARLY_DATA_THRESHOLD_DAYS).toBe(60);
    expect(firstActiveDay([row('2026-11-01'), row('2026-09-28')])).toBe('2026-09-28');
    expect(firstActiveDay([row('not-a-date')])).toBeNull();
    expect(firstActiveDay([])).toBeNull();

    // 59 days before as-of → early; exactly 60 → not early; 61 → not early.
    expect(isEarlyData([row(daysBeforeTo(59))], FIXTURE_TO_DAY)).toBe(true);
    expect(isEarlyData([row(daysBeforeTo(60))], FIXTURE_TO_DAY)).toBe(false);
    expect(isEarlyData([row(daysBeforeTo(61))], FIXTURE_TO_DAY)).toBe(false);
  });

  test('fail closed: null asOf, malformed asOf, empty rows or only-invalid rows → false', () => {
    expect(isEarlyData([row(daysBeforeTo(10))], null)).toBe(false);
    expect(isEarlyData([row(daysBeforeTo(10))], 'not-a-date')).toBe(false);
    expect(isEarlyData([], FIXTURE_TO_DAY)).toBe(false);
    expect(isEarlyData([row('nonsense'), row('also-nonsense')], FIXTURE_TO_DAY)).toBe(false);
    // a first day entirely AFTER as-of (never rendered) does not throw, is not early
    expect(isEarlyData([row('2027-06-01')], FIXTURE_TO_DAY)).toBe(false);
  });

  test('isEarlyData ignores malformed day_locals when finding the first', () => {
    expect(isEarlyData([row('garbage'), row(daysBeforeTo(30))], FIXTURE_TO_DAY)).toBe(true);
  });

  test('asOf falls back to metadata.to when asOfDate is null (resolveBandModel)', () => {
    const p = payload({
      metadata: { ...payload().metadata, asOfDate: null },
      rows: [row(daysBeforeTo(30))],
    });
    expect(resolveBandModel(ready(p, 'live'))?.variant).toBe('early-data');
    const noAsOf = payload({
      metadata: { ...payload().metadata, asOfDate: null, to: null, from: null },
      rows: [row('2026-11-01')],
    });
    // both-null range: early-data note suppressed rather than guessed —
    // falls to last-updated (the grid renders the client default separately).
    expect(resolveBandModel(ready(noAsOf, 'live'))?.variant).toBe('last-updated');
  });
});
