/**
 * US-11 band-model resolver (design §Interfaces — the "Model-View
 * separation" pattern): pure, no React, no Date.now() — everything is
 * passed in. resolveBandModel is the ONE priority table (1 > 3 > 4 > 5)
 * and also the ONLY place the offline noticeLabel and the last-updated
 * line are composed, from the activityCopy fragments, so no punctuation
 * or spacing literal ever appears in JSX. StatusBand.tsx only renders
 * what is resolved here.
 *
 * Type-only imports keep this module import-light for the node unit suite
 * (ActivityState is erased at compile time — no React is pulled in).
 */
import type { ActivityState } from './useActivity';
import type { ActivityGroupRow } from './activityTypes';
import { isValidYmd, daysBetween } from './dayGrid';
import { formatDateInText, formatLastUpdated, formatCachedDate } from './summaryStats';
import {
  OFFLINE_NOTICE_LEAD,
  LAST_UPDATED_PREFIX,
  SINGAPORE_TIME_SUFFIX,
  NOTICE_SENTENCE_END,
} from './activityCopy';

/** §9 early-data note condition: first active day strictly under 60 days. */
export const EARLY_DATA_THRESHOLD_DAYS = 60;

export interface OfflineBand {
  readonly variant: 'offline';
  readonly noticeLabel: string;
}

export interface ZeroDataBand {
  readonly variant: 'zero-data';
  readonly lastUpdatedLabel: string | null;
}

export interface EarlyDataBand {
  readonly variant: 'early-data';
  readonly lastUpdatedLabel: string | null;
}

export interface LastUpdatedBand {
  readonly variant: 'last-updated';
  readonly lastUpdatedLabel: string | null;
}

export type BandModel = OfflineBand | ZeroDataBand | EarlyDataBand | LastUpdatedBand | null;

/**
 * The §9 last-updated line: 'Last updated 12 Mar 2024, 00:15 (Singapore
 * time)'. null lastUpdated (the parser allows it) — or an unparseable
 * instant — answers null: no fabricated date, no NaN.
 */
function lastUpdatedLine(lastUpdated: string | null): string | null {
  const body = formatLastUpdated(lastUpdated);
  return body === null ? null : LAST_UPDATED_PREFIX + body + SINGAPORE_TIME_SUFFIX;
}

/**
 * Variant 1's sentence, byte-equal to §9's Offline notice (closing period
 * included): OFFLINE_NOTICE_LEAD + ' ' + LAST_UPDATED_PREFIX +
 * formatDateInText(formatCachedDate(lastUpdated)) + NOTICE_SENTENCE_END.
 * formatCachedDate returns the payload instant's SINGAPORE calendar day
 * (never its UTC date part) — the AC-6 "never tell stale data fresh" trap.
 * A null/unparseable instant leaves the lead sentence only.
 */
function offlineNoticeLabel(lastUpdated: string | null): string {
  const cachedDay = formatCachedDate(lastUpdated);
  if (cachedDay === null) {
    return OFFLINE_NOTICE_LEAD;
  }
  return (
    OFFLINE_NOTICE_LEAD +
    ' ' +
    LAST_UPDATED_PREFIX +
    formatDateInText(cachedDay) +
    NOTICE_SENTENCE_END
  );
}

/** Earliest valid day_local, or null when no row has a valid date. */
export function firstActiveDay(rows: readonly ActivityGroupRow[]): string | null {
  let earliest: string | null = null;
  for (const row of rows) {
    if (!isValidYmd(row.day_local)) {
      continue;
    }
    if (earliest === null || row.day_local < earliest) {
      earliest = row.day_local;
    }
  }
  return earliest;
}

/**
 * True when the first active day is STRICTLY under EARLY_DATA_THRESHOLD_DAYS
 * before asOf. Null asOf, a malformed asOf or no valid rows → false
 * (fail closed: never invent the note); a first day after asOf (never
 * rendered anyway) likewise answers false rather than throwing.
 */
export function isEarlyData(rows: readonly ActivityGroupRow[], asOf: string | null): boolean {
  if (asOf === null || !isValidYmd(asOf) || rows.length === 0) {
    return false;
  }
  const first = firstActiveDay(rows);
  if (first === null || first > asOf) {
    return false;
  }
  return daysBetween(first, asOf) < EARLY_DATA_THRESHOLD_DAYS;
}

/**
 * Band variant for a settled/settling state, by the UX priority table:
 * ready+cache → 'offline' > rows [] → 'zero-data' > young data →
 * 'early-data' > 'last-updated'; loading and unavailable → null (the band
 * is reserved-empty — variant 2's message lives in the grid block).
 */
export function resolveBandModel(state: ActivityState): BandModel {
  if (state.status !== 'ready') {
    return null;
  }
  const { payload, source } = state;
  if (source === 'cache') {
    return { variant: 'offline', noticeLabel: offlineNoticeLabel(payload.metadata.lastUpdated) };
  }
  const line = lastUpdatedLine(payload.metadata.lastUpdated);
  if (payload.rows.length === 0) {
    return { variant: 'zero-data', lastUpdatedLabel: line };
  }
  const asOf = payload.metadata.asOfDate ?? payload.metadata.to ?? null;
  if (isEarlyData(payload.rows, asOf)) {
    return { variant: 'early-data', lastUpdatedLabel: line };
  }
  return { variant: 'last-updated', lastUpdatedLabel: line };
}
