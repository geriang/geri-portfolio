/**
 * US-12 AC-1/UI-1/UI-7: RTL keyboard-event tests on ActivityGrid (the
 * story's "RTL keyboard-event tests"). Real useDayDetails + DayDetailsPanel
 * via a host component (the pin mechanics stay US-7's; the grid only
 * drives the seam the hook documented). A fetch spy proves navigation and
 * pinning are zero-request (ADR-5), and matchMedia('(pointer: fine)') is
 * mocked true exactly as the shipped DayDetails suite does.
 */
import { render, fireEvent, waitFor } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { ActivityGrid, focusActiveGridCell } from '../ActivityGrid';
import { useDayDetails } from '../useDayDetails';
import { DayDetailsPanel } from '../DayDetailsPanel';
import { buildDayCells, enumerateDays, resolveRange } from '../dayGrid';
import { computeQuartiles } from '../intensity';
import { buildDayDetails, detailFor, formatCount, formatDayLabel } from '../dayDetails';
import { measureValue } from '../measure';
import type { Measure } from '../measure';
import { TOOLTIP_ID } from '../DayPreview';
import { cellName, cellNameEmpty } from '../activityCopy';
import {
  FIXTURE_FROM_DAY,
  FIXTURE_GAP_DAY,
  FIXTURE_TO_DAY,
  fixturePayload,
} from '../__fixtures__/activityFixture';
import type { ActivityPayload } from '../activityTypes';

const PAYLOAD = fixturePayload();

/* jsdom has no matchMedia; the shipped DayDetails suite's stub, verbatim. */
let finePointer = true;
beforeEach(() => {
  finePointer = true;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: finePointer && query === '(pointer: fine)',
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

/* fetch spy: navigation must never request (ADR-5). */
let fetchMock: jest.Mock;
beforeEach(() => {
  fetchMock = jest.fn(() => Promise.reject(new Error('US-12 navigation must be request-free')));
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
});
afterEach(() => {
  delete (global as unknown as { fetch?: unknown }).fetch;
});

/** Host: the card-level Escape delegation (ActivitySection) + grid + panel. */
function Host({ initialMeasure = 'tokens' }: { readonly initialMeasure?: Measure }): React.JSX.Element {
  const [measure, setMeasure] = useState<Measure>(initialMeasure);
  const details = useDayDetails();
  const model = useMemo(() => {
    const range = resolveRange(PAYLOAD.metadata, new Date('2026-11-27T12:00:00Z'));
    const cells = buildDayCells(range, PAYLOAD.rows);
    const quartiles = computeQuartiles(
      cells.filter(cell => !cell.isEmpty && measureValue(cell, measure) > 0).map(cell => measureValue(cell, measure)),
    );
    return { cells, quartiles, detailMap: DETAIL_MAP };
  }, [measure]);

  return (
    <div
      onKeyDown={event => {
        // mirrors ActivitySection's card-level Escape handler verbatim
        if (event.key === 'Escape') {
          details.handleEscape();
        }
      }}
    >
      <ActivityGrid
        cells={model.cells}
        quartiles={model.quartiles}
        previewDay={details.previewDay}
        pinnedDay={details.pinnedDay}
        details={model.detailMap}
        controls={details}
        measure={measure}
      />
      <DayDetailsPanel
        detail={details.pinnedDay === null ? null : detailFor(model.detailMap, details.pinnedDay)}
        onUnpin={details.unpin}
      />
      <button type="button" data-test="switch-measure" onClick={() => setMeasure(m => (m === 'tokens' ? 'prompts' : 'tokens'))}>
        switch measure
      </button>
    </div>
  );
}

const DETAIL_MAP = buildDayDetails(PAYLOAD.rows);

const cellEls = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-day]'));

const cellAt = (container: HTMLElement, day: string): HTMLElement => {
  const el = container.querySelector<HTMLElement>(`[data-day="${day}"]`);
  if (el === null) throw new Error(`no cell for ${day}`);
  return el;
};

const rovingCells = (container: HTMLElement): HTMLElement[] =>
  cellEls(container).filter(el => el.getAttribute('tabindex') === '0');

describe('US-12 grid ARIA shape + roving tabindex (UI-7)', () => {
  test('role=grid named GRID_NAME; seven row wrappers; container lost its tab stop', () => {
    const { container } = render(<Host />);
    const grid = container.querySelector<HTMLElement>('.activity-cell-grid');
    expect(grid?.getAttribute('role')).toBe('grid');
    expect(grid?.getAttribute('aria-label')).toBe('AI usage activity calendar grid');
    const rows = container.querySelectorAll<HTMLElement>('.activity-cell-row');
    expect(rows).toHaveLength(7); // a full year touches every weekday
    for (const row of rows) {
      expect(row.getAttribute('role')).toBe('row');
      for (const child of Array.from(row.children)) {
        expect(child.getAttribute('role')).toBe('gridcell');
      }
    }
    // US-6 OQ-U6-1 absorbed: no tabindex/role/aria-label on the container.
    const scroll = container.querySelector<HTMLElement>('.activity-grid-scroll');
    expect(scroll?.getAttribute('tabindex')).toBeNull();
    expect(scroll?.getAttribute('role')).toBeNull();
    expect(scroll?.getAttribute('aria-label')).toBeNull();
  });

  test('exactly one tabindex="0" initially = the last drawn day', () => {
    const { container } = render(<Host />);
    const roving = rovingCells(container);
    expect(roving).toHaveLength(1);
    expect(roving[0].getAttribute('data-day')).toBe(FIXTURE_TO_DAY);
  });

  test('explicit placement equals the auto-flow coordinates (weekday rows, week columns)', () => {
    const { container } = render(<Host />);
    const days = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);
    const startWeekday = new Date(`${FIXTURE_FROM_DAY}T00:00:00Z`).getUTCDay();
    for (const [index, day] of days.entries()) {
      if (index % 37 !== 0 && index !== days.length - 1) continue; // a deterministic sample
      const el = cellAt(container, day);
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
      expect(Number(el.style.gridRowStart)).toBe(weekday + 1);
      expect(Number(el.style.gridColumnStart)).toBe(Math.floor((startWeekday + index) / 7) + 1);
    }
  });
});

describe('US-12 arrow navigation (UI-1)', () => {
  test('ArrowLeft from the last drawn day swaps the roving pair and moves focus', () => {
    const { container } = render(<Host />);
    const from = cellAt(container, FIXTURE_TO_DAY);
    const to = cellAt(container, '2026-11-20'); // same weekday row, previous week column
    from.focus(); // as after a real Tab-in: the keydown starts on the focused cell

    // fireEvent returns false iff preventDefault ran (the page never scrolls)
    expect(fireEvent.keyDown(from, { key: 'ArrowLeft' })).toBe(false);
    expect(document.activeElement).toBe(to);
    expect(from.getAttribute('tabindex')).toBe('-1');
    expect(to.getAttribute('tabindex')).toBe('0');
    expect(rovingCells(container)).toEqual([to]);
    // arrows never pin and never request
    expect(container.querySelector('.activity-panel-prompt')).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('ArrowDown at the bottom of a column is swallowed: focus stays, nothing pins', () => {
    const { container } = render(<Host />);
    // last drawn day is a Friday and the final column ends on Friday: down is a boundary
    const from = cellAt(container, FIXTURE_TO_DAY);
    from.focus();
    expect(fireEvent.keyDown(from, { key: 'ArrowDown' })).toBe(false);
    expect(document.activeElement).toBe(from);
    expect(rovingCells(container)).toEqual([from]);
  });

  test('Home/End/PageDown walk the focused column and the month jump, pair following focus', () => {
    const { container } = render(<Host />);
    const start = cellAt(container, FIXTURE_TO_DAY);
    start.focus();
    fireEvent.keyDown(start, { key: 'ArrowLeft' }); // to 2026-11-20 (Friday, previous column)
    expect(document.activeElement).toBe(cellAt(container, '2026-11-20'));
    expect(fireEvent.keyDown(cellAt(container, '2026-11-20'), { key: 'Home' })).toBe(false);
    expect(document.activeElement).toBe(cellAt(container, '2026-11-15')); // Sunday of that column
    expect(fireEvent.keyDown(cellAt(container, '2026-11-15'), { key: 'End' })).toBe(false);
    expect(document.activeElement).toBe(cellAt(container, '2026-11-21')); // Saturday of the column
    // PageDown from 2026-11-21 lands one calendar month on (2026-12-21),
    // clamped to the last drawn day.
    expect(fireEvent.keyDown(cellAt(container, '2026-11-21'), { key: 'PageDown' })).toBe(false);
    expect(document.activeElement).toBe(cellAt(container, FIXTURE_TO_DAY));
    expect(rovingCells(container)).toEqual([cellAt(container, FIXTURE_TO_DAY)]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('keyboard focus opens the US-7 preview on the moved cell', async () => {
    const { container } = render(<Host />);
    const start = cellAt(container, FIXTURE_TO_DAY);
    start.focus();
    fireEvent.keyDown(start, { key: 'ArrowLeft' });
    await waitFor(() => expect(document.getElementById(TOOLTIP_ID)).not.toBeNull());
    expect(cellAt(container, '2026-11-20').getAttribute('aria-describedby')).toBe(TOOLTIP_ID);
  });

  test('Tab is never swallowed by the key handler (it bubbles to leave)', () => {
    const { container } = render(<Host />);
    const cell = cellAt(container, FIXTURE_TO_DAY);
    expect(fireEvent.keyDown(cell, { key: 'Tab' })).toBe(true); // not preventDefault-ed
    expect(rovingCells(container)).toEqual([cell]); // focus policy untouched
  });

  test('a tampered .activity-cell carrying an UNDRAWN day is swallowed, never crashes (NFR-4)', () => {
    const { container } = render(<Host />);
    const grid = container.querySelector<HTMLElement>('.activity-cell-grid');
    if (grid === null) throw new Error('no cell grid');
    const hostile = document.createElement('div');
    hostile.className = 'activity-cell';
    hostile.setAttribute('data-day', '2030-01-01'); // valid Ymd, NOT in the drawn set
    grid.appendChild(hostile);
    const before = rovingCells(container);
    expect(before).toHaveLength(1);
    // jsdom routes a THROWING event listener to console.error rather than
    // re-throwing into dispatchEvent, so the loud pin is the console spy:
    // without the handler's indexOf === −1 bail, nextCellIndex throws
    // RangeError through the dispatch and the spy catches it (verified by
    // deleting the bail — this test then fails).
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(fireEvent.keyDown(hostile, { key: 'ArrowRight' })).toBe(false); // swallowed
      expect(consoleError).not.toHaveBeenCalled(); // no RangeError through the handler
    } finally {
      consoleError.mockRestore();
    }
    expect(rovingCells(container)).toEqual(before); // the roving pair untouched
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('US-12 Enter/Space pin via US-7 (AC-1)', () => {
  /** Test-side day sums for the panel-content comparison. */
  const daySums = (day: string) => {
    const rows = PAYLOAD.rows.filter(r => r.day_local === day);
    return {
      input: rows.reduce((a, r) => a + r.input_tokens, 0),
      output: rows.reduce((a, r) => a + r.output_tokens, 0),
      prompts: rows.reduce((a, r) => a + r.prompt_count, 0),
      models: [...new Set(rows.map(r => r.model))],
      taskTypes: [...new Set(rows.map(r => r.task_type))],
    };
  };

  test('Enter pins: the panel shows date, tokens, prompts, models, task types, announced once', () => {
    const { container } = render(<Host />);
    const cell = cellAt(container, '2026-11-16');
    cell.focus();
    expect(fireEvent.keyDown(cell, { key: 'Enter' })).toBe(false);

    expect(container.querySelector('.activity-panel-date')?.textContent).toBe(formatDayLabel('2026-11-16'));
    const sums = daySums('2026-11-16');
    const values = Array.from(container.querySelectorAll('.activity-panel-value')).map(el => el.textContent);
    expect(values).toEqual([formatCount(sums.input), formatCount(sums.output), formatCount(sums.prompts)]);
    const lists = Object.fromEntries(
      Array.from(container.querySelectorAll('.activity-panel-list')).map(el => [
        el.querySelector('.activity-panel-label')?.textContent,
        el.querySelector('.activity-panel-values')?.textContent,
      ]),
    );
    expect(lists['Models: ']).toBe(sums.models.join(', '));
    expect(lists['Task types: ']).toBe(sums.taskTypes.join(', '));
    // §8.7 announcement: US-7's own mechanism — the panel region is polite-live.
    expect(container.querySelector('.activity-panel')?.getAttribute('aria-live')).toBe('polite');
    // the pinned cell carries US-7's pinned class; focus stays on the cell
    expect(cellAt(container, '2026-11-16').className).toContain('activity-cell--pinned');
    expect(document.activeElement).toBe(cell);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('Space pins too and a second Enter unpins (proves ONE activation per key)', () => {
    const { container } = render(<Host />);
    const cell = cellAt(container, '2026-11-16');
    cell.focus();
    expect(fireEvent.keyDown(cell, { key: ' ' })).toBe(false); // Space never scrolls the page
    expect(container.querySelector('.activity-panel-date')?.textContent).toBe(formatDayLabel('2026-11-16'));
    fireEvent.keyDown(cell, { key: 'Enter' }); // US-7 toggle semantics
    expect(container.querySelector('.activity-panel-prompt')).not.toBeNull();
  });

  test('Escape (card-level delegation) unpins while focus stays on the cell', () => {
    const { container } = render(<Host />);
    const cell = cellAt(container, '2026-11-16');
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    expect(container.querySelector('.activity-panel-date')).not.toBeNull();
    expect(fireEvent.keyDown(cell, { key: 'Escape' })).toBe(true); // grid does not swallow it
    expect(container.querySelector('.activity-panel-prompt')).not.toBeNull();
    expect(document.activeElement).toBe(cell);
  });
});

describe('US-12 §6 accessible names (byte-exact)', () => {
  test('active day reads the §6 name; empty days read `… : no activity`', () => {
    const { container } = render(<Host />);
    const sums = PAYLOAD.rows
      .filter(r => r.day_local === FIXTURE_TO_DAY)
      .reduce((a, r) => ({ input: a.input + r.input_tokens, output: a.output + r.output_tokens, prompts: a.prompts + r.prompt_count }), { input: 0, output: 0, prompts: 0 });
    expect(cellAt(container, FIXTURE_TO_DAY).getAttribute('aria-label')).toBe(
      cellName(formatDayLabel(FIXTURE_TO_DAY), formatCount(sums.input + sums.output), formatCount(sums.prompts)),
    );
    expect(cellAt(container, FIXTURE_TO_DAY).getAttribute('aria-label')).toBe(
      `${formatDayLabel(FIXTURE_TO_DAY)}: ${formatCount(sums.input + sums.output)} tokens, ${formatCount(sums.prompts)} prompts`,
    );
    expect(cellAt(container, FIXTURE_GAP_DAY).getAttribute('aria-label')).toBe(
      cellNameEmpty(formatDayLabel(FIXTURE_GAP_DAY)),
    );
    expect(cellAt(container, FIXTURE_GAP_DAY).getAttribute('aria-label')).toBe(
      `${formatDayLabel(FIXTURE_GAP_DAY)}: no activity`,
    );
  });
});

describe('US-12 measure switch preserves the active cell (UI-7)', () => {
  test('changing the measure prop keeps the same cell the roving stop', async () => {
    const { container } = render(<Host />);
    const start = cellAt(container, FIXTURE_TO_DAY);
    start.focus();
    fireEvent.keyDown(start, { key: 'ArrowLeft' });
    const active = cellAt(container, '2026-11-20');
    expect(rovingCells(container)).toEqual([active]);

    fireEvent.click(container.querySelector('[data-test="switch-measure"]') as Element); // → prompts
    expect(rovingCells(container)).toEqual([active]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('focusActiveGridCell (post-Retry helper)', () => {
  test('focuses the roving cell inside the container; no-ops on null/skeleton', () => {
    const { container } = render(<Host />);
    const scroll = container.querySelector<HTMLElement>('.activity-grid-scroll');
    expect(scroll).not.toBeNull();
    focusActiveGridCell(scroll);
    expect(document.activeElement).toBe(cellAt(container, FIXTURE_TO_DAY));
    // Null Objects: never throws focus at body.
    focusActiveGridCell(null);
    expect(document.activeElement).toBe(cellAt(container, FIXTURE_TO_DAY));
    focusActiveGridCell(container.ownerDocument.createElement('div'));
    expect(document.activeElement).toBe(cellAt(container, FIXTURE_TO_DAY));
  });
});
