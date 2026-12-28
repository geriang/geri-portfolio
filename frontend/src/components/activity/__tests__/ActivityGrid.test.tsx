/**
 * US-6 task 17(a)/18: month-label RTL test. The fixture's served range
 * starts mid-month at 2025-11-27 (a Thursday), the exact case the owner's
 * visual pass caught with "NOV"/"DEC" printing on top of each other.
 *
 * Owner decision 2026-12-24 (spec task 18, GitHub-parity): every
 * month-start label is rendered — a colliding label is SHIFTED forward to
 * the gap constant, never dropped. Task 17's "each label text appears at
 * most once" check is therefore replaced by a stronger COUNT check keyed
 * on month-start DAYS (the range's first day plus each subsequent
 * YYYY-MM-01): every month that starts within the range appears exactly
 * once. Two "NOV" captions are legitimate here — one from the range's
 * first day (2025-11-27) and one from 2026-11-01 — different month
 * starts sharing a caption, not a duplicated label.
 *
 * jsdom has no layout, so this test asserts the DOM contract the fix
 * depends on (grid-column starts, spans); pixel positions are asserted
 * in the Playwright label-position spec.
 */
import { createRef } from 'react';
import { render } from '@testing-library/react';
import { ActivityGrid, MONTH_LABEL_MIN_COLUMN_GAP, focusActiveGridCell } from '../ActivityGrid';
import { buildDayCells, weekdayOfYmd } from '../dayGrid';
import { computeQuartiles } from '../intensity';
import { FIXTURE_FROM_DAY, FIXTURE_TO_DAY, fixturePayload } from '../__fixtures__/activityFixture';
import type { DayDetailsControls } from '../useDayDetails';

const rows = fixturePayload().rows;

/*
 * US-7 call-site props: this suite asserts month-label geometry only, so
 * the details seams ride as inert props (nothing previews, nothing pins).
 * The interaction behaviour is covered by DayDetails.test.tsx.
 */
const NOOP_CONTROLS: DayDetailsControls = {
  requestPreview: () => undefined,
  cancelPreview: () => undefined,
  openPreviewNow: () => undefined,
  activate: () => undefined,
  unpin: () => undefined,
  handleEscape: () => undefined,
};

const cellsOver = (from: string, to: string) => {
  const cells = buildDayCells({ from, to }, rows);
  const quartiles = computeQuartiles(
    cells.filter(cell => !cell.isEmpty && cell.tokens > 0).map(cell => cell.tokens),
  );
  return { cells, quartiles };
};

const monthLabelEls = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('.activity-month-label'));

const labelStarts = (container: HTMLElement): number[] =>
  monthLabelEls(container).map(el => Number(el.style.gridColumnStart));

const labelTexts = (container: HTMLElement): string[] => monthLabelEls(container).map(el => el.textContent as string);

/** Assert consecutive starts are at least MONTH_LABEL_MIN_COLUMN_GAP apart. */
const expectPairwiseSpaced = (starts: number[]): void => {
  for (let i = 1; i < starts.length; i += 1) {
    expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(MONTH_LABEL_MIN_COLUMN_GAP);
  }
};

/** Test-side caption table (mirrors the component's static JAN…DEC). */
const CAPTIONS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;

/** Cell indexes whose day starts a month within the range: first day + each YYYY-MM-01. */
const monthStartIndexes = (cells: ReadonlyArray<{ day: string }>): number[] => {
  const indexes: number[] = [];
  cells.forEach((cell, index) => {
    if (index === 0 || cell.day.slice(8, 10) === '01') {
      indexes.push(index);
    }
  });
  return indexes;
};

describe('ActivityGrid month-label shift rule (tasks 17/18)', () => {
  test('mid-month start 2025-11-27 sub-range: exact shifted set, starts pairwise >= the gap, spans present', () => {
    // Sub-range starting exactly at the owner-reported mid-month start.
    const model = cellsOver(FIXTURE_FROM_DAY, '2026-03-15');
    const { container } = render(
      <ActivityGrid
        cells={model.cells}
        quartiles={model.quartiles}
        previewDay={null}
        pinnedDay={null}
        details={new Map()}
        controls={NOOP_CONTROLS}
      />,
    );

    const texts = labelTexts(container);
    const starts = labelStarts(container);
    // Exact rendered set for this sub-range, INCLUDING December: its true
    // start (the week column right after NOV) is closer than the gap
    // constant, so it is shifted one column forward, never dropped.
    expect(texts).toEqual(['NOV', 'DEC', 'JAN', 'FEB', 'MAR']);
    expect(starts).toEqual([1, 3, 6, 11, 15]);

    // Every rendered label — including the first two — is at least
    // MONTH_LABEL_MIN_COLUMN_GAP week columns after its predecessor.
    expectPairwiseSpaced(starts);

    // No caption is painted twice in this sub-range (no month legitimately
    // recurs within it).
    expect(new Set(texts).size).toBe(texts.length);

    // Each label carries the span the clipped band reserves around it.
    for (const el of monthLabelEls(container)) {
      expect(el.style.gridColumnEnd).toBe(`span ${MONTH_LABEL_MIN_COLUMN_GAP}`);
    }
  });

  test('full served year: exact 13-label set — every month start renders exactly once, never dropped', () => {
    const model = cellsOver(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);
    const { container } = render(
      <ActivityGrid
        cells={model.cells}
        quartiles={model.quartiles}
        previewDay={null}
        pinnedDay={null}
        details={new Map()}
        controls={NOOP_CONTROLS}
      />,
    );

    const starts = labelStarts(container);
    const texts = labelTexts(container);
    // EXACT rendered set: thirteen labels — December is PRESENT (shifted,
    // not dropped) and the start month NOV legitimately recurs at the
    // range end. A regression that swallows any month fails here.
    expect(texts).toEqual([
      'NOV', 'DEC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV',
    ]);
    expectPairwiseSpaced(starts);

    // Count-by-month-start-day (replaces task 17's text-uniqueness): one
    // label per month start — the range's first day plus each subsequent
    // YYYY-MM-01 — keyed on DAYS, so the two NOV captions (2025-11-27 and
    // 2026-11-01) are two legitimate labels, not a duplicate.
    const monthStarts = monthStartIndexes(model.cells);
    expect(texts.length).toBe(monthStarts.length);
    const startWeekday = weekdayOfYmd(model.cells[0].day);
    const lastWeekColumn = Math.ceil((startWeekday + model.cells.length) / 7) - 1;
    monthStarts.forEach((cellIndex, labelIndex) => {
      const day = model.cells[cellIndex].day;
      // the i-th label in document order is the i-th month start…
      expect(texts[labelIndex]).toBe(CAPTIONS[Number(day.slice(5, 7)) - 1]);
      // …placed at or after its true week column (shift only moves
      // forward), and never past the canvas's last week column.
      const trueColumn = Math.floor((startWeekday + cellIndex) / 7) + 1;
      expect(starts[labelIndex]).toBeGreaterThanOrEqual(trueColumn);
      expect(starts[labelIndex]).toBeLessThanOrEqual(lastWeekColumn + 1);
    });

    // The collision case explicitly: December's true start is one column
    // after NOV's, so the rendered DEC sits at least the gap constant
    // after NOV and before JAN — shifted, present, non-overlapping.
    const decIndex = texts.indexOf('DEC');
    expect(decIndex).toBeGreaterThan(-1); // present, never dropped
    expect(starts[decIndex] - starts[decIndex - 1]).toBeGreaterThanOrEqual(MONTH_LABEL_MIN_COLUMN_GAP);
    expect(starts[decIndex + 1] - starts[decIndex]).toBeGreaterThanOrEqual(MONTH_LABEL_MIN_COLUMN_GAP);
  });
});

/*
 * US-11 task 15 (amended by US-12): the optional scrollRef prop. The
 * section lends its own ref for the grid's scroll container so the post-
 * Retry focus effect can reach it — but since US-12 the FOCUS target is
 * the grid's active cell inside that container (screen OQ-U12-2), not the
 * container itself (US-6 OQ-U6-1 absorbed: the container lost its tab
 * stop). The lent ref must still BE the element the container attaches.
 */
describe('ActivityGrid lent scrollRef (US-11 task 15, US-12 amended)', () => {
  // jsdom has no matchMedia; focusing a cell runs the shipped focus
  // delegation (isFinePointer gate), so stub it as DayDetails.test.tsx does.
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

  test('the lent ref is the (now unfocusable) scroll container whose active cell focusActiveGridCell focuses', () => {
    const model = cellsOver(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);
    const external = createRef<HTMLDivElement>();
    const { container } = render(
      <ActivityGrid
        cells={model.cells}
        quartiles={model.quartiles}
        previewDay={null}
        pinnedDay={null}
        details={new Map()}
        controls={NOOP_CONTROLS}
        scrollRef={external}
      />,
    );

    const scrollEl = container.querySelector<HTMLElement>('.activity-grid-scroll');
    expect(scrollEl).not.toBeNull();
    // The lent ref is wired to the one scroll container…
    expect(external.current).toBe(scrollEl);
    // …which US-12 left out of the tab order (no tabindex attribute).
    expect(scrollEl?.getAttribute('tabindex')).toBeNull();
    // The post-Retry focus helper lands on the active cell (initially the
    // last drawn day) inside that container — the section's effect calls
    // exactly this (OfflineFallback asserts the same from the section).
    focusActiveGridCell(external.current);
    expect(document.activeElement).toBe(
      container.querySelector<HTMLElement>(`[data-day="${FIXTURE_TO_DAY}"]`),
    );
  });
});
