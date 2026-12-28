/**
 * US-11 task 2: activityFailure unit suite (design Test strategy row 1).
 * Full classification table over Response-shaped literals (no real Response
 * needed — classify only reads `ok`) plus the two NFR-4 constants.
 */
import {
  FETCH_TIMEOUT_MS,
  SETTLE_LIMIT_MS,
  classifyFetchFailure,
  type FetchFailureClass,
} from '../activityFailure';

/** Minimal Response literal — classify only ever reads `ok`; status names the class case. */
const response = (ok: boolean, status: number): Response => ({ ok, status } as Response);

describe('request-policy constants (NFR-4)', () => {
  test('the timeout is 5000 ms and the settle bound is 6000 ms', () => {
    expect(FETCH_TIMEOUT_MS).toBe(5000);
    expect(SETTLE_LIMIT_MS).toBe(6000);
  });
});

describe('classifyFetchFailure (full taxonomy table)', () => {
  const cases: ReadonlyArray<{ name: string; evidence: Parameters<typeof classifyFetchFailure>[0]; want: FetchFailureClass }> = [
    { name: 'abort at the 5 s timeout → timeout', evidence: { timedOut: true, error: new Error('AbortError') }, want: 'timeout' },
    { name: 'watchdog tick with no response → timeout', evidence: { timedOut: true }, want: 'timeout' },
    {
      name: 'timeout outranks a resolved non-ok response',
      evidence: { timedOut: true, response: response(false, 504) },
      want: 'timeout',
    },
    { name: 'fetch rejection (offline/DNS) → network', evidence: { error: new TypeError('Failed to fetch'), timedOut: false }, want: 'network' },
    { name: '429 → http', evidence: { response: response(false, 429), timedOut: false }, want: 'http' },
    { name: '500 → http', evidence: { response: response(false, 500), timedOut: false }, want: 'http' },
    { name: '404 → http', evidence: { response: response(false, 404), timedOut: false }, want: 'http' },
    { name: 'body not JSON (ok response, no error) → parse', evidence: { response: response(true, 200), timedOut: false }, want: 'parse' },
    { name: 'failed allow-list parse → parse', evidence: { timedOut: false }, want: 'parse' },
    { name: 'range over the enumeration cap → parse', evidence: { timedOut: false }, want: 'parse' },
  ];

  for (const entry of cases) {
    test(entry.name, () => {
      expect(classifyFetchFailure(entry.evidence)).toBe(entry.want);
    });
  }

  test('the taxonomy is total: every class is reachable and nothing throws', () => {
    const seen = new Set<FetchFailureClass>();
    for (const entry of cases) {
      expect(() => classifyFetchFailure(entry.evidence)).not.toThrow();
      seen.add(classifyFetchFailure(entry.evidence));
    }
    expect([...seen].sort()).toEqual(['http', 'network', 'parse', 'timeout']);
  });
});
