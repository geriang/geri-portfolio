/**
 * US-12 table rows (design §Interfaces — the only module that builds
 * them). Pure; no DOM. The single ADR-5 payload in, text rows out: one
 * body row per populated day, newest first, values precomposed so the
 * component renders no logic (Presentable Model).
 *
 * The grouping gate and the first-occurrence list convention follow
 * dayDetails.buildDayDetails through dayGrid.dayIndex; ~20 lines of
 * grouping duplicate that shape on purpose so US-7's closed six-field
 * DayDetail contract stays untouched (owner-adopted design decision).
 */
import { dayIndex } from './dayGrid';
import type { Ymd } from './dayGrid';
import { formatDateInText } from './summaryStats';
import type { ActivityGroupRow } from './activityTypes';

/** One table body row: the AC-3 minimum six columns plus Tools (screen OQ-U12-5). */
export interface TableRow {
  readonly day: Ymd;
  /** '12 Mar 2024' — §9 text form via summaryStats.formatDateInText. */
  readonly dateText: string;
  /** Σ input_tokens over the day's rows (rendered via dayDetails.formatCount). */
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Σ prompt_count over the day's rows. */
  readonly prompts: number;
  /** distinct model, first-occurrence payload order (buildDayDetails pattern). */
  readonly models: readonly string[];
  readonly taskTypes: readonly string[];
  /** distinct tool, first-occurrence payload order. */
  readonly tools: readonly string[];
}

/** push-once helper (buildDayDetails' distinct-list convention). */
function extend(values: readonly string[], value: string): readonly string[] {
  return values.includes(value) ? values : [...values, value];
}

/**
 * Group payload rows by day_local (dayIndex gates malformed keys — those
 * days are absent from the table AND already labelled empty in the grid),
 * newest first (day strings sort chronologically). Days with no rows
 * never appear. Empty input answers the empty array (caption + header
 * render over an honest empty tbody — screen States row "ready (zero
 * data)").
 */
export function buildTableRows(rows: readonly ActivityGroupRow[]): readonly TableRow[] {
  const built: TableRow[] = [];
  for (const [day, dayRows] of dayIndex(rows)) {
    let inputTokens = 0;
    let outputTokens = 0;
    let prompts = 0;
    let models: readonly string[] = [];
    let taskTypes: readonly string[] = [];
    let tools: readonly string[] = [];
    for (const row of dayRows) {
      inputTokens += row.input_tokens;
      outputTokens += row.output_tokens;
      prompts += row.prompt_count;
      models = extend(models, row.model);
      taskTypes = extend(taskTypes, row.task_type);
      tools = extend(tools, row.tool);
    }
    built.push({ day, dateText: formatDateInText(day), inputTokens, outputTokens, prompts, models, taskTypes, tools });
  }
  // day_local strings sort chronologically; newest first (AC-3/§8.9).
  built.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return built;
}
