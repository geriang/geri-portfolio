/**
 * US-7 overlay state architecture (design §Modules — the state note the
 * story pre-authorized). One instance per section: two pieces of state
 * (previewDay, pinnedDay) plus the 100 ms hover debounce living in a ref.
 *
 * Every transition clears a pending timer (no leaks, last pointer wins),
 * the unmount cleanup clears it too, and US-12's key handler can later
 * drive `activate`/`handleEscape` from its own seam. It never touches the
 * network and never logs (NFR-4 posture: the payload is already in
 * memory).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ymd } from './dayGrid';

/** UX screen spec SCR-3a: hover opens 100 ms after pointer-enter. */
export const HOVER_OPEN_MS = 100;

export interface DayDetailsView {
  readonly previewDay: Ymd | null;
  readonly pinnedDay: Ymd | null;
}

export interface DayDetailsControls {
  /** Reset-and-restart the 100 ms timer for `day` (hover path). */
  readonly requestPreview: (day: Ymd) => void;
  /** Clear the timer and close now (no close delay). */
  readonly cancelPreview: () => void;
  /** Focus path: open immediately. */
  readonly openPreviewNow: (day: Ymd) => void;
  /** Tap/click/Enter/Space: pin `day`, or unpin when it is already pinned. */
  readonly activate: (day: Ymd) => void;
  readonly unpin: () => void;
  /** Close the preview AND unpin (design-system §6). */
  readonly handleEscape: () => void;
}

export type DayDetails = DayDetailsView & DayDetailsControls;

export function useDayDetails(): DayDetails {
  const [previewDay, setPreviewDay] = useState<Ymd | null>(null);
  const [pinnedDay, setPinnedDay] = useState<Ymd | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const requestPreview = useCallback(
    (day: Ymd): void => {
      clearTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setPreviewDay(day);
      }, HOVER_OPEN_MS);
    },
    [clearTimer],
  );

  const cancelPreview = useCallback((): void => {
    clearTimer();
    setPreviewDay(null);
  }, [clearTimer]);

  const openPreviewNow = useCallback(
    (day: Ymd): void => {
      clearTimer();
      setPreviewDay(day);
    },
    [clearTimer],
  );

  const activate = useCallback(
    (day: Ymd): void => {
      clearTimer();
      setPinnedDay(current => (current === day ? null : day));
    },
    [clearTimer],
  );

  const unpin = useCallback((): void => {
    clearTimer();
    setPinnedDay(null);
  }, [clearTimer]);

  const handleEscape = useCallback((): void => {
    clearTimer();
    setPreviewDay(null);
    setPinnedDay(null);
  }, [clearTimer]);

  // Unmount: a hover timer must never outlive the section.
  useEffect(() => clearTimer, [clearTimer]);

  return { previewDay, pinnedDay, requestPreview, cancelPreview, openPreviewNow, activate, unpin, handleEscape };
}
