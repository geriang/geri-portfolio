/**
 * US-11 fetch hook (design §Interfaces — the "State Machine" pattern) —
 * the only network owner of the activity section: one plain parameterless
 * GET ${NEXT_PUBLIC_API_URL}/activity per mount and exactly one per Retry
 * activation, never any other request path (US-6 AC-5: the URL gains no
 * query params; US-5 60/min: no automatic retry, no polling).
 *
 * Request policy per NFR-4: a FETCH_TIMEOUT_MS abort timer and a
 * SETTLE_LIMIT_MS watchdog, both armed at attempt start and cleared on
 * settle; the watchdog forces the failure path so the section settles
 * inside 6 s even against a fetch that never settles. Every settled
 * failure reads the cache: a copy renders as ready/source 'cache' (AC-2),
 * none renders `unavailable` (AC-3). Success writes the cache (AC-1) —
 * writes never block the render (AC-5).
 *
 * Failure CLASSIFICATION is recorded for tests/diagnostics only: no
 * component imports activityFailure, so all four classes look identical
 * in the UI (OQ-U11-5, §7 never-show-codes). The `cancelled`/abort
 * unmount guard from US-6 is kept: no post-unmount setState, no unhandled
 * rejection — nothing is ever logged.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { parseActivityPayload, type ActivityPayload } from './activityTypes';
import { enumerateDays } from './dayGrid';
import { classifyFetchFailure, FETCH_TIMEOUT_MS, SETTLE_LIMIT_MS } from './activityFailure';
import { DEFAULT_PERIOD_ID, readCachedPayload, writeCachedPayload } from './activityCache';

export type ActivitySource = 'live' | 'cache';

export type ActivityState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly payload: ActivityPayload; readonly source: ActivitySource }
  | { readonly status: 'unavailable' };

export interface ActivityView {
  readonly state: ActivityState;
  /** true only between a Retry activation and its settle (mount is not retrying). */
  readonly retrying: boolean;
  /** stable; no-op while retrying/in flight; exactly one GET per activation. */
  readonly retry: () => void;
}

const LOADING: ActivityState = { status: 'loading' };

export function useActivity(periodId: string = DEFAULT_PERIOD_ID): ActivityView {
  const [state, setState] = useState<ActivityState>(LOADING);
  const [retrying, setRetrying] = useState(false);
  const inFlightRef = useRef(false);
  const cancelledRef = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);
  // Design postcondition "no timer, timeout or interval is left behind":
  // the unmount cleanup clears the current attempt's ticks directly —
  // clearing them in `settle` alone would park both timers for the rest
  // of their terms (each reading localStorage once) after unmount.
  const timerIdsRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  /**
   * One attempt: issue the GET under the shared policy, settle exactly
   * once (settled flag), then release the in-flight guard. Shared verbatim
   * by the mount effect and retry() so the two paths cannot diverge.
   */
  const attempt = useCallback(
    (isRetry: boolean): void => {
      // The guard owns the Retry budget: one GET per activation while a
      // request is in flight. A mount attempt is never blocked by it (the
      // StrictMode dev remount must still issue its own request).
      if (isRetry && inFlightRef.current) {
        return;
      }
      inFlightRef.current = true;
      if (isRetry) {
        setRetrying(true);
      }

      let settled = false;
      let timedOut = false;
      const controller = new AbortController();
      controllerRef.current = controller;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      let watchdogId: ReturnType<typeof setTimeout> | undefined;

      const settle = (next: ActivityState): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timeoutId);
        clearTimeout(watchdogId);
        // A superseded attempt (its controller already replaced) must not
        // release the current attempt's guards or settle its state.
        if (controllerRef.current !== controller) {
          return;
        }
        controllerRef.current = null;
        inFlightRef.current = false;
        if (!cancelledRef.current) {
          setState(next);
          setRetrying(false);
        }
      };

      const failAttempt = (evidence: {
        timedOut: boolean;
        error?: unknown;
        response?: Response | null;
      }): void => {
        // Classify first (the taxonomy is total and never throws) purely so
        // the request-policy table is exercised on every failure; the UI
        // answer is class-independent by construction.
        classifyFetchFailure({
          timedOut: evidence.timedOut,
          error: evidence.error,
          response: evidence.response ?? null,
        });
        const cached = readCachedPayload(periodId);
        settle(cached === null ? { status: 'unavailable' } : { status: 'ready', payload: cached, source: 'cache' });
      };

      const onTimeout = (): void => {
        timedOut = true;
        try {
          controller.abort();
        } catch {
          // an already-settled controller: the ticks below still force settle
        }
        // The ticks force the failure path themselves, so the section
        // settles inside the 6 s bound even against a fetch that never
        // rejects on abort (a mock or a wedged socket).
        failAttempt({ timedOut: true });
      };
      timeoutId = setTimeout(onTimeout, FETCH_TIMEOUT_MS);
      watchdogId = setTimeout(onTimeout, SETTLE_LIMIT_MS);
      timerIdsRef.current.push(timeoutId, watchdogId);

      const accept = (json: unknown): void => {
        const payload = parseActivityPayload(json);
        if (payload === null) {
          failAttempt({ timedOut: false }); // failed allow-list parse → 'parse'
          return;
        }
        const { from, to } = payload.metadata;
        if (from !== null) {
          try {
            // Hostile/mis-set range guard: the parser already proved
            // both-null or both-valid; an unenumerable range → 'parse'.
            enumerateDays(from, to as string);
          } catch {
            failAttempt({ timedOut: false });
            return;
          }
        }
        // AC-1: store the exact parsed payload; a storage failure is
        // swallowed inside the gateway and never blocks the render (AC-5).
        writeCachedPayload(periodId, payload);
        settle({ status: 'ready', payload, source: 'live' });
      };

      // async wrapper: a missing/unreachable fetch surfaces as a swallowed
      // rejection, never a synchronous throw out of the effect (NFR-4).
      const request = async (): Promise<void> => {
        let response: Response;
        try {
          response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/activity`, {
            signal: controller.signal,
          });
        } catch (error: unknown) {
          failAttempt({ timedOut, error }); // abort → 'timeout', else 'network'
          return;
        }
        if (!response.ok) {
          failAttempt({ timedOut, response }); // 429/5xx/4xx alike → 'http'
          return;
        }
        let json: unknown;
        try {
          json = await response.json();
        } catch {
          // body not JSON: evidence WITHOUT error — 'parse', not 'network'
          failAttempt({ timedOut });
          return;
        }
        accept(json);
      };

      request().catch(() => {
        // Defensive: request() swallows its own failures; nothing reaches
        // the console either way (NFR-4).
      });
    },
    [periodId],
  );

  // Mount fetch: issued unconditionally per effect run (the StrictMode
  // double-invoke dev remount must still request), guarded by `cancelled`
  // so a superseded run never settles state.
  useEffect(() => {
    cancelledRef.current = false;
    attempt(false);
    return () => {
      cancelledRef.current = true;
      timerIdsRef.current.forEach(id => clearTimeout(id));
      timerIdsRef.current = [];
      const controller = controllerRef.current;
      controllerRef.current = null;
      try {
        controller?.abort();
      } catch {
        // an already-settled controller — nothing to abort
      }
    };
  }, [attempt]);

  const retry = useCallback((): void => {
    attempt(true);
  }, [attempt]);

  return { state, retrying, retry };
}
