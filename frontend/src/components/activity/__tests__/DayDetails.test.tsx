/**
 * US-7 task 9: RTL interaction suite (AC-1..AC-6; UI-1..4, 6, 7, 9 and the
 * RTL half of UI-11). ActivitySection is rendered against `global.fetch`
 * resolved to the single fixtures module; the tooltip lives in the body
 * portal, so it is queried from document.body (the RTL container misses it
 * — design Patterns note). The 100 ms hover debounce is driven with fake
 * timers, always advanced inside act().
 *
 * All expected values are computed IN-TEST from fixturePayload().rows —
 * never copied from the components (falsifiable assertions).
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ActivitySection from '../ActivitySection';
import { formatCount, formatDayLabel } from '../dayDetails';
import { TOOLTIP_ID } from '../DayPreview';
import {
  CLOSE_DAY,
  DAY_DETAILS_LABEL,
  NO_ACTIVITY,
  PANEL_PROMPT,
  ROW_INPUT,
  ROW_MODELS,
  ROW_OUTPUT,
  ROW_PROMPTS,
  ROW_TASK_TYPES,
} from '../activityCopy';
import {
  FIXTURE_DETAIL_DAY,
  FIXTURE_GAP_DAY,
  fixturePayload,
  markerDayFixture,
} from '../__fixtures__/activityFixture';
import type { ActivityPayload } from '../activityTypes';

process.env.NEXT_PUBLIC_API_URL = 'http://api.test';

/**
 * jsdom has no matchMedia; the grid gates its preview paths on
 * matchMedia('(pointer: fine)'), so the suite stubs it. Tests that want a
 * coarse context set `finePointer` before rendering.
 */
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

/** Independent in-test aggregate over payload rows (mirror of AC-1's wording). */
function sumsFor(rows: ActivityPayload['rows'], day: string) {
  const dayRows = rows.filter(row => row.day_local === day);
  const models: string[] = [];
  const taskTypes: string[] = [];
  for (const row of dayRows) {
    if (!models.includes(row.model)) models.push(row.model);
    if (!taskTypes.includes(row.task_type)) taskTypes.push(row.task_type);
  }
  return {
    label: formatDayLabel(day),
    input: dayRows.reduce((s, r) => s + r.input_tokens, 0),
    output: dayRows.reduce((s, r) => s + r.output_tokens, 0),
    prompts: dayRows.reduce((s, r) => s + r.prompt_count, 0),
    models,
    taskTypes,
  };
}

function serve(payload: ActivityPayload): void {
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => JSON.parse(JSON.stringify(payload)) as ActivityPayload,
  }));
}

async function renderReady(payload: ActivityPayload): Promise<HTMLElement> {
  let container!: HTMLElement;
  await act(async () => {
    container = render(<ActivitySection />).container;
  });
  await waitFor(() =>
    expect(container.querySelectorAll<HTMLElement>('[data-day]')).toHaveLength(366),
  );
  return container;
}

const cellOf = (container: HTMLElement, day: string): HTMLElement => {
  const cell = container.querySelector<HTMLElement>(`[data-day="${day}"]`);
  if (cell === null) {
    throw new Error(`no cell for ${day}`);
  }
  return cell;
};

/**
 * jsdom has no PointerEvent constructor, so fireEvent init values for
 * pointerType are dropped (verified against this jest env). The events are
 * dispatched with pointerType as an own property — the exact shape the
 * component's gate reads from React's synthetic event in a real browser;
 * real PointerEvents carry the same value natively.
 */
function pointerEvent(type: 'pointerover' | 'pointerout', pointerType: string): Event {
  const event = new Event(type, { bubbles: true, cancelable: true }) as Event & {
    pointerType?: string;
  };
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return event;
}

function firePointer(cell: HTMLElement, type: 'pointerover' | 'pointerout', pointerType: string): void {
  const event = pointerEvent(type, pointerType);
  act(() => {
    cell.dispatchEvent(event);
  });
}

const tooltipEl = (): HTMLElement | null => document.querySelector<HTMLElement>('[role="tooltip"]');

const panelOf = (container: HTMLElement): HTMLElement => {
  const panel = container.querySelector<HTMLElement>('section.activity-panel');
  if (panel === null) {
    throw new Error('panel missing');
  }
  return panel;
};

/** Advance fake timers safely inside act(). */
const advance = (ms: number): void => {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
};

/** Hover with a mouse pointer and let the 100 ms debounce elapse. */
function hoverOpen(container: HTMLElement, day: string): HTMLElement {
  firePointer(cellOf(container, day), 'pointerover', 'mouse');
  advance(150);
  const tip = tooltipEl();
  if (tip === null) {
    throw new Error('tooltip did not open');
  }
  return tip;
}

function closeHover(container: HTMLElement, day: string): void {
  firePointer(cellOf(container, day), 'pointerout', 'mouse');
  advance(50);
}

beforeEach(() => {
  serve(fixturePayload());
});

afterEach(() => {
  delete (global as unknown as { fetch?: unknown }).fetch;
});

describe('AC-1/UI-1: hover preview', () => {
  test('mouse hover opens the tooltip after 100 ms with the day’s summed values', async () => {
    jest.useFakeTimers();
    try {
      const container = await renderReady(fixturePayload());
      // nothing open before the debounce elapses
      firePointer(cellOf(container, FIXTURE_DETAIL_DAY), 'pointerover', 'mouse');
      advance(50);
      expect(tooltipEl()).toBeNull();
      const tip = hoverOpen(container, FIXTURE_DETAIL_DAY);

      const want = sumsFor(fixturePayload().rows, FIXTURE_DETAIL_DAY);
      expect(want.models.length).toBeGreaterThanOrEqual(2); // the fixture really is rich
      expect(tip.textContent).toBe(
        want.label +
          ROW_INPUT + formatCount(want.input) +
          ROW_OUTPUT + formatCount(want.output) +
          ROW_PROMPTS + formatCount(want.prompts) +
          ROW_MODELS + want.models.join(', ') +
          ROW_TASK_TYPES + want.taskTypes.join(', '),
      );
      // UI-11 (RTL portion): the hovered cell describes itself via the tooltip id
      expect(cellOf(container, FIXTURE_DETAIL_DAY).getAttribute('aria-describedby')).toBe(TOOLTIP_ID);
    } finally {
      jest.useRealTimers();
    }
  });

  test('hover-out before 100 ms opens nothing (timer cleared)', async () => {
    jest.useFakeTimers();
    try {
      const container = await renderReady(fixturePayload());
      const cell = cellOf(container, FIXTURE_DETAIL_DAY);
      firePointer(cell, 'pointerover', 'mouse');
      advance(50);
      firePointer(cell, 'pointerout', 'mouse');
      advance(200);
      expect(tooltipEl()).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('AC-2/UI-2: touch never previews', () => {
  test('pointerType touch opens no tooltip even well past the debounce', async () => {
    jest.useFakeTimers();
    try {
      const container = await renderReady(fixturePayload());
      firePointer(cellOf(container, FIXTURE_DETAIL_DAY), 'pointerover', 'touch');
      advance(150);
      expect(tooltipEl()).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('AC-2/UI-2: click pins, replaces, closes and unpins', () => {
  test('the full pin lifecycle in the panel', async () => {
    const container = await renderReady(fixturePayload());
    const want = sumsFor(fixturePayload().rows, FIXTURE_DETAIL_DAY);

    // pin: panel shows the same six values, no tooltip
    fireEvent.click(cellOf(container, FIXTURE_DETAIL_DAY));
    const panel = panelOf(container);
    expect(tooltipEl()).toBeNull();
    expect(panel.getAttribute('aria-live')).toBe('polite');
    expect(panel.getAttribute('aria-label')).toBe(DAY_DETAILS_LABEL);
    for (const value of [
      want.label,
      formatCount(want.input),
      formatCount(want.output),
      formatCount(want.prompts),
      want.models.join(', '),
      want.taskTypes.join(', '),
    ]) {
      expect(panel.textContent).toContain(value);
    }

    // replace: clicking another cell swaps the content in place
    fireEvent.click(cellOf(container, FIXTURE_GAP_DAY));
    expect(panelOf(container).textContent).toContain(formatDayLabel(FIXTURE_GAP_DAY));
    expect(panelOf(container).textContent).not.toContain(want.label);

    // close control returns the panel to the prompt copy
    fireEvent.click(screen.getByRole('button', { name: CLOSE_DAY }));
    expect(panelOf(container).textContent).toBe(PANEL_PROMPT);

    // re-activate the pinned day: clicking it again unpins
    fireEvent.click(cellOf(container, FIXTURE_DETAIL_DAY));
    expect(panelOf(container).textContent).toContain(want.label);
    fireEvent.click(cellOf(container, FIXTURE_DETAIL_DAY));
    expect(panelOf(container).textContent).toBe(PANEL_PROMPT);
  });
});

describe('AC-3/UI-3: keyboard focus previews; Escape dismisses', () => {
  test('focus opens the tooltip immediately, focus-move shifts it, Escape closes', async () => {
    const container = await renderReady(fixturePayload());
    const grid = container.querySelector<HTMLElement>('.activity-cell-grid') as HTMLElement;

    fireEvent.focus(cellOf(container, FIXTURE_DETAIL_DAY));
    const tip = tooltipEl();
    expect(tip).not.toBeNull(); // no timer advance needed
    expect(tip?.textContent).toContain(formatDayLabel(FIXTURE_DETAIL_DAY));

    fireEvent.focus(cellOf(container, FIXTURE_GAP_DAY));
    const moved = tooltipEl();
    expect(moved).not.toBeNull();
    expect(moved?.textContent).toContain(formatDayLabel(FIXTURE_GAP_DAY));
    expect(moved?.textContent).not.toContain(formatDayLabel(FIXTURE_DETAIL_DAY));

    fireEvent.keyDown(grid, { key: 'Escape' });
    expect(tooltipEl()).toBeNull();
  });

  test('Escape while pinned dismisses the preview and returns the panel to the prompt', async () => {
    const container = await renderReady(fixturePayload());
    const grid = container.querySelector<HTMLElement>('.activity-cell-grid') as HTMLElement;

    fireEvent.click(cellOf(container, FIXTURE_DETAIL_DAY));
    fireEvent.focus(cellOf(container, FIXTURE_GAP_DAY)); // preview a gap day too
    const want = sumsFor(fixturePayload().rows, FIXTURE_DETAIL_DAY);
    expect(panelOf(container).textContent).toContain(want.label);

    fireEvent.keyDown(grid, { key: 'Escape' });
    expect(tooltipEl()).toBeNull();
    expect(panelOf(container).textContent).toBe(PANEL_PROMPT);
  });
});

describe('AC-4/UI-4: the gap day answers in every mode', () => {
  const expectZeros = (root: HTMLElement, label: string): void => {
    expect(root.textContent).toContain(label);
    expect(root.textContent).toContain(NO_ACTIVITY);
    const values = Array.from(root.querySelectorAll<HTMLElement>('span[class$="-value"]')).map(
      el => el.textContent,
    );
    expect(values).toEqual(['0', '0', '0']);
    expect(root.textContent).not.toMatch(/Models|Task types/);
  };

  test('hover', async () => {
    jest.useFakeTimers();
    try {
      const container = await renderReady(fixturePayload());
      const tip = hoverOpen(container, FIXTURE_GAP_DAY);
      expectZeros(tip, formatDayLabel(FIXTURE_GAP_DAY));
    } finally {
      jest.useRealTimers();
    }
  });

  test('focus', async () => {
    const container = await renderReady(fixturePayload());
    fireEvent.focus(cellOf(container, FIXTURE_GAP_DAY));
    const tip = tooltipEl();
    expect(tip).not.toBeNull();
    expectZeros(tip as HTMLElement, formatDayLabel(FIXTURE_GAP_DAY));
  });

  test('pin (click)', async () => {
    const container = await renderReady(fixturePayload());
    fireEvent.click(cellOf(container, FIXTURE_GAP_DAY));
    expectZeros(panelOf(container), formatDayLabel(FIXTURE_GAP_DAY));
  });
});

describe('AC-5/UI-6: the shown date is the payload day_local', () => {
  test('tooltip and panel titles equal formatDayLabel(day) — never a re-derived date', async () => {
    jest.useFakeTimers();
    try {
      const container = await renderReady(fixturePayload());
      const tip = hoverOpen(container, FIXTURE_DETAIL_DAY);
      const title = tip.querySelector<HTMLElement>('.activity-tooltip-title') as HTMLElement;
      expect(title.textContent).toBe(formatDayLabel(FIXTURE_DETAIL_DAY));

      fireEvent.click(cellOf(container, FIXTURE_DETAIL_DAY));
      const date = panelOf(container).querySelector<HTMLElement>('h3.activity-panel-date') as HTMLElement;
      expect(date.textContent).toBe(formatDayLabel(FIXTURE_DETAIL_DAY));
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('AC-6/UI-7: marker bait never reaches the DOM', () => {
  test('hover, pin and focus over markerDayFixture: no MK- anywhere, displayed text is exactly the allow-list', async () => {
    serve(markerDayFixture());
    jest.useFakeTimers();
    try {
      const rows = markerDayFixture().rows;
      const container = await renderReady(markerDayFixture());
      const want = sumsFor(rows, FIXTURE_DETAIL_DAY);

      // hover mode
      const tip = hoverOpen(container, FIXTURE_DETAIL_DAY);
      expect(tip.textContent).toBe(
        want.label +
          ROW_INPUT + formatCount(want.input) +
          ROW_OUTPUT + formatCount(want.output) +
          ROW_PROMPTS + formatCount(want.prompts) +
          ROW_MODELS + want.models.join(', ') +
          ROW_TASK_TYPES + want.taskTypes.join(', '),
      );
      expect(container.innerHTML).not.toMatch(/MK-/);
      expect(document.body.innerHTML).not.toMatch(/MK-/);
      closeHover(container, FIXTURE_DETAIL_DAY);

      // pin mode (tap/click path — no preview involved)
      fireEvent.click(cellOf(container, FIXTURE_DETAIL_DAY));
      const panel = panelOf(container);
      expect(panel.textContent).toBe(
        want.label +
          ROW_INPUT + formatCount(want.input) +
          ROW_OUTPUT + formatCount(want.output) +
          ROW_PROMPTS + formatCount(want.prompts) +
          `${ROW_MODELS}: ` + want.models.join(', ') +
          `${ROW_TASK_TYPES}: ` + want.taskTypes.join(', '),
      );
      expect(container.innerHTML).not.toMatch(/MK-/);
      expect(document.body.innerHTML).not.toMatch(/MK-/);

      // keyboard mode: Escape, then focus another day
      fireEvent.keyDown(panelOf(container).closest('.activity-inner') as Element, { key: 'Escape' });
      fireEvent.focus(cellOf(container, FIXTURE_GAP_DAY));
      expect(tooltipEl()?.textContent).toContain(NO_ACTIVITY);
      expect(container.innerHTML).not.toMatch(/MK-/);
      expect(document.body.innerHTML).not.toMatch(/MK-/);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('UI-9 (RTL portion): the pinned class moves with the pin', () => {
  test('pin X → pinned Y → unpin moves and clears activity-cell--pinned', async () => {
    const container = await renderReady(fixturePayload());
    const x = FIXTURE_DETAIL_DAY;
    const y = FIXTURE_TO_DAY_FOR_PIN();

    fireEvent.click(cellOf(container, x));
    expect(cellOf(container, x).className).toContain('activity-cell--pinned');
    expect(cellOf(container, y).className).not.toContain('activity-cell--pinned');

    fireEvent.click(cellOf(container, y));
    expect(cellOf(container, y).className).toContain('activity-cell--pinned');
    expect(cellOf(container, x).className).not.toContain('activity-cell--pinned');

    fireEvent.click(screen.getByRole('button', { name: CLOSE_DAY }));
    expect(cellOf(container, y).className).not.toContain('activity-cell--pinned');
  });
});

/** A second populated day, distinct from FIXTURE_DETAIL_DAY, derived from the payload. */
function FIXTURE_TO_DAY_FOR_PIN(): string {
  const rows = fixturePayload().rows;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (rows[i].day_local !== FIXTURE_DETAIL_DAY) {
      return rows[i].day_local;
    }
  }
  throw new Error('fixture lost its second pinned-day candidate');
}

describe('AC-2 media gate: a coarse device never previews', () => {
  test('with matchMedia("(pointer: fine)") false, mouse hover and focus open nothing; click still pins', async () => {
    finePointer = false;
    jest.useFakeTimers();
    try {
      const container = await renderReady(fixturePayload());
      const cell = cellOf(container, FIXTURE_DETAIL_DAY);

      firePointer(cell, 'pointerover', 'mouse');
      advance(400);
      expect(tooltipEl()).toBeNull();

      fireEvent.focus(cell);
      advance(400);
      expect(tooltipEl()).toBeNull();

      // pinning is a click path, not a preview path: it stays available
      fireEvent.click(cell);
      expect(panelOf(container).textContent).toContain(
        formatDayLabel(FIXTURE_DETAIL_DAY),
      );
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('UX screen: the close keeps focus when activated by keyboard', () => {
  test('unpinning leaves focus on the still-mounted control (hidden, off tab order)', async () => {
    const container = await renderReady(fixturePayload());
    fireEvent.click(cellOf(container, FIXTURE_DETAIL_DAY)); // pin
    const close = screen.getByRole('button', { name: CLOSE_DAY });
    close.focus();
    expect(document.activeElement).toBe(close);

    fireEvent.click(close); // activate
    expect(panelOf(container).textContent).toBe(PANEL_PROMPT);
    // the same DOM node survived the unpin and still carries focus, now
    // hidden, out of the a11y tree and off the tab order
    expect(document.activeElement).toBe(close);
    expect(close.className).toContain('activity-panel-close--idle');
    expect(close.getAttribute('aria-hidden')).toBe('true');
    expect(close.tabIndex).toBe(-1);
    // not discoverable as a control while the panel shows the prompt
    expect(screen.queryByRole('button', { name: CLOSE_DAY })).toBeNull();
  });
});
