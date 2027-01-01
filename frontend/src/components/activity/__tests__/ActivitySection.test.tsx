/**
 * US-6 task 9(c): ActivitySection RTL suite (AC-1..AC-6 component halves).
 * Mocking policy per spec: `global.fetch = jest.fn()` (jsdom ships none),
 * and the single fixtures module is the only payload source.
 *
 * jsdom has no layout: px assertions live in the Playwright suite; here we
 * assert DOM order, classes/attributes and inline styles. jsdom serialises
 * inline colours to `rgb(…)`, so comparisons go through a hex→rgb helper.
 */
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import HomePage from '@/app/page';
import ActivitySection from '../ActivitySection';
import { enumerateDays, addMonths, todayInTimeZone, weekdayOfYmd } from '../dayGrid';
import { heatColor } from '../activityTokens';
import { ACTIVITY_HEADING, ACTIVITY_INTRO, LOADING_TEXT, RETRY, UNAVAILABLE_NOTICE, HIDE_TABLE, SHOW_TABLE, TABLE_CAPTION } from '../activityCopy';
import { DATA_TABLE_ID } from '../ActivityDataTable';
import {
  FIXTURE_BUCKET_DAYS,
  FIXTURE_FROM_DAY,
  FIXTURE_TO_DAY,
  fixtureDayTotals,
  fixturePayload,
  markerFixture,
} from '../__fixtures__/activityFixture';
import type { ActivityPayload } from '../activityTypes';

process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
const ACTIVITY_URL = 'http://api.test/activity';

type FetchMock = jest.Mock;

let fetchMock: FetchMock;

beforeEach(() => {
  fetchMock = jest.fn();
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
});

afterEach(() => {
  delete (global as unknown as { fetch?: unknown }).fetch;
});

/** Mock a successful 200 with a JSON body (payload re-cloned per call). */
function servePayload(payload: ActivityPayload): void {
  fetchMock.mockImplementation(async () => ({
    ok: true,
    status: 200,
    json: async () => JSON.parse(JSON.stringify(payload)) as ActivityPayload,
  }));
}

/** jsdom serialises inline colours as rgb(); compare through one helper. */
function cssColor(hex: string): string {
  const value = parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
}

const cellEls = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-day]'));

const cellDays = (container: HTMLElement): string[] => cellEls(container).map(el => el.getAttribute('data-day') as string);

async function renderReady(): Promise<HTMLElement> {
  const view = render(<ActivitySection />);
  await waitFor(() => expect(cellEls(view.container)).toHaveLength(366));
  return view.container;
}

describe('AC-1: placement and reserved height container', () => {
  test('section sits directly after the hero, before the footer, with the fixed block present before data', async () => {
    let release: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise(resolve => {
          release = resolve;
        }),
    );
    const { container } = render(<HomePage />);

    const hero = container.querySelector('main > section:first-of-type');
    const activity = container.querySelector('main section[aria-labelledby="activity-heading"]');
    const footer = container.querySelector('footer');
    expect(hero).not.toBeNull();
    expect(activity).not.toBeNull();
    expect(footer).not.toBeNull();

    // hero → activity → footer document order (section is the hero's next sibling)
    expect(hero!.compareDocumentPosition(activity as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(activity!.compareDocumentPosition(footer as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(activity?.previousElementSibling).toBe(hero);

    // aria wiring
    const labelledBy = activity?.getAttribute('aria-labelledby');
    expect(labelledBy).toBe('activity-heading');
    expect(activity?.querySelector('h2')?.id).toBe('activity-heading');
    expect(screen.getByRole('heading', { level: 2, name: ACTIVITY_HEADING })).toBeInTheDocument();

    // reserved geometry present while the fetch is still pending
    expect(container.querySelector('.activity-grid-block')).not.toBeNull();
    expect(container.querySelector('.activity-grid-flex')).not.toBeNull();
    expect(container.querySelector('.activity-skel-cell')).not.toBeNull();
    expect(cellEls(container)).toHaveLength(0);

    await act(async () => {
      release?.({ ok: false, status: 503, json: async () => ({}) });
    });
  });
});

describe('US-34: intro line is in the third person', () => {
  test('the rendered intro paragraph and the constant equal the exact text', () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    render(<ActivitySection />);
    const expected =
      'A daily record of how much Traverser works with AI models and tools. It counts tokens and prompts only, never what was asked. Days are in Singapore time.';
    expect(ACTIVITY_INTRO).toBe(expected);
    const intro = screen.getByText(expected);
    expect(intro.tagName).toBe('P');
    expect(intro.textContent).toBe(expected);
  });
});

describe('AC-2: placeholder paints while the fetch is pending', () => {
  test('heading, intro and the status skeleton are in the document before the response resolves', async () => {
    let release: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise(resolve => {
          release = resolve;
        }),
    );
    const { container } = render(<ActivitySection />);

    // Response has NOT resolved yet:
    expect(screen.getByRole('heading', { level: 2, name: ACTIVITY_HEADING })).toBeInTheDocument();
    expect(screen.getByText(ACTIVITY_INTRO)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(LOADING_TEXT);
    expect(container.querySelector('.activity-grid-block')).not.toBeNull();
    expect(cellEls(container)).toHaveLength(0);

    await act(async () => {
      release?.({
        ok: true,
        status: 200,
        json: async () => JSON.parse(JSON.stringify(fixturePayload())) as ActivityPayload,
      });
    });
    await waitFor(() => expect(cellEls(container)).toHaveLength(366));
  });
});

describe('AC-3: one cell per served day from the fixture', () => {
  beforeEach(() => servePayload(fixturePayload()));

  test('366 cells, data-day sequence == enumerated range, empties level 0', async () => {
    const container = await renderReady();
    const days = cellDays(container);
    const expected = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);
    expect(days).toHaveLength(366);
    // US-12: the cell grid renders row-major inside the role="row"
    // wrappers, so document order is weekday-first — compare the set.
    expect([...days].sort()).toEqual(expected);

    // rendered set == payload day_local set ∪ fills == the full range
    const payloadDays = new Set(fixturePayload().rows.map(r => r.day_local));
    const rendered = new Set(days);
    for (const day of payloadDays) {
      expect(rendered.has(day)).toBe(true);
    }
    expect(rendered.size).toBe(366);

    const totals = fixtureDayTotals();
    for (const el of cellEls(container)) {
      const day = el.getAttribute('data-day') as string;
      const level = el.getAttribute('data-level');
      if (totals.has(day)) {
        expect(level).not.toBe('0');
        expect(Number(level)).toBeGreaterThanOrEqual(1);
      } else {
        expect(level).toBe('0');
        expect(el.style.backgroundColor).toBe(cssColor(heatColor(0)));
      }
    }
  });

  test('the range-start cell carries its weekday row and the first week column (no phantom cells)', async () => {
    const container = await renderReady();
    // US-12 row-major DOM: the range start is no longer the first node,
    // so its placement is asserted explicitly (auto-flow's coordinates).
    const start = container.querySelector<HTMLElement>(`[data-day="${FIXTURE_FROM_DAY}"]`);
    expect(start).not.toBeNull();
    expect((start as HTMLElement).style.gridRowStart).toBe(String(weekdayOfYmd(FIXTURE_FROM_DAY) + 1));
    expect((start as HTMLElement).style.gridColumnStart).toBe('1');
    // no cell sits before the first week column (the startWeekday offset
    // stays empty rather than filled with phantom cells).
    for (const el of cellEls(container)) {
      expect(Number(el.style.gridColumnStart)).toBeGreaterThanOrEqual(1);
    }
  });

  test('a row with a malformed (marker) day_local is dropped; all 366 real days still render', async () => {
    const payload = fixturePayload();
    payload.rows.push({
      day_local: 'MK-activity-not-a-date',
      tool: 'fixture-tool-a',
      model: 'fixture-model-a',
      task_type: 'Uncategorised',
      input_tokens: 10,
      output_tokens: 10,
      prompt_count: 1,
    });
    fetchMock.mockClear();
    servePayload(payload);
    const { container } = render(<ActivitySection />);
    await waitFor(() => expect(cellEls(container)).toHaveLength(366));
    expect(container.innerHTML).not.toMatch(/MK-/);
  });
});

describe('AC-4: shades come from the token intensity scale', () => {
  beforeEach(() => servePayload(fixturePayload()));

  test('fixture bucket days receive their exact heat values', async () => {
    const container = await renderReady();
    const byDay = new Map(cellEls(container).map(el => [el.getAttribute('data-day'), el]));
    const expectations = [
      ['level1', 1],
      ['level2', 2],
      ['level3', 3],
      ['level4', 4],
    ] as const;
    for (const [key, level] of expectations) {
      const el = byDay.get(FIXTURE_BUCKET_DAYS[key]) as HTMLElement;
      expect(el).toBeDefined();
      expect(el.getAttribute('data-level')).toBe(String(level));
      expect(el.style.backgroundColor).toBe(cssColor(heatColor(level)));
    }
  });

  test('same-bucket days share the exact same backgroundColor value', async () => {
    const container = await renderReady();
    const totals = fixtureDayTotals();
    const byTotal = new Map<number, string[]>();
    for (const [day, total] of totals) {
      byTotal.set(total, [...(byTotal.get(total) ?? []), day]);
    }
    const tiedGroups = [...byTotal.values()].filter(days => days.length > 1);
    expect(tiedGroups.length).toBeGreaterThan(0);
    const byDay = new Map(cellEls(container).map(el => [el.getAttribute('data-day'), el]));
    for (const days of tiedGroups) {
      const colors = new Set(days.map(day => (byDay.get(day) as HTMLElement).style.backgroundColor));
      expect(colors.size).toBe(1);
    }
  });

  test('every painted cell uses one of the five heat values', async () => {
    const container = await renderReady();
    const allowed = new Set([0, 1, 2, 3, 4].map(level => cssColor(heatColor(level as 0 | 1 | 2 | 3 | 4))));
    for (const el of cellEls(container)) {
      expect(allowed.has(el.style.backgroundColor)).toBe(true);
    }
  });
});

describe('AC-5: exactly one parameterless request per page load', () => {
  test('single GET to {NEXT_PUBLIC_API_URL}/activity; still one call after fake timers advance 10 min', async () => {
    servePayload(fixturePayload());
    const container = await renderReady();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    // US-11: the URL is argument 0 (still exactly the parameterless URL);
    // argument 1 is the design's AbortController signal wiring only.
    expect(fetchMock.mock.calls[0][0]).toBe(ACTIVITY_URL);
    expect((fetchMock.mock.calls[0][1] as { signal?: unknown }).signal).toBeInstanceOf(AbortSignal);
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.search).toBe(''); // no client-sent from/to ever

    jest.useFakeTimers();
    try {
      act(() => {
        jest.advanceTimersByTime(10 * 60 * 1000);
      });
    } finally {
      jest.useRealTimers();
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cellEls(container)).toHaveLength(366);
  });

  test('failed fetch (429) settles into the in-grid notice, still one request', async () => {
    // US-11 task 17 (owner decision OQ-D4): this case asserted the interim
    // silent placeholder US-11 closes. Retargeted to the new settled state
    // with its INTENT preserved — one request per mount, nothing logged,
    // no grid painted.
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.clear(); // no cached copy: this is the AC-3 no-copy state
    fetchMock.mockImplementation(async () => ({ ok: false, status: 429, json: async () => ({}) }));
    const { container } = render(<ActivitySection />);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(UNAVAILABLE_NOTICE),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-day]')).toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  test('non-JSON body settles into the in-grid notice (no uncaught error)', async () => {
    // US-11 task 17 (OQ-D4): same retargeting — the unparseable body is now
    // the AC-3 class-'parse' failure instead of the silent placeholder.
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.clear();
    fetchMock.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('bad json');
      },
    }));
    const { container } = render(<ActivitySection />);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(UNAVAILABLE_NOTICE),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-day]')).toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  test('null metadata range renders the all-empty grid over the client default range', async () => {
    const payload = fixturePayload();
    payload.metadata.from = null;
    payload.metadata.to = null;
    payload.metadata.taskTypes = [];
    payload.metadata.models = [];
    payload.metadata.tools = [];
    payload.rows = [];
    servePayload(payload);
    const { container } = render(<ActivitySection />);
    await waitFor(() => expect(cellEls(container).length).toBeGreaterThan(300));
    const today = todayInTimeZone(new Date());
    // US-12 row-major document order — compare the set (see AC-3 case).
    expect([...cellDays(container)].sort()).toEqual(enumerateDays(addMonths(today, -12), today));
    for (const el of cellEls(container)) {
      expect(el.getAttribute('data-level')).toBe('0');
      expect(el.style.backgroundColor).toBe(cssColor(heatColor(0)));
    }
  });
});

describe('AC-6: marker payload never leaks', () => {
  test('markerFixture (unknown keys + bait) is rejected; DOM shows only approved copy', async () => {
    // US-11 task 17 (OQ-D4): the rejection no longer keeps the silent
    // placeholder — it settles into the AC-3 no-copy state. Intent kept
    // byte-for-byte: one request per mount, no marker text in the DOM,
    // console.error never called; the section text stays §9-approved only.
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.clear(); // no cached copy → the in-grid notice state
    servePayload(markerFixture());
    const { container } = render(<ActivitySection />);
    await waitFor(() =>
      expect(container.querySelector('.activity-notice')).not.toBeNull(),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // allow-list rejects → failure path; nothing from the payload renders
    expect(container.querySelector('[data-day]')).toBeNull();
    expect(container.innerHTML).not.toMatch(/MK-/);
    const section = container.querySelector('section') as HTMLElement;
    expect(section.textContent).toBe(`${ACTIVITY_HEADING}${ACTIVITY_INTRO}${UNAVAILABLE_NOTICE}${RETRY}`);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  test('parsed free-text marker bait never reaches the rendered DOM', async () => {
    const payload = fixturePayload();
    payload.rows[0].tool = 'fixture-tool-a-MK-activity-bait-9f';
    payload.rows[0].model = 'example-provider/example-model-a-MK-activity-bait-9f';
    payload.rows[0].task_type = 'Uncategorised-MK-activity-bait-9f';
    payload.metadata.tools = ['fixture-tool-a-MK-activity-bait-9f'];
    fetchMock.mockClear();
    servePayload(payload);
    const { container } = render(<ActivitySection />);
    await waitFor(() => expect(cellEls(container)).toHaveLength(366));
    expect(container.innerHTML).not.toMatch(/MK-/);
    // per-cell content stays text-free: cells are bare spans with data hooks
    for (const el of cellEls(container)) {
      expect(el.textContent).toBe('');
      expect(el.childNodes).toHaveLength(0);
    }
  });
});

/*
 * US-11 task 16: section composition + focus policy. The status band sits
 * between the measure and totals blocks (design §Interfaces), and the
 * first successful mount must NOT move focus into the grid's scroll
 * container — only a successful RETRY does that (covered by the
 * OfflineFallback suite's focus assertion).
 */
describe('US-11 task 16: composed block order and mount focus policy', () => {
  test('band sits between measure and totals blocks in document order', async () => {
    servePayload(fixturePayload());
    const container = await renderReady();

    const blocks = [
      '.activity-measure-block',
      '.activity-status-band',
      '.activity-totals-block',
      '.activity-grid-block',
      '.activity-details-block',
      '.activity-splits-block',
    ].map(selector => container.querySelector(selector) as Element | null);
    for (const el of blocks) {
      expect(el).not.toBeNull();
    }
    for (let i = 1; i < blocks.length; i += 1) {
      expect(
        blocks[i - 1]!.compareDocumentPosition(blocks[i] as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  test('a successful mount never focuses the grid scroll container', async () => {
    servePayload(fixturePayload());
    const container = await renderReady();

    const scroll = container.querySelector<HTMLElement>('.activity-grid-scroll');
    expect(scroll).not.toBeNull();
    // Focus policy (design §Post-Retry focus): the ready transition from a
    // first mount carries retrying=false, so the focus effect stays idle.
    expect(document.activeElement).not.toBe(scroll);
    // US-12: since the active CELL is the post-Retry target (OQ-U12-2),
    // the pin extends to it — the first ready paint steals no focus there
    // either (document.activeElement is still the jsdom default).
    const activeCell = container.querySelector<HTMLElement>('[data-day][tabindex=\"0\"]');
    expect(activeCell).not.toBeNull();
    expect(document.activeElement).not.toBe(activeCell);
  });
});

/*
 * US-12 UI-6: the disclosure-gated SCR-4 table (owner answer — not in the
 * DOM while collapsed) with the toggle contract and the flows F-6
 * focus-return. The fetch spy proves every disclosure leg is request-free
 * (ADR-5: the table renders the memo's payload rows).
 */
describe('US-12 UI-6: disclosure-gated table + toggle contract', () => {
  const toggleOf = (container: HTMLElement): HTMLButtonElement =>
    container.querySelector('.activity-table-toggle') as HTMLButtonElement;

  test('collapsed: no table element under the card; the toggle is named with aria-expanded=false', async () => {
    servePayload(fixturePayload());
    const container = await renderReady();
    expect(container.querySelector('table')).toBeNull();
    const toggle = toggleOf(container);
    expect(toggle.textContent).toBe(SHOW_TABLE);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.hasAttribute('aria-controls')).toBe(false); // id must exist to be referenced
    expect(fetchMock).toHaveBeenCalledTimes(1); // mount GET only
  });

  test('expanding: the block renders directly after R-L (details follows), focus stays on the toggle, no request', async () => {
    servePayload(fixturePayload());
    const container = await renderReady();
    const toggle = toggleOf(container);
    toggle.focus();
    fireEvent.click(toggle);

    const legendRow = container.querySelector('.activity-legend-row');
    const tableBlock = container.querySelector('.activity-table-block');
    const detailsBlock = container.querySelector('.activity-details-block');
    expect(legendRow).not.toBeNull();
    expect(tableBlock).not.toBeNull();
    expect(detailsBlock).not.toBeNull();
    // DOM order equals the approved focus order (screen Accessibility):
    // R-L → SCR-4 → day-details.
    expect((legendRow as Element).nextElementSibling).toBe(tableBlock);
    expect((tableBlock as Element).nextElementSibling).toBe(detailsBlock);

    expect(toggle.textContent).toBe(HIDE_TABLE);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe(DATA_TABLE_ID);
    expect(document.activeElement).toBe(toggle); // expanding keeps focus on the toggle
    expect(container.querySelector('caption')?.textContent).toBe(TABLE_CAPTION);
    expect(fetchMock).toHaveBeenCalledTimes(1); // disclosure never requests
  });

  test('collapsing with focus on the table scroll container returns focus to the toggle (never body/null — flows F-6)', async () => {
    servePayload(fixturePayload());
    const container = await renderReady();
    const toggle = toggleOf(container);
    fireEvent.click(toggle);

    const scroll = container.querySelector<HTMLElement>(`#${DATA_TABLE_ID}`);
    expect(scroll).not.toBeNull();
    (scroll as HTMLElement).focus();
    expect(document.activeElement).toBe(scroll);

    fireEvent.click(toggle);
    expect(container.querySelector('table')).toBeNull(); // disclosure-gated: unmounted
    expect(document.activeElement).toBe(toggle); // never body/null
    expect(toggle.textContent).toBe(SHOW_TABLE);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.hasAttribute('aria-controls')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1); // still mount GET only
  });

  test('loading renders the R-L row reserved-but-empty (no legend, no toggle — OQ-U12-4)', async () => {
    let release: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise(resolve => {
          release = resolve;
        }),
    );
    const { container } = render(<ActivitySection />);
    const row = container.querySelector('.activity-legend-row');
    expect(row).not.toBeNull();
    expect((row as Element).children).toHaveLength(0); // no payload → no ranges, no toggle
    expect(container.querySelector('.activity-table-toggle')).toBeNull();
    release?.({
      ok: true,
      status: 200,
      json: async () => JSON.parse(JSON.stringify(fixturePayload())) as ActivityPayload,
    });
    await waitFor(() => expect(cellEls(container)).toHaveLength(366));
    // ready fills the SAME row in place (legend + toggle), still one request
    expect(container.querySelectorAll('.activity-legend-row')).toHaveLength(1);
    expect(container.querySelector('.activity-table-toggle')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
