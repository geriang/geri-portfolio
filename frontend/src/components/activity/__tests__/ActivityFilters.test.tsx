/**
 * US-10 RTL section suite (design Test strategy "RTL section" row): the
 * filter contract of the composed section, one case per UI criterion,
 * each title naming the AC/UI it covers. Mocking policy per US-11:
 * `global.fetch = jest.fn()` (jsdom ships none), the single fixtures
 * module is the only payload source, and every expected FIGURE is
 * recomputed IN-TEST from the same fixture rows (AC-3's independence
 * rule — the suite never calls production helpers to build expected
 * values). The fetch spy doubles as the AC-5 zero-request witness.
 */
import { render, fireEvent, waitFor } from '@testing-library/react';
import ActivitySection from '../ActivitySection';
import { FilterToolbar, MODEL_SELECT_ID, TASK_SELECT_ID } from '../FilterToolbar';
import { ActiveFilterChips } from '../ActiveFilterChips';
import { NoMatchNotice } from '../NoMatchNotice';
import { DayDetailsPanel } from '../DayDetailsPanel';
import type { DayDetail } from '../dayDetails';
import { UNFILTERED } from '../activityFilter';
import type { FilterState } from '../activityFilter';
import { parseActivityPayload } from '../activityTypes';
import type { ActivityGroupRow, ActivityPayload } from '../activityTypes';
import {
  adjacencyStreakFixture,
  emptyRowsFixture,
  filterFixture,
  hostileFilterFixture,
  FILTER_AS_OF_DAY,
  FILTER_FROM_DAY,
  FILTER_TO_DAY,
} from '../__fixtures__/activityFixture';
import {
  ACTIVE_FILTERS_LIST,
  ACTIVITY_HEADING,
  ACTIVITY_INTRO,
  CLEAR_FILTERS,
  FILTER_ALL,
  LOADING_TEXT,
  MODEL_FIELD_LABEL,
  NO_MATCH_MESSAGE,
  RETRY,
  TASK_FIELD_LABEL,
} from '../activityCopy';

process.env.NEXT_PUBLIC_API_URL = 'http://api.test';

/* jsdom has no matchMedia; the shipped focus delegation gates on
   (pointer: fine) — stub it as the DayDetails/OfflineFallback suites do. */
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

type FetchMock = jest.Mock;

let fetchMock: FetchMock;
let errorSpy: jest.SpyInstance;

/** Mock a 200 whose json() re-clones the payload (mirrors US-11's suite). */
function servePayload(payload: ActivityPayload): void {
  fetchMock.mockImplementation(async () => ({
    ok: true,
    status: 200,
    json: async () => JSON.parse(JSON.stringify(payload)) as ActivityPayload,
  }));
}

const cellEls = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-day]'));

beforeEach(() => {
  jest.useRealTimers();
  window.localStorage.clear();
  fetchMock = jest.fn();
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  errorSpy.mockRestore();
  delete (global as unknown as { fetch?: unknown }).fetch;
});

/** Render the section over one served payload and await the ready grid.
 *  (Used by the UI-2… UI-10 cases added with tasks 4–8.) */
async function renderReady(payload: ActivityPayload, expectedCells: number): Promise<HTMLElement> {
  servePayload(payload);
  const view = render(<ActivitySection />);
  await waitFor(() => expect(cellEls(view.container)).toHaveLength(expectedCells));
  return view.container;
}

const ADJ_FROM = '2026-12-01';
const ADJ_TO = '2026-12-23';

/* ------------------------------------------------------------------ *
 * Task 4 (R-F): the select block. Option lists are the metadata lists
 * verbatim in metadata order plus `All` first (UI-2); the disabled-at-
 * empty-list rule follows §5's "used when a list has no options" (the
 * zero-payload States row).
 * ------------------------------------------------------------------ */
describe('AC-1 / AC-2 (UI-2): R-F option lists are metadata verbatim', () => {
  /** Read one select's options as [value, label] pairs, in DOM order. */
  const optionsOf = (container: HTMLElement, id: string): [string, string][] => {
    const select = container.querySelector<HTMLSelectElement>(`#${id}`);
    expect(select).not.toBeNull();
    return Array.from((select as HTMLSelectElement).options).map(o => [o.value, o.textContent ?? '']);
  };

  function renderToolbar(payload: ActivityPayload): { container: HTMLElement } {
    const view = render(
      <FilterToolbar
        models={payload.metadata.models}
        taskTypes={payload.metadata.taskTypes}
        filter={UNFILTERED}
        onSelectModel={jest.fn()}
        onSelectTaskType={jest.fn()}
        modelSelectRef={{ current: null }}
        taskSelectRef={{ current: null }}
      />,
    );
    return view;
  }

  test('UI-2: model options are All + metadata.models byte-equal in metadata order', () => {
    const { container } = renderToolbar(filterFixture());
    expect(optionsOf(container, MODEL_SELECT_ID)).toEqual([
      ['', FILTER_ALL],
      ['example/Model-A', 'example/Model-A'],
      ['example/Model-B', 'example/Model-B'],
      ['example/Model-C', 'example/Model-C'],
    ]);
  });

  test('UI-2: task options are All + metadata.taskTypes byte-equal, Uncategorised selectable', () => {
    const onSelectTaskType = jest.fn();
    const view = render(
      <FilterToolbar
        models={filterFixture().metadata.models}
        taskTypes={filterFixture().metadata.taskTypes}
        filter={UNFILTERED}
        onSelectModel={jest.fn()}
        onSelectTaskType={onSelectTaskType}
        modelSelectRef={{ current: null }}
        taskSelectRef={{ current: null }}
      />,
    );
    expect(optionsOf(view.container, TASK_SELECT_ID)).toEqual([
      ['', FILTER_ALL],
      ['Coding/implementation', 'Coding/implementation'],
      ['Debugging/fixing', 'Debugging/fixing'],
      ['Uncategorised', 'Uncategorised'],
    ]);
    const select = view.container.querySelector<HTMLSelectElement>(`#${TASK_SELECT_ID}`);
    expect(select?.value).toBe(''); // All at first paint
    fireEvent.change(select as HTMLSelectElement, { target: { value: 'Uncategorised' } });
    expect(onSelectTaskType).toHaveBeenCalledWith('Uncategorised');
  });

  test('both selects read All (value "") while the filter is empty; the labels are Model / Task type', () => {
    const { container } = renderToolbar(filterFixture());
    const model = container.querySelector<HTMLSelectElement>(`#${MODEL_SELECT_ID}`);
    const task = container.querySelector<HTMLSelectElement>(`#${TASK_SELECT_ID}`);
    expect(model?.value).toBe('');
    expect(task?.value).toBe('');
    const labels = Array.from(container.querySelectorAll('label.activity-filter-label')).map(
      l => [l.getAttribute('for'), l.textContent] as [string | null, string | null],
    );
    expect(labels).toEqual([
      [MODEL_SELECT_ID, MODEL_FIELD_LABEL],
      [TASK_SELECT_ID, TASK_FIELD_LABEL],
    ]);
  });

  test('an empty metadata list disables that select with All only (zero-payload States row)', () => {
    const empty = filterFixture();
    empty.metadata.models = [];
    const { container } = renderToolbar(empty);
    const model = container.querySelector<HTMLSelectElement>(`#${MODEL_SELECT_ID}`);
    const task = container.querySelector<HTMLSelectElement>(`#${TASK_SELECT_ID}`);
    expect(model?.disabled).toBe(true);
    expect(optionsOf(container, MODEL_SELECT_ID)).toEqual([['', FILTER_ALL]]);
    expect(task?.disabled).toBe(false); // per-dimension rule
  });

  test('a metadata string containing braces is served verbatim (US-23-class render-as-text)', () => {
    const weird = filterFixture();
    weird.metadata.models = ['example/Model-{I}'];
    const { container } = renderToolbar(weird);
    expect(optionsOf(container, MODEL_SELECT_ID)).toEqual([
      ['', FILTER_ALL],
      ['example/Model-{I}', 'example/Model-{I}'],
    ]);
  });
});

/* ------------------------------------------------------------------ *
 * Task 5 (R-C): the chip band. Two chips max (Model first), §8.6
 * remove names, the untruncated AT sibling, and the one-Clear-at-a-
 * time suppression while R-M shows (owner decision, OQ-U10-3).
 * ------------------------------------------------------------------ */
describe('AC-7 (UI-8): R-C chips name the active filters and clear one dimension', () => {
  function renderChips(
    filter: FilterState,
    showClear: boolean,
    handlers: Partial<{ onClearModel: jest.Mock; onClearTaskType: jest.Mock; onClearAll: jest.Mock }> = {},
  ): { container: HTMLElement } {
    return render(
      <ActiveFilterChips
        filter={filter}
        showClear={showClear}
        onClearModel={handlers.onClearModel ?? jest.fn()}
        onClearTaskType={handlers.onClearTaskType ?? jest.fn()}
        onClearAll={handlers.onClearAll ?? jest.fn()}
      />,
    );
  }

  const both = { model: 'example/Model-A', taskType: 'Coding/implementation' };

  test('UI-8: two chips in order Model then Task type with the §8.6 remove names', () => {
    const { container } = renderChips(both, true);
    const list = container.querySelector('ul.activity-chip-list');
    expect(list?.getAttribute('aria-label')).toBe(ACTIVE_FILTERS_LIST);
    const chips = Array.from(container.querySelectorAll('li.activity-chip'));
    expect(chips).toHaveLength(2);
    const visible = chips.map(c => (c.querySelector('.activity-chip-label')?.textContent ?? ''));
    expect(visible).toEqual(['Model: example/Model-A', 'Task type: Coding/implementation']);
    for (const chip of chips) {
      expect(chip.querySelector('.activity-chip-label')?.getAttribute('aria-hidden')).toBe('true');
    }
    const removes = Array.from(container.querySelectorAll('button.activity-chip-remove'));
    expect(removes.map(b => b.getAttribute('aria-label'))).toEqual([
      'Remove filter Model: example/Model-A',
      'Remove filter Task type: Coding/implementation',
    ]);
  });

  test('UI-8: every chip carries the UNTRUNCATED full string in a visually-hidden sibling', () => {
    const { container } = renderChips(both, true);
    const hidden = Array.from(container.querySelectorAll('li.activity-chip .activity-sr-only'));
    expect(hidden.map(s => s.textContent)).toEqual([
      'Model: example/Model-A',
      'Task type: Coding/implementation',
    ]);
  });

  test('UI-8: a chip x clears ONLY its dimension (the other filter and chip stand)', () => {
    const onClearModel = jest.fn();
    const onClearTaskType = jest.fn();
    const { container } = renderChips(both, true, { onClearModel, onClearTaskType });
    const removes = container.querySelectorAll<HTMLButtonElement>('button.activity-chip-remove');
    fireEvent.click(removes[0] as HTMLButtonElement);
    expect(onClearModel).toHaveBeenCalledTimes(1);
    expect(onClearTaskType).not.toHaveBeenCalled();
    // the section re-renders with just the task chip — a single chip band
    // shows one chip and keeps its Clear filters button.
    const after = renderChips({ model: null, taskType: both.taskType }, true);
    expect(after.container.querySelectorAll('li.activity-chip')).toHaveLength(1);
    expect(
      after.container.querySelector('li.activity-chip .activity-chip-label')?.textContent,
    ).toBe('Task type: Coding/implementation');
  });

  test('one Clear at a time: the band hides Clear filters while R-M shows; Clear-all fires once', () => {
    const onClearAll = jest.fn();
    const withClear = renderChips(both, true, { onClearAll });
    expect(withClear.container.querySelectorAll('button.activity-clear-filters')).toHaveLength(1);
    fireEvent.click(
      withClear.container.querySelector('button.activity-clear-filters') as HTMLButtonElement,
    );
    expect(onClearAll).toHaveBeenCalledTimes(1);

    const suppressed = renderChips(both, false);
    expect(suppressed.container.querySelectorAll('button.activity-clear-filters')).toHaveLength(0);
    // the chips still name both filters while the notice owns the Clear
    expect(suppressed.container.querySelectorAll('li.activity-chip')).toHaveLength(2);
  });
});

/* ------------------------------------------------------------------ *
 * Task 6 (R-M + panel live prop): the mount-pinned live-region
 * postures. A filter action mounts the notice SILENT (the section's
 * single region carries the news, §8.7); a US-11 Retry settle mounts
 * it LIVE; the role never flips afterwards. The day-details panel
 * takes its aria-live from the section's one-shot muted flag.
 * ------------------------------------------------------------------ */
describe('AC-6 / AC-7 (UI-7 posture, UI-9): mount-pinned live regions', () => {
  test('the notice reads the §9 no-match message with one working Clear filters button', () => {
    const onClear = jest.fn();
    const { container } = render(<NoMatchNotice live={false} onClear={onClear} />);
    const notice = container.querySelector('.activity-notice--info');
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toBe('No activity matches these filters.Clear filters');
    expect(notice?.querySelector('p')?.textContent).toBe(NO_MATCH_MESSAGE);
    expect(notice?.querySelector('[aria-hidden="true"]')).not.toBeNull(); // decorative icon
    const clear = notice?.querySelector('button.activity-clear-filters');
    expect(clear?.textContent).toBe(CLEAR_FILTERS);
    fireEvent.click(clear as HTMLButtonElement);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  test('filter-mounted notice carries NO role; Retry-mounted notice carries role="status"', () => {
    const silent = render(<NoMatchNotice live={false} onClear={jest.fn()} />);
    expect(silent.container.querySelector('.activity-notice--info')?.getAttribute('role')).toBeNull();
    const loud = render(<NoMatchNotice live={true} onClear={jest.fn()} />);
    expect(loud.container.querySelector('.activity-notice--info')?.getAttribute('role')).toBe(
      'status',
    );
  });

  test('the role is pinned at mount — later live changes never flip it', () => {
    const view = render(<NoMatchNotice live={false} onClear={jest.fn()} />);
    view.rerender(<NoMatchNotice live={true} onClear={jest.fn()} />);
    expect(view.container.querySelector('.activity-notice--info')?.getAttribute('role')).toBeNull();
    const other = render(<NoMatchNotice live={true} onClear={jest.fn()} />);
    other.rerender(<NoMatchNotice live={false} onClear={jest.fn()} />);
    expect(other.container.querySelector('.activity-notice--info')?.getAttribute('role')).toBe(
      'status',
    );
  });

  test('the panel renders aria-live="off" on demand and keeps the shipped "polite" default', () => {
    const detail: DayDetail = {
      day: '2026-12-21',
      isEmpty: false,
      inputTokens: 4000,
      outputTokens: 6000,
      prompts: 60,
      models: ['example/Model-A'],
      taskTypes: ['Coding/implementation'],
    };
    const muted = render(<DayDetailsPanel detail={detail} onUnpin={jest.fn()} live={false} />);
    expect(muted.container.querySelector('.activity-panel')?.getAttribute('aria-live')).toBe('off');
    const shipped = render(<DayDetailsPanel detail={detail} onUnpin={jest.fn()} />);
    expect(shipped.container.querySelector('.activity-panel')?.getAttribute('aria-live')).toBe(
      'polite',
    );
  });
});

/* ------------------------------------------------------------------ *
 * Section-level reference maths. AC-3's independence rule: every
 * expected FIGURE below is computed from the fixture ROW LITERALS by
 * these plain loops — the suite never imports a production helper to
 * build an expected value. Streaks follow the US-8 grouping-authority
 * semantics (used = day with Σ prompt_count > 0 over the row set;
 * current is the run ending at the LAST used day at or before asOf),
 * `day_local` being the sole day authority (AC-4).
 * ------------------------------------------------------------------ */

interface RefDay {
  input: number;
  output: number;
  prompts: number;
  models: string[];
  taskTypes: string[];
  tools: string[];
}

const refDays = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
};

const refDaily = (rows: readonly ActivityGroupRow[]): Map<string, RefDay> => {
  const byDay = new Map<string, RefDay>();
  for (const r of rows) {
    let day = byDay.get(r.day_local);
    if (day === undefined) {
      day = { input: 0, output: 0, prompts: 0, models: [], taskTypes: [], tools: [] };
      byDay.set(r.day_local, day);
    }
    day.input += r.input_tokens;
    day.output += r.output_tokens;
    day.prompts += r.prompt_count;
    if (!day.models.includes(r.model)) day.models.push(r.model);
    if (!day.taskTypes.includes(r.task_type)) day.taskTypes.push(r.task_type);
    if (!day.tools.includes(r.tool)) day.tools.push(r.tool);
  }
  return byDay;
};

const refQuartiles = (values: readonly number[]): { q1: number; q2: number; q3: number } | null => {
  const v = values.filter(n => n > 0).slice().sort((a, b) => a - b);
  if (v.length < 1) return null;
  const at = (f: number): number => v[Math.floor((v.length - 1) * f)];
  return { q1: at(0.25), q2: at(0.5), q3: at(0.75) };
};

/** US-6/US-9 shading contract, reimplemented test-side. measure-true floors. */
const refLevel = (
  isEmpty: boolean,
  value: number,
  q: { q1: number; q2: number; q3: number } | null,
  measure: 'tokens' | 'prompts',
): number => {
  if (isEmpty) return 0;
  if (value <= 0) return measure === 'tokens' ? 1 : 0;
  if (q === null || value <= q.q1) return 1;
  if (value <= q.q2) return 2;
  if (value <= q.q3) return 3;
  return 4;
};

/** US-8 streak semantics: used = Σ prompt_count > 0; asOf-gap anchor. */
const refStreaks = (
  rows: readonly ActivityGroupRow[],
  from: string,
  to: string,
  asOf: string,
): { current: number; longest: number } => {
  const prompts = new Map<string, number>();
  for (const r of rows) {
    prompts.set(r.day_local, (prompts.get(r.day_local) ?? 0) + r.prompt_count);
  }
  const used = new Set([...prompts].filter(([, p]) => p > 0).map(([d]) => d));
  const days = refDays(from, to);
  let longest = 0;
  let run = 0;
  for (const day of days) {
    run = used.has(day) ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  let anchor = days.length - 1;
  while (anchor >= 0 && (days[anchor] > asOf || !used.has(days[anchor]))) anchor -= 1;
  let current = 0;
  if (anchor >= 0) {
    current = 1;
    for (let e = anchor - 1; e >= 0 && used.has(days[e]); e -= 1) current += 1;
  }
  return { current, longest };
};

/** Largest-remainder whole shares summing to 100 (exact ties → earlier index). */
const refShares = (values: readonly number[]): number[] => {
  const total = values.reduce((a, b) => a + b, 0);
  if (total === 0) return values.map(() => 0);
  const floors = values.map(v => Math.floor((v * 100) / total));
  let outstanding = 100 - floors.reduce((a, b) => a + b, 0);
  const order = values
    .map((v, i) => [v * 100 - floors[i] * total, i] as [number, number])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let s = 0; s < outstanding; s += 1) floors[(order[s] as [number, number])[1]] += 1;
  void outstanding;
  return floors;
};

/** Thousands grouping (full figure — §8.13 AT form), test-side. */
const fmtFull = (n: number): string => {
  const s = String(n);
  const groups: string[] = [];
  let end = s.length;
  while (end > 3) {
    groups.unshift(s.slice(end - 3, end));
    end -= 3;
  }
  groups.unshift(s.slice(0, end));
  return groups.join(',');
};

/** US-8 short tile/legend form (below 10k the full figure; k/.0-drop above). */
const fmtShort = (n: number): string => {
  if (n < 10_000) return fmtFull(n);
  const tenthsOfK = Math.round(n / 100);
  if (tenthsOfK >= 10_000) return '1M';
  const whole = Math.floor(tenthsOfK / 10);
  const digit = tenthsOfK % 10;
  return digit === 0 ? `${whole}k` : `${whole}.${digit}k`;
};

/** Filtered row set (test-side AND, byte-equal). */
const refFilter = (
  rows: readonly ActivityGroupRow[],
  model: string | null,
  taskType: string | null,
): ActivityGroupRow[] =>
  rows.filter(
    r => (model === null || r.model === model) && (taskType === null || r.task_type === taskType),
  );

/* ---------------- DOM readers for the composed section ------------ */

const modelSelectOf = (c: HTMLElement): HTMLSelectElement =>
  c.querySelector<HTMLSelectElement>('#activity-filter-model') as HTMLSelectElement;
const taskSelectOf = (c: HTMLElement): HTMLSelectElement =>
  c.querySelector<HTMLSelectElement>('#activity-filter-task') as HTMLSelectElement;
const regionOf = (c: HTMLElement): Element | null => c.querySelector('p[role="status"]');
const levelsOf = (c: HTMLElement): Map<string, number> =>
  new Map(
    Array.from(c.querySelectorAll<HTMLElement>('[data-day]')).map(el => [
      el.getAttribute('data-day') as string,
      Number(el.getAttribute('data-level')),
    ]),
  );
const tileReader = (c: HTMLElement): Array<Record<string, string | undefined>> =>
  Array.from(c.querySelectorAll('.activity-tile')).map(t => ({
    label: t.querySelector('.activity-tile-label')?.textContent ?? undefined,
    short: t.querySelector('.activity-tile-value > [aria-hidden="true"]')?.textContent ?? undefined,
    full: t.querySelector('.activity-tile-value > .activity-sr-only')?.textContent ?? undefined,
    value: t.querySelector('.activity-tile-value')?.textContent ?? undefined,
  }));
const legendLinesOf = (c: HTMLElement): string[] =>
  Array.from(c.querySelectorAll('.activity-legend-range')).map(e => e.textContent ?? '');
const splitRowsOf = (c: HTMLElement, heading: string): Array<Record<string, string | undefined>> => {
  const block = Array.from(c.querySelectorAll('.activity-split-block')).find(
    b => b.querySelector('h3')?.textContent === heading,
  );
  return Array.from(block?.querySelectorAll('.activity-meter-row') ?? []).map(r => ({
    name: r.querySelector('.activity-meter-name')?.textContent?.replace(/: $/, ''),
    at: r.querySelector('.activity-sr-only')?.textContent,
  }));
};
const chipLabelsOf = (c: HTMLElement): string[] =>
  Array.from(c.querySelectorAll('li.activity-chip .activity-chip-label')).map(
    e => e.textContent ?? '',
  );
const tooltipOf = (): HTMLElement | null => document.querySelector<HTMLElement>('.activity-tooltip');
const panelOf = (c: HTMLElement): HTMLElement | null =>
  c.querySelector<HTMLElement>('.activity-panel');
const tableRowsOf = (c: HTMLElement): string[] =>
  Array.from(c.querySelectorAll('.activity-table tbody tr')).map(r => r.textContent ?? '');
const cellOf = (c: HTMLElement, day: string): HTMLElement =>
  c.querySelector<HTMLElement>(`[data-day="${day}"]`) as HTMLElement;

const selectModel = (c: HTMLElement, value: string | null): void => {
  fireEvent.change(modelSelectOf(c), { target: { value: value ?? '' } });
};
const selectTask = (c: HTMLElement, value: string | null): void => {
  fireEvent.change(taskSelectOf(c), { target: { value: value ?? '' } });
};

/** Await the settled announcement string of one section action. */
async function expectAnnouncement(c: HTMLElement, text: string): Promise<void> {
  await waitFor(() => expect(regionOf(c)?.textContent).toBe(text));
}

/* ------------------------------------------------------------------ *
 * UI-1 (loading): R-F/R-C reserve their height with NO text at all,
 * and the section's textContent stays the US-6 byte-pin (heading +
 * intro + the hidden loading string).
 * ------------------------------------------------------------------ */
describe('AC-1 support (UI-1): loading keeps R-F/R-C reserved-and-textless', () => {
  test('no Model/Task type/All/chip/Clear text while the first fetch is pending', async () => {
    let release: ((v: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise(resolve => {
          release = resolve;
        }),
    );
    const { container } = render(<ActivitySection />);

    const filterBlock = container.querySelector('.activity-filter-block');
    const chipBand = container.querySelector('.activity-chip-band');
    expect(filterBlock).not.toBeNull();
    expect(chipBand).not.toBeNull();
    expect(filterBlock?.textContent).toBe('');
    expect(chipBand?.textContent).toBe('');
    expect(container.querySelector('section')?.textContent).toBe(
      `${ACTIVITY_HEADING}${ACTIVITY_INTRO}${LOADING_TEXT}`,
    );
    await release?.({ ok: false, status: 503, json: async () => ({}) });
  });
});

/* ------------------------------------------------------------------ *
 * UI-2 (ready, unfiltered): the section's own selects show the
 * metadata lists verbatim; both read All.
 * ------------------------------------------------------------------ */
describe('AC-1 / AC-2 (UI-2): the section selects show metadata verbatim', () => {
  test('option lists are All + the metadata lists, byte-equal, in metadata order', async () => {
    const c = await renderReady(filterFixture(), 366);
    expect(Array.from(modelSelectOf(c).options).map(o => [o.value, o.textContent])).toEqual([
      ['', FILTER_ALL],
      ['example/Model-A', 'example/Model-A'],
      ['example/Model-B', 'example/Model-B'],
      ['example/Model-C', 'example/Model-C'],
    ]);
    expect(Array.from(taskSelectOf(c).options).map(o => [o.value, o.textContent])).toEqual([
      ['', FILTER_ALL],
      ['Coding/implementation', 'Coding/implementation'],
      ['Debugging/fixing', 'Debugging/fixing'],
      ['Uncategorised', 'Uncategorised'],
    ]);
    expect(modelSelectOf(c).value).toBe('');
    expect(taskSelectOf(c).value).toBe('');
    // ready, unfiltered: the chip band is reserved but EMPTY (no list, no button)
    const band = c.querySelector('.activity-chip-band');
    expect(band?.textContent).toBe('');
    expect(band?.querySelector('ul')).toBeNull();
    expect(c.querySelector('button.activity-clear-filters')).toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * UI-3 (AC-1): model A re-derives EVERY figure — cell levels, the
 * three totals tiles, both streak tiles, both splits, the hover
 * preview and the pinned panel — over rows with model === A only,
 * with 0 added requests for the action.
 * ------------------------------------------------------------------ */
describe('AC-1 (UI-3): model filter recomputes every figure from matching rows', () => {
  test('levels, tiles, streaks, splits, preview and panel all follow the filtered rows', async () => {
    const payload = filterFixture();
    const c = await renderReady(payload, 366);
    const from = FILTER_FROM_DAY;
    const to = FILTER_TO_DAY;
    const asOf = FILTER_AS_OF_DAY;

    // Independent test-side recomputation over the same payload rows.
    const rows = JSON.parse(JSON.stringify(payload.rows)) as ActivityGroupRow[];
    const filtered = refFilter(rows, 'example/Model-A', null);
    const daily = refDaily(filtered);
    const days = refDays(from, to);
    const quartiles = refQuartiles(days.map(d => (daily.has(d) ? daily.get(d)!.input + daily.get(d)!.output : 0)));
    const wantLevels = new Map(
      days.map(d =>
        [d, refLevel(!daily.has(d), daily.has(d) ? daily.get(d)!.input + daily.get(d)!.output : 0, quartiles, 'tokens')] as const,
      ),
    );
    const sums = (rws: readonly ActivityGroupRow[]) => ({
      input: rws.reduce((a, r) => a + r.input_tokens, 0),
      output: rws.reduce((a, r) => a + r.output_tokens, 0),
      prompts: rws.reduce((a, r) => a + r.prompt_count, 0),
    });
    const want = sums(filtered);
    const wantStreaks = refStreaks(filtered, from, to, asOf);

    selectModel(c, 'example/Model-A');
    await expectAnnouncement(c, 'Model filter on: 3 active days, 18,400 tokens');

    // every drawn day's level equals the filtered recomputation
    const seen = levelsOf(c);
    expect(seen).toEqual(wantLevels);

    // totals tiles: short + full figures; streak tiles: US-8 semantics
    expect(tileReader(c)).toEqual([
      { label: 'Input tokens', short: fmtShort(want.input), full: fmtFull(want.input), value: `${fmtShort(want.input)}${fmtFull(want.input)}` },
      { label: 'Output tokens', short: fmtShort(want.output), full: fmtFull(want.output), value: `${fmtShort(want.output)}${fmtFull(want.output)}` },
      { label: 'Prompts', short: fmtShort(want.prompts), full: fmtFull(want.prompts), value: `${fmtShort(want.prompts)}${fmtFull(want.prompts)}` },
      { label: 'Current streak', short: undefined, full: undefined, value: `${wantStreaks.current} ${wantStreaks.current === 1 ? 'day' : 'days'}` },
      { label: 'Longest streak', short: undefined, full: undefined, value: `${wantStreaks.longest} ${wantStreaks.longest === 1 ? 'day' : 'days'}` },
    ]);
    expect(want).toEqual({ input: 8000, output: 10400, prompts: 125 });
    expect(wantStreaks).toEqual({ current: 1, longest: 2 });

    // splits over the filtered set (shares renormalise against it)
    expect(splitRowsOf(c, 'Models')).toEqual([
      { name: 'example/Model-A', at: `18,400 tokens, 100 percent` },
    ]);
    const codingTokens =
      refFilter(filtered, null, 'Coding/implementation').reduce((a, r) => a + r.input_tokens + r.output_tokens, 0);
    const uncatTokens =
      refFilter(filtered, null, 'Uncategorised').reduce((a, r) => a + r.input_tokens + r.output_tokens, 0);
    expect(codingTokens).toBe(17400);
    expect(uncatTokens).toBe(1000);
    expect(splitRowsOf(c, 'Task types')).toEqual([
      { name: 'Coding/implementation', at: `${fmtFull(codingTokens)} tokens, ${refShares([codingTokens, uncatTokens])[0]} percent` },
      { name: 'Uncategorised', at: `${fmtFull(uncatTokens)} tokens, ${refShares([codingTokens, uncatTokens])[1]} percent` },
    ]);

    // hover preview over 21 Dec: only the Model-A row's figures
    firePointer(cellOf(c, '2026-12-21'), 'pointerover');
    await waitFor(() => expect(tooltipOf()).not.toBeNull());
    expect(tooltipOf()?.textContent).toContain('Input tokens4,000');
    expect(tooltipOf()?.textContent).toContain('Output tokens6,000');
    expect(tooltipOf()?.textContent).toContain('Prompts60');
    expect(tooltipOf()?.textContent).toContain('Modelsexample/Model-A');
    expect(tooltipOf()?.textContent).toContain('Coding/implementation');
    expect(tooltipOf()?.textContent).not.toContain('example/Model-B');
    expect(tooltipOf()?.textContent).not.toContain('Debugging/fixing');

    // pinned panel for 21 Dec: the same filtered figures (pin persists)
    fireEvent.click(cellOf(c, '2026-12-21'));
    await waitFor(() => expect(panelOf(c)).not.toBeNull());
    expect(panelOf(c)?.textContent).toContain('Input tokens4,000');
    expect(panelOf(c)?.textContent).toContain('Output tokens6,000');
    expect(panelOf(c)?.textContent).toContain('Prompts60');
    expect(panelOf(c)?.textContent).toContain('Models: example/Model-A');
    expect(panelOf(c)?.textContent).toContain('Task types: Coding/implementation');

    // the chip names the filter; the fetch spy stays at the mount GET
    expect(chipLabelsOf(c)).toEqual(['Model: example/Model-A']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
describe('US-10 fixtures round-trip through parseActivityPayload unchanged', () => {
  const builders: ReadonlyArray<readonly [string, () => ActivityPayload]> = [
    ['filterFixture', filterFixture],
    ['hostileFilterFixture', hostileFilterFixture],
    ['adjacencyStreakFixture', adjacencyStreakFixture],
  ];

  for (const [name, build] of builders) {
    test(`${name} parses to a deep-equal payload (and never to null)`, () => {
      const payload = build();
      const parsed = parseActivityPayload(JSON.parse(JSON.stringify(payload)));
      expect(parsed).not.toBeNull();
      expect(parsed).toEqual(payload);
    });
  }

  test('the fixture rows are the values the section tests recompute from', () => {
    // Guard rails naming the AC-3/AC-4 diff pairs at fixture level: the
    // hostile AND subset differs from the whole set on every summed
    // column, and the three adjacency streak reads are pairwise distinct
    // (computed test-side, US-8 grouping-authority semantics).
    const hostile = hostileFilterFixture().rows;
    const andSet = hostile.filter(
      r => r.model === 'example/Model-X' && r.task_type === 'Coding/implementation',
    );
    const sum = (rows: readonly ActivityGroupRow[], pick: (r: ActivityGroupRow) => number): number =>
      rows.reduce((acc, r) => acc + pick(r), 0);
    for (const pick of [
      (r: ActivityGroupRow) => r.input_tokens,
      (r: ActivityGroupRow) => r.output_tokens,
      (r: ActivityGroupRow) => r.prompt_count,
    ]) {
      expect(sum(andSet, pick)).not.toBe(sum(hostile, pick));
    }
    expect(andSet).toHaveLength(3);
    expect(hostile).toHaveLength(10);

    /** US-8 semantics: used = day with Σ prompt_count > 0; current is the
     * run ending at the LAST used day at or before asOf. Test-side only. */
    const streaks = (rows: readonly ActivityGroupRow[], asOf: string): [number, number] => {
      const prompts = new Map<string, number>();
      for (const r of rows) {
        prompts.set(r.day_local, (prompts.get(r.day_local) ?? 0) + r.prompt_count);
      }
      const used = new Set([...prompts].filter(([, p]) => p > 0).map(([d]) => d));
      const all: string[] = [];
      for (let t = Date.parse(`${ADJ_FROM}T00:00:00Z`); t <= Date.parse(`${ADJ_TO}T00:00:00Z`); t += 86_400_000) {
        all.push(new Date(t).toISOString().slice(0, 10));
      }
      let longest = 0;
      let run = 0;
      for (const day of all) {
        run = used.has(day) ? run + 1 : 0;
        longest = Math.max(longest, run);
      }
      let anchor = all.length - 1;
      while (anchor >= 0 && (all[anchor] > asOf || !used.has(all[anchor]))) {
        anchor -= 1;
      }
      let current = 0;
      if (anchor >= 0) {
        current = 1;
        for (let e = anchor - 1; e >= 0 && used.has(all[e]); e -= 1) {
          current += 1;
        }
      }
      return [current, longest];
    };
    const adj = adjacencyStreakFixture().rows;
    const asOf = '2026-12-23';
    const overall = streaks(adj, asOf);
    const modelP = streaks(
      adj.filter(r => r.model === 'example/Model-P'),
      asOf,
    );
    const coding = streaks(
      adj.filter(r => r.task_type === 'Coding/implementation'),
      asOf,
    );
    expect(overall).toEqual([3, 6]);
    expect(modelP).toEqual([1, 5]);
    expect(coding).toEqual([4, 4]);
    // every overall value differs from both filtered reads (AC-4)
    for (const filtered of [modelP, coding]) {
      expect(filtered[0]).not.toBe(overall[0]);
      expect(filtered[1]).not.toBe(overall[1]);
    }
  });
});

/* ---------------- additional shared test-side helpers -------------- */

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** summaryStats.formatDateInText, reimplemented test-side: '12 Dec 2026'. */
const refTableDate = (day: string): string =>
  `${Number(day.slice(8, 10))} ${MONTHS_SHORT[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

const tileByLabel = (c: HTMLElement, label: string): Record<string, string | undefined> | undefined =>
  tileReader(c).find(t => t.label === label);

/** §8.9 table body, pipe-joined: date | in | out | prompts | models | tasks | tools. */
const tableLinesOf = (c: HTMLElement): string[] =>
  Array.from(c.querySelectorAll('.activity-table tbody tr')).map(r =>
    [
      r.querySelector('.activity-table-date')?.textContent ?? '',
      ...Array.from(r.querySelectorAll('.activity-table-cell-value')).map(v => v.textContent ?? ''),
    ].join(' | '),
  );

/** buildTableRows' shape, recomputed test-side (newest day first). */
const refTableLines = (rows: readonly ActivityGroupRow[]): string[] => {
  const days = [...new Set(rows.map(r => r.day_local))].sort().reverse();
  const pick = (rs: readonly ActivityGroupRow[], f: (r: ActivityGroupRow) => number): number =>
    rs.reduce((a, r) => a + f(r), 0);
  const uniq = (rs: readonly ActivityGroupRow[], f: (r: ActivityGroupRow) => string): string =>
    [...new Set(rs.map(f))].join(', ');
  return days.map(day => {
    const rs = rows.filter(r => r.day_local === day);
    return [
      refTableDate(day),
      fmtFull(pick(rs, r => r.input_tokens)),
      fmtFull(pick(rs, r => r.output_tokens)),
      fmtFull(pick(rs, r => r.prompt_count)),
      uniq(rs, r => r.model),
      uniq(rs, r => r.task_type),
      uniq(rs, r => r.tool),
    ].join(' | ');
  });
};

type MeasureWord = 'tokens' | 'prompts';

/** filterOnAnnouncement/filterCleared/filtersCleared shapes, test-side. */
const refOn = (dim: string, rows: readonly ActivityGroupRow[], measure: MeasureWord = 'tokens'): string =>
  refFilterLine(`${dim} filter on`, rows, measure);
const refClearedLine = (dim: string, rows: readonly ActivityGroupRow[], measure: MeasureWord = 'tokens'): string =>
  refFilterLine(`${dim} filter cleared`, rows, measure);
const refClearedAll = (rows: readonly ActivityGroupRow[], measure: MeasureWord = 'tokens'): string =>
  refFilterLine('Filters cleared', rows, measure);
function refFilterLine(head: string, rows: readonly ActivityGroupRow[], measure: MeasureWord): string {
  const days = new Set(rows.map(r => r.day_local)).size;
  const figure = rows.reduce(
    (a, r) => a + (measure === 'tokens' ? r.input_tokens + r.output_tokens : r.prompt_count),
    0,
  );
  const unit = measure === 'tokens' ? 'tokens' : 'prompts';
  return `${head}: ${days} ${days === 1 ? 'active day' : 'active days'}, ${fmtFull(figure)} ${unit}`;
}

/** The legend's five lines, recomputed test-side: the fixed level-0
 *  'None' line plus the level 1–4 min–max lines over the days the same
 *  level assignment puts in each bucket (quartiles null ⇒ four dashes). */
const refLegendLines = (
  rows: readonly ActivityGroupRow[],
  from: string,
  to: string,
  measure: MeasureWord = 'tokens',
): string[] => {
  const daily = refDaily(rows);
  const days = refDays(from, to);
  const unit = measure === 'tokens' ? 'tokens' : 'prompts';
  const valueOf = (d: string): number => {
    const e = daily.get(d);
    if (e === undefined) return 0;
    return measure === 'tokens' ? e.input + e.output : e.prompts;
  };
  const q = refQuartiles(days.map(valueOf));
  const lines: string[] = ['None'];
  if (q === null) {
    return ['None', '\u2013', '\u2013', '\u2013', '\u2013'];
  }
  for (let level = 1; level <= 4; level += 1) {
    const values: number[] = [];
    for (const d of days) {
      if (!daily.has(d)) continue;
      if (refLevel(false, valueOf(d), q, measure) === level) values.push(valueOf(d));
    }
    if (values.length === 0) {
      lines.push('\u2013');
      continue;
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    lines.push(min === max ? `${fmtShort(min)} ${unit}` : `${fmtShort(min)}\u2013${fmtShort(max)} ${unit}`);
  }
  return lines;
};

/** Every drawn day's level, recomputed test-side over the row set. */
const refCellLevels = (
  rows: readonly ActivityGroupRow[],
  from: string,
  to: string,
  measure: MeasureWord = 'tokens',
): Map<string, number> => {
  const daily = refDaily(rows);
  const days = refDays(from, to);
  const q = refQuartiles(days.map(d => {
    const e = daily.get(d);
    return e === undefined ? 0 : measure === 'tokens' ? e.input + e.output : e.prompts;
  }));
  return new Map(
    days.map(d => {
      const e = daily.get(d);
      const value = e === undefined ? 0 : measure === 'tokens' ? e.input + e.output : e.prompts;
      return [d, refLevel(e === undefined, value, q, measure)] as const;
    }),
  );
};

/** Open the disclosure-gated data table via the legend-row toggle. */
const openTable = (c: HTMLElement): void => {
  const btn = Array.from(c.querySelectorAll('button')).find(b => b.textContent === 'Show data as table');
  expect(btn).toBeDefined();
  fireEvent.click(btn as HTMLButtonElement);
};

/** Hover with a pointerType the fine-pointer gate accepts (the
 *  DayDetails suite's own-property dispatch — fireEvent's default
 *  pointerType is dropped by the grid). */
const firePointer = (cell: HTMLElement, type: 'pointerover' | 'pointerout'): void => {
  const event = new Event(type, { bubbles: true }) as Event & { pointerType?: string };
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  cell.dispatchEvent(event);
};

/* ------------------------------------------------------------------ *
 * UI-4 (AC-3 support) — the hostile AND pair: EVERY listed surface
 * differs between the unfiltered and the AND-filtered render, and the
 * filtered render equals the test-side recomputation over the exact
 * matching rows. 0 added requests throughout (fetch spy).
 * ------------------------------------------------------------------ */

const HOSTILE_FROM = '2026-12-01';
const HOSTILE_TO = '2026-12-14';
const HOSTILE_AS_OF = '2026-12-14';
const HOSTILE_MODEL = 'example/Model-X';
const HOSTILE_TASK = 'Coding/implementation';

describe('AC-3 support (UI-4): the AND pair changes every surface on hostile data', () => {
  test('each surface DIFFERS from its unfiltered render — a missed filter cannot hide', async () => {
    const payload = hostileFilterFixture();
    const c = await renderReady(payload, 14);
    openTable(c);
    const rows = payload.rows.map(r => ({ ...r }));
    const before = {
      levels: levelsOf(c),
      tiles: tileReader(c),
      legend: legendLinesOf(c),
      models: splitRowsOf(c, 'Models'),
      tasks: splitRowsOf(c, 'Task types'),
      table: tableLinesOf(c),
    };
    selectModel(c, HOSTILE_MODEL);
    await expectAnnouncement(c, refOn('Model', rows.filter(r => r.model === HOSTILE_MODEL)));
    selectTask(c, HOSTILE_TASK);
    await expectAnnouncement(c, refOn('Task type', rows.filter(r => r.model === HOSTILE_MODEL && r.task_type === HOSTILE_TASK)));
    expect(levelsOf(c)).not.toEqual(before.levels);
    expect(tileReader(c)).not.toEqual(before.tiles);
    // per-surface pairs: EVERY tile figure differs, not just the arrays
    const byLabel = new Map(before.tiles.map(t => [t.label, t.value]));
    for (const tile of tileReader(c)) {
      expect(byLabel.has(tile.label)).toBe(true);
      expect(tile.value).not.toBe(byLabel.get(tile.label)); // differs filtered vs unfiltered
    }
    expect(legendLinesOf(c)).not.toEqual(before.legend);
    expect(splitRowsOf(c, 'Models')).not.toEqual(before.models);
    expect(splitRowsOf(c, 'Task types')).not.toEqual(before.tasks);
    expect(tableLinesOf(c)).not.toEqual(before.table);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('the AND-filtered surfaces EQUAL the test-side recomputation over the matching rows', async () => {
    const payload = hostileFilterFixture();
    const c = await renderReady(payload, 14);
    openTable(c);
    const rows = payload.rows.map(r => ({ ...r }));
    const andRows = rows.filter(r => r.model === HOSTILE_MODEL && r.task_type === HOSTILE_TASK);
    selectModel(c, HOSTILE_MODEL);
    selectTask(c, HOSTILE_TASK);
    await expectAnnouncement(c, refOn('Task type', andRows));

    expect(levelsOf(c)).toEqual(refCellLevels(andRows, HOSTILE_FROM, HOSTILE_TO));
    const sum = (f: (r: ActivityGroupRow) => number): number => andRows.reduce((a, r) => a + f(r), 0);
    const tokens = sum(r => r.input_tokens + r.output_tokens);
    expect(tileByLabel(c, 'Input tokens')?.full).toBe(fmtFull(sum(r => r.input_tokens)));
    expect(tileByLabel(c, 'Output tokens')?.full).toBe(fmtFull(sum(r => r.output_tokens)));
    expect(tileByLabel(c, 'Prompts')?.full).toBe(fmtFull(sum(r => r.prompt_count)));
    const streaks = refStreaks(andRows, HOSTILE_FROM, HOSTILE_TO, HOSTILE_AS_OF);
    expect(streaks).toEqual({ current: 1, longest: 2 });
    expect(tileByLabel(c, 'Current streak')?.value).toBe(
      `${streaks.current} ${streaks.current === 1 ? 'day' : 'days'}`,
    );
    expect(tileByLabel(c, 'Longest streak')?.value).toBe(`${streaks.longest} days`);
    expect(legendLinesOf(c)).toEqual(refLegendLines(andRows, HOSTILE_FROM, HOSTILE_TO));
    expect(splitRowsOf(c, 'Models')).toEqual([
      { name: HOSTILE_MODEL, at: `${fmtFull(tokens)} tokens, 100 percent` },
    ]);
    expect(splitRowsOf(c, 'Task types')).toEqual([
      { name: HOSTILE_TASK, at: `${fmtFull(tokens)} tokens, 100 percent` },
    ]);
    expect(tableLinesOf(c)).toEqual(refTableLines(andRows));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('the pinned panel on the shared day shows ONLY the filtered rows, and is live', async () => {
    const payload = hostileFilterFixture();
    const c = await renderReady(payload, 14);
    const rows = payload.rows.map(r => ({ ...r }));
    selectModel(c, HOSTILE_MODEL);
    selectTask(c, HOSTILE_TASK);
    await expectAnnouncement(c, refOn('Task type', rows.filter(r => r.model === HOSTILE_MODEL && r.task_type === HOSTILE_TASK)));
    fireEvent.click(cellOf(c, '2026-12-12'));
    await waitFor(() => expect(panelOf(c)).not.toBeNull());
    const panel = panelOf(c) as HTMLElement;
    expect(panel.getAttribute('aria-live')).toBe('polite');
    expect(panel.textContent).toContain('Input tokens40');
    expect(panel.textContent).toContain('Output tokens20');
    expect(panel.textContent).toContain('Prompts9');
    expect(panel.textContent).toContain('Models: example/Model-X');
    expect(panel.textContent).toContain('Task types: Coding/implementation');
    expect(panel.textContent).not.toContain('example/Model-Y');
    expect(panel.textContent).not.toContain('example/Model-Z');
    // the unfiltered figures for that day (4,040 input) must NOT leak in
    expect(panel.textContent).not.toContain('4,040');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ *
 * UI-5 (AC-4 support) — streak adjacency across a model/task filter:
 * a day counts only when a matching row exists; singular 1 day; the
 * overall/filtered triple is pairwise distinct (fixture guard above).
 * ------------------------------------------------------------------ */

const ADJACENCY_TO = '2026-12-23';
const ADJ_MODEL = 'example/Model-P';
const ADJ_TASK = 'Coding/implementation';

describe('AC-4 support (UI-5): streak adjacency follows the filtered rows', () => {
  test('unfiltered reads 3/6, the model filter 1/5 (singular 1 day), the task filter 4/4', async () => {
    const payload = adjacencyStreakFixture();
    const c = await renderReady(payload, 23);
    const rows = payload.rows.map(r => ({ ...r }));
    const all = refStreaks(rows, '2026-12-01', ADJACENCY_TO, '2026-12-23');
    expect(all).toEqual({ current: 3, longest: 6 });
    expect(tileByLabel(c, 'Current streak')?.value).toBe('3 days');
    expect(tileByLabel(c, 'Longest streak')?.value).toBe('6 days');

    selectModel(c, ADJ_MODEL);
    await expectAnnouncement(c, refOn('Model', rows.filter(r => r.model === ADJ_MODEL)));
    const p = refStreaks(rows.filter(r => r.model === ADJ_MODEL), '2026-12-01', ADJACENCY_TO, '2026-12-23');
    expect(p).toEqual({ current: 1, longest: 5 });
    expect(tileByLabel(c, 'Current streak')?.value).toBe('1 day');
    expect(tileByLabel(c, 'Longest streak')?.value).toBe('5 days');

    selectModel(c, null);
    await expectAnnouncement(c, refClearedLine('Model', rows));
    selectTask(c, ADJ_TASK);
    await expectAnnouncement(c, refOn('Task type', rows.filter(r => r.task_type === ADJ_TASK)));
    const t = refStreaks(rows.filter(r => r.task_type === ADJ_TASK), '2026-12-01', ADJACENCY_TO, '2026-12-23');
    expect(t).toEqual({ current: 4, longest: 4 });
    expect(tileByLabel(c, 'Current streak')?.value).toBe('4 days');
    expect(tileByLabel(c, 'Longest streak')?.value).toBe('4 days');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('scanning the grid under the model filter: no non-matching day is ever lit', async () => {
    const payload = adjacencyStreakFixture();
    const c = await renderReady(payload, 23);
    const rows = payload.rows.map(r => ({ ...r }));
    const pRows = rows.filter(r => r.model === ADJ_MODEL);
    selectModel(c, ADJ_MODEL);
    await expectAnnouncement(c, refOn('Model', pRows));
    const levels = levelsOf(c);
    const lit = [...levels].filter(([, l]) => l > 0).map(([d]) => d).sort();
    const matchingDays = [...new Set(pRows.map(r => r.day_local))].sort();
    expect(lit).toEqual(matchingDays);
    // the Q-only day 2026-12-06 keeps overall streak company but stays
    // level 0 under the filter (the adjacency trap)
    expect(levels.get('2026-12-06')).toBe(0);
    expect(levels).toEqual(refCellLevels(pRows, '2026-12-01', ADJACENCY_TO));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ *
 * UI-6 (AC-3) — the legend rescales to the filtered quartiles and
 * collapses to dashes when nothing matches.
 * ------------------------------------------------------------------ */

describe('AC-3 (UI-6): the legend follows the filtered thresholds', () => {
  test('each legend line equals the test-side level ranges, filtered and unfiltered', async () => {
    const payload = filterFixture();
    const c = await renderReady(payload, 366);
    const rows = payload.rows.map(r => ({ ...r }));
    const unfiltered = refLegendLines(rows, FILTER_FROM_DAY, FILTER_TO_DAY);
    expect(legendLinesOf(c)).toEqual(unfiltered);

    selectModel(c, 'example/Model-A');
    await expectAnnouncement(c, refOn('Model', rows.filter(r => r.model === 'example/Model-A')));
    const aLegend = refLegendLines(rows.filter(r => r.model === 'example/Model-A'), FILTER_FROM_DAY, FILTER_TO_DAY);
    expect(legendLinesOf(c)).toEqual(aLegend);
    expect(aLegend).not.toEqual(unfiltered);

    selectTask(c, 'Coding/implementation');
    await expectAnnouncement(
      c,
      refOn('Task type', rows.filter(r => r.model === 'example/Model-A' && r.task_type === 'Coding/implementation')),
    );
    expect(legendLinesOf(c)).toEqual(
      refLegendLines(
        rows.filter(r => r.model === 'example/Model-A' && r.task_type === 'Coding/implementation'),
        FILTER_FROM_DAY,
        FILTER_TO_DAY,
      ),
    );

    selectModel(c, 'example/Model-B');
    await expectAnnouncement(
      c,
      refOn('Model', rows.filter(r => r.model === 'example/Model-B' && r.task_type === 'Coding/implementation')),
    );
    expect(legendLinesOf(c)).toEqual(['None', '\u2013', '\u2013', '\u2013', '\u2013']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ *
 * UI-7 (AC-4) — the AND-filtered no-match: grid stays (all level 0),
 * R-M says so once, tiles sit at zero, splits/table are empty, the
 * notice's Clear restores the card. jest-axe matcher registered
 * locally (US-9 posture).
 * ------------------------------------------------------------------ */

import { axe, toHaveNoViolations } from 'jest-axe';

expect.extend(toHaveNoViolations);

describe('AC-4 (UI-7): an AND-filtered no-match keeps the frame and says so', () => {
  test('zero grid, notice instead of Clear, zeroed tiles, empty table, axe-clean, Clear restores', async () => {
    const payload = filterFixture();
    const c = await renderReady(payload, 366);
    openTable(c);
    const rows = payload.rows.map(r => ({ ...r }));
    selectModel(c, 'example/Model-B');
    selectTask(c, 'Coding/implementation');
    await expectAnnouncement(c, refOn('Task type', []));

    // grid renders every day at level 0
    const levels = levelsOf(c);
    expect([...new Set(levels.values())]).toEqual([0]);
    expect(levels.size).toBe(366);

    // the notice (mounted silent: the single region above carries the news)
    const notice = c.querySelector('.activity-notice--info');
    expect(notice).not.toBeNull();
    expect(notice?.getAttribute('role')).toBeNull();
    expect(notice?.querySelector('p')?.textContent).toBe(NO_MATCH_MESSAGE);
    // one Clear, and it is the NOTICE's — the chip band suppressed its own
    const band = c.querySelector('.activity-chip-band');
    expect(band?.querySelector('button.activity-clear-filters')).toBeNull();
    expect(band?.querySelectorAll('li.activity-chip')).toHaveLength(2);
    const clears = c.querySelectorAll('button.activity-clear-filters');
    expect(clears).toHaveLength(1);
    expect(clears[0]?.textContent).toBe(CLEAR_FILTERS);

    // tiles sit at zero; splits are empty; the table has no body rows
    expect(tileByLabel(c, 'Input tokens')?.full).toBe('0');
    expect(tileByLabel(c, 'Output tokens')?.full).toBe('0');
    expect(tileByLabel(c, 'Prompts')?.full).toBe('0');
    expect(tileByLabel(c, 'Current streak')?.value).toBe('0 days');
    expect(tileByLabel(c, 'Longest streak')?.value).toBe('0 days');
    expect(splitRowsOf(c, 'Models')).toEqual([]);
    expect(splitRowsOf(c, 'Task types')).toEqual([]);
    expect(tableLinesOf(c)).toEqual([]);

    // the notice's Clear restores the full unfiltered card
    fireEvent.click(clears[0] as HTMLButtonElement);
    await expectAnnouncement(c, refClearedAll(rows));
    expect(c.querySelector('.activity-notice--info')).toBeNull();
    expect(new Set(levelsOf(c).values()).has(0)).toBe(true);
    expect([...new Set(levelsOf(c).values())].length).toBeGreaterThan(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const results = await axe(c, {
      rules: { 'scrollable-region-focusable': { enabled: false } },
    });
    expect(results).toHaveNoViolations();
  });
});

/* ------------------------------------------------------------------ *
 * UI-8 focus (AC-7) — a chip x returns focus to its OWN select; the
 * band's Clear filters returns focus to the Model select; focus is
 * never dropped to body by any filter action.
 * ------------------------------------------------------------------ */

describe('AC-7 (UI-8): filter controls never orphan the keyboard', () => {
  test('a chip x focuses its own select; the removed chip is gone', async () => {
    const c = await renderReady(filterFixture(), 366);
    selectModel(c, 'example/Model-A');
    selectTask(c, 'Coding/implementation');
    await expectAnnouncement(
      c,
      refOn('Task type', filterFixture().rows.filter(r => r.model === 'example/Model-A' && r.task_type === 'Coding/implementation')),
    );
    const removes = Array.from(c.querySelectorAll('button.activity-chip-remove'));
    expect(removes).toHaveLength(2);
    fireEvent.click(removes[0] as HTMLButtonElement);
    expect(document.activeElement).toBe(modelSelectOf(c));
    expect(chipLabelsOf(c)).toEqual(['Task type: Coding/implementation']);
    fireEvent.click(Array.from(c.querySelectorAll('button.activity-chip-remove'))[0] as HTMLButtonElement);
    expect(document.activeElement).toBe(taskSelectOf(c));
    expect(c.querySelector('.activity-chip-band')?.textContent).toBe('');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('Clear filters focuses the Model select and empties the band', async () => {
    const c = await renderReady(filterFixture(), 366);
    selectModel(c, 'example/Model-A');
    selectTask(c, 'Coding/implementation');
    const clear = c.querySelector('button.activity-clear-filters') as HTMLButtonElement;
    fireEvent.click(clear);
    await expectAnnouncement(c, refClearedAll(filterFixture().rows));
    expect(document.activeElement).toBe(modelSelectOf(c));
    expect(c.querySelector('.activity-chip-band')?.textContent).toBe('');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('no filter action ever leaves focus on <body>', async () => {
    const c = await renderReady(filterFixture(), 366);
    // a real select change keeps focus on the select — fireEvent.change
    // does not, so the select is focused first (what a keyboard visitor
    // does); chip x / Clear own their focus moves via their handlers.
    const act = (fn: () => void): (() => Promise<void>) => async () => {
      fn();
      await waitFor(() => expect(document.activeElement).not.toBe(document.body));
      expect(document.activeElement).not.toBe(document.body);
    };
    modelSelectOf(c).focus();
    await act(() => selectModel(c, 'example/Model-B'))();
    taskSelectOf(c).focus();
    await act(() => selectTask(c, 'Debugging/fixing'))();
    await act(() =>
      fireEvent.click(c.querySelector('button.activity-chip-remove') as HTMLButtonElement),
    )();
    await act(() =>
      fireEvent.click(c.querySelector('button.activity-chip-remove') as HTMLButtonElement),
    )();
    modelSelectOf(c).focus();
    await act(() => selectModel(c, 'example/Model-C'))();
    await act(() =>
      fireEvent.click(c.querySelector('button.activity-clear-filters') as HTMLButtonElement),
    )();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ *
 * UI-9 (AC-6/AC-7) — exactly one polite region carries every filter
 * announcement; the filter-mounted notice adds no second region; the
 * measure announcement strings are never overwritten by stale filter
 * text; a no-op re-selection announces nothing.
 * ------------------------------------------------------------------ */

describe('AC-6 / AC-7 (UI-9): one polite region, no stale announcements', () => {
  test('each action leaves exactly ONE status region with the recomputed text', async () => {
    const c = await renderReady(filterFixture(), 366);
    const rows = filterFixture().rows.map(r => ({ ...r }));
    expect(c.querySelectorAll('[role="status"]')).toHaveLength(0);

    selectModel(c, 'example/Model-A');
    await expectAnnouncement(c, refOn('Model', rows.filter(r => r.model === 'example/Model-A')));
    expect(c.querySelectorAll('[role="status"]')).toHaveLength(1);

    selectTask(c, 'Coding/implementation');
    await expectAnnouncement(
      c,
      refOn('Task type', rows.filter(r => r.model === 'example/Model-A' && r.task_type === 'Coding/implementation')),
    );
    expect(c.querySelectorAll('[role="status"]')).toHaveLength(1);

    fireEvent.click(c.querySelector('button.activity-clear-filters') as HTMLButtonElement);
    await expectAnnouncement(c, refClearedAll(rows));
    expect(c.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('a filter-mounted no-match notice adds NO second region (single status)', async () => {
    const c = await renderReady(filterFixture(), 366);
    selectModel(c, 'example/Model-B');
    selectTask(c, 'Coding/implementation');
    await waitFor(() => expect(c.querySelector('.activity-notice--info')).not.toBeNull());
    expect(c.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(regionOf(c)?.textContent).toBe(refOn('Task type', []));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('the prompts measure announcement is not overwritten by a later filter — and carries prompts', async () => {
    const c = await renderReady(filterFixture(), 366);
    const promptsRadio = Array.from(c.querySelectorAll('input[type="radio"], button')).find(
      el => (el.getAttribute('aria-label') ?? el.textContent ?? '').includes('Prompts'),
    ) as HTMLElement;
    expect(promptsRadio).toBeDefined();
    fireEvent.click(promptsRadio);
    const rows = filterFixture().rows.map(r => ({ ...r }));
    selectModel(c, 'example/Model-A');
    await expectAnnouncement(c, refOn('Model', rows.filter(r => r.model === 'example/Model-A'), 'prompts'));
    expect(regionOf(c)?.textContent).not.toContain('Showing');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('re-selecting the shown value (or All over All) is silent: no new text, no region', async () => {
    const c = await renderReady(filterFixture(), 366);
    expect(c.querySelector('[role="status"]')).toBeNull();
    selectModel(c, null); // All over All — no-op
    selectTask(c, null);
    expect(c.querySelector('[role="status"]')).toBeNull();
    selectModel(c, 'example/Model-C');
    await expectAnnouncement(c, refOn('Model', filterFixture().rows.filter(r => r.model === 'example/Model-C')));
    const before = regionOf(c)?.textContent;
    selectModel(c, 'example/Model-C'); // same value again — no-op
    expect(regionOf(c)?.textContent).toBe(before);
    expect(c.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ *
 * UI-10 (AC-5) — a pinned day survives filter changes, follows the
 * filtered rows, and falls to the US-7 zero state with no stale
 * numbers when the pin no longer matches.
 * ------------------------------------------------------------------ */

describe('AC-5 (UI-10): the pinned panel follows the filter, never shows stale figures', () => {
  test('pin → filter narrows the panel to the matching rows', async () => {
    const c = await renderReady(filterFixture(), 366);
    fireEvent.click(cellOf(c, '2026-12-21'));
    await waitFor(() => expect(panelOf(c)).not.toBeNull());
    expect(panelOf(c)?.textContent).toContain('Input tokens5,000');
    expect(panelOf(c)?.textContent).toContain('Output tokens6,400');
    selectModel(c, 'example/Model-A');
    await waitFor(() => expect(panelOf(c)?.textContent).toContain('Input tokens4,000'));
    expect(panelOf(c)?.textContent).toContain('Output tokens6,000');
    expect(panelOf(c)?.textContent).toContain('Prompts60');
    expect(panelOf(c)?.textContent).toContain('Models: example/Model-A');
    expect(panelOf(c)?.textContent).not.toContain('example/Model-B');
    expect(panelOf(c)?.textContent).not.toContain('6,400');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('pin → filtered away: the US-7 zero state, no stale figures', async () => {
    const c = await renderReady(filterFixture(), 366);
    fireEvent.click(cellOf(c, '2026-12-21'));
    await waitFor(() => expect(panelOf(c)).not.toBeNull());
    selectModel(c, 'example/Model-A');
    selectTask(c, 'Debugging/fixing'); // Model A has no Debugging rows → no-match
    await waitFor(() => expect(c.querySelector('.activity-notice--info')).not.toBeNull());
    const panel = panelOf(c) as HTMLElement;
    expect(panel.textContent).toContain('No recorded activity on this day.');
    for (const stale of ['4,000', '6,000', '5,000', '6,400']) {
      expect(panel.textContent).not.toContain(stale);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ *
 * UI-14 (AC-5) — filtering never touches the localStorage cache and
 * never adds a request; a zero payload keeps both selects disabled
 * with no notice; a metadata-only option (no rows) yields no-match.
 * ------------------------------------------------------------------ */

import { activityCacheKey } from '../activityCache';

describe('AC-5 (UI-14): the cache is read-only for filters', () => {
  test('filter actions leave the cache byte-identical and the fetch count at 1', async () => {
    const payload = filterFixture();
    const c = await renderReady(payload, 366);
    const key = activityCacheKey();
    const cachedAtMount = window.localStorage.getItem(key);
    expect(cachedAtMount).not.toBeNull();
    selectModel(c, 'example/Model-A');
    selectTask(c, 'Coding/implementation');
    fireEvent.click(c.querySelector('button.activity-chip-remove') as HTMLButtonElement);
    fireEvent.click(c.querySelector('button.activity-clear-filters') as HTMLButtonElement);
    expect(window.localStorage.getItem(key)).toBe(cachedAtMount);
    expect(JSON.parse(cachedAtMount as string)).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('a zero payload: both selects disabled, All-only, and the notice never mounts', async () => {
    const c = await renderReady(emptyRowsFixture(), 366);
    expect(modelSelectOf(c).disabled).toBe(true);
    expect(taskSelectOf(c).disabled).toBe(true);
    expect(Array.from(modelSelectOf(c).options).map(o => [o.value, o.textContent])).toEqual([['', FILTER_ALL]]);
    expect(Array.from(taskSelectOf(c).options).map(o => [o.value, o.textContent])).toEqual([['', FILTER_ALL]]);
    expect(c.querySelector('.activity-notice--info')).toBeNull();
    expect(c.querySelector('.activity-chip-band')?.textContent).toBe('');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('a metadata-listed option with no rows selects cleanly into the no-match notice', async () => {
    const payload = filterFixture();
    payload.metadata.models = [...payload.metadata.models, 'example/Model-Ghost'];
    const c = await renderReady(payload, 366);
    expect(Array.from(modelSelectOf(c).options).map(o => o.value)).toContain('example/Model-Ghost');
    selectModel(c, 'example/Model-Ghost');
    await waitFor(() => expect(c.querySelector('.activity-notice--info')).not.toBeNull());
    expect([...new Set(levelsOf(c).values())]).toEqual([0]);
    expect(c.querySelector('p') === null ? null : regionOf(c)?.textContent).toBe(
      refOn('Model', []),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ *
 * UI-9 (design error-handling rows) — the section-level Retry keep-
 * and-clear posture: a successful Retry whose payload no longer lists
 * an active filter value prunes it before render (no stale-filter
 * flash) and names the first removal (chip order, Model first) in the
 * single status region — the reset line fires ONLY here.
 * ------------------------------------------------------------------ */

describe('AC-6 (UI-9): Retry keep-and-clear through the section', () => {
  test('a Retry that drops the filtered value prunes it and announces the reset line once', async () => {
    const payload = filterFixture();
    // a previous successful mount would have left this cache entry
    window.localStorage.setItem(activityCacheKey(), JSON.stringify(payload));
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const { container } = render(<ActivitySection />);
    await waitFor(() => expect(cellEls(container)).toHaveLength(366));
    // offline: the cached copy paints and the band's Retry is present
    const rows = payload.rows.map(r => ({ ...r }));
    selectModel(container, 'example/Model-A');
    await expectAnnouncement(container, refOn('Model', rows.filter(r => r.model === 'example/Model-A')));
    const retry = Array.from(container.querySelectorAll('button')).find(b => b.textContent === RETRY);
    expect(retry).toBeDefined();

    // the latest data no longer lists Model-A (rows unchanged)
    const fresh = filterFixture();
    fresh.metadata.models = ['example/Model-B', 'example/Model-C'];
    servePayload(fresh);
    fireEvent.click(retry as HTMLButtonElement);

    // one reset line, Model first (chip order); the select snaps to All
    await expectAnnouncement(container, 'Filters reset: example/Model-A is not in the latest data.');
    await waitFor(() => expect(modelSelectOf(container).value).toBe(''));
    expect(container.querySelector('.activity-chip-band')?.textContent).toBe('');
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2); // mount GET (failed) + Retry GET
  });

  test('a Retry whose payload still lists both values keeps the filters in place', async () => {
    const payload = filterFixture();
    window.localStorage.setItem(activityCacheKey(), JSON.stringify(payload));
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const { container } = render(<ActivitySection />);
    await waitFor(() => expect(cellEls(container)).toHaveLength(366));
    selectModel(container, 'example/Model-A');
    selectTask(container, 'Coding/implementation');
    await expectAnnouncement(
      container,
      refOn('Task type', payload.rows.filter(r => r.model === 'example/Model-A' && r.task_type === 'Coding/implementation')),
    );
    servePayload(filterFixture()); // fresh payload lists both values
    const retry = Array.from(container.querySelectorAll('button')).find(b => b.textContent === RETRY);
    fireEvent.click(retry as HTMLButtonElement);
    // filters survive: no reset line, the last announcement stands, chips too
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(regionOf(container)?.textContent).not.toContain('Filters reset');
    expect(modelSelectOf(container).value).toBe('example/Model-A');
    expect(taskSelectOf(container).value).toBe('Coding/implementation');
    expect(chipLabelsOf(container)).toEqual(['Model: example/Model-A', 'Task type: Coding/implementation']);
  });
});

/* ------------------------------------------------------------------ *
 * UI-12 (RTL leg) — the marker scan of the filtered render: the MK-
 * bait rides the tool fields, which no FILTERED presentation displays
 * (the US-12 Tools column belongs to the table, kept closed here —
 * the e2e leg scans the same rule at the browser level).
 * ------------------------------------------------------------------ */

describe('AC-7 (UI-12 RTL leg): no MK- bait in the filtered render', () => {
  test('model filter, task filter and no-match renders all stay marker-free', async () => {
    const payload = filterFixture();
    const c = await renderReady(payload, 366);
    selectModel(c, 'example/Model-A');
    await expectAnnouncement(c, refOn('Model', payload.rows.filter(r => r.model === 'example/Model-A')));
    expect(c.innerHTML).not.toMatch(/MK-/);
    selectTask(c, 'Coding/implementation');
    await expectAnnouncement(
      c,
      refOn('Task type', payload.rows.filter(r => r.model === 'example/Model-A' && r.task_type === 'Coding/implementation')),
    );
    expect(c.innerHTML).not.toMatch(/MK-/);
    // the no-match render (Model B has no Coding rows) too
    selectModel(c, 'example/Model-B');
    await expectAnnouncement(c, refOn('Model', []));
    expect(c.querySelector('.activity-notice--info')).not.toBeNull();
    expect(c.innerHTML).not.toMatch(/MK-/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
