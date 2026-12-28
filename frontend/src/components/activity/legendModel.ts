/**
 * US-12 legend ranges (design §Interfaces — the only module that computes
 * them). Pure; no DOM. Reuses `intensity.levelFor`, so a legend range is
 * by construction the min–max of the days the grid actually shades at
 * that level — the legend can never disagree with the shading (AC-5).
 */
import type { DayCell } from './dayGrid';
import { levelFor } from './intensity';
import type { Quartiles } from './intensity';
import { measureValue } from './measure';
import type { Measure } from './measure';

export interface LegendRange {
  /** min–max of the level's selected-measure values; both null ⇒ renders '–'. */
  readonly min: number | null;
  readonly max: number | null;
}

const NO_RANGE: LegendRange = { min: null, max: null };

/**
 * The four level-1…4 ranges for the selected measure over the grid's own
 * cells: value v = measureValue(cell, measure) is collected for every cell
 * with levelFor(cell, quartiles, measure) === level. A level with no days
 * (or quartiles === null, or rows: []) yields { min: null, max: null }.
 * Fewer than four active days still yields exactly the §6 rank buckets
 * levelFor assigns — single-day levels read as single-value ranges.
 * Index 0 = level 1 … index 3 = level 4 (level 0 is the fixed 'None' line).
 */
export function legendRanges(
  cells: readonly DayCell[],
  quartiles: Quartiles | null,
  measure: Measure,
): readonly [LegendRange, LegendRange, LegendRange, LegendRange] {
  if (quartiles === null || cells.length === 0) {
    return [NO_RANGE, NO_RANGE, NO_RANGE, NO_RANGE];
  }
  const lows = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  const highs = [0, 0, 0, 0];
  for (const cell of cells) {
    // the SAME bucketing call the grid paints with — bucket identity by
    // construction, not convention (design Patterns: Presentable Model).
    const level = levelFor(cell, quartiles, measure);
    if (level === 0) {
      continue;
    }
    const value = measureValue(cell, measure);
    const slot = level - 1;
    if (value < lows[slot]) lows[slot] = value;
    if (value > highs[slot]) highs[slot] = value;
  }
  const rangeAt = (level: number): LegendRange => {
    const slot = level - 1;
    return lows[slot] === Number.POSITIVE_INFINITY
      ? NO_RANGE
      : { min: lows[slot], max: highs[slot] };
  };
  return [rangeAt(1), rangeAt(2), rangeAt(3), rangeAt(4)];
}
