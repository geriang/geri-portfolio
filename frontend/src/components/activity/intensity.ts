/**
 * US-6 shading contract (design §Intensity mapping — the tech-lead-fixed
 * contract). Pure; no DOM, no tokens import (colour lookup is the
 * activityTokens facade's job). ADR-5/design-system §6 scale family:
 * quartiles of the non-zero day totals in view ("empty plus four levels").
 */
import type { DayCell } from './dayGrid';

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
 */
export function levelFor(cell: Pick<DayCell, 'tokens' | 'isEmpty'>, quartiles: Quartiles | null): HeatLevel {
  if (cell.isEmpty) {
    return 0;
  }
  if (cell.tokens <= 0 || quartiles === null) {
    return 1;
  }
  if (cell.tokens <= quartiles.q1) {
    return 1;
  }
  if (cell.tokens <= quartiles.q2) {
    return 2;
  }
  if (cell.tokens <= quartiles.q3) {
    return 3;
  }
  return 4;
}
