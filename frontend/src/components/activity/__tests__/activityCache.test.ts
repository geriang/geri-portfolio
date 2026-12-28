/**
 * US-11 task 3: activityCache unit suite (design Test strategy row 1).
 * StorageLike stubs are injected everywhere — no global patching beyond
 * what resolveStorage's own cases do. AC-1, AC-5, AC-6 support.
 */
import {
  ACTIVITY_CACHE_KEY_PREFIX,
  DEFAULT_PERIOD_ID,
  MAX_CACHED_VALUE_BYTES,
  activityCacheKey,
  readCachedPayload,
  writeCachedPayload,
  resolveStorage,
  type StorageLike,
} from '../activityCache';
import { parseActivityPayload } from '../activityTypes';
import {
  FIXTURE_MARKER,
  FIXTURE_TO_DAY,
  emptyRowsFixture,
  fixturePayload,
  markerFixture,
} from '../__fixtures__/activityFixture';

/** Recording StorageLike stub: Map-backed, nothing throws. */
function recordingStorage(initial: Record<string, string> = {}): StorageLike & { writes: Array<{ key: string; value: string }> } {
  const data = new Map(Object.entries(initial));
  const writes: Array<{ key: string; value: string }> = [];
  return {
    writes,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
      writes.push({ key, value });
    },
  };
}

/** StorageLike stub whose every operation throws (quota, disabled storage). */
function throwingStorage(): StorageLike {
  const boom = (): never => {
    throw new Error('QuotaExceededError');
  };
  return { getItem: boom, setItem: boom };
}

describe('key derivation (owner OQ-U11-4 option (a))', () => {
  test('the key is the prefix + logical period id, defaulting to last-12m', () => {
    expect(ACTIVITY_CACHE_KEY_PREFIX).toBe('activity.payload.');
    expect(DEFAULT_PERIOD_ID).toBe('last-12m');
    expect(activityCacheKey()).toBe('activity.payload.last-12m');
    expect(activityCacheKey('last-30d')).toBe('activity.payload.last-30d');
  });
});

describe('writeCachedPayload + readCachedPayload round trip (AC-1)', () => {
  test('a valid payload round-trips byte-identically under the derived key', () => {
    const storage = recordingStorage();
    const payload = fixturePayload();
    expect(writeCachedPayload(DEFAULT_PERIOD_ID, payload, storage)).toBe(true);
    expect(storage.writes).toHaveLength(1);
    expect(storage.writes[0].key).toBe(activityCacheKey());
    expect(storage.writes[0].value).toBe(JSON.stringify(payload));
    expect(readCachedPayload(DEFAULT_PERIOD_ID, storage)).toEqual(payload);
  });

  test('the write stores the PARSED payload (field order normalised by the parser)', () => {
    const storage = recordingStorage();
    // shuffled key order + an unknown extra key: the stored value is the
    // parser's own rebuild, never the caller's object.
    const shuffled = JSON.parse(
      JSON.stringify({ rows: fixturePayload().rows, metadata: { tools: [], models: [], taskTypes: [], to: FIXTURE_TO_DAY, from: '2025-11-27', lastUpdated: null, asOfDate: null, timeZone: 'Asia/Singapore' } }),
    );
    expect(writeCachedPayload(DEFAULT_PERIOD_ID, shuffled, storage)).toBe(true);
    const stored = storage.writes[0].value;
    expect(stored.startsWith('{"metadata":{"timeZone"')).toBe(true);
    expect(readCachedPayload(DEFAULT_PERIOD_ID, storage)).toEqual(parseActivityPayload(shuffled));
  });
});

describe('every storage-failure path answers with a value, never a throw (AC-5)', () => {
  test('setItem throwing → write returns false, nothing propagates', () => {
    expect(() => writeCachedPayload(DEFAULT_PERIOD_ID, fixturePayload(), { ...throwingStorage(), getItem: () => null })).not.toThrow();
    expect(writeCachedPayload(DEFAULT_PERIOD_ID, fixturePayload(), { getItem: () => null, setItem: () => { throw new Error('quota'); } })).toBe(false);
  });

  test('getItem throwing → read returns null, nothing propagates', () => {
    expect(() => readCachedPayload(DEFAULT_PERIOD_ID, throwingStorage())).not.toThrow();
    expect(readCachedPayload(DEFAULT_PERIOD_ID, throwingStorage())).toBeNull();
  });

  test('absent storage (null / undefined accessor result) → false / null', () => {
    expect(writeCachedPayload(DEFAULT_PERIOD_ID, fixturePayload(), null)).toBe(false);
    expect(readCachedPayload(DEFAULT_PERIOD_ID, null)).toBeNull();
  });

  test('resolveStorage never throws and returns null when the getter throws', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('SecurityError');
      },
    });
    try {
      expect(() => resolveStorage()).not.toThrow();
      expect(resolveStorage()).toBeNull();
    } finally {
      if (original === undefined) {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      } else {
        Object.defineProperty(globalThis, 'localStorage', original);
      }
    }
    expect(resolveStorage()).not.toBeNull(); // jsdom's own storage is back
  });
});

describe('untrusted reads degrade to "no copy" (NFR-4/5)', () => {
  const key = activityCacheKey();

  test('corrupt JSON → null', () => {
    expect(readCachedPayload(DEFAULT_PERIOD_ID, recordingStorage({ [key]: '{not json' }))).toBeNull();
  });

  test('valid JSON outside the allow-list (unknown key) → null', () => {
    const hostile = { ...(fixturePayload() as unknown as Record<string, unknown>), evil: true };
    expect(readCachedPayload(DEFAULT_PERIOD_ID, recordingStorage({ [key]: JSON.stringify(hostile) }))).toBeNull();
  });

  test('non-string value (undefined key) → null', () => {
    expect(readCachedPayload(DEFAULT_PERIOD_ID, { getItem: () => undefined as unknown as string, setItem: () => undefined })).toBeNull();
  });

  test('the writer refuses unparseable payloads (caller-independent NFR-5 gate)', () => {
    expect(writeCachedPayload(DEFAULT_PERIOD_ID, markerFixture(), recordingStorage())).toBe(false);
    expect(writeCachedPayload(DEFAULT_PERIOD_ID, { nope: 1 }, recordingStorage())).toBe(false);
    expect(writeCachedPayload(DEFAULT_PERIOD_ID, null, recordingStorage())).toBe(false);
  });
});

describe('BR-1 / NFR-5 cache-content guarantees', () => {
  test('FIXTURE_MARKER never appears in any value the writer accepts', () => {
    const storage = recordingStorage();
    // markerFixture is REJECTED outright; marker bait confined to allow-listed
    // free-text fields (tool/metadata.tools) is payload data and may be
    // stored — so the scan is over what was actually written.
    writeCachedPayload(DEFAULT_PERIOD_ID, markerFixture(), storage);
    writeCachedPayload(DEFAULT_PERIOD_ID, fixturePayload(), storage);
    writeCachedPayload(DEFAULT_PERIOD_ID, emptyRowsFixture(), storage);
    for (const { value } of storage.writes) {
      expect(value).not.toContain(FIXTURE_MARKER);
    }
  });

  test('the 12-month fixture stays under MAX_CACHED_VALUE_BYTES (NFR-2-derived size pin)', () => {
    expect(MAX_CACHED_VALUE_BYTES).toBe(100_000);
    const serialized = JSON.stringify(fixturePayload());
    expect(serialized.length).toBeLessThan(MAX_CACHED_VALUE_BYTES);
    // and a value beyond the pin is refused rather than stored
    const storage = recordingStorage();
    const bloated = fixturePayload();
    for (let i = 0; i < 400; i += 1) {
      bloated.rows.push({ ...bloated.rows[0], day_local: '2026-11-01', tool: `fixture-tool-a-pad-${i}-`.padEnd(260, 'x') });
    }
    expect(JSON.stringify(bloated).length).toBeGreaterThan(MAX_CACHED_VALUE_BYTES);
    expect(writeCachedPayload(DEFAULT_PERIOD_ID, bloated, storage)).toBe(false);
    expect(storage.writes).toHaveLength(0);
  });
});
