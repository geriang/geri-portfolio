/**
 * US-12 Playwright suite (design Test-strategy E2E row): the keyboard-only
 * access and colour-independent table alternative. /activity is always
 * route-intercepted with the generated fixtures — fully offline and
 * deterministic (US-6/US-11 posture); the cache is seeded before app
 * scripts run like a return visit.
 *
 * Coverage (acceptance-criteria verification map):
 *  - AC-1/AC-2 (UI-1/UI-2/UI-8): the Tab/Shift-Tab/arrows-only walkthrough —
 *    every section control is reached as a tab stop with a non-empty
 *    accessible name and a visible focus ring, activation works, focus
 *    exits and returns, page.mouse/tap are NEVER called (spied), and the
 *    arrow sweep visits every drawn cell in day order with window.scrollY
 *    pinned at 0;
 *  - AC-3 (UI-3): opened-table rows diffed against the test-side payload;
 *  - AC-4 (UI-4): axe over the expanded section (vendored axe-core via
 *    addScriptTag — no remote script);
 *  - UI-9: the R-L row heights 44/48/123/127 px identical across the six
 *    sampled states at (width, pointer) tiers 1440/700/360.
 */
import { test, expect, type Browser, type Page } from '@playwright/test';
import {
  FIXTURE_DETAIL_DAY,
  FIXTURE_FROM_DAY,
  FIXTURE_GAP_DAY,
  FIXTURE_TO_DAY,
  emptyRowsFixture,
  fixturePayload,
  splitsFixture,
  stalePayloadFixture,
} from '../../src/components/activity/__fixtures__/activityFixture';
import { enumerateDays, weekdayOfYmd } from '../../src/components/activity/dayGrid';
import { formatCount, formatDayLabel } from '../../src/components/activity/dayDetails';
import { formatDateInText } from '../../src/components/activity/summaryStats';
import { activityCacheKey } from '../../src/components/activity/activityCache';
import { LEGEND_NONE } from '../../src/components/activity/activityCopy';
import { DATA_TABLE_ID } from '../../src/components/activity/ActivityDataTable';

const HOME_URL = 'http://localhost:3000';
const ACTIVITY_URL = 'http://localhost:8080/activity';
const CACHE_KEY = activityCacheKey();

const fixtureBody = (): string => JSON.stringify(fixturePayload());
const splitsBody = (): string => JSON.stringify(splitsFixture());
const emptyBody = (): string => JSON.stringify(emptyRowsFixture());
const staleBody = (): string => JSON.stringify(stalePayloadFixture());

async function mockActivity(page: Page, body = fixtureBody()): Promise<void> {
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({ contentType: 'application/json', body }),
  );
}

/**
 * UI-2 pin: wrap every Mouse input method so any pointer use is RECORDED
 * (the walkthrough asserts the log stays empty). Wrapping rather than
 * trusting discipline keeps the pin honest.
 */
function attachMouseSpy(page: Page): string[] {
  const calls: string[] = [];
  const names = ['click', 'dblclick', 'down', 'up', 'move', 'wheel'] as const;
  for (const name of names) {
    const original = page.mouse[name].bind(page.mouse) as (...args: unknown[]) => Promise<void>;
    (page.mouse as unknown as Record<string, unknown>)[name] = (...args: unknown[]): Promise<void> => {
      calls.push(name);
      return original(...args);
    };
  }
  // touch taps go through Page#tap (the Touchscreen path), not Mouse
  const originalTap = page.tap.bind(page) as (...args: unknown[]) => Promise<void>;
  (page as unknown as Record<string, unknown>).tap = (...args: unknown[]): Promise<void> => {
    calls.push('tap');
    return originalTap(...args);
  };
  return calls;
}

/** Request collector for the ADR-5 zero-request rule (fetched payload only). */
function attachRequestCollector(page: Page): string[] {
  const requests: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/activity')) {
      requests.push(request.url());
    }
  });
  return requests;
}

interface Stop {
  key: number;
  tag: string;
  id: string;
  cls: string;
  name: string;
  inSection: boolean;
  ring: string;
  ringWidth: string;
}

/**
 * Describe the focused node: expando identity for cycle detection,
 * accessible name (aria-label or text), and the LIVE computed outline —
 * Tab-fetched stops carry :focus-visible, so the ring is really sampled
 * while the control is focused.
 */
const focusInfo = (page: Page): Promise<Stop> =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null || el === document.body || el === document.documentElement) {
      return { key: -1, tag: 'BODY', id: '', cls: '', name: '', inSection: false, ring: 'none', ringWidth: '0px' };
    }
    const w = window as unknown as { __u12Walk?: number };
    if (el.dataset.u12Walk === undefined) {
      w.__u12Walk = (w.__u12Walk ?? 0) + 1;
      el.dataset.u12Walk = String(w.__u12Walk);
    }
    const cs = getComputedStyle(el);
    const labelled = el.getAttribute('aria-label') ?? '';
    return {
      key: Number(el.dataset.u12Walk),
      tag: el.tagName,
      id: el.id,
      cls: String(el.className ?? ''),
      name: labelled !== '' ? labelled : (el.textContent ?? '').trim(),
      inSection: el.closest('.activity-section') !== null,
      ring: cs.outlineStyle,
      ringWidth: cs.outlineWidth,
    };
  });

/**
 * Reset Chromium's sequential-focus-navigation start: blur alone keeps it
 * after the last-focused node (verified on the built export), so focus the
 * body itself through a temporary tabindex -1 — the next Tab then starts
 * at the top of the document.
 */
const resetTabStart = (page: Page): Promise<void> =>
  page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const body = document.body;
    body.setAttribute('tabindex', '-1');
    body.focus();
    body.removeAttribute('tabindex');
  });

/** Tab from the document start until the focus ring comes back around. */
async function collectTabStops(page: Page): Promise<Stop[]> {
  await resetTabStart(page);
  const stops: Stop[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < 120; i += 1) {
    await page.keyboard.press('Tab');
    const stop = await focusInfo(page);
    if (stop.key !== -1) {
      if (seen.has(stop.key)) break;
      seen.add(stop.key);
    }
    stops.push(stop);
  }
  return stops;
}

/** Stable identity for a stop: its id when it has one, else its first class. */
const identity = (stop: Stop): string => (stop.id !== '' ? stop.id : stop.cls.split(' ')[0]);

/** The section's tab stops, in document order. */
const sectionStops = (stops: Stop[]): Stop[] => stops.filter(stop => stop.inSection);

async function settle(page: Page): Promise<void> {
  await page.goto(HOME_URL);
  await expect(page.locator('[data-day]')).toHaveCount(366);
  await page.evaluate(() => document.fonts.ready);
}

/* ------------------------------------------------------------------ *
 * (a) AC-1/AC-2 — the full keyboard walkthrough on splitsFixture
 * (measure radios, grid cell, table toggle, table container, day-details
 * close, split disclosure — the complete section control set).
 * ------------------------------------------------------------------ */
test.describe('keyboard walkthrough @1440 fine', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('AC-1: every control is a named tab stop with a ring, activates, and focus exits and returns — mouse never used', async ({ page }) => {
    test.setTimeout(120_000);
    const mouseCalls = attachMouseSpy(page);
    const requests = attachRequestCollector(page);
    await mockActivity(page, splitsBody());
    await page.goto(HOME_URL);
    await expect(page.locator('[data-day]')).toHaveCount(366);
    await page.evaluate(() => document.fonts.ready);

    // --- cycle 1: default state (table collapsed, nothing pinned) ------
    const cycle1 = collectTabStops(page);
    // guard the cycle actually closed (never walked the full budget)
    expect((await cycle1).length).toBeLessThan(120);
    // US-10: the two filter selects join the section right after the
    // measure radio (the design's keyboard-table row: "verify, touch
    // only if red" — the selects are new legitimate tab stops).
    expect(sectionStops(await cycle1).map(identity)).toEqual([
      'activity-measure-radio', // radiogroup roving stop (checked radio)
      'activity-filter-model', // US-10 Model select
      'activity-filter-task', // US-10 Task type select
      'activity-cell', // grid roving stop (the last drawn day)
      'activity-table-toggle', // R-L disclosure
      'activity-split-more', // models split disclosure
    ]);
    for (const stop of sectionStops(await cycle1)) {
      expect(stop.name.length, `${stop.cls} has an accessible name`).toBeGreaterThan(0);
      expect(stop.ring, `${stop.cls} shows a focus ring`).not.toBe('none');
      expect(parseFloat(stop.ringWidth), `${stop.cls} ring width`).toBeGreaterThanOrEqual(2);
    }
    // focus exits the section: the stop after the last in-section one is out
    const stops1 = await cycle1;
    const lastInSection1 = stops1.map(s => s.inSection).lastIndexOf(true);
    expect(stops1.length).toBeGreaterThan(lastInSection1 + 1);
    expect(stops1[lastInSection1 + 1].inSection).toBe(false);

    // --- measure radio activates (radiogroup arrows, no request) --------
    const radios = page.locator('.activity-measure-radio');
    await radios.first().focus();
    await page.keyboard.press('ArrowRight');
    await expect(radios.nth(0)).toHaveAttribute('aria-checked', 'false');
    await expect(radios.nth(1)).toHaveAttribute('aria-checked', 'true');
    // the legend range lines follow the measure (both measures carry copy)
    const unitFor = async (unit: string): Promise<void> => {
      const texts = await page.locator('.activity-legend-range').allTextContents();
      expect(texts[0]).toBe(LEGEND_NONE);
      for (const line of texts.slice(1)) {
        expect(line.endsWith(` ${unit}`), line).toBe(true);
      }
    };
    await unitFor('prompts');
    await page.keyboard.press('ArrowLeft');
    await expect(radios.nth(0)).toHaveAttribute('aria-checked', 'true');
    await unitFor('tokens');

    // --- the cell pins with Enter; the close button joins the set -------
    const roving = page.locator('.activity-cell[tabindex="0"]');
    await expect(roving).toHaveCount(1);
    await roving.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.activity-panel')).toBeVisible();
    const cycle2 = sectionStops(await collectTabStops(page));
    expect(cycle2.map(identity)).toEqual([
      'activity-measure-radio',
      'activity-filter-model',
      'activity-filter-task',
      'activity-cell',
      'activity-table-toggle',
      'activity-panel-close', // pinned: the close control is now a tab stop
      'activity-split-more',
    ]);
    // Escape (pressed on the cell, where the visitor is) unpins and focus
    // stays on the cell (US-7 card handler)
    await roving.focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('.activity-panel-close')).toHaveClass(/activity-panel-close--idle/);
    const afterEscape = await focusInfo(page);
    expect(afterEscape.cls).toContain('activity-cell');

    // --- the toggle opens the table; focus stays on the toggle ----------
    const toggle = page.locator('.activity-table-toggle');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(`#${DATA_TABLE_ID}`)).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveAttribute('aria-controls', DATA_TABLE_ID);
    expect((await focusInfo(page)).cls).toContain('activity-table-toggle');
    const cycle3 = sectionStops(await collectTabStops(page));
    expect(cycle3.map(identity)).toEqual([
      'activity-measure-radio',
      'activity-filter-model',
      'activity-filter-task',
      'activity-cell',
      'activity-table-toggle',
      DATA_TABLE_ID, // the named scroll container becomes a tab stop
      'activity-split-more',
    ]);
    // Shift-Tab back out of the table: container → toggle → cell
    await page.focus(`#${DATA_TABLE_ID}`);
    await page.keyboard.press('Shift+Tab');
    expect((await focusInfo(page)).cls).toContain('activity-table-toggle');
    await page.keyboard.press('Shift+Tab');
    expect((await focusInfo(page)).cls).toContain('activity-cell');

    // --- the split disclosure activates; its viewport becomes a stop ----
    const disclosure = page.locator('.activity-split-more');
    await disclosure.focus();
    await page.keyboard.press('Enter');
    const viewport = page.locator('#activity-split-viewport-models');
    await expect(viewport).toHaveAttribute('tabindex', '0');
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    const cycle4 = sectionStops(await collectTabStops(page));
    expect(cycle4.map(identity)).toEqual([
      'activity-measure-radio',
      'activity-filter-model',
      'activity-filter-task',
      'activity-cell',
      'activity-table-toggle',
      DATA_TABLE_ID,
      'activity-split-viewport-models', // expanded viewport precedes its button
      'activity-split-more',
    ]);

    // --- collapsing returns focus to the toggle, never body -------------
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(`#${DATA_TABLE_ID}`)).toHaveCount(0);
    const afterCollapse = await focusInfo(page);
    expect(afterCollapse.cls).toContain('activity-table-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).not.toHaveAttribute('aria-controls');

    // --- the whole walkthrough stayed keyboard-only and request-pure ----
    expect(mouseCalls).toEqual([]);
    expect(requests).toHaveLength(1); // ADR-5: every flow used the fetched payload
  });
});

/* ------------------------------------------------------------------ *
 * (b) AC-1 (UI-1/UI-8) — the arrow sweep. Every drawn cell is focused
 * in ascending day_local order through the §6 key map only, with
 * window.scrollY pinned (movement keys never leak to page scroll), and
 * Enter pins the §6 facts.
 * ------------------------------------------------------------------ */
test.describe('arrow sweep @1440 fine', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('AC-1: arrows visit all 366 cells in day order; Enter pins the §6 facts; scrollY never moves', async ({ page }) => {
    test.setTimeout(240_000);
    const mouseCalls = attachMouseSpy(page);
    const requests = attachRequestCollector(page);
    await mockActivity(page);
    await settle(page);

    const days = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);
    expect(days).toHaveLength(366);
    const startWeekday = weekdayOfYmd(days[0]);
    const lastColumn = Math.floor((startWeekday + days.length - 1) / 7);

    // The 2 px reveal happens when Chromium scrolls a focused cell into
    // view the first time — pin the CONTRACT (movement keys never leak to
    // page scroll) by sampling the baseline once the grid sits fully in
    // the viewport, then requiring scrollY to stay identical per key.
    await page.evaluate(() => {
      document.querySelector('.activity-grid-block')?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });

    let baselineY = 0; // assigned once the roving cell is focused (see below)

    // one round trip per key: press, then read focus + page scroll together
    const press = async (key: string): Promise<string | null> => {
      await page.keyboard.press(key);
      const state = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return {
          day: el?.getAttribute('data-day') ?? null,
          scrollY: window.scrollY,
        };
      });
      expect(state.scrollY, `scrollY stays put through ${key}`).toBe(baselineY);
      return state.day;
    };

    // the roving stop is the last drawn day (AC-1's initial landing)
    const roving = page.locator('.activity-cell[tabindex="0"]');
    await expect(roving).toHaveCount(1);
    await expect(roving).toHaveAttribute('data-day', FIXTURE_TO_DAY);
    await roving.focus(); // Tab reachability is pinned in the walkthrough leg
    baselineY = await page.evaluate(() => window.scrollY);

    // Home to the column top, then walk back to the first column
    await press('Home');
    for (let column = 0; column < lastColumn; column += 1) {
      await press('ArrowLeft');
    }
    expect(await press('Home')).toBe(days[0]);

    // column-by-column sweep: Home to the column top, ArrowDown per cell
    const visits: (string | null)[] = [];
    for (let column = 0; column <= lastColumn; column += 1) {
      const lo = Math.max(7 * column - startWeekday, 0);
      const hi = Math.min(7 * (column + 1) - 1 - startWeekday, days.length - 1);
      visits.push(await press('Home'));
      for (let index = lo + 1; index <= hi; index += 1) {
        visits.push(await press('ArrowDown'));
      }
      if (column < lastColumn) {
        await press('ArrowRight');
      }
    }
    // every drawn cell, exactly once, in ascending day_local order
    expect(visits).toEqual(days);

    // Enter on the fixture's detail day pins the §6 facts: walk there with
    // ArrowLeft across columns, then ArrowUp/Down inside the column,
    // steering on the focus readout (press() proves scrollY on every key)
    const colOf = (index: number): number => Math.floor((startWeekday + index) / 7);
    const targetColumn = colOf(days.indexOf(FIXTURE_DETAIL_DAY));
    let focused: string | null = await page.evaluate(() =>
      (document.activeElement as HTMLElement).getAttribute('data-day'),
    );
    const idxOf = (day: string | null): number => (day === null ? -1 : days.indexOf(day));
    let guard = 0;
    while (idxOf(focused) !== -1 && colOf(idxOf(focused)) > targetColumn) {
      focused = await press('ArrowLeft');
      expect((guard += 1)).toBeLessThan(60);
    }
    while (focused !== FIXTURE_DETAIL_DAY) {
      const index = idxOf(focused);
      expect(index).toBeGreaterThanOrEqual(0);
      const row = (startWeekday + index) % 7;
      const targetRow = (startWeekday + days.indexOf(FIXTURE_DETAIL_DAY)) % 7;
      focused = await press(row > targetRow ? 'ArrowUp' : 'ArrowDown');
      expect((guard += 1)).toBeLessThan(70);
    }
    // the §6 cell name rides on the focused cell
    await expect(roving).toHaveAttribute('aria-label', new RegExp(`^${formatDayLabel(FIXTURE_DETAIL_DAY)}: `));
    await page.keyboard.press('Enter');
    const rows = fixturePayload().rows.filter(row => row.day_local === FIXTURE_DETAIL_DAY);
    expect(rows.length).toBeGreaterThan(0);
    await expect(page.locator('.activity-panel-date')).toHaveText(formatDayLabel(FIXTURE_DETAIL_DAY));
    await expect(page.locator('.activity-panel-value')).toHaveText([
      formatCount(rows.reduce((sum, row) => sum + row.input_tokens, 0)),
      formatCount(rows.reduce((sum, row) => sum + row.output_tokens, 0)),
      formatCount(rows.reduce((sum, row) => sum + row.prompt_count, 0)),
    ]);
    const models: string[] = [];
    const taskTypes: string[] = [];
    for (const row of rows) {
      if (!models.includes(row.model)) models.push(row.model);
      if (!taskTypes.includes(row.task_type)) taskTypes.push(row.task_type);
    }
    const listTexts = (await page.locator('.activity-panel-values').allTextContents()).join(' | ');
    expect(listTexts).toContain(models.join(', '));
    expect(listTexts).toContain(taskTypes.join(', '));
    // Escape unpins; the roving stop stays on the same cell
    await page.keyboard.press('Escape');
    await expect(page.locator('.activity-panel-close')).toHaveClass(/activity-panel-close--idle/);
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).getAttribute('data-day')))
      .toBe(FIXTURE_DETAIL_DAY);

    expect(mouseCalls).toEqual([]);
    expect(requests).toHaveLength(1); // zero requests through the whole sweep
    expect(await page.evaluate(() => window.scrollY)).toBe(baselineY);
  });
});

/* ------------------------------------------------------------------ *
 * (c) AC-3 (UI-3) — the opened table vs the payload. Opened through the
 * keyboard path; rows diffed against a test-side grouping.
 * ------------------------------------------------------------------ */
test.describe('table alternative @1440 fine', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('AC-3: rows equal the payload sums newest-first; empty days are absent; opening fires no request', async ({ page }) => {
    const mouseCalls = attachMouseSpy(page);
    const requests = attachRequestCollector(page);
    await mockActivity(page);
    await settle(page);

    await page.locator('.activity-table-toggle').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.activity-table')).toBeVisible();

    const rendered = await page.$$eval('.activity-table tbody tr', trs =>
      trs.map(tr => ({
        date: tr.querySelector('th')?.textContent ?? null,
        values: Array.from(tr.querySelectorAll('.activity-table-cell-value')).map(v => v.textContent),
      })),
    );

    // test-side grouping (never read from the DOM)
    interface Group {
      input: number;
      output: number;
      prompts: number;
      models: string[];
      taskTypes: string[];
      tools: string[];
    }
    const byDay = new Map<string, Group>();
    for (const row of fixturePayload().rows) {
      let group = byDay.get(row.day_local);
      if (group === undefined) {
        group = { input: 0, output: 0, prompts: 0, models: [], taskTypes: [], tools: [] };
        byDay.set(row.day_local, group);
      }
      group.input += row.input_tokens;
      group.output += row.output_tokens;
      group.prompts += row.prompt_count;
      for (const [list, value] of [[group.models, row.model], [group.taskTypes, row.task_type], [group.tools, row.tool]] as const) {
        if (!list.includes(value)) list.push(value);
      }
    }
    const expected = [...byDay.entries()]
      .sort(([a], [b]) => (a < b ? 1 : -1)) // newest first
      .map(([day, group]) => ({
        date: formatDateInText(day),
        values: [
          formatCount(group.input),
          formatCount(group.output),
          formatCount(group.prompts),
          group.models.join(', '),
          group.taskTypes.join(', '),
          group.tools.join(', '),
        ],
      }));
    expect(rendered).toEqual(expected);
    expect(expected.length).toBeGreaterThan(100);

    // empty range days (incl. the fixture's gap day) have no row
    const renderedDates = new Set(rendered.map(row => row.date));
    const emptyDays = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY).filter(day => !byDay.has(day));
    expect(emptyDays.length).toBeGreaterThanOrEqual(100);
    for (const day of emptyDays) {
      expect(renderedDates.has(formatDateInText(day)), day).toBe(false);
    }
    expect(renderedDates.has(formatDateInText(FIXTURE_GAP_DAY))).toBe(false);

    // the disclosure fired no request (ADR-5: fetched-payload derivations)
    expect(requests).toHaveLength(1);
    expect(mouseCalls.filter(call => call === 'click' || call === 'tap')).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * (d) AC-4 (UI-4) — axe over the expanded section. The vendored
 * axe-core is injected from the repo's own node_modules (addScriptTag,
 * no remote script, no new dependency).
 * ------------------------------------------------------------------ */
test.describe('axe @1440 fine', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('AC-4: splits + totals + table expanded — zero critical/serious violations', async ({ page }) => {
    test.setTimeout(120_000);
    await mockActivity(page, splitsBody());
    await settle(page);

    // expand everything the section can show: splits disclosures + table
    await expect(page.locator('.activity-split-more')).toHaveCount(1);
    await page.locator('.activity-split-more').click();
    await expect(page.locator('.activity-split-viewport--expanded')).toHaveCount(1);
    await expect(page.locator('.activity-tile')).toHaveCount(5); // totals expanded (always on)
    await page.locator('.activity-table-toggle').click();
    await expect(page.locator('.activity-table')).toBeVisible();
    await expect(page.locator('.activity-table tbody tr').first()).toBeVisible();

    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    const violations = await page.evaluate(async () => {
      const axeWindow = window as unknown as {
        axe: {
          run: (root: Element, options: object) => Promise<{
            violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
          }>;
        };
      };
      const section = document.querySelector('.activity-section');
      if (section === null) throw new Error('.activity-section has no node');
      const results = await axeWindow.axe.run(section, { resultTypes: ['violations'] });
      return results.violations.map(violation => ({
        id: violation.id,
        impact: violation.impact ?? 'unknown',
        targets: violation.nodes.slice(0, 3).map(node => node.target.join(' ')),
      }));
    });
    // the bar the story sets: zero critical/serious (recorded fully first)
    expect(violations.filter(v => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
    // and the strict record: nothing at any impact level
    expect(violations).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * (e) UI-9 — the R-L row heights are a fixed (width, pointer) pair,
 * identical across the six sampled states: loading (held route), live,
 * zero-data, offline (seeded cache), retrying-frozen, unavailable.
 * 44 px fine / 48 coarse from 768 px; 123/127 below.
 * ------------------------------------------------------------------ */
interface LegendSample {
  legend: number;
  grid: number;
  cardBottom: number;
}

async function sampleLegendGeometry(page: Page): Promise<LegendSample> {
  await page.evaluate(() => document.fonts.ready);
  const data = await page.evaluate(() => {
    const rect = (sel: string): { height: number; y: number } => {
      const el = document.querySelector(sel);
      if (el === null) throw new Error(`${sel} has no geometry`);
      const r = el.getBoundingClientRect();
      return { height: r.height, y: r.y + window.scrollY };
    };
    const legend = rect('.activity-legend-row');
    const grid = rect('.activity-grid-block');
    const card = rect('.activity-card');
    return { legend: legend.height, grid: grid.height, cardBottom: card.y + card.height };
  });
  expect(data.legend).toBeGreaterThan(0); // guard vacuous undefined-compares
  return data;
}

type LegendState = 'loading' | 'live' | 'zeroData' | 'offline' | 'retrying' | 'unavailable';

async function collectLegendGeometry(
  browser: Browser,
  options: { viewport: { width: number; height: number }; hasTouch?: boolean; isMobile?: boolean },
): Promise<Record<LegendState, LegendSample>> {
  const samples = {} as Record<LegendState, LegendSample>;

  // seeded context: loading, live, zero-data, offline, retrying-frozen
  const seeded = await browser.newContext(options);
  const page = await seeded.newPage();
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [CACHE_KEY, staleBody()],
  );

  let release!: (body: string) => void;
  const held = new Promise<string>(resolve => {
    release = resolve;
  });
  await page.route(ACTIVITY_URL, route => {
    void held.then(body => route.fulfill({ contentType: 'application/json', body }).catch(() => undefined));
  });
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
  samples.loading = await sampleLegendGeometry(page);

  release(fixtureBody());
  await expect(page.locator('[data-day]')).toHaveCount(366);
  samples.live = await sampleLegendGeometry(page);
  // opening the table is user-initiated growth BELOW the row: the R-L
  // row itself must not change height (and closing restores everything)
  await page.locator('.activity-table-toggle').click();
  await expect(page.locator('.activity-table')).toBeVisible();
  const openSample = await sampleLegendGeometry(page);
  expect(openSample.legend).toBe(samples.live.legend);
  await page.locator('.activity-table-toggle').click();
  await expect(page.locator('.activity-table')).toHaveCount(0);

  await page.unroute(ACTIVITY_URL);
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({ contentType: 'application/json', body: emptyBody() }).catch(() => undefined),
  );
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-tile')).toHaveCount(5);
  samples.zeroData = await sampleLegendGeometry(page);

  await page.unroute(ACTIVITY_URL);
  await page.route(ACTIVITY_URL, route => void route.abort().catch(() => undefined));
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-status-band--warning')).toBeVisible();
  samples.offline = await sampleLegendGeometry(page);

  // retrying-frozen: hold the Retry response while sampling
  await page.unroute(ACTIVITY_URL);
  let releaseRetry!: (body: string) => void;
  const retryHeld = new Promise<string>(resolve => {
    releaseRetry = resolve;
  });
  await page.route(ACTIVITY_URL, route => {
    void retryHeld.then(body => route.fulfill({ contentType: 'application/json', body }).catch(() => undefined));
  });
  await page.locator('.activity-retry').click();
  await expect(page.locator('.activity-retry')).toHaveAttribute('aria-busy', 'true');
  samples.retrying = await sampleLegendGeometry(page);
  releaseRetry(fixtureBody());
  await seeded.close();

  // fresh context (no storage at all): unavailable
  const bare = await browser.newContext(options);
  const page2 = await bare.newPage();
  await page2.route(ACTIVITY_URL, route => void route.abort().catch(() => undefined));
  await page2.goto(HOME_URL);
  await expect(page2.locator('.activity-notice')).toBeVisible();
  samples.unavailable = await sampleLegendGeometry(page2);
  await bare.close();

  return samples;
}

test.describe('UI-9 — R-L reserved heights identical across the six states', () => {
  const tiers = [
    { label: '1440 fine', options: { viewport: { width: 1440, height: 900 } }, legend: 44 },
    {
      label: '1440 coarse',
      options: { viewport: { width: 1440, height: 900 }, hasTouch: true, isMobile: true },
      legend: 48,
    },
    { label: '700 fine', options: { viewport: { width: 700, height: 900 } }, legend: 123 },
    {
      label: '360 coarse',
      options: { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true },
      legend: 127,
    },
  ];

  for (const tier of tiers) {
    test(`AC-2 no-shift ${tier.label}: R-L row ${tier.legend} px identical across all six states`, async ({ browser }) => {
      test.setTimeout(180_000);
      const samples = await collectLegendGeometry(browser, tier.options);
      const states = Object.keys(samples) as LegendState[];
      for (const state of states) {
        expect(samples[state].legend, `R-L height in state ${state}`).toBe(tier.legend);
        // the grid block above never moves (±0 against the loading sample)
        expect(samples[state].grid, `grid block in state ${state}`).toBe(samples.loading.grid);
        // …and neither does the card layout below (UI-9, ±0): every block
        // between keeps its reserved height in every state (the shipped
        // US-11 geometry gate asserts the same pin for the band)
        expect(samples[state].cardBottom, `card bottom in state ${state}`).toBe(samples.loading.cardBottom);
      }
    });
  }
});

/* ------------------------------------------------------------------ *
 * UI-8 — the arrow-movement keep-in-view. The scroll container starts
 * parked far right (last drawn day); walking left with the §6 key map
 * must keep each newly focused cell FULLY visible inside the container
 * (within the 2 px padding) by direct `scrollLeft` assignment, with the
 * page itself never scrolling and no animation under reduced motion.
 * This is the arrow-movement path (ActivityGrid keydown), not the US-7
 * pin effect the shipped activity.spec/day-details.spec park cases cover.
 * Sampled at 700 px fine — the narrowest FINE tier where the 53-week
 * grid genuinely overflows its container (at 1440 the card is wide
 * enough that scrollWidth − clientWidth is 0 and keep-in-view could
 * pass vacuously; below 700 the shipped coarse tiers take over).
 * ------------------------------------------------------------------ */
test.describe('UI-8 keep-in-view @700 fine (grid overflows the container)', () => {
  test.use({ viewport: { width: 700, height: 900 } });

  test('AC-1/AC-2: every arrow-focused cell lands fully visible in the container; scrollY fixed; reduced-motion identical', async ({ page }) => {
    test.setTimeout(120_000);
    const mouseCalls = attachMouseSpy(page);
    await mockActivity(page);
    await settle(page);

    const days = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);
    const startWeekday = weekdayOfYmd(days[0]);
    const lastColumn = Math.floor((startWeekday + days.length - 1) / 7);

    // park the grid fully in the viewport, then fix the scrollY baseline
    await page.evaluate(() => {
      document.querySelector('.activity-grid-block')?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    const roving = page.locator('.activity-cell[tabindex="0"]');
    await expect(roving).toHaveCount(1);
    await roving.focus();
    const baselineY = await page.evaluate(() => window.scrollY);

    // press one §6 key, then read focus + focus-visibility + scroll together
    const press = async (key: string): Promise<string | null> => {
      await page.keyboard.press(key);
      const state = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (el === null) throw new Error('nothing focused after key');
        const cont = el.closest('.activity-grid-scroll');
        if (cont === null) throw new Error('focused cell is not in the scroll container');
        const cr = cont.getBoundingClientRect();
        const er = el.getBoundingClientRect();
        return {
          day: el.getAttribute('data-day'),
          scrollY: window.scrollY,
          // fully visible inside the container within the 2 px padding
          fits: er.left >= cr.left - 2 && er.right <= cr.right + 2,
        };
      });
      expect(state.scrollY, `scrollY stays put through ${key}`).toBe(baselineY);
      expect(state.fits, `focused cell ${state.day} fully visible through ${key}`).toBe(true);
      return state.day;
    };

    // the container starts parked far right; the initial focused cell fits
    const parked = await page.evaluate(() => {
      const c = document.querySelector<HTMLElement>('.activity-grid-scroll');
      if (c === null) throw new Error('no scroll container');
      return { left: c.scrollLeft, max: c.scrollWidth - c.clientWidth };
    });
    expect(Math.abs(parked.left - parked.max)).toBeLessThanOrEqual(1);
    expect(parked.max - parked.left).toBeGreaterThanOrEqual(0);
    // it really scrolls sideways (else keep-in-view is vacuous)
    expect(parked.max).toBeGreaterThan(0);

    // Home to the column top, walk back to the FIRST column: each focused
    // cell must arrive fully visible (keep-in-view assignment per press).
    await press('Home');
    for (let column = 0; column < lastColumn; column += 1) {
      expect(await press('ArrowLeft')).not.toBeNull();
    }
    // we are on the first column now, its top cell fully visible (fits above)
    // walk back to the right likewise (ArrowRight), same invariant
    for (let column = 0; column < lastColumn; column += 1) {
      expect(await press('ArrowRight')).not.toBeNull();
    }
    expect(mouseCalls.filter(c => c === 'click' || c === 'tap' || c === 'down')).toEqual([]);
  });

  test('AC-1 keep-in-view is animation-free under prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockActivity(page);
    await settle(page);
    // the shipped US-6 motion gate proves the pulse-off here; the keep-in-view
    // assignment is a direct scrollLeft write (never scroll()/smooth), so the
    // computed scroll behaviour of the container must be `auto`, never smooth.
    const behavior = await page
      .locator('.activity-grid-scroll')
      .evaluate(el => getComputedStyle(el).scrollBehavior);
    expect(behavior).toBe('auto');
  });
});

/* ------------------------------------------------------------------ *
 * UI-2 — the offline band Retry (the "band Retry when present" control
 * the walkthrough's live-state legs cannot reach): the warning band
 * (StatusBand) carries the shared ActivityRetryButton, and it must be a
 * keyboard tab stop with a ring and a non-empty name, operable with
 * Enter. (Shipped US-11 owns Retry's fetch-policy behaviour; this leg
 * only pins it is keyboard-reachable and operable.)
 * ------------------------------------------------------------------ */
test.describe('band Retry keyboard @1440 fine (offline)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('AC-2: the warning band Retry control is a named tab stop with a ring and activates on Enter', async ({ page }) => {
    const mouseCalls = attachMouseSpy(page);
    // return visit: a seeded cache + an aborting route → the warning band
    // (the state where the Retry lives INSIDE .activity-status-band)
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key, value),
      [CACHE_KEY, staleBody()],
    );
    let requests = 0;
    await page.route(ACTIVITY_URL, route => {
      requests += 1;
      void route.abort('failed').catch(() => undefined);
    });
    await page.goto(HOME_URL);
    await expect(page.locator('.activity-status-band--warning')).toBeVisible();
    const retry = page.locator('.activity-status-band .activity-retry');
    await expect(retry).toBeVisible();

    // Tab from the document start until Retry is the focused control
    await resetTabStart(page);
    let reachedRetry = false;
    let ring = 'none';
    let ringWidth = '0px';
    let name = '';
    for (let i = 0; i < 120; i += 1) {
      await page.keyboard.press('Tab');
      const stop = await focusInfo(page);
      if (stop.cls.includes('activity-retry')) {
        reachedRetry = true;
        ring = stop.ring;
        ringWidth = stop.ringWidth;
        name = stop.name;
        break;
      }
      if (stop.key !== -1 && stop.tag === 'BODY') break;
    }
    expect(reachedRetry, 'Retry is reachable by Tab alone').toBe(true);
    expect(name.length, 'Retry has an accessible name').toBeGreaterThan(0);
    expect(ring, 'Retry shows a focus ring').not.toBe('none');
    expect(parseFloat(ringWidth), 'Retry ring width ≥ 2 px').toBeGreaterThanOrEqual(2);

    // Enter activates it (fires the section request path again)
    const before = requests;
    await page.keyboard.press('Enter');
    await expect
      .poll(() => requests, { timeout: 5_000 })
      .toBeGreaterThan(before);
    expect(mouseCalls.filter(c => c === 'click' || c === 'tap')).toEqual([]);
  });
});
