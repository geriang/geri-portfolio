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
  filterFixture,
  hostileFilterFixture,
} from '../__fixtures__/activityFixture';
import {
  ACTIVE_FILTERS_LIST,
  CLEAR_FILTERS,
  FILTER_ALL,
  MODEL_FIELD_LABEL,
  NO_MATCH_MESSAGE,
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
 * Task 3: the three US-10 fixtures are valid US-4 payloads — the
 * allow-list parser round-trips each builder output UNCHANGED (deep
 * equality), so every consumer sees exactly the designed rows.
 * ------------------------------------------------------------------ */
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
