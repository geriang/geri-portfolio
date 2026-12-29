/**
 * US-10 Playwright suite (design Test-strategy E2E row): the client-side
 * model + task-type filters at the browser level. /activity is always
 * route-intercepted with the generated fixtures — fully offline and
 * deterministic (US-6/US-11/US-12 posture); the cache is seeded before
 * app scripts run like a return visit.
 *
 * Coverage (acceptance-criteria verification map):
 *  - AC-5 posture (UI-…): the request collector stays at ONE GET across
 *    every filter session (the fetch happens once per mount);
 *  - UI-13: the R-F/R-C reserved heights (69/73, 150/158 and 44/48,
 *    76/100 px) identical across loading, ready, one filter, both
 *    filters and zero payload at (width, pointer) tiers, with the card
 *    bottom pinned (±0) — and the no-match state adding EXACTLY the
 *    screen's growth (+80/+84 px ≥ 640 px, +109/+113 px below) as the
 *    US-12 table-open precedent;
 *  - UI-11: the keyboard-only walkthrough — after the measure radio the
 *    Tab order is Model select → Task type select → chip x → chip x →
 *    Clear filters, every stop named with a visible ring, Enter/Space
 *    activate, focus exits the section in both directions and never
 *    lands on body (mouse never used — spied);
 *  - UI-12: axe (vendored axe-core via addScriptTag) with filters
 *    active + the MK- marker scan of the filtered render.
 */
import { test, expect, type Browser, type Page } from '@playwright/test';
import {
  emptyRowsFixture,
  filterFixture,
  stalePayloadFixture,
} from '../../src/components/activity/__fixtures__/activityFixture';
import type { ActivityGroupRow } from '../../src/components/activity/activityTypes';
import { activityCacheKey } from '../../src/components/activity/activityCache';

const HOME_URL = 'http://localhost:3000';
const ACTIVITY_URL = 'http://localhost:8080/activity';
const CACHE_KEY = activityCacheKey();

const filterBody = (): string => JSON.stringify(filterFixture());
const emptyBody = (): string => JSON.stringify(emptyRowsFixture());
const staleBody = (): string => JSON.stringify(stalePayloadFixture());

async function mockActivity(page: Page, body = filterBody()): Promise<void> {
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({ contentType: 'application/json', body }),
  );
}

/** Pointer-use recorder (the US-12 pin: wrapping, not discipline). */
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
  const originalTap = page.tap.bind(page) as (...args: unknown[]) => Promise<void>;
  (page as unknown as Record<string, unknown>).tap = (...args: unknown[]): Promise<void> => {
    calls.push('tap');
    return originalTap(...args);
  };
  return calls;
}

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

const focusInfo = (page: Page): Promise<Stop> =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null || el === document.body || el === document.documentElement) {
      return { key: -1, tag: 'BODY', id: '', cls: '', name: '', inSection: false, ring: 'none', ringWidth: '0px' };
    }
    const w = window as unknown as { __u10Walk?: number };
    if (el.dataset.u10Walk === undefined) {
      w.__u10Walk = (w.__u10Walk ?? 0) + 1;
      el.dataset.u10Walk = String(w.__u10Walk);
    }
    const cs = getComputedStyle(el);
    const labelled = el.getAttribute('aria-label') ?? '';
    return {
      key: Number(el.dataset.u10Walk),
      tag: el.tagName,
      id: el.id,
      cls: String(el.className ?? ''),
      name: labelled !== '' ? labelled : (el.textContent ?? '').trim(),
      inSection: el.closest('.activity-section') !== null,
      ring: cs.outlineStyle,
      ringWidth: cs.outlineWidth,
    };
  });

const resetTabStart = (page: Page): Promise<void> =>
  page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const body = document.body;
    body.setAttribute('tabindex', '-1');
    body.focus();
    body.removeAttribute('tabindex');
  });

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

const identity = (stop: Stop): string => (stop.id !== '' ? stop.id : stop.cls.split(' ')[0]);

const sectionStops = (stops: Stop[]): Stop[] => stops.filter(stop => stop.inSection);

async function settle(page: Page): Promise<void> {
  await page.goto(HOME_URL);
  await expect(page.locator('[data-day]')).toHaveCount(366);
  await page.evaluate(() => document.fonts.ready);
}

/* ---------------- test-side filter reference maths ------------------ *
 * AC-3's independence rule, e2e edition: the announcement strings below
 * are composed from the fixture rows by these plain loops — the suite
 * never imports a production helper to build an expected value.
 * ------------------------------------------------------------------- */

const ROWS = filterFixture().rows;

function refStats(rows: readonly ActivityGroupRow[]): { days: number; figure: number } {
  const days = new Set<string>();
  let figure = 0;
  for (const r of rows) {
    days.add(r.day_local);
    figure += r.input_tokens + r.output_tokens;
  }
  return { days: days.size, figure };
}

/** Thousands grouping (test-side, no locale machinery — 18400 → 18,400). */
function fmtNum(n: number): string {
  const s = String(n);
  const groups: string[] = [];
  let end = s.length;
  while (end > 3) {
    groups.unshift(s.slice(end - 3, end));
    end -= 3;
  }
  groups.unshift(s.slice(0, end));
  return groups.join(',');
}

const grouped = (days: number, figure: number): string =>
  `${fmtNum(days)} ${days === 1 ? 'active day' : 'active days'}, ${fmtNum(figure)}`;

const refOn = (dim: string, rows: readonly ActivityGroupRow[]): string => {
  const s = refStats(rows);
  return `${dim} filter on: ${grouped(s.days, s.figure)} tokens`;
};
const refCleared = (dim: string, rows: readonly ActivityGroupRow[]): string => {
  const s = refStats(rows);
  return `${dim} filter cleared: ${grouped(s.days, s.figure)} tokens`;
};
const refClearedAll = (rows: readonly ActivityGroupRow[]): string => {
  const s = refStats(rows);
  return `Filters cleared: ${grouped(s.days, s.figure)} tokens`;
};

const MODEL_A = 'example/Model-A';
const MODEL_B = 'example/Model-B';
const CODING = 'Coding/implementation';
const byBoth = (m: string | null, t: string | null): ActivityGroupRow[] =>
  ROWS.filter(r => (m === null || r.model === m) && (t === null || r.task_type === t));
const byModel = (m: string | null): ActivityGroupRow[] => byBoth(m, null);

const region = (page: Page): ReturnType<Page['locator']> => page.locator('p[role="status"]');

async function expectRegion(page: Page, text: string): Promise<void> {
  await expect(region(page)).toHaveText(text);
}

async function pickModel(page: Page, value: string | null): Promise<void> {
  await page.selectOption('#activity-filter-model', value ?? '');
}
async function pickTask(page: Page, value: string | null): Promise<void> {
  await page.selectOption('#activity-filter-task', value ?? '');
}

/* ------------------------------------------------------------------ *
 * UI-13 — R-F/R-C reserved heights and the no-match growth delta,
 * per (width, pointer) band, across the six sampled states.
 * ------------------------------------------------------------------ */

interface FilterSample {
  filterBlock: number;
  chipBand: number;
  cardBottom: number;
}

async function sampleFilterGeometry(page: Page): Promise<FilterSample> {
  await page.evaluate(() => document.fonts.ready);
  const data = await page.evaluate(() => {
    const rect = (sel: string): { height: number; y: number } => {
      const el = document.querySelector(sel);
      if (el === null) throw new Error(`${sel} has no geometry`);
      const r = el.getBoundingClientRect();
      return { height: r.height, y: r.y + window.scrollY };
    };
    const block = rect('.activity-filter-block');
    const band = rect('.activity-chip-band');
    const card = rect('.activity-card');
    return { filterBlock: block.height, chipBand: band.height, cardBottom: card.y + card.height };
  });
  expect(data.filterBlock).toBeGreaterThan(0);
  expect(data.chipBand).toBeGreaterThan(0);
  return data;
}

type FilterState = 'loading' | 'ready' | 'oneFilter' | 'bothFilters' | 'noMatch' | 'zeroPayload';

interface GeometryTier {
  label: string;
  options: { viewport: { width: number; height: number }; hasTouch?: boolean; isMobile?: boolean };
  filterBlock: number;
  chipBand: number;
  growth: number;
}

async function collectFilterGeometry(
  browser: Browser,
  tier: GeometryTier,
): Promise<Record<FilterState, FilterSample>> {
  const samples = {} as Record<FilterState, FilterSample>;

  const seeded = await browser.newContext(tier.options);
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
  samples.loading = await sampleFilterGeometry(page);

  release(filterBody());
  await expect(page.locator('[data-day]')).toHaveCount(366);
  samples.ready = await sampleFilterGeometry(page);

  await pickModel(page, MODEL_A);
  await expectRegion(page, refOn('Model', byModel(MODEL_A)));
  samples.oneFilter = await sampleFilterGeometry(page);

  await pickTask(page, CODING);
  await expectRegion(page, refOn('Task type', byBoth(MODEL_A, CODING)));
  samples.bothFilters = await sampleFilterGeometry(page);

  // no-match: the notice mounts on a deliberate control change (Model B
  // has no Coding/implementation rows) — the ONLY allowed growth
  await pickModel(page, MODEL_B);
  await expect(page.locator('.activity-notice--info')).toBeVisible();
  await expectRegion(page, refOn('Model', byBoth(MODEL_B, CODING)));
  samples.noMatch = await sampleFilterGeometry(page);

  // zero payload: selects disabled at All-only, notice never mounts
  await page.unroute(ACTIVITY_URL);
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({ contentType: 'application/json', body: emptyBody() }).catch(() => undefined),
  );
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-tile')).toHaveCount(5);
  samples.zeroPayload = await sampleFilterGeometry(page);

  await seeded.close();
  return samples;
}

const TIERS: readonly GeometryTier[] = [
  { label: '1440 fine', options: { viewport: { width: 1440, height: 900 } }, filterBlock: 69, chipBand: 44, growth: 80 },
  {
    label: '1440 coarse',
    options: { viewport: { width: 1440, height: 900 }, hasTouch: true, isMobile: true },
    filterBlock: 73,
    chipBand: 48,
    growth: 84,
  },
  { label: '700 fine', options: { viewport: { width: 700, height: 900 } }, filterBlock: 69, chipBand: 76, growth: 80 },
  {
    label: '700 coarse',
    options: { viewport: { width: 700, height: 900 }, hasTouch: true, isMobile: true },
    filterBlock: 73,
    chipBand: 100,
    growth: 84,
  },
  { label: '360 fine', options: { viewport: { width: 360, height: 640 } }, filterBlock: 150, chipBand: 76, growth: 109 },
  {
    label: '360 coarse',
    options: { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true },
    filterBlock: 158,
    chipBand: 100,
    growth: 113,
  },
];

test.describe('UI-13 — R-F/R-C reserved heights and the no-match delta', () => {
  for (const tier of TIERS) {
    test(`AC-1/AC-7 no-shift ${tier.label}: R-F ${tier.filterBlock} px, R-C ${tier.chipBand} px, no-match +${tier.growth} px`, async ({ browser }) => {
      test.setTimeout(180_000);
      const samples = await collectFilterGeometry(browser, tier);
      const states = Object.keys(samples) as FilterState[];
      for (const state of states) {
        expect(samples[state].filterBlock, `R-F height in state ${state}`).toBe(tier.filterBlock);
        expect(samples[state].chipBand, `R-C height in state ${state}`).toBe(tier.chipBand);
        if (state !== 'noMatch' && state !== 'zeroPayload') {
          expect(samples[state].cardBottom, `card bottom in state ${state}`).toBe(samples.loading.cardBottom);
        }
      }
      // the zero-payload card is US-11's zero state — its bottom rides
      // its own line; the pin that matters there is that BOTH reserved
      // blocks hold their band (asserted above)
      // the no-match growth: exactly the screen's delta over the ready
      // bottom the same session held ±0 until the deliberate change
      expect(samples.noMatch.cardBottom - samples.bothFilters.cardBottom).toBe(tier.growth);
    });
  }
});

/* ------------------------------------------------------------------ *
 * UI-11 — the keyboard-only walkthrough @1440 fine: the five new tab
 * stops after the measure radio, in order, named and ringed; Enter
 * commits a select change; Enter/Space activate chip x and Clear;
 * focus exits in both directions; mouse never used; one GET only.
 * ------------------------------------------------------------------ */

test.describe('keyboard walkthrough @1440 fine', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('AC-7: measure → Model → Task type → chip x → chip x → Clear, keyboard-only', async ({ page }) => {
    test.setTimeout(120_000);
    const mouseCalls = attachMouseSpy(page);
    const requests = attachRequestCollector(page);
    await mockActivity(page);
    await settle(page);

    // --- ready, unfiltered: the selects join right after the measure ---
    // (filterFixture lists 3 models and 3 task types — under the split
    // collapse cap, so there is no activity-split-more stop here)
    const idle = sectionStops(await collectTabStops(page));
    expect(idle.map(identity)).toEqual([
      'activity-measure-radio',
      'activity-filter-model',
      'activity-filter-task',
      'activity-cell', // grid roving stop (the last drawn day)
      'activity-table-toggle',
    ]);
    for (const stop of idle) {
      expect(stop.name.length, `${stop.cls} has an accessible name`).toBeGreaterThan(0);
      expect(stop.ring, `${stop.cls} shows a focus ring`).not.toBe('none');
      expect(parseFloat(stop.ringWidth), `${stop.cls} ring width`).toBeGreaterThanOrEqual(2);
    }

    // Enter commits a select change: focus the Model select, move the
    // native selection with the keyboard, commit with Enter — the
    // filter applies and the single status region carries the news
    await page.focus('#activity-filter-model');
    await page.keyboard.press('ArrowDown'); // All → example/Model-A
    await page.keyboard.press('Enter');
    await expectRegion(page, refOn('Model', byModel(MODEL_A)));
    expect(await page.inputValue('#activity-filter-model')).toBe(MODEL_A);
    expect(await page.locator('p[role="status"]').count()).toBe(1);

    // task filter via the select (keyboard-driven option pick)
    await page.focus('#activity-filter-task');
    await page.keyboard.press('ArrowDown'); // All → Coding/implementation
    await page.keyboard.press('Enter');
    await expectRegion(page, refOn('Task type', byBoth(MODEL_A, CODING)));

    // --- both filters: the five stops in the screen's exact order ------
    const both = sectionStops(await collectTabStops(page));
    expect(both.map(identity)).toEqual([
      'activity-measure-radio',
      'activity-filter-model',
      'activity-filter-task',
      'activity-chip-remove', // Model chip x
      'activity-chip-remove', // Task type chip x
      'activity-clear-filters',
      'activity-cell',
      'activity-table-toggle',
    ]);
    const removes = both.filter(s => s.id === '' && s.cls.startsWith('activity-chip-remove'));
    expect(removes.map(s => s.name)).toEqual([
      'Remove filter Model: example/Model-A',
      'Remove filter Task type: Coding/implementation',
    ]);
    const clear = both.find(s => s.cls.startsWith('activity-clear-filters'));
    expect(clear?.name).toBe('Clear filters');
    for (const stop of both) {
      expect(stop.ring, `${stop.cls} ring on focus`).not.toBe('none');
      expect(parseFloat(stop.ringWidth), `${stop.cls} ring width`).toBeGreaterThanOrEqual(2);
    }

    // --- exit in both directions: back from the first stop, forward ----
    // from the last, with no pointer event
    await page.focus('.activity-measure-radio');
    await page.keyboard.press('Shift+Tab');
    expect((await focusInfo(page)).inSection).toBe(false);
    await page.focus('.activity-table-toggle');
    await page.keyboard.press('Tab');
    expect((await focusInfo(page)).inSection).toBe(false);

    // --- Enter on the Model chip x clears ONE dimension, focus lands on
    //     the Model select, the task chip stands -----------------------
    const chipX = page.locator('button.activity-chip-remove');
    await chipX.first().focus();
    await page.keyboard.press('Enter');
    await expectRegion(page, refCleared('Model', byBoth(null, CODING)));
    expect((await focusInfo(page)).id).toBe('activity-filter-model');
    expect(await page.locator('li.activity-chip')).toHaveCount(1);
    expect(await page.inputValue('#activity-filter-model')).toBe('');
    expect(await page.inputValue('#activity-filter-task')).toBe(CODING);

    // Space on the last chip x clears the other dimension likewise
    await chipX.first().focus();
    await page.keyboard.press('Space');
    await expectRegion(page, refCleared('Task type', ROWS));
    expect((await focusInfo(page)).id).toBe('activity-filter-task');
    expect(await page.locator('li.activity-chip')).toHaveCount(0);

    // --- both filters again; Enter on Clear filters resets everything --
    await pickModel(page, MODEL_A);
    await pickTask(page, CODING);
    await expectRegion(page, refOn('Task type', byBoth(MODEL_A, CODING)));
    await page.locator('button.activity-clear-filters').focus();
    await page.keyboard.press('Enter');
    await expectRegion(page, refClearedAll(ROWS));
    expect((await focusInfo(page)).id).toBe('activity-filter-model');
    expect(await page.locator('li.activity-chip')).toHaveCount(0);

    // --- no-match: the notice's Clear is a working tab stop, focus back
    //     on the Model select, never body --------------------------------
    await pickModel(page, MODEL_B);
    await pickTask(page, CODING);
    await expect(page.locator('.activity-notice--info')).toBeVisible();
    await expectRegion(page, refOn('Task type', byBoth(MODEL_B, CODING)));
    await page.locator('.activity-notice--info button.activity-clear-filters').focus();
    await page.keyboard.press('Enter');
    await expectRegion(page, refClearedAll(ROWS));
    const afterNoticeClear = await focusInfo(page);
    expect(afterNoticeClear.id).toBe('activity-filter-model');
    expect(afterNoticeClear.tag).not.toBe('BODY');
    await expect(page.locator('.activity-notice--info')).toHaveCount(0);

    // the session stayed keyboard-only and request-pure
    expect(mouseCalls).toEqual([]);
    expect(requests).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ *
 * UI-12 — axe with filters active (vendored axe-core, run over the
 * section) + the MK- marker scan of the filtered render.
 * ------------------------------------------------------------------ */

test.describe('axe + marker @1440 fine, filters active', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('AC-2/AC-7: zero axe violations and no MK- bait with filters active', async ({ page }) => {
    test.setTimeout(120_000);
    const requests = attachRequestCollector(page);
    await mockActivity(page);
    await settle(page);

    await pickModel(page, MODEL_A);
    await pickTask(page, CODING);
    await expectRegion(page, refOn('Task type', byBoth(MODEL_A, CODING)));
    // filterFixture lists 3 models / 3 task types — under the split
    // collapse cap, so every split row is already visible; the tool
    // fields (the marker bait) are never displayed while the table
    // stays closed.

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

    // the filtered render never carries the marker bait (table stays
    // closed — the tool column is never displayed, the screen's rule)
    const content = await page.content();
    expect(content).not.toMatch(/MK-/);
    // and again over the no-match render
    await pickModel(page, MODEL_B);
    await expect(page.locator('.activity-notice--info')).toBeVisible();
    expect(await page.content()).not.toMatch(/MK-/);

    expect(requests).toHaveLength(1);
  });
});
