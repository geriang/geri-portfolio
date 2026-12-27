/**
 * US-6 shading contract (design §Intensity mapping — the tech-lead-fixed
 * contract). Pure; no DOM, no tokens import (colour lookup is the
 * activityTokens facade's job). ADR-5/design-system §6 scale family:
 * quartiles of the non-zero day totals in view ("empty plus four levels").
 */
import type { DayCell } from './dayGrid';
import { DEFAULT_MEASURE, measureValue } from './measure';
import type { Measure } from './measure';

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

export interface Quartiles {
  readonly q1: number;
  readonly q2: number;
  readonly q3: number;
}

/**
 * Nearest-rank-low quartiles of the ACTIVE day totals (tokens > 0) in the
 * served range: V sorted ascending, qN = V[floor((n−1)·N/4)] — integer floor,
 * no interpolation. `null` when fewer than one positive value exists (the
 * all-empty / prompts-only boundary cases).
 */
export function computeQuartiles(activeTotals: readonly number[]): Quartiles | null {
  const values = activeTotals
    .filter(value => typeof value === 'number' && Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (values.length < 1) {
    return null;
  }
  const at = (fraction: number): number => values[Math.floor((values.length - 1) * fraction)];
  return { q1: at(0.25), q2: at(0.5), q3: at(0.75) };
}

/**
 * Level for one cell. Comparison-based ties (`≤`) keep duplicate totals on
 * identical levels — and therefore on identical token colours (AC-4).
 * A day that has rows but zero tokens is still activity (GitHub shades by
 * presence) → level 1. `quartiles === null` only ever co-occurs with empty
 * cells in-app; an active cell then still floors at level 1.
 *
 * US-9 (design §Modules + owner-accepted OQ-U9-4): the level is taken from
 * the SELECTED measure's series — a day whose selected measure value is 0
 * floors at level 0 under `prompts` (0 prompts is empty in prompts shading,
 * the measure-true answer) but keeps the shipped US-6 floor of level 1 under
 * `tokens` (assistant-only rows are still activity). `prompts` is optional
 * so the pre-US-9 two-argument callers ({ tokens, isEmpty }) stay
 * type-clean; a missing prompts reads as 0 (never a real payload case —
 * buildDayCells always fills both series).
 */
export function levelFor(
  cell: Pick<DayCell, 'tokens' | 'isEmpty'> & Partial<Pick<DayCell, 'prompts'>>,
  quartiles: Quartiles | null,
  measure: Measure = DEFAULT_MEASURE,
): HeatLevel {
  if (cell.isEmpty) {
    return 0;
  }
  const value = measureValue({ tokens: cell.tokens, prompts: cell.prompts ?? 0 }, measure);
  if (value <= 0) {
    return measure === 'tokens' ? 1 : 0;
  }
  if (quartiles === null) {
    return 1;
  }
  if (value <= quartiles.q1) {
    return 1;
  }
  if (value <= quartiles.q2) {
    return 2;
  }
  if (value <= quartiles.q3) {
    return 3;
  }
  return 4;
}
