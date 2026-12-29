/**
 * US-10 pure filter module (design §Interfaces): the FilterState vocabulary
 * and every pure operation over it — AND filtering, the active/no-op/no-
 * match predicates, announcement stats and the Retry keep-and-clear prune.
 *
 * The filter is a display-only client-side transformation of the ONE loaded
 * payload (ADR-5): served rows are never mutated, comparison is byte-equal
 * `===` on the payload strings (no trimming, casing, sorting or normalis-
 * ation anywhere — BR-5/BR-6), and `day_local` stays the sole day authority
 * (BR-4): the module carries no clock construction and no locale formatting
 * at all, which its suite enforces as a zero-tolerance source scan (the
 * US-8/US-9 grouping-authority pattern).
 *
 * Dependencies: the ActivityGroupRow/ActivityMetadata types, the Measure
 * choice and dayGrid.isValidYmd — nothing else (mirror of splits.ts).
 */
import { isValidYmd } from './dayGrid';
import type { Measure } from './measure';
import type { ActivityGroupRow, ActivityMetadata } from './activityTypes';

/**
 * The visitor's at-most-one-value-per-dimension choice (screen § Filter
 * state). "All" is the null state of a dimension, never a payload string.
 */
export interface FilterState {
  readonly model: string | null;
  readonly taskType: string | null;
}

/** The shared empty answer (Null-Object): nothing filtered out. */
export const UNFILTERED: FilterState = Object.freeze({ model: null, taskType: null });

/** The two filterable dimensions (chip order: Model first, then Task type). */
export type FilterDimension = 'model' | 'taskType';

/** True when either dimension carries a value (the band/notice gate). */
export function isFilterActive(filter: FilterState): boolean {
  return filter.model !== null || filter.taskType !== null;
}

/**
 * AND-combined row filter over the served payload: a row matches when its
 * `model` equals the model value (when set) AND its `task_type` equals the
 * task-type value (when set) — byte-equal on the payload strings, so a
 * case- or space-different filter value never matches (BR-5/BR-6).
 * Returns a NEW array; identity (the same reference) when unfiltered.
 */
export function applyFilter(
  rows: readonly ActivityGroupRow[],
  filter: FilterState,
): readonly ActivityGroupRow[] {
  if (!isFilterActive(filter)) {
    return rows;
  }
  return rows.filter(
    row =>
      (filter.model === null || row.model === filter.model) &&
      (filter.taskType === null || row.task_type === filter.taskType),
  );
}

/**
 * True when re-selecting the value already shown (the container no-ops:
 * nothing recomputes, nothing announces — US-9's selectMeasure posture).
 * Selecting "All" (`null`) while the dimension is already All is a no-op.
 */
export function filterChangeIsNoop(
  filter: FilterState,
  dimension: FilterDimension,
  value: string | null,
): boolean {
  return filter[dimension] === value;
}

/**
 * The R-M trigger boundary (screen R-M): the notice shows ONLY when a
 * filter is active, the served payload has rows and the filtered set is
 * empty. A `rows: []` payload is US-11's "No data yet" territory and can
 * never raise R-M.
 */
export function isNoMatch(
  servedRows: readonly ActivityGroupRow[],
  filteredRows: readonly ActivityGroupRow[],
  filter: FilterState,
): boolean {
  return isFilterActive(filter) && servedRows.length > 0 && filteredRows.length === 0;
}

/** Announcement figures (screen microcopy rules). */
export interface FilterStats {
  /** Distinct valid-day `day_local`s with ≥ 1 matching row. */
  readonly activeDays: number;
  /** Σ measure over matching rows: tokens = Σ(input+output), prompts = Σ prompt_count. */
  readonly figure: number;
}

/**
 * The announcement stats of one row set for the current measure. A day
 * counts as active on ≥ 1 matching row (screen microcopy — not on a
 * positive measure value); rows whose `day_local` fails isValidYmd never
 * key a day (BR-4: malformed day_locals are dropped exactly as the
 * downstream gates drop them) but still contribute to the figure, the
 * same row-level participation `applyFilter` gives them.
 */
export function filterStats(
  rows: readonly ActivityGroupRow[],
  measure: Measure,
): FilterStats {
  const days = new Set<string>();
  let figure = 0;
  for (const row of rows) {
    if (isValidYmd(row.day_local)) {
      days.add(row.day_local);
    }
    figure +=
      measure === 'tokens' ? row.input_tokens + row.output_tokens : row.prompt_count;
  }
  return { activeDays: days.size, figure };
}

/**
 * Render-time keep-and-clear (OQ-U10-8): drop every dimension whose value
 * the (re-)loaded payload's metadata no longer lists, so a successful US-11
 * Retry never renders one commit under a stale filter. Identity when
 * nothing is pruned (the prune of a pruned filter converges — StrictMode
 * safe).
 */
export function pruneFilter(filter: FilterState, metadata: ActivityMetadata): FilterState {
  const model =
    filter.model !== null && metadata.models.includes(filter.model) ? filter.model : null;
  const taskType =
    filter.taskType !== null && metadata.taskTypes.includes(filter.taskType)
      ? filter.taskType
      : null;
  if (model === filter.model && taskType === filter.taskType) {
    return filter;
  }
  return { model, taskType };
}

/**
 * The vanished values in chip order (Model first, then Task type) — the
 * Retry reset announcement names the first one (design OQ-D1).
 */
export function removedFilterValues(
  filter: FilterState,
  metadata: ActivityMetadata,
): readonly string[] {
  const removed: string[] = [];
  if (filter.model !== null && !metadata.models.includes(filter.model)) {
    removed.push(filter.model);
  }
  if (filter.taskType !== null && !metadata.taskTypes.includes(filter.taskType)) {
    removed.push(filter.taskType);
  }
  return removed;
}
