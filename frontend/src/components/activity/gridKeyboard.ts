/**
 * US-12 keyboard navigation maths (design §Interfaces — the only module
 * that owns the navigation policy). Pure: index arithmetic over the
 * grid's drawn day array plus `dayGrid.addMonths` for the month keys.
 * No DOM, no React, no tokens.
 *
 * The §6 key map (adopted verbatim by the US-12 screen):
 * - ArrowLeft/ArrowRight: previous/next week column, same weekday row,
 *   clamped to that column's drawn cells (partial first/last columns);
 * - ArrowUp/ArrowDown: previous/next day within the focused column
 *   (rows Sunday→Saturday); stays at the column's top/bottom;
 * - Home/End: first/last drawn day of the focused column;
 * - PageUp/PageDown: dayGrid.addMonths(day, ∓1) — its month-end clamp is
 *   the "same weekday one calendar month" rule — resolved to an index,
 *   clamped to the first/last drawn day.
 *
 * `days` is the grid's drawn day_locals ascending (the contiguous
 * enumerated range — weekdayOfYmd(days[0]) fixes each column's first row).
 * Out-of-range `current` or a non-array `days` throws RangeError (the
 * dayGrid toParts precedent: callers pass isValidYmd-proven values only).
 */
import { addMonths, daysBetween, weekdayOfYmd } from './dayGrid';
import type { Ymd } from './dayGrid';

export type GridNavKey =
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'Home'
  | 'End'
  | 'PageUp'
  | 'PageDown';

/** The eight §6 movement keys; the grid preventDefaults exactly these (plus ' '). */
export const GRID_NAV_KEYS: readonly GridNavKey[] = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
];

/** Keys that pin the focused day (§6: "Enter or Space pins"). */
export const GRID_ACTIVATE_KEYS: readonly string[] = ['Enter', ' '];

/** Zero-based week column of a cell index given the grid's Sunday-first offset. */
export function weekColumnOf(index: number, startWeekday: number): number {
  return Math.floor((startWeekday + index) / 7);
}

/** Inclusive [lo, hi] drawn-index bounds of week column `column`. */
function columnBounds(column: number, startWeekday: number, length: number): { lo: number; hi: number } {
  const lo = Math.max(7 * column - startWeekday, 0);
  const hi = Math.min(7 * (column + 1) - 1 - startWeekday, length - 1);
  return { lo, hi };
}

/**
 * Index of the cell that receives focus for `key` pressed on cell
 * `current`, returning `current` unchanged at a boundary (the handler
 * still preventDefaults, so an edge key is swallowed, never lost to page
 * scroll).
 */
export function nextCellIndex(days: readonly Ymd[], current: number, key: GridNavKey): number {
  if (!Array.isArray(days) || days.length === 0) {
    throw new RangeError('nextCellIndex needs a non-empty array of drawn days');
  }
  if (!Number.isInteger(current) || current < 0 || current >= days.length) {
    throw new RangeError(`nextCellIndex current is out of range: ${String(current)}`);
  }
  // weekdayOfYmd/addMonths run through dayGrid's toParts gate, so a
  // non-validated day in the array throws RangeError loudly, never silently.
  const startWeekday = weekdayOfYmd(days[0]);
  const column = weekColumnOf(current, startWeekday);
  const { lo, hi } = columnBounds(column, startWeekday, days.length);

  switch (key) {
    case 'ArrowUp':
    case 'ArrowDown': {
      // one row inside the focused column; stays at its top/bottom
      const next = key === 'ArrowUp' ? current - 1 : current + 1;
      return Math.min(Math.max(next, lo), hi);
    }
    case 'ArrowLeft':
    case 'ArrowRight': {
      const targetColumn = key === 'ArrowLeft' ? column - 1 : column + 1;
      const lastColumn = weekColumnOf(days.length - 1, startWeekday);
      if (targetColumn < 0 || targetColumn > lastColumn) {
        return current;
      }
      const bounds = columnBounds(targetColumn, startWeekday, days.length);
      // same weekday row in the neighbouring column, clamped to that
      // column's drawn cells (partial first/last columns)
      const row = (startWeekday + current) % 7;
      const target = 7 * targetColumn - startWeekday + row;
      return Math.min(Math.max(target, bounds.lo), bounds.hi);
    }
    case 'Home':
      return lo;
    case 'End':
      return hi;
    case 'PageUp':
    case 'PageDown': {
      const delta = key === 'PageUp' ? -1 : 1;
      const target = addMonths(days[current], delta);
      // clamped to the first/last drawn day; inside the range the drawn
      // days are contiguous (enumerateDays), so the day-difference is the
      // exact index of the same-day-of-month landing cell.
      if (target <= days[0]) {
        return 0;
      }
      if (target >= days[days.length - 1]) {
        return days.length - 1;
      }
      return daysBetween(days[0], target);
    }
  }
}
