/**
 * US-8 task 6: RTL suite for the totals/streaks block (AC-1..AC-5 component
 * halves). ActivitySection is rendered with global.fetch mocked (jsdom
 * ships none) and the single fixtures module is the only payload source.
 *
 * Every displayed figure is compared against a value recomputed IN THIS
 * FILE from the same payload rows — independent re-implementations of the
 * US-8 screen's approved rules (sums, day_local streak walk, static-table
 * date labels, short-form rounding) rather than calls into summaryStats,
 * so a bug in the module cannot vouch for itself. jsdom has no layout:
 * height/geometry assertions live in the Playwright suite.
 */
import { render, screen, waitFor, act } from '@testing-library/react';
import ActivitySection from '../ActivitySection';
import { formatCount } from '../dayDetails';
import { todayInTimeZone } from '../dayGrid';
import {
  emptyRowsFixture,
  FIXTURE_FROM_DAY,
  FIXTURE_TO_DAY,
  fixturePayload,
  STREAK_PATTERNS,
  streakPatternFixture,
} from '../__fixtures__/activityFixture';
import {
  STREAK_UNIT_PLURAL,
  STREAK_UNIT_SINGULAR,
  TILE_CURRENT_STREAK,
  TILE_INPUT,
  TILE_LONGEST_STREAK,
  TILE_OUTPUT,
  TILE_PROMPTS,
} from '../activityCopy';
import type { ActivityGroupRow, ActivityPayload } from '../activityTypes';

process.env.NEXT_PUBLIC_API_URL = 'http://api.test';

let fetchMock: jest.Mock;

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

/* ------------------------------------------------------------------ *
 * Test-side authorities (re-implemented from the screen/§9 rules).
 * ------------------------------------------------------------------ */

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Inclusive day list via test-side UTC arithmetic (never the module). */
function daySpan(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** '2026-11-27' → '27 Nov 2026' from the static table (screen "in text"). */
const dateInText = (day: string): string =>
  `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

/** The screen Content-table short form, recomputed here. */
function expectedShort(n: number): string {
  if (n < 10_000) return formatCount(n); // dayDetails: full commas (shared authority)
  if (n < 1_000_000) {
    const tenths = Math.round(n / 100);
    if (tenths >= 10_000) return '1M';
    const whole = Math.floor(tenths / 10);
    const digit = tenths % 10;
    return digit === 0 ? `${whole}k` : `${whole}.${digit}k`;
  }
  const hundredths = Math.round(n / 10_000);
  const whole = Math.floor(hundredths / 100);
  const fraction = hundredths % 100;
  if (fraction === 0) return `${whole}M`;
  if (fraction % 10 === 0) return `${whole}.${fraction / 10}M`;
  return `${whole}.${String(fraction).padStart(2, '0')}M`;
}

/** The AC-2 streak rule over day_local sums, recomputed here. */
function expectedStreaks(
  rows: readonly ActivityGroupRow[],
  from: string,
  to: string,
  asOf: string | null,
): { current: number; longest: number } {
  const prompts = new Map<string, number>();
  for (const r of rows) {
    prompts.set(r.day_local, (prompts.get(r.day_local) ?? 0) + r.prompt_count);
  }
  const used = (d: string): boolean => (prompts.get(d) ?? 0) > 0;
  const days = daySpan(from, to);
  let longest = 0;
  let run = 0;
  for (const d of days) {
    run = used(d) ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  const cutoff = asOf ?? to;
  let anchor = -1;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    if (days[i] <= cutoff && used(days[i])) {
      anchor = i;
      break;
    }
  }
  let current = 0;
  if (anchor >= 0) {
    current = 1;
    for (let i = anchor - 1; i >= 0 && used(days[i]); i -= 1) current += 1;
  }
  return { current, longest };
}

/* ------------------------------------------------------------------ *
 * DOM access helpers.
 * ------------------------------------------------------------------ */

const block = (container: HTMLElement): HTMLElement | null =>
  container.querySelector('.activity-totals-block');

const tiles = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('.activity-tile'));

async function renderReady(payload: ActivityPayload): Promise<HTMLElement> {
  const view = render(<ActivitySection />);
  await waitFor(() => expect(tiles(view.container)).toHaveLength(5));
  return view.container;
}

const labelOf = (tile: HTMLElement): string =>
  (tile.querySelector('.activity-tile-label') as HTMLElement).textContent as string;

/** Visible (aria-hidden) short span, or the direct text for streak tiles. */
const visibleTextOf = (tile: HTMLElement): string => {
  const value = tile.querySelector('.activity-tile-value') as HTMLElement;
  const short = value.querySelector('[aria-hidden="true"]');
  return (short ?? value).textContent as string;
};

const hiddenFigureOf = (tile: HTMLElement): string | null => {
  const hidden = tile.querySelector('.activity-sr-only');
  return hidden === null ? null : (hidden.textContent as string);
};

const headingOf = (container: HTMLElement): string =>
  (container.querySelector('.activity-totals-heading') as HTMLElement).textContent as string;

/* ------------------------------------------------------------------ *
 * (a) AC-1 — fixture totals + applied period naming.
 * ------------------------------------------------------------------ */
describe('AC-1/UI-1: fixture totals and applied period', () => {
  test('tiles equal sums recomputed in-test; heading names metadata from/to, never wall clock', async () => {
    servePayload(fixturePayload());
    const container = await renderReady(fixturePayload());

    const rows = fixturePayload().rows;
    const sums = {
      input: rows.reduce((s, r) => s + r.input_tokens, 0),
      output: rows.reduce((s, r) => s + r.output_tokens, 0),
      prompts: rows.reduce((s, r) => s + r.prompt_count, 0),
    };
    expect(sums.input).toBeGreaterThan(0);
    expect(sums.output).toBeGreaterThan(0);
    expect(sums.prompts).toBeGreaterThan(0);

    const [input, output, prompts, current, longest] = tiles(container);
    expect([labelOf(input), labelOf(output), labelOf(prompts), labelOf(current), labelOf(longest)]).toEqual([
      TILE_INPUT,
      TILE_OUTPUT,
      TILE_PROMPTS,
      TILE_CURRENT_STREAK,
      TILE_LONGEST_STREAK,
    ]);
    expect(visibleTextOf(input)).toBe(expectedShort(sums.input));
    expect(visibleTextOf(output)).toBe(expectedShort(sums.output));
    expect(visibleTextOf(prompts)).toBe(expectedShort(sums.prompts));
    expect(hiddenFigureOf(input)).toBe(formatCount(sums.input));
    expect(hiddenFigureOf(output)).toBe(formatCount(sums.output));
    expect(hiddenFigureOf(prompts)).toBe(formatCount(sums.prompts));

    // Streaks too: the fixture's recent run is recomputed day_local-side here.
    // (Anchoring at the last used day equals the asOf rule only while the
    // fixture's asOfDate is its to-day — the guard keeps that honest.)
    expect(fixturePayload().metadata.asOfDate).toBe(FIXTURE_TO_DAY);
    const streaks = expectedStreaks(rows, FIXTURE_FROM_DAY, FIXTURE_TO_DAY, FIXTURE_TO_DAY);
    expect(streaks.current).toBeGreaterThan(1);
    expect(visibleTextOf(current)).toBe(`${streaks.current} ${streaks.current === 1 ? STREAK_UNIT_SINGULAR : STREAK_UNIT_PLURAL}`);
    expect(visibleTextOf(longest)).toBe(`${streaks.longest} ${streaks.longest === 1 ? STREAK_UNIT_SINGULAR : STREAK_UNIT_PLURAL}`);

    // Heading names the payload's applied from/to — byte-exact, static-table.
    expect(headingOf(container)).toBe(
      `${formatCount(sums.prompts)} prompts from ${dateInText(FIXTURE_FROM_DAY)} to ${dateInText(FIXTURE_TO_DAY)}`,
    );
    // Never wall-clock: today's own SGT date must not appear in the heading.
    const today = todayInTimeZone(new Date());
    expect(headingOf(container)).not.toContain(dateInText(today));
  });
});

/* ------------------------------------------------------------------ *
 * (b) AC-2 — the four shared streak patterns + a hand-built single-day
 * pattern for the `1 day` singular (screen Content table).
 * ------------------------------------------------------------------ */
describe('AC-2/UI-2: streak patterns', () => {
  const SINGLE_DAY = {
    name: 'single-day',
    usedDays: ['2026-03-17'],
    bounds: { from: '2026-03-01', to: '2026-03-31', asOfDate: '2026-03-31' },
    current: 1,
    longest: 1,
  };

  for (const pattern of [...STREAK_PATTERNS, SINGLE_DAY]) {
    test(`${pattern.name} → current "${pattern.current} ${pattern.current === 1 ? 'day' : 'days'}", longest "${pattern.longest} ${pattern.longest === 1 ? 'day' : 'days'}"`, async () => {
      servePayload(streakPatternFixture(pattern.name, pattern.usedDays, pattern.bounds));
      const container = await renderReady(streakPatternFixture(pattern.name, pattern.usedDays, pattern.bounds));

      // The test's own recompute confirms the pattern table stays honest.
      const rows = streakPatternFixture(pattern.name, pattern.usedDays, pattern.bounds).rows;
      expect(expectedStreaks(rows, pattern.bounds.from, pattern.bounds.to, pattern.bounds.asOfDate)).toEqual({
        current: pattern.current,
        longest: pattern.longest,
      });

      const [, , , current, longest] = tiles(container);
      expect(visibleTextOf(current)).toBe(
        `${pattern.current} ${pattern.current === 1 ? STREAK_UNIT_SINGULAR : STREAK_UNIT_PLURAL}`,
      );
      expect(visibleTextOf(longest)).toBe(
        `${pattern.longest} ${pattern.longest === 1 ? STREAK_UNIT_SINGULAR : STREAK_UNIT_PLURAL}`,
      );
    });
  }
});

/* ------------------------------------------------------------------ *
 * (c) AC-3 — day_local is the only day authority.
 * ------------------------------------------------------------------ */
describe('AC-3/UI-3: day_local-based figures survive timestamp reinterpretation', () => {
  test('a leap-straddling run stays day_local-adjacent under row-order reversal', async () => {
    // Feb 2028 is the leap month: any code that re-derived days from a
    // UTC-midnight Date in a shifted timezone would break the adjacency
    // 28 Feb → 29 Feb → 1 Mar; day_local strings cannot drift. Row order
    // is reversed deterministically — grouping authority, not iteration
    // order, decides membership (the BR-4 source scan in
    // summaryStats.test.ts pins the "never re-parses timestamps" half).
    const bounds = { from: '2028-02-20', to: '2028-03-01', asOfDate: '2028-03-01' };
    const usedDays = ['2028-02-26', '2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01'];
    const payload = streakPatternFixture('leap-straddle', usedDays, bounds);
    payload.rows.reverse();
    servePayload(payload);
    const container = await renderReady(payload);

    const [, , , current, longest] = tiles(container);
    expect(visibleTextOf(current)).toBe('5 days');
    expect(visibleTextOf(longest)).toBe('5 days');
    // The heading prompt count equals the full row sum computed here.
    const prompts = payload.rows.reduce((s, r) => s + r.prompt_count, 0);
    expect(headingOf(container)).toBe(`${formatCount(prompts)} prompts from 20 Feb 2028 to 1 Mar 2028`);
  });
});

/* ------------------------------------------------------------------ *
 * (d) AC-4 — the empty payload answers with full zeros.
 * ------------------------------------------------------------------ */
describe('AC-4/UI-4: empty rows render the literal zero state', () => {
  test('0 / 0 / 0 + 0 days / 0 days, block present, nothing blank or NaN', async () => {
    servePayload(emptyRowsFixture());
    const container = await renderReady(emptyRowsFixture());

    const totalsBlock = block(container);
    expect(totalsBlock).not.toBeNull();
    expect(tiles(container)).toHaveLength(5);
    const values = tiles(container).map(visibleTextOf);
    expect(values).toEqual(['0', '0', '0', '0 days', '0 days']);
    for (const tile of tiles(container).slice(0, 3)) {
      expect(hiddenFigureOf(tile)).toBe('0');
    }
    expect(headingOf(container)).toBe(
      `0 prompts from ${dateInText(FIXTURE_FROM_DAY)} to ${dateInText(FIXTURE_TO_DAY)}`,
    );
    const text = (totalsBlock as HTMLElement).textContent as string;
    expect(text).not.toMatch(/NaN|undefined|null|–/);
  });
});

/* ------------------------------------------------------------------ *
 * (e) AC-5 — full figures reach assistive tech, visible text is short.
 * ------------------------------------------------------------------ */
describe('AC-5/UI-5: short visible figures with unabbreviated accessible text', () => {
  test('totals tiles hide the short span and expose formatCount fully', async () => {
    servePayload(fixturePayload());
    const container = await renderReady(fixturePayload());

    const rows = fixturePayload().rows;
    const sums = [
      rows.reduce((s, r) => s + r.input_tokens, 0),
      rows.reduce((s, r) => s + r.output_tokens, 0),
      rows.reduce((s, r) => s + r.prompt_count, 0),
    ];
    const figureTiles = tiles(container).slice(0, 3);
    for (const [i, tile] of figureTiles.entries()) {
      const value = tile.querySelector('.activity-tile-value') as HTMLElement;
      const shortSpan = value.querySelector('[aria-hidden="true"]') as HTMLElement;
      expect(shortSpan).not.toBeNull();
      expect(shortSpan.textContent).toBe(expectedShort(sums[i]));
      expect(screen.getAllByText(formatCount(sums[i])).length).toBeGreaterThanOrEqual(1);
      // the accessible text of the tile is label + full figure: everything
      // inside the value span EXCEPT the aria-hidden short form
      const atText = Array.from(value.childNodes)
        .filter(node => !(node instanceof HTMLElement && node.getAttribute('aria-hidden') === 'true'))
        .map(node => node.textContent ?? '')
        .join('');
      expect(atText).toBe(formatCount(sums[i]));
    }
  });
});

/* ------------------------------------------------------------------ *
 * (f) displayed text ⊆ approved label/value set.
 * ------------------------------------------------------------------ */
describe('displayed text allow-list', () => {
  test('the totals block textContent is exactly heading + label/figure strings', async () => {
    const payload = fixturePayload();
    servePayload(payload);
    const container = await renderReady(payload);

    const rows = payload.rows;
    const sums = {
      input: rows.reduce((s, r) => s + r.input_tokens, 0),
      output: rows.reduce((s, r) => s + r.output_tokens, 0),
      prompts: rows.reduce((s, r) => s + r.prompt_count, 0),
    };
    expect(fixturePayload().metadata.asOfDate).toBe(FIXTURE_TO_DAY); // asOf ≡ to (guard)
    const streaks = expectedStreaks(rows, FIXTURE_FROM_DAY, FIXTURE_TO_DAY, FIXTURE_TO_DAY);
    const streakText = (n: number): string =>
      `${n} ${n === 1 ? STREAK_UNIT_SINGULAR : STREAK_UNIT_PLURAL}`;
    const expected =
      `${formatCount(sums.prompts)} prompts from ${dateInText(FIXTURE_FROM_DAY)} to ${dateInText(FIXTURE_TO_DAY)}` +
      TILE_INPUT + expectedShort(sums.input) + formatCount(sums.input) +
      TILE_OUTPUT + expectedShort(sums.output) + formatCount(sums.output) +
      TILE_PROMPTS + expectedShort(sums.prompts) + formatCount(sums.prompts) +
      TILE_CURRENT_STREAK + streakText(streaks.current) +
      TILE_LONGEST_STREAK + streakText(streaks.longest);
    expect((block(container) as HTMLElement).textContent).toBe(expected);
    // structure: one ul with exactly five li tiles
    const list = (block(container) as HTMLElement).querySelector('ul.activity-tiles');
    expect(list).not.toBeNull();
    expect(list?.querySelectorAll('li.activity-tile')).toHaveLength(5);
  });
});

/* ------------------------------------------------------------------ *
 * UI-7 (loading half): the reserved block carries no text while pending.
 * ------------------------------------------------------------------ */
describe('UI-7: loading renders nothing inside the reserved block', () => {
  test('block present, empty, while the fetch is pending', async () => {
    let release: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise(resolve => {
          release = resolve;
        }),
    );
    const { container } = render(<ActivitySection />);

    const totalsBlock = block(container);
    expect(totalsBlock).not.toBeNull();
    expect(totalsBlock?.textContent).toBe('');
    expect(tiles(container)).toHaveLength(0);

    await act(async () => {
      release?.({ ok: false, status: 503, json: async () => ({}) });
    });
  });
});
