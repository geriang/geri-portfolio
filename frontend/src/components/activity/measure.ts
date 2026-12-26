/**
 * US-9 measure selection (design §Modules — pure module). The payload is
 * measure-free (ADR-5): a Measure is only a CLIENT-side choice over the two
 * per-day series dayGrid.buildDayCells already computed (`tokens` = Σ
 * input+output, `prompts` = Σ prompt_count). Nothing here reads a clock, a
 * locale or the DOM.
 */

/** What shading and split figures express: token sums or prompt counts. */
export type Measure = 'tokens' | 'prompts';

/** flows OQ-7 (settled by the approved US-9 UX screen): Tokens at first paint. */
export const DEFAULT_MEASURE: Measure = 'tokens';

/**
 * The series value the measure selects for one cell/value pair. The param is
 * structural so both DayCell (grid shading) and SplitEntry-like partials
 * (split figures) flow through the same accessor — Strategy as data
 * (design Patterns table).
 */
export function measureValue(
  cell: { readonly tokens: number; readonly prompts: number },
  measure: Measure,
): number {
  return measure === 'tokens' ? cell.tokens : cell.prompts;
}
