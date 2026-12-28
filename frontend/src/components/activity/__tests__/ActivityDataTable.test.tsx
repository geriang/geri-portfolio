/**
 * US-12 task 7: ActivityDataTable RTL suite (design Test strategy —
 * component row). AC-3/UI-3: body rows diffed against test-side fixture
 * sums (never against dayTable itself for the numeric truth), seven
 * §8.9 headers with th scope, the caption + labelled scroll container,
 * no row for any empty day, an honest empty tbody for rows: [], and
 * jest-axe clean in both states.
 */
import { render } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { ActivityDataTable, DATA_TABLE_ID } from '../ActivityDataTable';
import { buildTableRows } from '../dayTable';
import { enumerateDays, isValidYmd } from '../dayGrid';
import { formatCount } from '../dayDetails';
import {
  COL_DATE,
  ROW_INPUT,
  ROW_MODELS,
  ROW_OUTPUT,
  ROW_PROMPTS,
  ROW_TASK_TYPES,
  ROW_TOOLS,
  TABLE_CAPTION,
} from '../activityCopy';
import {
  FIXTURE_FROM_DAY,
  FIXTURE_TO_DAY,
  fixturePayload,
} from '../__fixtures__/activityFixture';
import type { ActivityGroupRow } from '../activityTypes';

expect.extend(toHaveNoViolations);

const PAYLOAD = fixturePayload();

/** Test-side independent grouping (numeric truth for the diff). */
function ownDayMap(rows: readonly ActivityGroupRow[]) {
  const map = new Map<string, { input: number; output: number; prompts: number; models: string[]; tasks: string[]; tools: string[] }>();
  for (const row of rows) {
    if (!isValidYmd(row.day_local)) continue;
    const entry = map.get(row.day_local) ?? { input: 0, output: 0, prompts: 0, models: [], tasks: [], tools: [] };
    entry.input += row.input_tokens;
    entry.output += row.output_tokens;
    entry.prompts += row.prompt_count;
    for (const [list, value] of [[entry.models, row.model], [entry.tasks, row.task_type], [entry.tools, row.tool]] as const) {
      if (!list.includes(value)) list.push(value);
    }
    map.set(row.day_local, entry);
  }
  return map;
}


/** §9 "in text" date form, restated independently for the diff. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const inText = (day: string): string => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

const HEADERS = [COL_DATE, ROW_INPUT, ROW_OUTPUT, ROW_PROMPTS, ROW_MODELS, ROW_TASK_TYPES, ROW_TOOLS];

describe('AC-3/UI-3 table rows equal the payload grouped by day_local', () => {
  test('one body row per populated day; values equal the fixture sums (full separated numbers)', () => {
    const days = ownDayMap(PAYLOAD.rows);
    const expectedOrder = [...days.keys()].sort().reverse();
    const { container } = render(<ActivityDataTable rows={buildTableRows(PAYLOAD.rows)} />);
    const bodyRows = Array.from(container.querySelectorAll('tbody tr'));
    expect(bodyRows).toHaveLength(days.size);
    expect(expectedOrder.length).toBeGreaterThan(200);

    for (const [index, tr] of bodyRows.entries()) {
      const day = expectedOrder[index];
      const head = tr.querySelector('th');
      expect(head?.getAttribute('scope')).toBe('row');
      expect(head?.textContent).toBe(inText(day));
      const sums = days.get(day) as { input: number; output: number; prompts: number; models: string[]; tasks: string[]; tools: string[] };
      const cells = Array.from(tr.querySelectorAll('td')).map(td => td.querySelector('.activity-table-cell-value')?.textContent);
      expect(cells).toEqual([
        formatCount(sums.input),
        formatCount(sums.output),
        formatCount(sums.prompts),
        sums.models.join(', '),
        sums.tasks.join(', '),
        sums.tools.join(', '),
      ]);
      // §8.13: numbers are full with separators, never k-form
      const figure = new RegExp('^[0-9,]+$');
      expect(figure.test(cells[0] as string)).toBe(true);
    }
  });

  test('empty range days are absent from the table (grid keeps them as level-0 cells)', () => {
    const populated = new Set(PAYLOAD.rows.map(r => r.day_local));
    const emptyDays = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY).filter(d => !populated.has(d));
    expect(emptyDays.length).toBeGreaterThanOrEqual(100);
    const { container } = render(<ActivityDataTable rows={buildTableRows(PAYLOAD.rows)} />);
    const renderedDateTexts = new Set(
      Array.from(container.querySelectorAll('tbody th')).map(th => th.textContent),
    );
    const populatedTexts = new Set([...populated].map(inText));
    for (const day of emptyDays) {
      // the empty day's text form never appears as a row date…
      expect(renderedDateTexts.has(inText(day))).toBe(false);
    }
    // every rendered date is a populated day (row set ⊆ populated set)
    for (const text of renderedDateTexts) {
      expect(populatedTexts.has(text)).toBe(true);
    }
  });

  test('rows: [] renders caption + header over an honest empty tbody', () => {
    const { container } = render(<ActivityDataTable rows={[]} />);
    expect(container.querySelector('caption')?.textContent).toBe(TABLE_CAPTION);
    expect(container.querySelectorAll('thead th')).toHaveLength(7);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(0);
  });
});

describe('§8.9 semantics + labelled scroll container', () => {
  test('seven th scope="col" headers, th scope="row" dates, caption names the table', () => {
    const { container } = render(<ActivityDataTable rows={buildTableRows(PAYLOAD.rows)} />);
    const headers = Array.from(container.querySelectorAll('thead th'));
    expect(headers.map(th => th.textContent)).toEqual(HEADERS);
    for (const th of headers) expect(th.getAttribute('scope')).toBe('col');
    for (const th of Array.from(container.querySelectorAll('tbody th'))) {
      expect(th.getAttribute('scope')).toBe('row');
    }
    expect(container.querySelector('caption')?.textContent).toBe(TABLE_CAPTION);
    const scroll = container.querySelector<HTMLElement>('.activity-table-scroll');
    expect(scroll?.getAttribute('id')).toBe(DATA_TABLE_ID);
    expect(scroll?.getAttribute('role')).toBe('region');
    expect(scroll?.getAttribute('aria-label')).toBe(TABLE_CAPTION);
    expect(scroll?.getAttribute('tabindex')).toBe('0'); // while expanded
  });

  test('pair-line labels are real text nodes (never CSS-generated content)', () => {
    const { container } = render(<ActivityDataTable rows={buildTableRows(PAYLOAD.rows)} />);
    const firstRow = container.querySelector('tbody tr') as Element;
    const labels = Array.from(firstRow.querySelectorAll('.activity-table-cell-label')).map(el => el.textContent);
    expect(labels).toEqual([ROW_INPUT, ROW_OUTPUT, ROW_PROMPTS, ROW_MODELS, ROW_TASK_TYPES, ROW_TOOLS]);
    expect(container.innerHTML).not.toMatch(/content:/);
  });

  test('no MK- bait can enter the rendered table', () => {
    const { container } = render(<ActivityDataTable rows={buildTableRows(PAYLOAD.rows)} />);
    expect(container.innerHTML).not.toMatch(/MK-/);
  });
});

describe('jest-axe', () => {
  test('zero violations with rows and with the honest empty tbody', async () => {
    const withRows = render(<ActivityDataTable rows={buildTableRows(PAYLOAD.rows)} />);
    expect(await axe(withRows.container)).toHaveNoViolations();
    const empty = render(<ActivityDataTable rows={[]} />);
    expect(await axe(empty.container)).toHaveNoViolations();
  });
});
