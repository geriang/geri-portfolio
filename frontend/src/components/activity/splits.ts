/**
 * US-9 pure split aggregation (design §Modules): the FR-8/FR-9 view of the
 * SERVED RANGE (story Notes — not the visible grid) over one dimension
 * (`model` or `task_type`). Pure: no clock, no locale, no network, no UI
 * framework — the BR-4/NFR-11 posture of summaryStats.ts, source-scanned by
 * the suite.
 *
 * Grouping keys off the payload's `day_local` strings ONLY, gated by
 * dayGrid.isValidYmd before any aggregation (the US-8 usedDays precedent):
 * a row whose day_local fails validation contributes nothing — neither
 * figures nor enumeration. Names are payload strings kept byte-verbatim
 * (BR-5/BR-6, ADR-4: labels are classifier output, rendered never remapped).
 */
import { isValidYmd } from './dayGrid';
import { measureValue } from './measure';
import type { Measure } from './measure';
import type { ActivityGroupRow } from './activityTypes';

/** The two US-9 split dimensions (US-20 adds `tool` later, same door). */
export type SplitDimension = 'model' | 'task_type';

/** UX owner decision 2026-12-26: top 5 + "Show all N" with inner scroll. */
export const TOP_N = 5;

/** One split row: byte-verbatim name, summed value, whole-percent share. */
export interface SplitEntry {
  /** payload string, byte-verbatim (BR-5); may contain any characters */
  readonly name: string;
  /** Σ (input+output) or Σ prompt_count over the served range per name */
  readonly value: number;
  /** whole %, largest-remainder; visible + hidden rows sum to 100 */
  readonly sharePercent: number;
}

/**
 * Whole percents summing to exactly 100 (largest remainder: floor each
 * quota, then hand the outstanding seats to the largest fractional
 * remainders, exact ties to the earlier index — stable). A total of 0
 * short-circuits to an all-zero answer BEFORE any division: no NaN, no
 * Infinity, ever (design Error-handling table).
 */
export function largestRemainderShares(values: readonly number[]): number[] {
  const shares = values.map(() => 0);
  let total = 0;
  for (const value of values) {
    total += value;
  }
  if (total === 0) {
    return shares; // all-zero in → all-zero out, no division performed
  }
  let allocated = 0;
  const remainders: number[] = [];
  values.forEach((value, index) => {
    const scaled = value * 100; // integer arithmetic: no float quota drift
    shares[index] = Math.floor(scaled / total);
    remainders[index] = scaled - shares[index] * total;
    allocated += shares[index];
  });
  // Hand out the outstanding seats: largest remainder first, earlier index
  // wins exact ties (stable, deterministic).
  const order = values.map((_, index) => index).sort((a, b) => remainders[b] - remainders[a] || a - b);
  let outstanding = 100 - allocated;
  for (let seat = 0; seat < outstanding; seat += 1) {
    shares[order[seat]] += 1;
  }
  return shares;
}

/**
 * Group the served rows over one dimension for the WHOLE payload (US-10
 * will pass a filtered row set — same parameterisation as US-8's tiles).
 *
 * Enumeration = names present in (valid-day) rows ∩ `metadataValues`: a
 * row value absent from the metadata list stays out, and a metadata entry
 * without rows stays out (payload authority, screen UI-3 / design OQ-D2).
 * A name with rows still enumerates when its selected-measure sum is 0
 * (row exists ⇒ row listed, `0 · 0 %`).
 *
 * Order: value desc, then name asc by code units (String comparison —
 * deterministic and source-scan-safe). Shares are whole percents from
 * largestRemainderShares over the ordered values, so visible + hidden rows
 * together sum to 100 (UX microcopy rule).
 */
export function computeSplits(
  rows: readonly ActivityGroupRow[],
  metadataValues: readonly string[],
  dimension: SplitDimension,
  measure: Measure,
): SplitEntry[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (!isValidYmd(row.day_local)) {
      continue; // BR-4: a malformed day_local never contributes
    }
    const value = measureValue(
      { tokens: row.input_tokens + row.output_tokens, prompts: row.prompt_count },
      measure,
    );
    const name = row[dimension];
    totals.set(name, (totals.get(name) ?? 0) + value);
  }
  const allowed = new Set(metadataValues);
  const entries: SplitEntry[] = [];
  for (const [name, value] of totals) {
    if (!allowed.has(name)) {
      continue; // enumeration is metadata ∩ rows (design OQ-D2)
    }
    entries.push({ name, value, sharePercent: 0 });
  }
  entries.sort((a, b) => b.value - a.value || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const shares = largestRemainderShares(entries.map(entry => entry.value));
  return entries.map((entry, index) => ({ ...entry, sharePercent: shares[index] }));
}
