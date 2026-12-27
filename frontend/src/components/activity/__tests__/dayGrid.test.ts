/**
 * US-6 task 3: pure calendar/grid maths suite. addMonths/enumerate/fill
 * cases mirror the backend timeRange.ts documented behaviours, and the SGT
 * boundary cases inject instants at 23:59:59 / 00:00:00 SGT (NFR-11 style —
 * the tests never read the wall clock for grid data, only as injected
 * instants).
 */
import {
  MAX_RANGE_DAYS,
  addMonths,
  buildDayCells,
  dayIndex,
  daysBetween,
  enumerateDays,
  isValidYmd,
  monthOfYmd,
  resolveRange,
  todayInTimeZone,
  weekdayOfYmd,
} from '../dayGrid';
import type { ActivityGroupRow } from '../activityTypes';
import {
  FIXTURE_FROM_DAY,
  FIXTURE_TO_DAY,
  fixtureDayTotals,
  fixturePayload,
} from '../__fixtures__/activityFixture';

const row = (overrides: Partial<ActivityGroupRow>): ActivityGroupRow => ({
  day_local: '2026-11-27',
  tool: 'fixture-tool-a',
  model: 'fixture-model-a',
  task_type: 'Uncategorised',
  input_tokens: 100,
  output_tokens: 50,
  prompt_count: 2,
  ...overrides,
});

describe('isValidYmd', () => {
  test.each(['2026-11-27', '2028-02-29', '2026-01-01'])('accepts %s', value => {
    expect(isValidYmd(value)).toBe(true);
  });

  test.each([
    '2026-02-30',
    '2026-13-01',
    '2026-1-5',
    '2026-11-05T00:00:00Z',
    ' 2026-11-05',
    'MK-activity-not-a-date',
    '',
  ])('rejects %s', value => {
    expect(isValidYmd(value)).toBe(false);
  });

  test.each([null, undefined, 42, {}, []])('rejects non-string %p', value => {
    expect(isValidYmd(value)).toBe(false);
  });
});

describe('addMonths (backend mirror)', () => {
  test('clamps month-ends on the documented cases', () => {
    expect(addMonths('2028-02-29', -12)).toBe('2027-02-28');
    expect(addMonths('2026-03-31', -12)).toBe('2025-03-31');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2025-11-27', -12)).toBe('2024-11-27');
    expect(addMonths('2026-11-27', -12)).toBe(FIXTURE_FROM_DAY);
    expect(addMonths(FIXTURE_FROM_DAY, 12)).toBe(FIXTURE_TO_DAY);
  });

  test('zero offset round-trips', () => {
    expect(addMonths('2026-07-15', 0)).toBe('2026-07-15');
  });

  test('throws on invalid dates and non-integer offsets', () => {
    expect(() => addMonths('2026-2-28', 1)).toThrow(RangeError);
    expect(() => addMonths('2026-02-28', 0.5)).toThrow(RangeError);
  });
});

describe('enumerateDays', () => {
  test('inclusive ascending order and length', () => {
    const days = enumerateDays('2026-03-01', '2026-03-31');
    expect(days).toHaveLength(31);
    expect(days[0]).toBe('2026-03-01');
    expect(days[30]).toBe('2026-03-31');
    for (let i = 1; i < days.length; i += 1) {
      expect(days[i] > days[i - 1]).toBe(true);
    }
  });

  test('from === to yields the single day', () => {
    expect(enumerateDays('2026-05-05', '2026-05-05')).toEqual(['2026-05-05']);
  });

  test('the fixture range enumerates 366 days', () => {
    const days = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);
    expect(days).toHaveLength(366);
    expect(days[0]).toBe(FIXTURE_FROM_DAY);
    expect(days[365]).toBe(FIXTURE_TO_DAY);
  });

  test('spans month/year boundaries without DST drift (UTC maths)', () => {
    const days = enumerateDays('2025-12-30', '2026-01-02');
    expect(days).toEqual(['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02']);
  });

  test('the 400-day cap is inclusive, 401 days throws', () => {
    expect(MAX_RANGE_DAYS).toBe(400);
    expect(enumerateDays('2025-11-27', '2026-12-31')).toHaveLength(400);
    expect(() => enumerateDays('2025-11-27', '2027-01-01')).toThrow(RangeError);
  });

  test('throws on inverted ranges and invalid endpoints', () => {
    expect(() => enumerateDays('2026-05-06', '2026-05-05')).toThrow(RangeError);
    expect(() => enumerateDays('2026-2-30', '2026-05-05')).toThrow(RangeError);
    expect(() => enumerateDays('2026-05-05', 'MK-not-a-date')).toThrow(RangeError);
  });
});

describe('weekdayOfYmd / monthOfYmd (UTC-derived from the day_local string)', () => {
  test('weekday index is Sunday-first', () => {
    expect(weekdayOfYmd('2026-11-27')).toBe(5); // Friday
    expect(weekdayOfYmd('2025-11-27')).toBe(4); // Thursday
    expect(weekdayOfYmd('2026-11-29')).toBe(0); // Sunday
    expect(weekdayOfYmd('2026-11-28')).toBe(6); // Saturday
  });

  test('month index is 0-based', () => {
    expect(monthOfYmd('2026-01-01')).toBe(0);
    expect(monthOfYmd('2026-07-20')).toBe(6);
    expect(monthOfYmd('2026-12-31')).toBe(11);
  });

  test('throws on invalid dates', () => {
    expect(() => weekdayOfYmd('2026-13-01')).toThrow(RangeError);
    expect(() => monthOfYmd('nope')).toThrow(RangeError);
  });
});

describe('dayIndex', () => {
  test('groups rows per day and drops malformed day_locals', () => {
    const rows = [
      row({ day_local: '2026-11-27' }),
      row({ day_local: '2026-11-27', tool: 'fixture-tool-b' }),
      row({ day_local: '2026-11-26' }),
      row({ day_local: 'MK-activity-bad-day' }),
    ];
    const index = dayIndex(rows);
    expect([...index.keys()].sort()).toEqual(['2026-11-26', '2026-11-27']);
    expect(index.get('2026-11-27')).toHaveLength(2);
  });
});

describe('buildDayCells', () => {
  const range = { from: '2026-11-24', to: '2026-11-27' };
  const rows = [
    row({ day_local: '2026-11-24', input_tokens: 10, output_tokens: 5, prompt_count: 1 }),
    row({ day_local: '2026-11-27', input_tokens: 100, output_tokens: 50, prompt_count: 2 }),
    row({ day_local: '2026-11-27', tool: 'fixture-tool-b', input_tokens: 1, output_tokens: 2, prompt_count: 3 }),
    row({ day_local: 'MK-activity-bad-day', input_tokens: 9999, output_tokens: 9999 }),
    row({ day_local: '2026-11-23', input_tokens: 1000, output_tokens: 1000 }),
  ];

  test('one cell per calendar day, ascending, count === range length', () => {
    const cells = buildDayCells(range, rows);
    expect(cells.map(c => c.day)).toEqual(['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']);
  });

  test('absent days are filled isEmpty with zero sums (FR-3)', () => {
    const cells = buildDayCells(range, rows);
    expect(cells[1]).toEqual({ day: '2026-11-25', tokens: 0, prompts: 0, isEmpty: true });
    expect(cells[2]).toEqual({ day: '2026-11-26', tokens: 0, prompts: 0, isEmpty: true });
  });

  test('present days sum tokens over all rows and collect prompts', () => {
    const cells = buildDayCells(range, rows);
    expect(cells[0]).toEqual({ day: '2026-11-24', tokens: 15, prompts: 1, isEmpty: false });
    expect(cells[3]).toEqual({ day: '2026-11-27', tokens: 153, prompts: 5, isEmpty: false });
  });

  test('rows with invalid day_local are dropped and rows outside the range are never rendered', () => {
    const cells = buildDayCells(range, rows);
    const renderedDays = new Set(cells.map(c => c.day));
    expect(renderedDays.has('MK-activity-bad-day')).toBe(false);
    expect(renderedDays.has('2026-11-23')).toBe(false);
    expect(cells.every(c => c.tokens !== 9999 + 9999 && c.tokens !== 2000)).toBe(true);
  });

  test('the full fixture range yields 366 ascending cells matching the fixture totals', () => {
    const payload = fixturePayload();
    const cells = buildDayCells({ from: FIXTURE_FROM_DAY, to: FIXTURE_TO_DAY }, payload.rows);
    expect(cells).toHaveLength(366);
    const totals = fixtureDayTotals();
    let emptyCount = 0;
    for (const cell of cells) {
      const total = totals.get(cell.day);
      if (total === undefined) {
        expect(cell.isEmpty).toBe(true);
        expect(cell.tokens).toBe(0);
        emptyCount += 1;
      } else {
        expect(cell.isEmpty).toBe(false);
        expect(cell.tokens).toBe(total);
      }
    }
    expect(emptyCount).toBeGreaterThanOrEqual(100);
    for (let i = 1; i < cells.length; i += 1) {
      expect(cells[i].day > cells[i - 1].day).toBe(true);
    }
  });

  test('an all-empty payload over the default range fills every day level-0 style', () => {
    const cells = buildDayCells({ from: '2026-01-31', to: '2026-02-02' }, []);
    expect(cells).toEqual([
      { day: '2026-01-31', tokens: 0, prompts: 0, isEmpty: true },
      { day: '2026-02-01', tokens: 0, prompts: 0, isEmpty: true },
      { day: '2026-02-02', tokens: 0, prompts: 0, isEmpty: true },
    ]);
  });
});

describe('todayInTimeZone (SGT, injected instants only)', () => {
  test('23:59:59 SGT stays on its day', () => {
    expect(todayInTimeZone(new Date('2026-11-27T15:59:59Z'))).toBe('2026-11-27');
    expect(todayInTimeZone(new Date('2026-11-27T15:59:59.999Z'))).toBe('2026-11-27');
  });

  test('00:00:00 SGT rolls to the next day', () => {
    expect(todayInTimeZone(new Date('2026-11-27T16:00:00Z'))).toBe('2026-11-28');
    expect(todayInTimeZone(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01');
  });

  test('start of an SGT day boundary at midnight local (16:00Z prior day)', () => {
    expect(todayInTimeZone(new Date('2026-11-26T16:00:00Z'))).toBe('2026-11-27');
    expect(todayInTimeZone(new Date('2026-11-26T15:59:59Z'))).toBe('2026-11-26');
  });
});

describe('resolveRange (metadata authority, client default only when null)', () => {
  const metadata = fixturePayload().metadata;

  test('echoes the server range when present', () => {
    expect(resolveRange(metadata, new Date('2030-01-01T00:00:00Z'))).toEqual({
      from: FIXTURE_FROM_DAY,
      to: FIXTURE_TO_DAY,
    });
  });

  test('derives the 12-month SGT default only when both ends are null', () => {
    const empty = { ...metadata, from: null, to: null };
    expect(resolveRange(empty, new Date('2026-11-27T15:59:59Z'))).toEqual({
      from: '2025-11-27',
      to: '2026-11-27',
    });
    expect(resolveRange(empty, new Date('2026-11-27T16:00:00Z'))).toEqual({
      from: '2025-11-28',
      to: '2026-11-28',
    });
  });
});

/* US-11 task 4: the band's day-distance helper (UI-8 threshold support). */
describe('daysBetween (US-11 early-data distance)', () => {
  test('0 for the same day, whole-day counts across months', () => {
    expect(daysBetween('2026-11-27', '2026-11-27')).toBe(0);
    expect(daysBetween('2026-09-29', '2026-11-27')).toBe(59);
    expect(daysBetween('2026-09-28', '2026-11-27')).toBe(60);
    expect(daysBetween('2026-09-27', '2026-11-27')).toBe(61);
  });

  test('throws RangeError on an inverted range or an invalid endpoint', () => {
    expect(() => daysBetween('2026-11-27', '2026-11-26')).toThrow(RangeError);
    expect(() => daysBetween('2026-02-30', '2026-11-27')).toThrow(RangeError);
    expect(() => daysBetween('2026-11-27', 'not-a-date')).toThrow(RangeError);
  });
});
