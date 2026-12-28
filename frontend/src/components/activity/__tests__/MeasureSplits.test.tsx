/**
 * US-9 task 2 smoke case (jest-axe devDependency proof, AC-6 support): the
 * ready section renders with zero axe violations. jest-axe is test-only —
 * it never enters the production bundle (the size-report gate re-checks the
 * claim at the build step). The matcher is registered LOCALLY in this suite,
 * never globally (design Risk: jest-axe in jsdom — run axe with no preview
 * mounted; RTL never hovers in the axe case).
 */
import { render, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as fs from 'fs';
import * as path from 'path';
import { axe, toHaveNoViolations } from 'jest-axe';
import ActivitySection from '../ActivitySection';
import {
  FIXTURE_MARKER,
  SPLITS_LAST_UPDATED,
  fixturePayload,
  splitsFixture,
} from '../__fixtures__/activityFixture';
import type { ActivityPayload } from '../activityTypes';
import { formatCount } from '../dayDetails';
import {
  ACTIVITY_HEADING,
  ACTIVITY_INTRO,
  ALL_MODELS,
  ALL_TASK_TYPES,
  LOADING_TEXT,
  MEASURE_LABEL,
  MEASURE_PROMPTS,
  MEASURE_TOKENS,
  PROMPT_UNIT_PLURAL,
  SHOWING_PROMPTS,
  SHOWING_TOKENS,
  SPLIT_MODELS,
  SPLIT_TASK_TYPES,
  TOKEN_UNIT,
  showAllModels,
  showAllTaskTypes,
  showFirstModels,
  showFirstTaskTypes,
} from '../activityCopy';
import { TOP_N } from '../splits';
import type { SplitEntry } from '../splits';

expect.extend(toHaveNoViolations); // jest-axe exports the matcher map (its README/extend-expect.js)

process.env.NEXT_PUBLIC_API_URL = 'http://api.test';

/* jsdom has no matchMedia; US-12 put the grid cell into the tab order, so
   a Tab walk now reaches the cell focus delegation (isFinePointer gate).
   Stub it as the shipped DayDetails suite does. */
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

describe('US-9 approved copy (design-system §9 / screen microcopy pins)', () => {
  const designSystem = fs.readFileSync(
    path.join(__dirname, '../../../../../docs/ux/design-system.md'),
    'utf8',
  );

  test('split headings are byte-identical to the §9 "Split headings" row', () => {
    const row = designSystem.split('\n').find(line => line.startsWith('| Split headings |'));
    expect(row).toBeDefined();
    for (const heading of [SPLIT_MODELS, SPLIT_TASK_TYPES]) {
      expect((row as string).includes(`${heading},`) || (row as string).endsWith(`${heading} |`)).toBe(true);
    }
  });

  test('§8.7 names the measure announcement verbatim (Showing prompts)', () => {
    expect(designSystem).toContain(`("${SHOWING_PROMPTS}")`);
  });

  test('the screen’s composed toolbar/scroll strings are byte-exact', () => {
    expect(MEASURE_LABEL).toBe('Measure');
    expect(MEASURE_TOKENS).toBe('Tokens');
    expect(MEASURE_PROMPTS).toBe('Prompts');
    expect(SHOWING_TOKENS).toBe('Showing tokens');
    expect(ALL_MODELS).toBe('All models');
    expect(ALL_TASK_TYPES).toBe('All task types');
    expect(TOKEN_UNIT).toBe('tokens');
  });

  test('disclosure labels follow the screen composition rules', () => {
    expect(showAllModels(9)).toBe('Show all 9 models');
    expect(showFirstModels(TOP_N)).toBe('Show first 5 models');
    expect(showAllTaskTypes(6)).toBe('Show all 6 task types');
    expect(showFirstTaskTypes(TOP_N)).toBe('Show first 5 task types');
  });
});

type FetchMock = jest.Mock;

let fetchMock: FetchMock;

beforeEach(() => {
  fetchMock = jest.fn();
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
});

afterEach(() => {
  delete (global as unknown as { fetch?: unknown }).fetch;
});

function servePayload(payload: ActivityPayload): void {
  fetchMock.mockImplementation(async () => ({
    ok: true,
    status: 200,
    json: async () => JSON.parse(JSON.stringify(payload)) as ActivityPayload,
  }));
}

describe('jest-axe smoke (task 2)', () => {
  test('ready section reports zero axe violations', async () => {
    servePayload(fixturePayload());
    const { container } = render(<ActivitySection />);
    await waitFor(() =>
      expect(container.querySelectorAll<HTMLElement>('[data-day]')).toHaveLength(366),
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});

/**
 * Task 9 — the screen's UI criteria. In-test recomputation is deliberately
 * a TEST-LOCAL reimplementation (same documented algorithms, independent
 * code path): grouping keys off `day_local` strings only (BR-4), quartiles
 * are nearest-rank-low, shares are integer-scaled largest remainder with
 * earlier-index tie wins. Comparing the app against a copy of its own
 * production functions would pin nothing.
 */

type MeasureChoice = 'tokens' | 'prompts';

const VALID_DAY = /^\d{4}-\d{2}-\d{2}$/;

function dayTotals(payload: ActivityPayload, measure: MeasureChoice): Map<string, number> {
  const totals = new Map<string, number>();
  for (const row of payload.rows) {
    if (!VALID_DAY.test(row.day_local)) {
      continue;
    }
    const value = measure === 'tokens' ? row.input_tokens + row.output_tokens : row.prompt_count;
    totals.set(row.day_local, (totals.get(row.day_local) ?? 0) + value);
  }
  return totals;
}

function quartilesOf(values: readonly number[]): { q1: number; q2: number; q3: number } | null {
  const sorted = values.filter(v => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (sorted.length < 1) {
    return null;
  }
  const at = (f: number): number => sorted[Math.floor((sorted.length - 1) * f)];
  return { q1: at(0.25), q2: at(0.5), q3: at(0.75) };
}

function expectedLevel(
  value: number,
  isEmpty: boolean,
  q: ReturnType<typeof quartilesOf>,
  measure: MeasureChoice,
): number {
  if (isEmpty) {
    return 0;
  }
  if (value <= 0) {
    return measure === 'tokens' ? 1 : 0; // OQ-U9-4 asymmetry
  }
  if (q === null) {
    return 1;
  }
  if (value <= q.q1) {
    return 1;
  }
  if (value <= q.q2) {
    return 2;
  }
  if (value <= q.q3) {
    return 3;
  }
  return 4;
}

function localShares(values: readonly number[]): number[] {
  const shares = values.map(() => 0);
  const total = values.reduce((sum, v) => sum + v, 0);
  if (total === 0) {
    return shares;
  }
  let allocated = 0;
  const remainders = values.map((value, index) => {
    const seat = Math.floor((value * 100) / total);
    shares[index] = seat;
    allocated += seat;
    return value * 100 - seat * total;
  });
  const order = values
    .map((_, index) => index)
    .sort((a, b) => remainders[b] - remainders[a] || a - b);
  for (let seat = 0; seat < 100 - allocated; seat += 1) {
    shares[order[seat]] += 1;
  }
  return shares;
}

function localSplits(
  payload: ActivityPayload,
  metadataValues: readonly string[],
  key: 'model' | 'task_type',
  measure: MeasureChoice,
): SplitEntry[] {
  const totals = new Map<string, number>();
  for (const row of payload.rows) {
    if (!VALID_DAY.test(row.day_local)) {
      continue;
    }
    const value = measure === 'tokens' ? row.input_tokens + row.output_tokens : row.prompt_count;
    totals.set(row[key], (totals.get(row[key]) ?? 0) + value);
  }
  const allowed = new Set(metadataValues);
  const names = [...totals.keys()]
    .filter(name => allowed.has(name))
    .sort((a, b) => (totals.get(b) as number) - (totals.get(a) as number) || (a < b ? -1 : a > b ? 1 : 0));
  const values = names.map(name => totals.get(name) as number);
  const shares = localShares(values);
  return names.map((name, index) => ({ name, value: values[index], sharePercent: shares[index] }));
}

const unitWordFor = (measure: MeasureChoice): string =>
  measure === 'tokens' ? TOKEN_UNIT : PROMPT_UNIT_PLURAL;

async function ready(payload: ActivityPayload): Promise<HTMLElement> {
  const expectedCalls = fetchMock.mock.calls.length + 1; // per-mount single GET
  servePayload(payload);
  const { container } = render(<ActivitySection />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(expectedCalls));
  await waitFor(() => expect(container.querySelectorAll('[data-day]')).toHaveLength(366));
  return container;
}

function splitBlocks(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('.activity-splits-block > .activity-split-block')];
}

function meterRows(block: HTMLElement): HTMLElement[] {
  return [...block.querySelectorAll<HTMLElement>('.activity-meter-row')];
}

describe('UI-1 — initial paint (radiogroup, split headings, loading pin)', () => {
  test('ready fixture: radiogroup “Measure” with Tokens checked, Prompts not', async () => {
    const container = await ready(fixturePayload());
    const group = within(container).getByRole('radiogroup', { name: MEASURE_LABEL });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map(radio => radio.textContent)).toEqual([MEASURE_TOKENS, MEASURE_PROMPTS]);
    expect(radios.map(radio => radio.getAttribute('aria-checked'))).toEqual(['true', 'false']);
  });

  test('ready fixture: h3 “Models” then “Task types” inside .activity-splits-block', async () => {
    const container = await ready(fixturePayload());
    const headings = [...container.querySelectorAll('.activity-splits-block h3')].map(
      heading => heading.textContent,
    );
    expect(headings).toEqual([SPLIT_MODELS, SPLIT_TASK_TYPES]);
  });

  test('loading: the section still carries exactly heading + intro + loading text', async () => {
    fetchMock.mockImplementation(() => new Promise<never>(() => undefined));
    const { container } = render(<ActivitySection />);
    const section = container.querySelector('section') as HTMLElement;
    // US-6's byte-pin, re-asserted here: the reserved measure/splits divs
    // hold no text while loading.
    expect(section.textContent).toBe(`${ACTIVITY_HEADING}${ACTIVITY_INTRO}${LOADING_TEXT}`);
  });
});

describe('UI-2 — switching to Prompts (click and arrow key)', () => {
  test('click: one request total, per-cell levels equal in-test prompt quartiles, status reads “Showing prompts”', async () => {
    const payload = splitsFixture();
    const container = await ready(payload);
    await userEvent.click(within(container).getByRole('radio', { name: MEASURE_PROMPTS }));
    expect(fetchMock).toHaveBeenCalledTimes(1); // AC-2: zero re-fetch

    const totals = dayTotals(payload, 'prompts');
    const q = quartilesOf([...totals.values()]);
    for (const cell of container.querySelectorAll<HTMLElement>('[data-day]')) {
      const day = cell.getAttribute('data-day') as string;
      const present = totals.has(day);
      expect(cell.getAttribute('data-level')).toBe(
        String(expectedLevel(present ? (totals.get(day) as number) : 0, !present, q, 'prompts')),
      );
    }
    const status = container.querySelector('[role="status"]');
    expect(status).not.toBeNull();
    expect((status as HTMLElement).textContent).toBe(SHOWING_PROMPTS);

    // prompt-derived meter figures on the leading model row (620 prompts, 30 %).
    const models = splitBlocks(container)[0] as HTMLElement;
    const firstAt = meterRows(models)[0]?.querySelector('.activity-sr-only');
    expect(firstAt?.textContent).toBe(`620 ${PROMPT_UNIT_PLURAL}, 30 percent`);
  });

  test('arrow key: ArrowRight on the checked radio switches with zero requests', async () => {
    const payload = splitsFixture();
    const container = await ready(payload);
    within(container).getByRole('radio', { name: MEASURE_TOKENS }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(within(container).getByRole('radio', { name: MEASURE_PROMPTS })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(document.activeElement).toBe(
      within(container).getByRole('radio', { name: MEASURE_PROMPTS }),
    );
    const status = container.querySelector('[role="status"]');
    expect((status as HTMLElement).textContent).toBe(SHOWING_PROMPTS);
  });

  test('clicking the already-selected radio is a no-op (no announcement, nothing changes)', async () => {
    const payload = splitsFixture();
    const container = await ready(payload);
    const before = [...container.querySelectorAll<HTMLElement>('[data-level]')].map(el =>
      el.getAttribute('data-level'),
    );
    await userEvent.click(within(container).getByRole('radio', { name: MEASURE_TOKENS }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')).toBeNull(); // never mounted
    const after = [...container.querySelectorAll<HTMLElement>('[data-level]')].map(el =>
      el.getAttribute('data-level'),
    );
    expect(after).toEqual(before);
  });
});

describe('UI-3 — splits over the 9-model fixture, both measures', () => {
  const cases: ReadonlyArray<{ measure: MeasureChoice; label: string }> = [
    { measure: 'tokens', label: 'Tokens' },
    { measure: 'prompts', label: 'Prompts' },
  ];

  for (const { measure, label } of cases) {
    test(`${label}: metadata ∩ rows enumeration, order, byte-exact figures, Σ shares = 100`, async () => {
      const payload = splitsFixture();
      const container = await ready(payload);
      if (measure === 'prompts') {
        await userEvent.click(within(container).getByRole('radio', { name: MEASURE_PROMPTS }));
      }
      const unit = unitWordFor(measure);
      const blocks = splitBlocks(container);
      const wants: ReadonlyArray<{ entries: SplitEntry[]; metadata: readonly string[]; key: 'model' | 'task_type' }> = [
        { entries: [], metadata: payload.metadata.models, key: 'model' },
        { entries: [], metadata: payload.metadata.taskTypes, key: 'task_type' },
      ];
      expect(blocks).toHaveLength(2);
      blocks.forEach((block, index) => {
        const want = localSplits(payload, wants[index].metadata, wants[index].key, measure);
        const rows = meterRows(block);
        expect(rows.map(row => row.querySelector('.activity-meter-name')?.textContent)).toEqual(
          want.map(entry => `${entry.name}: `),
        );
        rows.forEach((row, position) => {
          const entry = want[position] as SplitEntry;
          expect(row.querySelector('.activity-sr-only')?.textContent).toBe(
            `${formatCount(entry.value)} ${unit}, ${entry.sharePercent} percent`,
          );
          expect(row.querySelector('.activity-meter-bar > i')?.getAttribute('style')).toContain(
            `width: ${entry.sharePercent}%`,
          );
        });
        // visible + hidden together sum to exactly 100 (all entries are in DOM).
        expect(want.reduce((sum, entry) => sum + entry.sharePercent, 0)).toBe(100);
      });

      // Enumeration pins (models block): the metadata decoy never renders,
      // the brace-carrying name renders byte-verbatim as text.
      const modelsText = (blocks[0] as HTMLElement).textContent as string;
      expect(modelsText).not.toContain('example/Model-Z');
      expect(modelsText).toContain('example/Model-{I}');
    });
  }
});

describe('UI-4 — day_local is the only grouping authority', () => {
  test('the fixture straddles SGT midnight and figures ignore the UTC instant', async () => {
    // 2026-11-26T18:30Z is 2026-11-27 02:30 in Asia/Singapore (UTC date ≠
    // SGT date): any code deriving days from this instant misdates figures.
    expect(SPLITS_LAST_UPDATED.slice(0, 10)).toBe('2026-11-26');
    const sgtDate = new Date(Date.parse(SPLITS_LAST_UPDATED) + 8 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    expect(sgtDate).toBe('2026-11-27');

    // Behavioural half: shifting the UTC instant within the same SGT day
    // changes nothing in either split — figures key off day_local strings.
    const payloadA = splitsFixture();
    const containerA = await ready(payloadA);
    const textsA = splitBlocks(containerA).map(block => block.textContent);

    const payloadB = splitsFixture();
    payloadB.metadata.lastUpdated = '2026-11-26T20:59:00.000Z';
    const containerB = await ready(payloadB);
    expect(splitBlocks(containerB).map(block => block.textContent)).toEqual(textsA);
  });

  test('BR-4 source scan: measure.ts, splits.ts and intensity.ts contain no clock or locale calls', () => {
    for (const file of ['measure.ts', 'splits.ts', 'intensity.ts']) {
      const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
      expect(source).not.toMatch(/new Date\(/);
      expect(source).not.toContain('Intl.');
      expect(source).not.toContain('toLocaleString');
    }
  });
});

describe('UI-6 — marker scan, keyboard reachability, axe in both measures', () => {
  test('no MK- bait in either measure; one Tab stop per widget; zero axe violations', async () => {
    const payload = splitsFixture();
    const container = await ready(payload);

    // The bait exists in the payload but must never reach the DOM.
    expect(JSON.stringify(payload)).toContain(FIXTURE_MARKER);
    expect(container.innerHTML).not.toMatch(/MK-/);

    // Tab walk from the top of the section reaches the checked radio…
    let reached: Element | null = null;
    for (let hops = 0; hops < 60 && reached === null; hops += 1) {
      await userEvent.tab();
      const active = document.activeElement as HTMLElement | null;
      if (active?.getAttribute('role') === 'radio') {
        reached = active;
      }
    }
    expect(reached?.textContent).toBe(MEASURE_TOKENS); // roving: only checked is 0

    // …and the arrow-key switch keeps aria-checked tracking the selection.
    await userEvent.keyboard('{ArrowRight}');
    expect(within(container).getByRole('radio', { name: MEASURE_PROMPTS })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(container).getByRole('radio', { name: MEASURE_TOKENS })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(container.innerHTML).not.toMatch(/MK-/); // still clean under prompts

    // …and Tab reaches the models disclosure button with its accessible name.
    let disclosure: Element | null = null;
    for (let hops = 0; hops < 120 && disclosure === null; hops += 1) {
      await userEvent.tab();
      const active = document.activeElement as HTMLElement | null;
      if (active?.tagName === 'BUTTON' && active.textContent === showAllModels(9)) {
        disclosure = active;
      }
    }
    expect(disclosure).not.toBeNull();
    expect(disclosure?.getAttribute('aria-expanded')).toBe('false');

    // axe with no preview mounted, in both measures (AC-6/NFR-9).
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(within(container).getByRole('radio', { name: MEASURE_TOKENS }));
    expect(await axe(container)).toHaveNoViolations();
  });

  test('every split figure is exposed as text, not shading alone', async () => {
    const payload = splitsFixture();
    const container = await ready(payload);
    for (const block of splitBlocks(container)) {
      for (const row of meterRows(block)) {
        const name = row.querySelector('.activity-meter-name')?.textContent ?? '';
        const at = row.querySelector('.activity-sr-only')?.textContent ?? '';
        expect(name.trim().length).toBeGreaterThan(0);
        expect(/\d/.test(at)).toBe(true);
        expect(row.querySelector('[aria-hidden="true"] .activity-meter-bar, .activity-meter-bar[aria-hidden="true"]')).not.toBeNull();
      }
    }
  });
});
