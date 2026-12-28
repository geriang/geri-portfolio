/**
 * US-12 task 7: ActivityLegendRow RTL suite (design Test strategy —
 * component row). AC-5: legend text for both measures + `rows: []`
 * (`None`, four `–`, the unit in every line, the shipped tile formatter's
 * k boundary); the §5 toggle pair (aria-expanded always, aria-controls
 * only while the table exists) with the lent ref; jest-axe clean.
 */
import { render, fireEvent, within } from '@testing-library/react';
import { createRef } from 'react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { ActivityLegendRow } from '../ActivityLegendRow';
import type { ActivityLegendRowProps } from '../ActivityLegendRow';
import { ActivityDataTable } from '../ActivityDataTable';
import { DATA_TABLE_ID } from '../ActivityDataTable';
import { buildTableRows } from '../dayTable';
import { buildDayCells } from '../dayGrid';
import { computeQuartiles } from '../intensity';
import { legendRanges } from '../legendModel';
import { formatCountShort } from '../summaryStats';
import { heatColor } from '../activityTokens';
import { measureValue } from '../measure';
import type { Measure } from '../measure';
import {
  HIDE_TABLE,
  LEGEND_LESS,
  LEGEND_MORE,
  LEGEND_NO_RANGE,
  LEGEND_NONE,
  SHOW_TABLE,
} from '../activityCopy';
import { emptyRowsFixture, fixturePayload } from '../__fixtures__/activityFixture';
import type { DayCell } from '../dayGrid';

expect.extend(toHaveNoViolations);

/** Chromium/jsdom serialise inline hex to rgb(); compare through one helper. */
const cssColor = (hex: string): string => {
  const value = parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
};

const RANGE = { from: '2025-11-27', to: '2026-11-27' };
const CELLS = buildDayCells(RANGE, fixturePayload().rows);

/** The section's quartile recipe for one measure. */
function quartilesFor(cells: readonly DayCell[], measure: Measure) {
  return computeQuartiles(
    cells.filter(cell => !cell.isEmpty && measureValue(cell, measure) > 0).map(cell => measureValue(cell, measure)),
  );
}

/** Expected five lines for a cell set + measure (screen Legend rules). */
function expectedLines(cells: readonly DayCell[], measure: Measure): string[] {
  const unit = measure === 'tokens' ? 'tokens' : 'prompts';
  const ranges = legendRanges(cells, quartilesFor(cells, measure), measure);
  return [
    LEGEND_NONE,
    ...ranges.map(r =>
      r.min === null || r.max === null
        ? LEGEND_NO_RANGE
        : r.min === r.max
          ? `${formatCountShort(r.min)} ${unit}`
          : `${formatCountShort(r.min)}\u2013${formatCountShort(r.max)} ${unit}`,
    ),
  ];
}

function renderRow(overrides: Partial<ActivityLegendRowProps> = {}) {
  const props = {
    cells: CELLS,
    quartiles: quartilesFor(CELLS, 'tokens'),
    measure: 'tokens' as Measure,
    tableOpen: false,
    onToggleTable: jest.fn(),
    toggleRef: createRef<HTMLButtonElement>(),
    ...overrides,
  };
  // The table renders next to the row while open (section composition,
  // UI-6): aria-controls may only point at an id that exists (axe).
  const view = render(
    <>
      <ActivityLegendRow
        cells={props.cells}
        quartiles={props.quartiles}
        measure={props.measure}
        tableOpen={props.tableOpen}
        onToggleTable={props.onToggleTable}
        toggleRef={props.toggleRef}
      />
      {props.tableOpen ? <ActivityDataTable rows={buildTableRows(fixturePayload().rows)} /> : null}
    </>,
  );
  return { ...view, ...props };
}

const rangeLines = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll('.activity-legend-range')).map(el => el.textContent ?? '');

describe('AC-5 legend text (both measures + zero rows)', () => {
  for (const measure of ['tokens', 'prompts'] as const) {
    test(`the five range lines equal the levelFor buckets with the ${measure} unit in every line`, () => {
      const { container } = renderRow({
        cells: CELLS, // the same drawn cells; the measure selects which value ranges on
        quartiles: quartilesFor(CELLS, measure),
        measure,
      });
      const lines = rangeLines(container);
      expect(lines).toHaveLength(5);
      expect(lines).toEqual(expectedLines(CELLS, measure));
      expect(lines[0]).toBe(LEGEND_NONE);
      for (const line of lines.slice(1)) {
        expect(line).not.toBe(LEGEND_NO_RANGE);
        expect(line.endsWith(measure === 'tokens' ? ' tokens' : ' prompts')).toBe(true);
      }
    });
  }

  test('the shipped tile formatter rules hold on the range lines (full < 10 000, k only ≥ 10 000)', () => {
    const cell = (day: string, tokens: number): DayCell => ({ day, tokens, prompts: tokens, isEmpty: false });
    const cells = [
      cell('2026-01-01', 1), cell('2026-01-02', 10), cell('2026-01-03', 100),
      cell('2026-01-04', 1000), cell('2026-01-05', 10000), cell('2026-01-06', 5000),
      cell('2026-01-07', 0), { day: '2026-01-08', tokens: 0, prompts: 0, isEmpty: true },
    ];
    const { container } = renderRow({ cells, quartiles: quartilesFor(cells, 'tokens'), measure: 'tokens' });
    const lines = rangeLines(container);
    // ladder 1..10000: the bottom three lines stay full separated numbers
    // and the top line mixes the full form with the k form at the 10 000
    // boundary (the shipped tile formatter the screen pins).
    expect(lines).toEqual(expectedLines(cells, 'tokens'));
    expect(lines[4]).toBe('5,000\u201310k tokens');
    // (the unit word contains a 'k' — test the FIGURE, not the whole line)
    expect(lines.slice(1, 4).every(line => !/[\d.]k/.test(line.split(' ')[0]))).toBe(true);
    // a single k-form day renders the single-value line ('12k tokens')
    const lone = [cell('2026-02-01', 12000)];
    const loneView = renderRow({ cells: lone, quartiles: quartilesFor(lone, 'tokens'), measure: 'tokens' });
    expect(rangeLines(loneView.container)[1]).toBe('12k tokens');
  });

  test('rows: [] → None + four “–” lines and the toggle still renders', () => {
    const emptyCells = buildDayCells(RANGE, emptyRowsFixture().rows);
    expect(emptyCells.length).toBeGreaterThan(300);
    const { container } = renderRow({ cells: emptyCells, quartiles: null, measure: 'tokens' });
    const lines = rangeLines(container);
    expect(lines).toEqual([LEGEND_NONE, LEGEND_NO_RANGE, LEGEND_NO_RANGE, LEGEND_NO_RANGE, LEGEND_NO_RANGE]);
    const promptsView = renderRow({ cells: emptyCells, quartiles: null, measure: 'prompts' });
    expect(Array.from(promptsView.container.querySelectorAll('.activity-legend-range')).map(el => el.textContent)).toEqual(lines);
    expect(within(promptsView.container).getByRole('button', { name: SHOW_TABLE })).toBeTruthy();
  });
});

describe('R-L composition', () => {
  test('Less/More flank five swatch groups; swatches are decorative with facade fills', () => {
    const { container } = renderRow();
    expect(container.querySelector('.activity-legend-end')?.textContent).toBe(LEGEND_LESS);
    const ends = Array.from(container.querySelectorAll('.activity-legend-end')).map(el => el.textContent);
    expect(ends).toEqual([LEGEND_LESS, LEGEND_MORE]);
    const swatches = Array.from(container.querySelectorAll<HTMLElement>('.activity-legend-swatch'));
    expect(swatches).toHaveLength(5);
    for (const [level, swatch] of swatches.entries()) {
      expect(swatch.getAttribute('aria-hidden')).toBe('true');
      // facade colour: the swatch carries exactly the level's heatColor
      // fill (jsdom serialises inline colours as rgb()).
      expect(swatch.style.backgroundColor).toBe(cssColor(heatColor(level as 0 | 1 | 2 | 3 | 4)));
    }
  });
});

describe('§5 toggle contract', () => {
  test('collapsed: Show data as table, aria-expanded=false, NO aria-controls', () => {
    const { getByRole } = renderRow({ tableOpen: false });
    const button = getByRole('button', { name: SHOW_TABLE });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.hasAttribute('aria-controls')).toBe(false);
  });

  test('expanded: Hide data table, aria-expanded=true, aria-controls targets the table id', () => {
    const { getByRole } = renderRow({ tableOpen: true });
    const button = getByRole('button', { name: HIDE_TABLE });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-controls')).toBe(DATA_TABLE_ID);
  });

  test('activation fires onToggleTable exactly once per press; the lent ref is the button', () => {
    const { getByRole, toggleRef, onToggleTable } = renderRow();
    const button = getByRole('button', { name: SHOW_TABLE }) as HTMLButtonElement;
    expect(toggleRef.current).toBe(button);
    fireEvent.click(button);
    expect(onToggleTable).toHaveBeenCalledTimes(1);
  });
});

describe('jest-axe', () => {
  test('the legend row has zero violations collapsed and expanded', async () => {
    const collapsed = renderRow({ tableOpen: false });
    expect(await axe(collapsed.container)).toHaveNoViolations();
    const expanded = renderRow({ tableOpen: true });
    expect(await axe(expanded.container)).toHaveNoViolations();
  });
});
