/**
 * US-6 Playwright activity suite (design Test-strategy E2E row; static
 * export served by the test:e2e pipeline on :3000). The /activity endpoint
 * is always intercepted with the generated fixture — the backend never
 * serves real data here, and only the fixture module feeds payloads.
 *
 * The build must bake NEXT_PUBLIC_API_URL=http://localhost:8080 (task 13's
 * test:e2e prefix), so the component's fetch lands on the route below.
 */
import { test, expect } from '@playwright/test';
import {
  FIXTURE_BUCKET_DAYS,
  FIXTURE_FROM_DAY,
  FIXTURE_TO_DAY,
  fixtureDayTotals,
  fixturePayload,
} from '../../src/components/activity/__fixtures__/activityFixture';
import { enumerateDays, weekdayOfYmd } from '../../src/components/activity/dayGrid';
import { heatColor, tokenPx } from '../../src/components/activity/activityTokens';

const HOME_URL = 'http://localhost:3000';
const ACTIVITY_URL = 'http://localhost:8080/activity';

const fixtureBody = (): string => JSON.stringify(fixturePayload());

/** Chromium serialises inline hex to rgb(); compare through one helper. */
const cssColor = (hex: string): string => {
  const value = parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
};

async function mockActivity(page: import('@playwright/test').Page): Promise<void> {
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({ contentType: 'application/json', body: fixtureBody() }),
  );
}

interface CellInfo {
  day: string | null;
  level: string | null;
  bg: string;
}

async function cells(page: import('@playwright/test').Page): Promise<CellInfo[]> {
  return page.$$eval('[data-day]', els =>
    els.map(el => ({
      day: el.getAttribute('data-day'),
      level: el.getAttribute('data-level'),
      bg: (el as HTMLElement).style.backgroundColor,
    })),
  );
}

test('AC-1: 122 px reserved block holds the footer y-position across fill', async ({ page }) => {
  let fulfill!: (body: string) => void;
  const release = new Promise<string>(resolve => {
    fulfill = resolve;
  });
  await page.route(ACTIVITY_URL, route => {
    void release.then(body => route.fulfill({ contentType: 'application/json', body }));
  });

  await page.goto(HOME_URL);
  const block = page.locator('.activity-grid-block');
  await expect(block).toBeVisible();
  await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
  // Fonts settled before the first sample so typography cannot shift the footer.
  await page.evaluate(() => document.fonts.ready);
  const heightBefore = (await block.boundingBox())?.height;
  const footerYBefore = (await page.locator('footer').boundingBox())?.y;
  expect(heightBefore).toBe(122);
  // guard the y-compare against vacuous undefined-vs-undefined passes
  // (Playwright's expect has no toBeTypeOf matcher — assert typeof directly)
  expect(typeof footerYBefore).toBe('number');

  fulfill(fixtureBody());
  await expect(page.locator('[data-day]')).toHaveCount(366);
  const heightAfter = (await block.boundingBox())?.height;
  const footerYAfter = (await page.locator('footer').boundingBox())?.y;
  expect(heightAfter).toBe(122);
  expect(typeof footerYAfter).toBe('number');
  expect(footerYAfter).toBe(footerYBefore); // ±0 — no layout shift (NFR-8)
});

test('AC-3: fixture renders 366 ordered data-day cells with level-0 fills', async ({ page }) => {
  await mockActivity(page);
  await page.goto(HOME_URL);
  await expect(page.locator('[data-day]')).toHaveCount(366);

  const cellsInfo = await cells(page);
  // US-12: the cell grid renders row-major inside its role="row" wrappers
  // (display: contents), so document order is weekday-row major while the
  // resolved visual grid stays date order (explicit grid-row/grid-column).
  // Compare the day SET and pin uniqueness (same adaptation the RTL
  // ActivitySection AC-3 case took in US-12 task 6).
  const days = cellsInfo.map(c => c.day);
  expect(new Set(days).size).toBe(366);
  expect([...days].sort()).toEqual([...enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY)].sort());

  const totals = fixtureDayTotals();
  const level0 = cssColor(heatColor(0));
  let emptyChecked = 0;
  for (const cell of cellsInfo) {
    if (!totals.has(cell.day as string)) {
      expect(cell.level).toBe('0');
      expect(cell.bg).toBe(level0);
      emptyChecked += 1;
    }
  }
  expect(emptyChecked).toBeGreaterThanOrEqual(100);

  // bucket spot-checks: known fixture days land on their levels
  const levelByDay = new Map(cellsInfo.map(c => [c.day, c.level]));
  expect(levelByDay.get(FIXTURE_BUCKET_DAYS.level1)).toBe('1');
  expect(levelByDay.get(FIXTURE_BUCKET_DAYS.level2)).toBe('2');
  expect(levelByDay.get(FIXTURE_BUCKET_DAYS.level3)).toBe('3');
  expect(levelByDay.get(FIXTURE_BUCKET_DAYS.level4)).toBe('4');
});

test('AC-5: exactly one parameterless GET to the activity endpoint', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (request.url().startsWith(ACTIVITY_URL)) {
      requests.push(request.url());
    }
  });
  await mockActivity(page);
  await page.goto(HOME_URL);
  await expect(page.locator('[data-day]')).toHaveCount(366);
  await page.waitForTimeout(5000);

  expect(requests).toHaveLength(1);
  const url = new URL(requests[0]);
  expect(`${url.origin}${url.pathname}`).toBe(ACTIVITY_URL);
  expect(url.search).toBe(''); // no client-sent from/to (US-4 default applies)
});

test.describe('UI-6: coarse pointer at 360 px', () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

  test('no page-level horizontal scroll, parked far right, 184 px block', async ({ page }) => {
    await mockActivity(page);
    await page.goto(HOME_URL);
    await expect(page.locator('[data-day]')).toHaveCount(366);

    const geom = await page.evaluate(() => {
      const doc = document.documentElement;
      const scroller = document.querySelector<HTMLElement>('.activity-grid-scroll');
      const block = document.querySelector<HTMLElement>('.activity-grid-block');
      if (scroller === null || block === null) {
        throw new Error('activity containers missing');
      }
      return {
        pageScroll: doc.scrollWidth - doc.clientWidth,
        left: scroller.scrollLeft,
        max: scroller.scrollWidth - scroller.clientWidth,
        height: block.getBoundingClientRect().height,
      };
    });
    expect(geom.pageScroll).toBe(0); // page itself never scrolls sideways
    expect(Math.abs(geom.left - geom.max)).toBeLessThanOrEqual(1); // starts far right
    expect(geom.height).toBe(184); // fixed coarse grid-block height
  });
});

test.describe('UI-7: prefers-reduced-motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('skeleton never pulses and the final park is already at the right edge', async ({ page }) => {
    let fulfill!: (body: string) => void;
    const release = new Promise<string>(resolve => {
      fulfill = resolve;
    });
    await page.route(ACTIVITY_URL, route => {
      void release.then(body => route.fulfill({ contentType: 'application/json', body }));
    });

    await page.goto(HOME_URL);
    await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
    const animation = await page
      .locator('.activity-skel-cell')
      .first()
      .evaluate(el => getComputedStyle(el).animationName);
    expect(animation).toBe('none'); // no pulse under reduce

    fulfill(fixtureBody());
    await expect(page.locator('[data-day]')).toHaveCount(366);
    const first = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.activity-grid-scroll');
      if (scroller === null) {
        throw new Error('scroll container missing');
      }
      return {
        left: scroller.scrollLeft,
        max: scroller.scrollWidth - scroller.clientWidth,
        behavior: getComputedStyle(scroller).scrollBehavior,
      };
    });
    expect(Math.abs(first.left - first.max)).toBeLessThanOrEqual(1); // already parked
    expect(first.behavior).toBe('auto'); // direct assignment, never smooth
  });
});

/**
 * task 17(b): label-position assertions at both breakpoints. The weekday
 * labels (Mon→row 2, Wed→row 4, Fri→row 6) must have their bounding-box
 * vertical center within ±1 px of a same-weekday cell in the row they
 * annotate, and successive rendered month labels must not intersect. The
 * reference cells are picked from the fixture by their data-day weekday.
 */
interface WeekdayAlignment {
  label: string;
  /** TEXT-rect center (Range over the label's contents) minus cell bbox center */
  textDelta: number;
  display: string;
  alignItems: string;
  height: string;
}
interface MonthBox {
  text: string | null;
  left: number;
  right: number;
}

/**
 * The exact month labels the grid must render for the fixture's served
 * year (owner decision 2026-12-24, spec task 18: every month-start label
 * renders — a colliding label is shifted forward, never dropped, so
 * December is present and the start month legitimately recurs at the
 * range's end). Pinned so a regression that silently swallows a month
 * fails loudly. Identical at both widths.
 */
const EXPECTED_MONTH_LABELS = [
  'NOV', 'DEC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV',
] as const;

async function labelGeometry(
  page: import('@playwright/test').Page,
): Promise<{ weekday: WeekdayAlignment[]; month: MonthBox[] }> {
  const days = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);
  // Mon(1)/Wed(3)/Fri(5): the last matching day is far-right where the grid
  // is parked, so its cell is on-screen for a truthful bounding box.
  const ref = [
    { label: 'Mon', weekday: 1 },
    { label: 'Wed', weekday: 3 },
    { label: 'Fri', weekday: 5 },
  ].map(a => ({ label: a.label, day: [...days].reverse().find(d => weekdayOfYmd(d) === a.weekday) as string }));
  interface WeekdayRef {
    label: string;
    day: string;
  }
  const weekday = await page.evaluate((refArg: WeekdayRef[]) =>
    refArg.map(({ label, day }) => {
      const labelEl = [...document.querySelectorAll<HTMLElement>('.activity-weekday-label')].find(
        el => el.textContent?.trim() === label,
      );
      const cellEl = document.querySelector<HTMLElement>(`[data-day="${day}"]`);
      if (!labelEl || !cellEl) {
        throw new Error(`missing weekday label ${label} or cell ${day}`);
      }
      // The GLYPH line box, not the element border box: an element whose
      // row stretches to the cell height has a 0.00 px element-center delta
      // whatever the centering rules are, so only the text rect can observe
      // the layout tie (the computed-style pins below lock its mechanism).
      const textRange = document.createRange();
      textRange.selectNodeContents(labelEl);
      const tr = textRange.getBoundingClientRect();
      const cr = cellEl.getBoundingClientRect();
      const cs = getComputedStyle(labelEl);
      return {
        label,
        textDelta: (tr.top + tr.bottom) / 2 - (cr.top + cr.bottom) / 2,
        display: cs.display,
        alignItems: cs.alignItems,
        height: cs.height,
      };
    }),
    ref,
  );
  const month = await page.$$eval('.activity-month-label', els =>
    els.map(el => {
      const r = el.getBoundingClientRect();
      return { text: el.textContent, left: r.left, right: r.right };
    }),
  );
  return { weekday, month };
}

async function assertLabels(page: import('@playwright/test').Page, cellPx: number): Promise<void> {
  await mockActivity(page);
  await page.goto(HOME_URL);
  await expect(page.locator('[data-day]')).toHaveCount(366);
  // settle fonts so glyph metrics match the eventual render
  await page.evaluate(() => document.fonts.ready);
  const { weekday, month } = await labelGeometry(page);

  // (1) weekday TEXT center within ±1 px of its annotated row's cell
  // center, with computed-style pins locking the layout mechanism the task
  // demands (flex centering inside a cell-sized box) — without the pins the
  // centering lines could be deleted and the delta assertion alone could
  // not notice.
  expect(weekday.map(w => w.label)).toEqual(['Mon', 'Wed', 'Fri']);
  for (const w of weekday) {
    expect(Math.abs(w.textDelta), `${w.label} text center off row by ${w.textDelta}px`).toBeLessThanOrEqual(1);
    expect(w.display, `${w.label} label must flex-center`).toBe('flex');
    expect(w.alignItems, `${w.label} label must center its line box`).toBe('center');
    expect(w.height, `${w.label} label box must be one cell tall`).toBe(`${cellPx}px`);
  }

  // (2) the EXACT rendered month-label set, then pairwise non-intersection
  expect(month.map(m => m.text)).toEqual([...EXPECTED_MONTH_LABELS]);
  for (let i = 1; i < month.length; i += 1) {
    expect(
      month[i - 1].right,
      `${month[i - 1].text}/${month[i].text} overlap`,
    ).toBeLessThanOrEqual(month[i].left);
  }
}

test.describe('task 17 label position — fine pointer @1440', () => {
  test.use({ viewport: { width: 1440, height: 720 } });
  test('weekday centres on rows and month labels never intersect (fine)', async ({ page }) => {
    await assertLabels(page, tokenPx('heatCellFine'));
  });
});

test.describe('task 17 label position — coarse touch @360', () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });
  test('weekday centres on rows and month labels never intersect (coarse)', async ({ page }) => {
    await assertLabels(page, tokenPx('heatCellCoarse'));
  });
});
