/**
 * US-11 task 18 (RTL fallback suite): the offline/empty-state contract of
 * the composed section, one case per approved UI criterion, each title
 * naming the AC it covers. Mocking policy per spec: `global.fetch =
 * jest.fn()` (jsdom ships none) and the single fixtures module is the only
 * payload source. The cache is exercised through the REAL jsdom
 * localStorage (the gateway's own unit suite covers injected stubs); the
 * two hostile-storage cases patch storage itself and restore the original
 * descriptor in a finally block.
 *
 * Timers: the timeout/watchdog leg uses jest fake timers and advances
 * them inside act(); every other case uses waitFor on real timers.
 * jsdom localStorage is shared across tests in this file — beforeEach
 * clears it, cache-backed cases seed it explicitly.
 */
import { render, fireEvent, waitFor, act } from '@testing-library/react';
import ActivitySection from '../ActivitySection';
import { parseActivityPayload, type ActivityPayload } from '../activityTypes';
import { activityCacheKey } from '../activityCache';
import {
  FIXTURE_TO_DAY,
  fixturePayload,
  stalePayloadFixture,
  earlyDataFixture,
} from '../__fixtures__/activityFixture';
import {
  OFFLINE_NOTICE_LEAD,
  UNAVAILABLE_NOTICE,
  NO_DATA_YET,
  EARLY_DATA_NOTE,
  LAST_UPDATED_PREFIX,
  SINGAPORE_TIME_SUFFIX,
  RETRY,
} from '../activityCopy';

process.env.NEXT_PUBLIC_API_URL = 'http://api.test';

/* jsdom has no matchMedia; US-12's post-Retry focus lands on the grid
   active cell, whose focus runs the shipped focus delegation
   (isFinePointer gate) — stub it as the DayDetails suite does. */
beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query === '(pointer: fine)',
      media: query,
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }),
  });
});

const CACHE_KEY = activityCacheKey();

/** §9-pinned composed strings for the fixture instant (SGT = UTC+8). */
const FIXTURE_LAST_UPDATED_LINE = 'Last updated 27 Nov 2026, 23:30 (Singapore time)';
const STALE_OFFLINE_NOTICE = `${OFFLINE_NOTICE_LEAD} Last updated 26 Nov 2026.`;
const FRESH_OFFLINE_NOTICE = `${OFFLINE_NOTICE_LEAD} Last updated 27 Nov 2026.`;

type FetchMock = jest.Mock;

let fetchMock: FetchMock;
let errorSpy: jest.SpyInstance;
let warnSpy: jest.SpyInstance;
let rejectionSpy: (reason: unknown) => void;

/** Mock a 200 whose json() re-clones the payload (mirrors the section suite). */
function servePayload(payload: ActivityPayload): void {
  fetchMock.mockImplementation(async () => ({
    ok: true,
    status: 200,
    json: async () => JSON.parse(JSON.stringify(payload)) as ActivityPayload,
  }));
}

/** Mock a failure whose json() is never reached. */
function serveStatus(status: number): void {
  fetchMock.mockImplementation(async () => ({
    ok: false,
    status,
    json: async () => ({}),
  }));
}

/** Mock a fetch that never settles (the timeout/watchdog leg). */
function serveHangingFetch(): void {
  fetchMock.mockImplementation(() => new Promise(() => undefined));
}

/** Seed the cache the way a previous successful mount would have. */
function seedCache(payload: ActivityPayload): void {
  window.localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
}

const cellEls = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-day]'));

const bandText = (container: HTMLElement): string =>
  (container.querySelector('.activity-status-band') as HTMLElement).textContent ?? '';

/** The warning band's notice words only (excludes the Retry button label). */
const noticeText = (container: HTMLElement): string => {
  const el = container.querySelector('.activity-band-notice');
  return el === null ? '' : (el.textContent ?? '');
};

const gridScroll = (container: HTMLElement): HTMLElement | null =>
  container.querySelector<HTMLElement>('.activity-grid-scroll');

const retryButton = (container: HTMLElement): HTMLButtonElement | null =>
  Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
    button => (button.textContent ?? '').includes(RETRY),
  ) ?? null;

/** Await pending microtasks (fetch mock chains) without advancing timers. */
async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  jest.useRealTimers();
  window.localStorage.clear();
  fetchMock = jest.fn();
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  rejectionSpy = jest.fn();
  process.on('unhandledRejection', rejectionSpy);
});

afterEach(() => {
  process.off('unhandledRejection', rejectionSpy);
  errorSpy.mockRestore();
  warnSpy.mockRestore();
  delete (global as unknown as { fetch?: unknown }).fetch;
});

describe('AC-1 / UI-1: a successful mount caches and shows the last-updated line', () => {
  test('AC-1 UI-1: stored JSON string equals the served payload and the band shows the last-updated line', async () => {
    servePayload(fixturePayload());
    const { container } = render(<ActivitySection />);
    await waitFor(() => expect(cellEls(container)).toHaveLength(366));

    // The writer stores exactly the parsed payload, byte for byte, under
    // the versioned key — the same string the gateway itself would build.
    const stored = window.localStorage.getItem(CACHE_KEY);
    expect(stored).not.toBeNull();
    expect(stored).toBe(JSON.stringify(parseActivityPayload(JSON.parse(JSON.stringify(fixturePayload())))));
    expect(JSON.parse(stored as string)).toEqual(fixturePayload());
    // UI-1: the mount wrote exactly ONE activity.payload.* key.
    const payloadKeys = Array.from({ length: window.localStorage.length }, (_, i) =>
      window.localStorage.key(i),
    ).filter(key => key !== null && key.startsWith('activity.payload.'));
    expect(payloadKeys).toEqual([CACHE_KEY]);

    // §9 last-updated line, Singapore zone stated (fixture instant 15:30Z
    // is 23:30 in SGT — the date is the ZONE-local day).
    expect(bandText(container)).toBe(FIXTURE_LAST_UPDATED_LINE);
  });
});

describe('AC-3 / AC-2: the 5 s timeout and 6 s watchdog legs settle inside the bound', () => {
  test('AC-3: a fetch that never settles is forced to unavailable by the fake-timer ticks', async () => {
    jest.useFakeTimers();
    serveHangingFetch();
    const { container } = render(<ActivitySection />);
    await flushMicrotasks(); // the request is issued; it never resolves

    // Just past FETCH_TIMEOUT_MS (5 s), still inside SETTLE_LIMIT_MS.
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(container.querySelector('.activity-notice')).not.toBeNull());
    expect(bandText(container)).toBe(''); // band reserved-empty (variant 2)
    expect(errorSpy).not.toHaveBeenCalled();
  });

  test('AC-2: the same timeout leg renders the cached copy as the offline notice', async () => {
    jest.useFakeTimers();
    seedCache(fixturePayload());
    serveHangingFetch();
    const { container } = render(<ActivitySection />);
    await flushMicrotasks();

    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    await waitFor(() =>
      expect(container.querySelector('.activity-status-band--warning')).not.toBeNull(),
    );
    expect(noticeText(container)).toBe(FRESH_OFFLINE_NOTICE);
    expect(cellEls(container)).toHaveLength(366); // cached grid paints
  });

  test('AC-3: unmounting a pending load leaves no timer behind (no post-unmount storage read)', async () => {
    jest.useFakeTimers();
    seedCache(fixturePayload());
    serveHangingFetch();
    const view = render(<ActivitySection />);
    await flushMicrotasks(); // the request is issued and still pending

    const getItemSpy = jest.spyOn(Storage.prototype, 'getItem');
    view.unmount();
    getItemSpy.mockClear();

    // Well past FETCH_TIMEOUT_MS and SETTLE_LIMIT_MS: with the unmount
    // cleanup in place, neither tick fires again (design postcondition
    // "no timer, timeout or interval is left behind"), so the cache
    // gateway is never consulted post-unmount.
    await act(async () => {
      jest.advanceTimersByTime(7_000);
    });
    expect(getItemSpy).not.toHaveBeenCalled();
    getItemSpy.mockRestore();
  });
});

describe('AC-5 / UI-5: hostile storage never blanks the section and never logs', () => {
  test('AC-5 UI-5: a throwing Storage.prototype.setItem still renders, writes nothing hostile and logs nothing', async () => {
    const originalSetItem = Storage.prototype.setItem;
    const attempted: Array<{ key: string; value: string }> = [];
    try {
      Storage.prototype.setItem = function (key: string, value: string): void {
        attempted.push({ key, value });
        throw new Error('QuotaExceededError (test)');
      };
      servePayload(fixturePayload());
      const { container } = render(<ActivitySection />);
      await waitFor(() => expect(cellEls(container)).toHaveLength(366));

      // The write was attempted under the right key and swallowed whole.
      expect(attempted.map(entry => entry.key)).toContain(CACHE_KEY);
      // marker scan: no written value carries fixture marker text.
      for (const entry of attempted) {
        expect(entry.value).not.toMatch(/MK-/);
      }
      expect(window.localStorage.getItem(CACHE_KEY)).toBeNull();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(rejectionSpy).not.toHaveBeenCalled();
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
  });

  test('AC-5 UI-5: a localStorage accessor that throws still renders the live payload and logs nothing', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    try {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get(): never {
          throw new Error('SecurityError (test)');
        },
      });
      servePayload(fixturePayload());
      const { container } = render(<ActivitySection />);
      await waitFor(() => expect(cellEls(container)).toHaveLength(366));

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(rejectionSpy).not.toHaveBeenCalled();
    } finally {
      if (original === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        Object.defineProperty(globalThis, 'localStorage', original);
      }
    }
  });
});

describe('AC-6 / UI-6: the offline notice quotes the cache date, Retry refreshes both', () => {
  test('AC-6 UI-6: yesterday-dated cache shows yesterday in the notice, then Retry shows today and replaces the value', async () => {
    seedCache(stalePayloadFixture());
    serveStatus(503);
    const { container } = render(<ActivitySection />);
    await waitFor(() =>
      expect(container.querySelector('.activity-status-band--warning')).not.toBeNull(),
    );

    // The notice quotes the CACHE's own day (26 Nov), never today (27 Nov).
    expect(noticeText(container)).toBe(STALE_OFFLINE_NOTICE);
    expect(noticeText(container)).not.toContain('27 Nov');

    // Unblock the spy with the fresh payload and press Retry once.
    servePayload(fixturePayload());
    fireEvent.click(retryButton(container) as HTMLButtonElement);
    await waitFor(() => expect(bandText(container)).toBe(FIXTURE_LAST_UPDATED_LINE));

    // The cached value is replaced with the fresh parse.
    expect(window.localStorage.getItem(CACHE_KEY)).toBe(
      JSON.stringify(parseActivityPayload(JSON.parse(JSON.stringify(fixturePayload())))),
    );
    // one mount GET + exactly one GET for the activation.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('AC-7 / UI-7: one request per Retry activation and focus policy', () => {
  test('AC-7 UI-7: a successful Retry issues one request and lands focus on the grid active cell', async () => {
    seedCache(fixturePayload());
    serveStatus(503);
    const { container } = render(<ActivitySection />);
    await waitFor(() => expect(container.querySelector('.activity-status-band--warning')).not.toBeNull(),
    );

    servePayload(fixturePayload());
    const button = retryButton(container) as HTMLButtonElement;
    fireEvent.click(button);
    fireEvent.click(button); // second click while in flight must not double-request
    expect(fetchMock).toHaveBeenCalledTimes(2); // mount + one GET per activation

    // US-12 (screen OQ-U12-2): the container tab stop is gone — a
    // successful Retry focuses the grid's active cell (initially the
    // last drawn day) INSIDE the (still unfocusable) scroll container.
    const activeCell = container.querySelector<HTMLElement>('[data-day][tabindex="0"]');
    await waitFor(() => expect(document.activeElement).toBe(activeCell));
    expect(activeCell?.getAttribute('data-day')).toBe(FIXTURE_TO_DAY);
    expect(gridScroll(container)).not.toBeNull();
    expect(gridScroll(container)?.getAttribute('tabindex')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('AC-7 UI-7: a failed Retry issues one request and keeps focus on the Retry button', async () => {
    seedCache(fixturePayload());
    serveStatus(503);
    const { container } = render(<ActivitySection />);
    await waitFor(() =>
      expect(container.querySelector('.activity-status-band--warning')).not.toBeNull(),
    );

    const button = retryButton(container) as HTMLButtonElement;
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await waitFor(() => expect(errorSpy).not.toHaveBeenCalled());
    // aria-disabled (never the disabled attr): focus never dropped to body.
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-busy')).toBe('false'); // settled again
  });
});

describe('AC-4 / UI-4: the zero-data message is distinct from the offline notice', () => {
  test('AC-4 UI-4: rows [] shows the zero-data message, never the offline or unavailable wording', async () => {
    const empty = JSON.parse(JSON.stringify(fixturePayload())) as ActivityPayload;
    empty.rows = [];
    servePayload(empty);
    const { container } = render(<ActivitySection />);
    await waitFor(() => expect(bandText(container)).toContain(NO_DATA_YET));

    // distinct copy from BOTH degraded states (§9 rows never overlap).
    expect(bandText(container)).not.toContain(OFFLINE_NOTICE_LEAD);
    expect(bandText(container)).not.toContain(UNAVAILABLE_NOTICE);
    expect(container.querySelector('.activity-notice')).toBeNull();
    // the line still carries the last-updated row under the message.
    expect(bandText(container)).toContain(FIXTURE_LAST_UPDATED_LINE);
  });
});

describe('AC-1 / UI-8: the early-data note appears only under the 60-day threshold', () => {
  test('AC-1 UI-8: a 40-day installation shows the note plus the line; a 200-day one shows only the line', async () => {
    servePayload(earlyDataFixture(40));
    const young = render(<ActivitySection />);
    await waitFor(() => expect(cellEls(young.container)).not.toHaveLength(0));
    expect(bandText(young.container)).toBe(`${EARLY_DATA_NOTE}${FIXTURE_LAST_UPDATED_LINE}`);
    expect(bandText(young.container)).toContain(LAST_UPDATED_PREFIX.trimEnd());
    expect(bandText(young.container)).toContain(SINGAPORE_TIME_SUFFIX);

    servePayload(earlyDataFixture(200));
    const older = render(<ActivitySection />);
    await waitFor(() => expect(cellEls(older.container)).not.toHaveLength(0));
    expect(bandText(older.container)).toBe(FIXTURE_LAST_UPDATED_LINE);
    expect(bandText(older.container)).not.toContain(EARLY_DATA_NOTE);
  });
});
