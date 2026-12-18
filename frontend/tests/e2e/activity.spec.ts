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
import { enumerateDays } from '../../src/components/activity/dayGrid';
import { heatColor } from '../../src/components/activity/activityTokens';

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
  expect(cellsInfo.map(c => c.day)).toEqual(enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY));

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
