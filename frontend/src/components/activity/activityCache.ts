/**
 * US-11 cache gateway (design §Interfaces — the "Guarded Gateway" pattern):
 * the ONLY module in the section that touches localStorage. resolveStorage()
 * wraps the accessor (its getter itself can throw — Safari private mode,
 * blocked permissions); readCachedPayload/writeCachedPayload re-validate
 * through parseActivityPayload on read AND write and can never throw, so a
 * storage failure can never blank the section (AC-5) — every operation
 * answers with a value/boolean instead of surfacing an error.
 *
 * Test seam: the optional `storage` parameter (documented as such in the
 * design) lets unit tests inject a recording or throwing stub without
 * patching globals.
 */
import { parseActivityPayload, type ActivityPayload } from './activityTypes';

/** Versioning lives in the key prefix, never inside the stored value (AC-1). */
export const ACTIVITY_CACHE_KEY_PREFIX = 'activity.payload.';

/** Logical period id (owner OQ-U11-4 option (a)); US-19 extends the select values. */
export const DEFAULT_PERIOD_ID = 'last-12m';

/**
 * Raw-char size pin derived from NFR-2's ≤ 100 KB gzip response cap: the
 * cached value must stay the SMALLER of the two (uncompressed chars ≤ the
 * gzipped-response bound), keeping one key within the quota risk envelope.
 */
export const MAX_CACHED_VALUE_BYTES = 100_000;

/** The two storage operations the gateway uses (test seam shape). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Key for a period. Pure; `${PREFIX}${periodId}`; throws nothing. */
export function activityCacheKey(periodId: string = DEFAULT_PERIOD_ID): string {
  return `${ACTIVITY_CACHE_KEY_PREFIX}${periodId}`;
}

/**
 * Storage accessor behind one guard: the getter itself can throw, so it is
 * never read directly. null means "no storage at all".
 */
export function resolveStorage(): StorageLike | null {
  try {
    const candidate = globalThis.localStorage as StorageLike | null | undefined;
    return candidate === null || candidate === undefined ? null : candidate;
  } catch {
    return null;
  }
}

function storageOrDefault(storage: StorageLike | null | undefined): StorageLike | null {
  return storage === undefined ? resolveStorage() : storage;
}

/**
 * Cache read. null on absent key, unreadable/absent storage, non-string,
 * bad JSON, or anything parseActivityPayload rejects — "no copy", never a
 * partial render and never a throw.
 */
export function readCachedPayload(
  periodId: string = DEFAULT_PERIOD_ID,
  storage?: StorageLike | null,
): ActivityPayload | null {
  const store = storageOrDefault(storage);
  if (store === null) {
    return null;
  }
  let raw: unknown;
  try {
    raw = store.getItem(activityCacheKey(periodId));
  } catch {
    return null;
  }
  if (typeof raw !== 'string') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parseActivityPayload(parsed);
  } catch {
    return null;
  }
}

/**
 * Cache write. Re-validates through parseActivityPayload IN THE WRITER
 * (caller-independent NFR-5/BR-1 gate: nothing prompt- or response-like can
 * ever be stored), stores JSON.stringify of the parsed payload and returns
 * whether a write happened. Never throws: quota/disabled/absent storage,
 * an over-cap value or a rejected shape all answer false.
 */
export function writeCachedPayload(
  periodId: string,
  payload: unknown,
  storage?: StorageLike | null,
): boolean {
  const parsed = parseActivityPayload(payload);
  if (parsed === null) {
    return false;
  }
  let value: string;
  try {
    value = JSON.stringify(parsed);
  } catch {
    return false;
  }
  if (value.length > MAX_CACHED_VALUE_BYTES) {
    return false;
  }
  const store = storageOrDefault(storage);
  if (store === null) {
    return false;
  }
  try {
    store.setItem(activityCacheKey(periodId), value);
    return true;
  } catch {
    return false;
  }
}
