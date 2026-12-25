/**
 * US-7 pure day-detail aggregation + display formatting (design §Modules).
 * No DOM, no React, no tokens import: sums, distinct lists and the
 * date/count labels are derived entirely from the in-memory US-4 rows.
 *
 * BR-4 posture: `formatDayLabel` reads the `day_local` string through the
 * dayGrid weekday/month authorities over static lookup tables — the module
 * carries no clock construction and no locale formatting anywhere (the
 * suite below scans the source), so a displayed date can never be
 * re-derived from a timestamp or a locale. `formatCount` groups by hand for
 * the same determinism (design "static-table formatting" pattern).
 */
import { isValidYmd, monthOfYmd, weekdayOfYmd } from './dayGrid';
import type { Ymd } from './dayGrid';
import type { ActivityGroupRow } from './activityTypes';

/** One day's FR-5 display aggregate (the closed six-field allow-list). */
export interface DayDetail {
  readonly day: Ymd;
  /** true when the payload holds no row for this day_local (AC-4). */
  readonly isEmpty: boolean;
  /** Σ input_tokens over the day's rows. */
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Σ prompt_count across the day's (tool, model, task_type) rows (AC-1). */
  readonly prompts: number;
  /** distinct `model`, first-occurrence payload order (BR-5 verbatim). */
  readonly models: readonly string[];
  /** distinct `task_type`, first-occurrence payload order. */
  readonly taskTypes: readonly string[];
}

/** Static weekday table — same Sunday-first authority as weekdayOfYmd. */
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** Static calendar-month table — same authority as monthOfYmd. */
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** The one empty answer (Null-Object): every gap day maps onto this. */
function emptyDetail(day: Ymd): DayDetail {
  return {
    day,
    isEmpty: true,
    inputTokens: 0,
    outputTokens: 0,
    prompts: 0,
    models: [],
    taskTypes: [],
  };
}

/**
 * Aggregate every payload day into its display detail. Rows with an invalid
 * `day_local` never key (defence in depth — dayIndex drops them upstream
 * too); distinct lists keep first-occurrence payload order, never sorted.
 */
export function buildDayDetails(rows: readonly ActivityGroupRow[]): Map<Ymd, DayDetail> {
  const details = new Map<Ymd, DayDetail>();
  for (const row of rows) {
    if (!isValidYmd(row.day_local)) {
      continue;
    }
    const day = row.day_local as Ymd;
    const existing = details.get(day);
    if (existing === undefined) {
      details.set(day, {
        day,
        isEmpty: false,
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
        prompts: row.prompt_count,
        models: [row.model],
        taskTypes: [row.task_type],
      });
      continue;
    }
    const models = existing.models.includes(row.model) ? existing.models : [...existing.models, row.model];
    const taskTypes = existing.taskTypes.includes(row.task_type)
      ? existing.taskTypes
      : [...existing.taskTypes, row.task_type];
    details.set(day, {
      day,
      isEmpty: false,
      inputTokens: existing.inputTokens + row.input_tokens,
      outputTokens: existing.outputTokens + row.output_tokens,
      prompts: existing.prompts + row.prompt_count,
      models,
      taskTypes,
    });
  }
  return details;
}

/**
 * Null-Object lookup (design pattern): a day absent from the map renders a
 * complete zero answer (AC-4), never `undefined` branches downstream.
 */
export function detailFor(details: Map<Ymd, DayDetail>, day: Ymd): DayDetail {
  return details.get(day) ?? emptyDetail(day);
}

/**
 * `day_local` → 'Fri 27 Nov 2026' via the static tables above and the
 * dayGrid weekday/month authorities. Throws RangeError on an invalid Ymd
 * (isValidYmd's answer is never silently formatted).
 */
export function formatDayLabel(day: Ymd): string {
  if (!isValidYmd(day)) {
    throw new RangeError(`not a validated YYYY-MM-DD date: ${String(day)}`);
  }
  const weekday = WEEKDAY_SHORT[weekdayOfYmd(day)];
  const month = MONTH_SHORT[monthOfYmd(day)];
  return `${weekday} ${day.slice(8, 10)} ${month} ${day.slice(0, 4)}`;
}

/**
 * Exact-integer thousands grouping: 18240 → '18,240'. Hand-rolled (no
 * locale machinery — identical output in every environment, jest included).
 * Throws RangeError on non-integer or negative input.
 */
export function formatCount(value: number): string {
  if (!Number.isInteger(value)) {
    throw new RangeError(`formatCount needs an integer: ${String(value)}`);
  }
  if (value < 0) {
    throw new RangeError(`formatCount needs a non-negative value: ${String(value)}`);
  }
  const digits = String(value);
  const groups: string[] = [];
  let end = digits.length;
  while (end > 3) {
    groups.unshift(digits.slice(end - 3, end));
    end -= 3;
  }
  groups.unshift(digits.slice(0, end));
  return groups.join(',');
}
