/**
 * US-8 pure totals/streaks aggregation + display formatting (design
 * "pure import-light module" pattern, mirroring dayDetails.ts). No DOM, no
 * React, no tokens import: the three FR-6 totals, the FR-7 streaks and the
 * heading/short-figure labels derive entirely from the in-memory US-4 rows
 * already parsed by activityTypes (zero new requests, ADR-5).
 *
 * BR-4 posture: a `day_local` string is the ONLY day authority. Streak
 * consecutiveness is YYYY-MM-DD calendar arithmetic delegated to dayGrid's
 * enumerateDays (UTC construction from parsed components lives there, not
 * here); this module carries no clock construction and no locale formatting
 * anywhere (the suite below scans the source), so a figure can never shift
 * by re-parsing timestamps (NFR-11).
 *
 * Streak bounds are explicit parameters (story Notes: a definition change
 * stays local; US-10 re-confirmation — the aggregation input is a
 * parameterised row set so US-10 can pass filtered rows unchanged).
 */
import { enumerateDays, isValidYmd, monthOfYmd, todayInTimeZone, CLIENT_TIME_ZONE } from './dayGrid';
import type { Ymd } from './dayGrid';
import { formatCount } from './dayDetails';
import type { ActivityGroupRow } from './activityTypes';

/** The three FR-6 whole-range totals (plain integer sums, AC-1). */
export interface Totals {
  /** Σ input_tokens over every parsed row in the payload. */
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Σ prompt_count over every parsed row in the payload. */
  readonly prompts: number;
}

/** Explicit serving bounds for the streak computation (never wall clock). */
export interface StreakBounds {
  readonly from: Ymd;
  readonly to: Ymd;
  /** metadata.asOfDate ?? applied `to`; null or malformed falls back to `to`. */
  readonly asOf: string | null;
}

/** The two FR-7 streak lengths in days. */
export interface Streaks {
  readonly current: number;
  readonly longest: number;
}

/** The empty answer (Null-Object): a payload without rows totals zero. */
const ZERO_TOTALS: Totals = { inputTokens: 0, outputTokens: 0, prompts: 0 };

/**
 * Plain integer sums of the three counted columns over EVERY parsed row of
 * the payload (the allow-list parser already guarantees non-negative
 * integers, AC-1). An empty row set returns the zero totals, never
 * undefined/NaN (AC-4).
 */
export function computeTotals(rows: readonly ActivityGroupRow[]): Totals {
  if (rows.length === 0) {
    return { ...ZERO_TOTALS };
  }
  let inputTokens = 0;
  let outputTokens = 0;
  let prompts = 0;
  for (const row of rows) {
    inputTokens += row.input_tokens;
    outputTokens += row.output_tokens;
    prompts += row.prompt_count;
  }
  return { inputTokens, outputTokens, prompts };
}

/**
 * The used-day authority (BR-4): a `day_local` is "used" when the sum of
 * prompt_count over its rows is > 0 (aggregated across tool/model/
 * task_type rows). Only isValidYmd day_locals ever key a day; malformed
 * ones never participate (dayGrid's dayIndex precedent).
 */
function usedDays(rows: readonly ActivityGroupRow[]): Set<Ymd> {
  const promptsByDay = new Map<Ymd, number>();
  for (const row of rows) {
    if (!isValidYmd(row.day_local)) {
      continue;
    }
    promptsByDay.set(row.day_local, (promptsByDay.get(row.day_local) ?? 0) + row.prompt_count);
  }
  const used = new Set<Ymd>();
  for (const [day, prompts] of promptsByDay) {
    if (prompts > 0) {
      used.add(day);
    }
  }
  return used;
}

/**
 * FR-7 streaks over an explicit bound triple. `current` counts the
 * consecutive used days ending at the LAST used day at or before `asOf`
 * (null/malformed `asOf` falls back to the applied `to`, the same range end
 * the grid already shows); `longest` is the longest consecutive used run
 * inside [from, to]. Consecutiveness runs over dayGrid.enumerateDays
 * (inclusive, capped); an empty used-set answers { current: 0, longest: 0 }
 * (AC-2, AC-4). Throws RangeError on invalid/inverted/over-cap bounds,
 * matching enumerateDays.
 */
export function computeStreaks(
  rows: readonly ActivityGroupRow[],
  bounds: StreakBounds,
): Streaks {
  const used = usedDays(rows);
  const days = enumerateDays(bounds.from, bounds.to);

  let longest = 0;
  let run = 0;
  for (const day of days) {
    run = used.has(day) ? run + 1 : 0;
    if (run > longest) {
      longest = run;
    }
  }

  // Validated-Ymd strings order lexicographically = chronologically; the
  // fallback keeps an absent/malformed asOfDate pinned to the applied `to`.
  const asOf = bounds.asOf !== null && isValidYmd(bounds.asOf) ? bounds.asOf : bounds.to;
  let anchor = days.length - 1;
  while (anchor >= 0 && (days[anchor] > asOf || !used.has(days[anchor]))) {
    anchor -= 1;
  }
  let current = 0;
  if (anchor >= 0) {
    current = 1;
    for (let earlier = anchor - 1; earlier >= 0 && used.has(days[earlier]); earlier -= 1) {
      current += 1;
    }
  }
  return { current, longest };
}

/**
 * Visible short figure (AC-5, UX screen Content table): below 10 000 the
 * full grouped figure via dayDetails.formatCount; 10 000–999 999 one-decimal
 * k rounded half-up with a trailing ".0" dropped (10_000 → '10k',
 * 18_240 → '18.2k', 999_500 → '999.5k'); rounding that reaches 1000k
 * promotes to '1M' (999_950…999_999 → '1M'); ≥ 1 000 000 M with up to two
 * decimals, trailing zeros dropped (1_234_567 → '1.23M'). Rounding is done
 * in integer units (tenths of k / hundredths of M) so no float artefact can
 * move a boundary. Throws RangeError on non-integer or negative input,
 * mirroring formatCount.
 */
export function formatCountShort(value: number): string {
  if (!Number.isInteger(value)) {
    throw new RangeError(`formatCountShort needs an integer: ${String(value)}`);
  }
  if (value < 0) {
    throw new RangeError(`formatCountShort needs a non-negative value: ${String(value)}`);
  }
  if (value < 10_000) {
    return formatCount(value);
  }
  if (value < 1_000_000) {
    const tenthsOfK = Math.round(value / 100); // one decimal in k units
    if (tenthsOfK >= 10_000) {
      return '1M'; // 999_950…999_999 round up across the M boundary
    }
    const whole = Math.floor(tenthsOfK / 10);
    const digit = tenthsOfK % 10;
    return digit === 0 ? `${whole}k` : `${whole}.${digit}k`;
  }
  const hundredthsOfM = Math.round(value / 10_000); // two decimals in M units
  const whole = Math.floor(hundredthsOfM / 100);
  const fraction = hundredthsOfM % 100;
  if (fraction === 0) {
    return `${whole}M`;
  }
  if (fraction % 10 === 0) {
    return `${whole}.${fraction / 10}M`;
  }
  return `${whole}.${String(fraction).padStart(2, '0')}M`;
}

/** Static calendar-month table — same authority as dayGrid.monthOfYmd. */
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** `day_local`-style date → 'D Mon YYYY' (no weekday, §9 "in text" form). */
export function formatDateInText(day: Ymd): string {
  if (!isValidYmd(day)) {
    throw new RangeError(`not a validated YYYY-MM-DD date: ${String(day)}`);
  }
  return `${Number(day.slice(8, 10))} ${MONTH_SHORT[monthOfYmd(day)]} ${day.slice(0, 4)}`;
}

/**
 * Period naming for the summary heading (AC-1: the payload's APPLIED
 * from/to, never wall clock): 'from 1 Dec 2025 to 30 Nov 2026'; a
 * same-day period collapses to 'on 5 Mar 2026' (US-8 screen Content
 * table). Throws RangeError on invalid endpoints instead of formatting
 * an unvalidated date (dayDetails.formatDayLabel precedent).
 */
export function formatPeriodLabel(from: Ymd, to: Ymd): string {
  if (from === to) {
    return `on ${formatDateInText(to)}`;
  }
  return `from ${formatDateInText(from)} to ${formatDateInText(to)}`;
}

/* BR-4 scan boundary */

/* ------------------------------------------------------------------ *
 * US-11 (spec task 5): the last-updated labels. Same BR-4 posture as
 * above — the instant is only ever READ through Intl in the client time
 * zone (the dayGrid.todayInTimeZone precedent), never re-derived from a
 * clock. Both formatters PRE-GUARD the instant: parseActivityPayload
 * accepts any string for lastUpdated, and todayInTimeZone does not throw
 * on an Invalid Date (it yields '0NaN-0NaN-0NaN'), so an unparseable
 * value answers null BEFORE any delegation — never 'NaN', never today.
 * The BR-4 source scan in summaryStats.test.ts enforces exactly this
 * half: no clock construction, no locale strings, instants only ever
 * read through Intl in CLIENT_TIME_ZONE.
 * ------------------------------------------------------------------ */

/** True iff `value` parses to a real instant (Date's own parser, no clock). */
function parsableInstant(value: string): boolean {
  return !Number.isNaN(new Date(value).getTime());
}

/**
 * '2026-11-27T16:15:00.000Z' → '28 Nov 2026, 00:15' — the §9 last-updated
 * line's date/time body, read in CLIENT_TIME_ZONE through the
 * Intl.DateTimeFormat({ timeZone: CLIENT_TIME_ZONE }) precedent; minutes
 * zero-padded; the month name goes through the module's private MONTH_SHORT
 * table (no second table, no locale-named output). null or an unparseable
 * instant → null.
 */
export function formatLastUpdated(lastUpdated: string | null): string | null {
  if (lastUpdated === null || !parsableInstant(lastUpdated)) {
    return null;
  }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CLIENT_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(lastUpdated));
  const part = (type: Intl.DateTimeFormatPartTypes): string => {
    const found = parts.find(p => p.type === type);
    return found === undefined ? '' : found.value;
  };
  const monthIndex = MONTH_SHORT.indexOf(part('month') as (typeof MONTH_SHORT)[number]);
  const day = Number(part('day'));
  const year = part('year');
  const hour = part('hour');
  const minute = part('minute');
  if (
    monthIndex === -1 ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    !/^\d{4}$/.test(year) ||
    !/^\d{2}$/.test(hour) ||
    !/^\d{2}$/.test(minute)
  ) {
    return null;
  }
  return `${day} ${MONTH_SHORT[monthIndex]} ${year}, ${hour}:${minute}`;
}

/**
 * The Singapore CALENDAR DAY (Ymd) of a lastUpdated instant — the date the
 * offline notice quotes (AC-6: the cached copy's own day, never today, and
 * never the UTC date part when it differs from the SGT one). Delegates to
 * the existing dayGrid.todayInTimeZone; null/unparseable → null (the
 * pre-guard is REQUIRED: todayInTimeZone answers '0NaN-0NaN-0NaN' for an
 * Invalid Date rather than throwing).
 */
export function formatCachedDate(lastUpdated: string | null): string | null {
  if (lastUpdated === null || !parsableInstant(lastUpdated)) {
    return null;
  }
  return todayInTimeZone(new Date(lastUpdated));
}
