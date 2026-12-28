/**
 * US-12 task 2: exhaustive key-maths table for gridKeyboard (design Test
 * strategy — pure unit row). Covers both columns of partial first/last
 * weeks, every weekday row, Home/End from each position, PageUp/PageDown
 * clamps (2026-03-31 → 2026-02-28 family, range-edge clamps) and the
 * RangeError gate on out-of-range input.
 *
 * The fixture-range family (2025-11-27 Thursday → 2026-11-27) is the real
 * grid content; small synthetic enumerateDays ranges fix the start
 * weekday deliberately (BR-4 posture: days authority is the string).
 */
import { enumerateDays, isValidYmd, weekdayOfYmd } from '../dayGrid';
import {
  GRID_ACTIVATE_KEYS,
  GRID_NAV_KEYS,
  nextCellIndex,
  weekColumnOf,
} from '../gridKeyboard';
import type { GridNavKey } from '../gridKeyboard';

/* Real grid content: 366 days starting on a Thursday (startWeekday 4). */
const DAYS = enumerateDays('2025-11-27', '2026-11-27');
const START_WEEKDAY = weekdayOfYmd(DAYS[0]);
const LAST = DAYS.length - 1;

const indexOfDay = (day: string): number => {
  const index = DAYS.indexOf(day);
  if (index === -1) throw new Error(`fixture lost day ${day}`);
  return index;
};

describe('key sets', () => {
  test('GRID_NAV_KEYS is exactly the eight §6 movement keys', () => {
    expect([...GRID_NAV_KEYS].sort()).toEqual(
      ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp'].sort(),
    );
  });

  test('GRID_ACTIVATE_KEYS is Enter and Space', () => {
    expect(GRID_ACTIVATE_KEYS).toEqual(['Enter', ' ']);
  });
});

describe('weekColumnOf', () => {
  test('Sunday-first start: index → column table', () => {
    for (let index = 0; index < 14; index += 1) {
      expect(weekColumnOf(index, 0)).toBe(index < 7 ? 0 : 1);
    }
  });

  test('Thursday-first start (fixture): first column holds indices 0..2', () => {
    expect(START_WEEKDAY).toBe(4); // pin the fixture weekday
    expect(weekColumnOf(0, START_WEEKDAY)).toBe(0);
    expect(weekColumnOf(2, START_WEEKDAY)).toBe(0);
    expect(weekColumnOf(3, START_WEEKDAY)).toBe(1);
    expect(weekColumnOf(9, START_WEEKDAY)).toBe(1);
  });
});

/*
 * Partial first column: Thu/Fri/Sat only (indices 0..2).
 * Partial last column: Sun..Fri only (no Saturday cell).
 */
describe('partial first column (Thu/Fri/Sat)', () => {
  test('ArrowLeft at the first column stays at each of its cells', () => {
    for (const current of [0, 1, 2]) {
      expect(nextCellIndex(DAYS, current, 'ArrowLeft')).toBe(current);
    }
  });

  test('ArrowUp/ArrowDown stay at the column top/bottom', () => {
    expect(nextCellIndex(DAYS, 0, 'ArrowUp')).toBe(0); // top (Thursday)
    expect(nextCellIndex(DAYS, 2, 'ArrowDown')).toBe(2); // bottom (Saturday)
    expect(nextCellIndex(DAYS, 1, 'ArrowUp')).toBe(0);
    expect(nextCellIndex(DAYS, 1, 'ArrowDown')).toBe(2);
  });

  test('Home/End answer the column bounds from each position', () => {
    for (const current of [0, 1, 2]) {
      expect(nextCellIndex(DAYS, current, 'Home')).toBe(0);
      expect(nextCellIndex(DAYS, current, 'End')).toBe(2);
    }
  });

  test('ArrowRight from a first-column cell lands the same weekday one week on', () => {
    for (const current of [0, 1, 2]) {
      const target = nextCellIndex(DAYS, current, 'ArrowRight');
      expect(weekdayOfYmd(DAYS[target])).toBe(weekdayOfYmd(DAYS[current]));
      expect(target).toBe(current + 7);
    }
  });

  test('ArrowLeft into the empty part of the first column clamps to its top', () => {
    // Column 1's Sun..Wed have no one-week-earlier drawn cell; focus
    // stops at the first column's first drawn day (Never invents a day).
    for (let current = 3; current <= 6; current += 1) {
      expect(nextCellIndex(DAYS, current, 'ArrowLeft')).toBe(0);
    }
    // column 1's Thu..Sat DO have first-column partners.
    expect(nextCellIndex(DAYS, 7, 'ArrowLeft')).toBe(0); // Thu → Thu
    expect(nextCellIndex(DAYS, 8, 'ArrowLeft')).toBe(1); // Fri → Fri
    expect(nextCellIndex(DAYS, 9, 'ArrowLeft')).toBe(2); // Sat → Sat
  });
});

describe('partial last column (Sun..Fri, no Saturday)', () => {
  const lastColumn = weekColumnOf(LAST, START_WEEKDAY);
  const lo = 7 * lastColumn - START_WEEKDAY; // 360 (Sunday)
  test('the column really is partial (no Saturday cell)', () => {
    expect(weekdayOfYmd(DAYS[lo])).toBe(0); // Sunday
    expect(weekdayOfYmd(DAYS[LAST])).toBe(5); // Friday
    expect(lastColumn).toBe(52);
  });

  test('ArrowRight at the last column stays at each of its cells', () => {
    for (let current = lo; current <= LAST; current += 1) {
      expect(nextCellIndex(DAYS, current, 'ArrowRight')).toBe(current);
    }
  });

  test('ArrowUp/ArrowDown stay at the column top/bottom', () => {
    expect(nextCellIndex(DAYS, lo, 'ArrowUp')).toBe(lo);
    expect(nextCellIndex(DAYS, LAST, 'ArrowDown')).toBe(LAST);
  });

  test('Home/End answer the column bounds from each position', () => {
    for (let current = lo; current <= LAST; current += 1) {
      expect(nextCellIndex(DAYS, current, 'Home')).toBe(lo);
      expect(nextCellIndex(DAYS, current, 'End')).toBe(LAST);
    }
  });

  test('ArrowRight into the missing Saturday clamps to the column bottom', () => {
    // column 51's Saturday has no partner in the final (Sun..Fri) column:
    // focus stops at its last drawn day (Friday).
    const saturday = 7 * 51 - START_WEEKDAY + 6;
    expect(weekdayOfYmd(DAYS[saturday])).toBe(6);
    expect(nextCellIndex(DAYS, saturday, 'ArrowRight')).toBe(LAST);
  });
});

describe('every weekday row (full column sweep)', () => {
  // A guaranteed-full column: the one starting on the range's first Sunday.
  const fullColumnStart = 3; // index 3 = the first Sunday
  test('ArrowUp/ArrowDown walk a whole column top→bottom→top', () => {
    let current = fullColumnStart;
    for (let step = 1; step <= 6; step += 1) {
      const next = nextCellIndex(DAYS, current, 'ArrowDown');
      expect(next).toBe(fullColumnStart + step);
      expect(weekdayOfYmd(DAYS[next])).toBe(step);
      current = next;
    }
    expect(nextCellIndex(DAYS, current, 'ArrowDown')).toBe(current); // bottom stays
    for (let step = 5; step >= 0; step -= 1) {
      current = nextCellIndex(DAYS, current, 'ArrowUp');
      expect(weekdayOfYmd(DAYS[current])).toBe(step);
    }
    expect(nextCellIndex(DAYS, current, 'ArrowUp')).toBe(current); // top stays
  });

  test('ArrowLeft/ArrowRight keep the weekday row and move one column', () => {
    for (let row = 0; row <= 6; row += 1) {
      const current = fullColumnStart + row;
      const right = nextCellIndex(DAYS, current, 'ArrowRight');
      expect(weekColumnOf(right, START_WEEKDAY)).toBe(2);
      expect(weekdayOfYmd(DAYS[right])).toBe(row);
      expect(nextCellIndex(DAYS, right, 'ArrowLeft')).toBe(current);
    }
  });

  test('Home/End from every position land on the column ends', () => {
    for (let row = 0; row <= 6; row += 1) {
      const current = fullColumnStart + row;
      expect(nextCellIndex(DAYS, current, 'Home')).toBe(fullColumnStart);
      expect(nextCellIndex(DAYS, current, 'End')).toBe(fullColumnStart + 6);
    }
  });

  test('the whole grid: every key answers an in-range index and never invents a day', () => {
    for (let current = 0; current <= LAST; current += 1) {
      for (const key of GRID_NAV_KEYS) {
        const next = nextCellIndex(DAYS, current, key);
        expect(Number.isInteger(next)).toBe(true);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThanOrEqual(LAST);
        expect(isValidYmd(DAYS[next])).toBe(true);
        if (key === 'ArrowUp' || key === 'ArrowDown') {
          expect(weekColumnOf(next, START_WEEKDAY)).toBe(weekColumnOf(current, START_WEEKDAY));
        }
        if (key === 'ArrowLeft' || key === 'ArrowRight') {
          const drift = weekColumnOf(next, START_WEEKDAY) - weekColumnOf(current, START_WEEKDAY);
          expect(drift === 0 || Math.abs(drift) === 1).toBe(true);
        }
      }
    }
  });
});

describe('PageUp/PageDown month jumps', () => {
  test('same day of month one calendar month on/off', () => {
    const march31 = indexOfDay('2026-03-31');
    expect(DAYS[nextCellIndex(DAYS, march31, 'PageUp')]).toBe('2026-02-28');
    const jan31 = indexOfDay('2026-01-31');
    expect(DAYS[nextCellIndex(DAYS, jan31, 'PageDown')]).toBe('2026-02-28');
    const feb28 = indexOfDay('2026-02-28');
    expect(DAYS[nextCellIndex(DAYS, feb28, 'PageDown')]).toBe('2026-03-28');
  });

  test('range-edge clamps: beyond the first/last drawn day lands on the edge', () => {
    expect(nextCellIndex(DAYS, indexOfDay('2025-12-15'), 'PageUp')).toBe(0);
    expect(nextCellIndex(DAYS, indexOfDay('2025-11-28'), 'PageUp')).toBe(0);
    expect(nextCellIndex(DAYS, LAST, 'PageDown')).toBe(LAST);
    expect(nextCellIndex(DAYS, indexOfDay('2026-11-05'), 'PageDown')).toBe(LAST);
  });

  test('leap-day family on a synthetic range (2028-01-31 → 2028-02-29)', () => {
    const days = enumerateDays('2027-12-01', '2028-03-31');
    const index = days.indexOf('2028-01-31');
    expect(days[nextCellIndex(days, index, 'PageDown')]).toBe('2028-02-29');
    const back = days.indexOf('2028-02-29');
    expect(days[nextCellIndex(days, back, 'PageUp')]).toBe('2028-01-29');
  });

  test('a Sunday-first synthetic one-month range: PageDown past the end clamps last, PageUp past the start clamps 0', () => {
    const days = enumerateDays('2026-01-01', '2026-01-31'); // 2026-01-01 is a Thursday
    expect(weekdayOfYmd(days[0])).toBe(4);
    expect(nextCellIndex(days, days.indexOf('2026-01-20'), 'PageDown')).toBe(days.length - 1);
    expect(nextCellIndex(days, days.indexOf('2026-01-10'), 'PageUp')).toBe(0);
    expect(days[nextCellIndex(days, days.indexOf('2026-01-15'), 'PageDown')]).toBe('2026-01-31');
  });
});

describe('RangeError gate (toParts precedent — callers pass validated values only)', () => {
  test('out-of-range or non-integer current throws', () => {
    expect(() => nextCellIndex(DAYS, -1, 'ArrowRight')).toThrow(RangeError);
    expect(() => nextCellIndex(DAYS, DAYS.length, 'ArrowLeft')).toThrow(RangeError);
    expect(() => nextCellIndex(DAYS, 1.5, 'Home')).toThrow(RangeError);
    expect(() => nextCellIndex(DAYS, Number.NaN, 'End')).toThrow(RangeError);
  });

  test('a non-array or empty days throws', () => {
    expect(() => nextCellIndex([] as string[], 0, 'ArrowUp')).toThrow(RangeError);
    expect(() => nextCellIndex('not-an-array' as unknown as string[], 0, 'ArrowUp')).toThrow(RangeError);
  });

  test('an unvalidated day in the array throws loudly (never silently focuses)', () => {
    const poisoned = [...DAYS];
    poisoned[0] = '2026-02-30';
    expect(() => nextCellIndex(poisoned, 5, 'ArrowLeft')).toThrow(RangeError);
  });
});

describe('type-surface pin', () => {
  test('GridNavKey covers exactly the eight movement keys (compile-time list)', () => {
    const keys: GridNavKey[] = [
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
      'PageUp',
      'PageDown',
    ];
    expect(keys).toEqual([...GRID_NAV_KEYS]);
  });
});
