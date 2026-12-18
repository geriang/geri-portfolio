/**
 * US-6 fetch hook (design §Fetch hook contract) — the only network
 * touchpoint of the activity section.
 *
 * One plain `GET ${NEXT_PUBLIC_API_URL}/activity` per mount: no query params
 * ever (AC-5/UI-4), the env read lives inside the effect (test-settable,
 * mirrors ChatOverlay), and the fetch starts after first paint. There are no
 * timers, no timeout, no abort, no re-fetch on focus/visibility and no
 * repeat-on-failure loop here: the 5 s timeout and the failure notice belong
 * to US-11. Any rejection, non-ok status (429/500 included), unparseable
 * body, failed allow-list parse or over-cap range keeps the section in its
 * placeholder SILENTLY (NFR-4 posture) — nothing is ever logged.
 */
import { useEffect, useState } from 'react';
import { parseActivityPayload, type ActivityPayload } from './activityTypes';
import { enumerateDays } from './dayGrid';

export type ActivityState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly payload: ActivityPayload };

const LOADING: ActivityState = { status: 'loading' };

export function useActivity(): ActivityState {
  const [state, setState] = useState<ActivityState>(LOADING);

  useEffect(() => {
    let cancelled = false;

    const accept = (json: unknown): void => {
      const payload = parseActivityPayload(json);
      if (payload === null) {
        return;
      }
      const { from, to } = payload.metadata;
      if (from !== null) {
        try {
          // Hostile/mis-set range guard: an unenumerable range keeps the
          // placeholder (the parser already proved both-null or both-valid).
          enumerateDays(from, to as string);
        } catch {
          return;
        }
      }
      setState({ status: 'ready', payload });
    };

    // async wrapper: a missing/unreachable fetch surfaces as a swallowed
    // rejection, never a synchronous throw out of the effect (NFR-4).
    const request = async (): Promise<void> => {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/activity`);
      if (!response.ok) {
        return;
      }
      const json: unknown = await response.json();
      if (!cancelled) {
        accept(json);
      }
    };

    request().catch(() => {
      // Silent by design: rejected fetch, non-JSON body, parse fallout.
      // US-11 replaces this interim state with real failure handling.
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
