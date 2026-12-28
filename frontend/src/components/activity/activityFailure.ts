/**
 * US-11 request policy + failure taxonomy (design §Interfaces — the "Strategy
 * (request policy as data)" pattern). Import-free: this module is the ONLY
 * home of the timeout constants and the failure classes, and it is imported
 * only by useActivity and its unit test. No component imports the taxonomy,
 * which is how §7's "never show status codes" is structurally guaranteed:
 * all four classes render one identical notice (owner-accepted OQ-U11-5).
 */

/** NFR-4: the request is aborted here. */
export const FETCH_TIMEOUT_MS = 5000;

/** NFR-4: defensive watchdog — forces the failure path by this bound. */
export const SETTLE_LIMIT_MS = 6000;

/** Why a request failed. Recorded internally for tests/diagnostics only. */
export type FetchFailureClass = 'network' | 'timeout' | 'http' | 'parse';

export interface FailureEvidence {
  /** Rejection value of the fetch call itself, if any. */
  readonly error?: unknown;
  /** Resolved response, if one arrived (ok or not). */
  readonly response?: Response | null;
  /** Set by the timeout tick or the settle watchdog. */
  readonly timedOut: boolean;
}

/**
 * Total function, never throws. Priority: timedOut → 'timeout';
 * response && !response.ok → 'http' (429 and 5xx alike);
 * error !== undefined → 'network'; otherwise → 'parse'
 * (body not JSON, parseActivityPayload → null, range over the cap).
 */
export function classifyFetchFailure(evidence: FailureEvidence): FetchFailureClass {
  if (evidence.timedOut) {
    return 'timeout';
  }
  const response = evidence.response;
  if (response !== null && response !== undefined && !response.ok) {
    return 'http';
  }
  if (evidence.error !== undefined) {
    return 'network';
  }
  return 'parse';
}
