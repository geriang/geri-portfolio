/**
 * US-6 pure calendar/grid maths (design §Modules). No DOM, no React; the only
 * clock touchpoint is `todayInTimeZone`, used solely when the API echoes a
 * null range (US-4 AC-3). Weekday/month come from the `day_local` string via
 * UTC calendar arithmetic — never a timestamp→day re-derivation (BR-4).
 *
 * `isValidYmd`/`addMonths` mirror backend/src/activity/timeRange.ts and are
 * unit-tested against its documented clamping cases.
 */
import type { ActivityGroupRow, ActivityMetadata } from './activityTypes';

/** A VALIDATED 'YYYY-MM-DD' calendar date (only `isValidYmd` certifies one). */
export type Ymd = string;

export interface ActivityRange {
  readonly from: Ymd;
  readonly to: Ymd;
}

/** One served calendar day: payload sums, or an `isEmpty` fill (FR-3). */
export interface DayCell {
  readonly day: Ymd;
  readonly tokens: number;
  readonly prompts: number;
  readonly isEmpty: boolean;
}

/** Hard cap on an enumerated range; anything longer is treated as hostile. */
export const MAX_RANGE_DAYS = 400;

/** Client default range width in months when metadata echoes nulls. */
export const DEFAULT_RANGE_MONTHS = 12;

/** Mirrors dayLocal.ts DEFAULT_TIMEZONE: rendered days are SGT days. */
export const CLIENT_TIME_ZONE = 'Asia/Singapore';

const DAY_MS = 24 * 60 * 60 * 1000;
const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/**
 * true iff `value` is a string matching YYYY-MM-DD whose y/m/d round-trip
 * through Date.UTC reproduces exactly (so 2026-02-30, 2026-13-01 and
 * '2026-1-5' are false).
 */
export function isValidYmd(value: unknown): value is Ymd {
  if (typeof value !== 'string' || !YMD_PATTERN.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const instant = new Date(Date.UTC(year, month - 1, day));
  return (
    instant.getUTCFullYear() === year &&
    instant.getUTCMonth() === month - 1 &&
    instant.getUTCDate() === day
  );
}

function toParts(value: Ymd): { year: number; month: number; day: number } {
  if (!isValidYmd(value)) {
    throw new RangeError(`not a validated YYYY-MM-DD date: ${String(value)}`);
  }
  return {
    year: Number(value.slice(0, 4)),
    month: Number(value.slice(5, 7)),
    day: Number(value.slice(8, 10)),
  };
}

/**
 * Calendar-month arithmetic keeping day-of-month, clamped to the target
 * month's last day (2028-02-29 -12 → 2027-02-28; 2026-03-31 -12 →
 * 2025-03-31). Throws RangeError on non-dates or non-integer offsets.
 */
export function addMonths(value: Ymd, months: number): Ymd {
  const { year, month, day } = toParts(value);
  if (!Number.isInteger(months)) {
    throw new RangeError('addMonths requires an integer month offset');
  }
  const total = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(total / 12);
  const targetMonth = total - targetYear * 12; // 0-based, always 0..11
  const lastDayOfMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return `${pad(targetYear, 4)}-${pad(targetMonth + 1, 2)}-${pad(Math.min(day, lastDayOfMonth), 2)}`;
}

function toUtcMs(value: Ymd): number {
  const { year, month, day } = toParts(value);
  return Date.UTC(year, month - 1, day);
}

/**
 * Whole days between two validated dates: toUtcMs − fromUtcMs in whole
 * days; 0 for the same day. Throws RangeError on an invalid endpoint or an
 * inverted range (toParts/enumerateDays precedent — US-11 band maths is
 * only ever fed validated day_locals, so a throw there is a real bug).
 */
export function daysBetween(from: Ymd, to: Ymd): number {
  const start = toUtcMs(from);
  const end = toUtcMs(to);
  if (end < start) {
    throw new RangeError(`range is inverted: ${to} < ${from}`);
  }
  return Math.round((end - start) / DAY_MS);
}

/**
 * Inclusive [from, to] day list, ascending (from === to yields one day).
 * Throws RangeError on invalid endpoints, from > to, or a range longer than
 * MAX_RANGE_DAYS days (hostile/mis-set API protection).
 */
export function enumerateDays(from: Ymd, to: Ymd): Ymd[] {
  const start = toUtcMs(from);
  const end = toUtcMs(to);
  if (start > end) {
    throw new RangeError(`range is inverted: ${from} > ${to}`);
  }
  const length = Math.round((end - start) / DAY_MS) + 1;
  if (length > MAX_RANGE_DAYS) {
    throw new RangeError(`range exceeds the ${MAX_RANGE_DAYS}-day cap`);
  }
  const days: Ymd[] = [];
  for (let time = start; time <= end; time += DAY_MS) {
    days.push(new Date(time).toISOString().slice(0, 10));
  }
  return days;
}

/** Sunday-first weekday index (A-8): 0 = Sunday … 6 = Saturday. */
export function weekdayOfYmd(value: Ymd): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  return new Date(toUtcMs(value)).getUTCDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

/** Calendar month of a validated date: 0 = January … 11 = December. */
export function monthOfYmd(value: Ymd): number {
  return new Date(toUtcMs(value)).getUTCMonth();
}

/** Group rows by their (valid) day_local; malformed day_locals never key. */
export function dayIndex(rows: readonly ActivityGroupRow[]): Map<Ymd, ActivityGroupRow[]> {
  const index = new Map<Ymd, ActivityGroupRow[]>();
  for (const row of rows) {
    if (!isValidYmd(row.day_local)) {
      continue;
    }
    const bucket = index.get(row.day_local);
    if (bucket === undefined) {
      index.set(row.day_local, [row]);
    } else {
      bucket.push(row);
    }
  }
  return index;
}

/**
 * One DayCell per calendar day of the served range, ascending: days with
 * rows carry summed tokens (input+output) and prompts; absent days are
 * filled with `isEmpty: true` (FR-3). Rows with malformed day_local are
 * dropped; rows outside the range are never rendered (BR-4: rendered days
 * come only from the enumerated range + day_local strings).
 */
export function buildDayCells(range: ActivityRange, rows: readonly ActivityGroupRow[]): DayCell[] {
  const index = dayIndex(rows);
  return enumerateDays(range.from, range.to).map(day => {
    const dayRows = index.get(day);
    if (dayRows === undefined) {
      return { day, tokens: 0, prompts: 0, isEmpty: true };
    }
    let tokens = 0;
    let prompts = 0;
    for (const row of dayRows) {
      tokens += row.input_tokens + row.output_tokens;
      prompts += row.prompt_count;
    }
    return { day, tokens, prompts, isEmpty: false };
  });
}

/** The SGT calendar date an instant falls on (used only for the null-range default). */
export function todayInTimeZone(instant: Date): Ymd {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CLIENT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes): string => {
    const found = parts.find(p => p.type === type);
    if (found === undefined) {
      throw new RangeError(`missing ${type} part for ${instant.toISOString()}`);
    }
    return found.value;
  };
  return `${pad(Number(part('year')), 4)}-${pad(Number(part('month')), 2)}-${pad(Number(part('day')), 2)}`;
}

/**
 * The grid's day authority (design §Fetch hook contract): the server-echoed
 * `metadata.from`/`to` when non-null (the parser guarantees both-null or
 * both-valid), else the client's own 12-month default range derived from the
 * injected instant (US-4 AC-3 empty dataset).
 */
export function resolveRange(metadata: ActivityMetadata, instant: Date): ActivityRange {
  if (metadata.from !== null && metadata.to !== null) {
    return { from: metadata.from, to: metadata.to };
  }
  const today = todayInTimeZone(instant);
  return { from: addMonths(today, -DEFAULT_RANGE_MONTHS), to: today };
}
