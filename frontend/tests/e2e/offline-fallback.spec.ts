/**
 * US-11 tasks 19-21: Playwright suites for the offline fallback and empty
 * states. /activity is always route-intercepted with the generated
 * fixtures — fully offline and deterministic (US-6/US-7 posture); the
 * cache is seeded through addInitScript so it exists BEFORE the app
 * scripts run, exactly like a return visit.
 *
 * Failure classes (task 19): route-abort, a delay beyond the 5 s client
 * timeout, fulfill 500 and fulfill 429. Every class must render the
 * cached grid/tiles/splits, quote the CACHE's own date in the warning
 * notice, keep hero and footer present, keep the pageerror/console
 * collectors empty and settle inside 6 s, timed from the request.
 * Cleared storage (task 20): the AC-3 no-copy state. Geometry gate
 * (task 21): band 74/95/139 px at 1440/700/360 and grid block 122/184 px
 * fine/coarse, identical (±0) across all six sampled states, card-bottom
 * document y identical.
 */
import { test, expect, type Browser, type Page } from '@playwright/test';
import {
  emptyRowsFixture,
  fixturePayload,
  stalePayloadFixture,
} from '../../src/components/activity/__fixtures__/activityFixture';
import { activityCacheKey } from '../../src/components/activity/activityCache';
import { OFFLINE_NOTICE_LEAD, UNAVAILABLE_NOTICE } from '../../src/components/activity/activityCopy';

const HOME_URL = 'http://localhost:3000';
const ACTIVITY_URL = 'http://localhost:8080/activity';
const CACHE_KEY = activityCacheKey();

const fixtureBody = (): string => JSON.stringify(fixturePayload());
const emptyBody = (): string => JSON.stringify(emptyRowsFixture());
/** Seeded cache: dated YESTERDAY (SGT) so the notice can only quote the copy. */
const staleBody = (): string => JSON.stringify(stalePayloadFixture());

/** §9 offline notice for the stale fixture instant (26 Nov 2026 SGT). */
const STALE_NOTICE = `${OFFLINE_NOTICE_LEAD} Last updated 26 Nov 2026.`;

interface Collectors {
  requests: string[];
  errors: string[];
  logs: string[];
}

/** Attach request/pageerror/console collectors to a page (NFR-4/NFR-6). */
function attachCollectors(page: Page): Collectors {
  const collectors: Collectors = { requests: [], errors: [], logs: [] };
  page.on('request', request => {
    if (request.url().includes('/activity')) {
      collectors.requests.push(request.url());
    }
  });
  page.on('pageerror', error => collectors.errors.push(String(error)));
  page.on('console', message => {
    // Chromium's network stack logs its own "Failed to load resource"
    // lines for every aborted/4xx/5xx response — they are not app output.
    // Everything else the page logs (including any console.error from the
    // app itself) is collected and must stay empty (NFR-4 never-logs).
    if (message.type() === 'error' && message.text().startsWith('Failed to load resource')) {
      return;
    }
    collectors.logs.push(`${message.type()}: ${message.text()}`);
  });
  return collectors;
}

async function seedCache(page: Page): Promise<void> {
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [CACHE_KEY, staleBody()],
  );
}

async function wipeStorage(page: Page): Promise<void> {
  await page.addInitScript(() => window.localStorage.clear());
}

/** Route that never answers until the returned release fires (request-t0 timed). */
async function holdActivity(
  page: Page,
  onFirstRequest: () => void,
): Promise<(body: string) => void> {
  let fulfill!: (body: string) => void;
  const release = new Promise<string>(resolve => {
    fulfill = resolve;
  });
  await page.route(ACTIVITY_URL, route => {
    onFirstRequest();
    void release.then(body =>
      route.fulfill({ contentType: 'application/json', body }).catch(() => undefined),
    );
  });
  return body => fulfill(body);
}

/**
 * One offline leg: seed the cache, abort/delay/500/429 the route, and
 * assert the full AC-2 contract with the request-to-settle timing bound.
 */
async function expectCachedFallback(page: Page, mode: 'abort' | 'delay' | 500 | 429): Promise<void> {
  const collectors = attachCollectors(page);
  let t0 = 0;
  await seedCache(page);
  if (mode === 'abort') {
    await page.route(ACTIVITY_URL, route => {
      if (t0 === 0) t0 = Date.now();
      void route.abort().catch(() => undefined);
    });
  } else if (mode === 'delay') {
    await page.route(ACTIVITY_URL, route => {
      if (t0 === 0) t0 = Date.now();
      // answer well past the 5 s client timeout: the watchdog must settle first
      setTimeout(() => {
        route.fulfill({ contentType: 'application/json', body: fixtureBody() }).catch(() => undefined);
      }, 6_000);
    });
  } else {
    const status = mode;
    await page.route(ACTIVITY_URL, route => {
      if (t0 === 0) t0 = Date.now();
      void route.fulfill({ status, contentType: 'application/json', body: '{}' }).catch(() => undefined);
    });
  }

  await page.goto(HOME_URL);
  // The locator budget must EXCEED the 5 s client timeout: on the delay
  // leg the band cannot paint before the hook's own timeout tick — which
  // is armed when the request is ISSUED, i.e. after React boots, while
  // this budget starts here at the expect() call. The default 5000 ms
  // therefore races (and lost, on a slower CI runner) the timeout it
  // waits for. The AC-2 contract itself stays gated below: settleMs is
  // timed from the request and must stay inside the 6 s bound.
  await expect(page.locator('.activity-status-band--warning')).toBeVisible({ timeout: 10_000 });
  const settleMs = Date.now() - t0;

  // cached grid, tiles and splits render from the seeded copy
  await expect(page.locator('[data-day]')).toHaveCount(366);
  await expect(page.locator('.activity-tile')).toHaveCount(5);
  const splitsText = await page.locator('.activity-splits-block').evaluate(el => el.textContent ?? '');
  expect(splitsText).not.toBe('');
  expect(splitsText).not.toContain('NaN');
  // the warning notice carries the CACHE's own date, not today's
  await expect(page.locator('.activity-band-notice')).toHaveText(STALE_NOTICE);
  // hero and footer survive the failed request
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('footer')).toBeVisible();

  // AC-2 bound: settled inside 6 s of the request (NFR-4)
  expect(settleMs).toBeLessThan(6_000);
  // exactly one /activity request for the load — no automatic retry (NFR-6)
  expect(collectors.requests).toHaveLength(1);
  expect(collectors.errors).toEqual([]);
  expect(collectors.logs).toEqual([]);
}

const failureClassLabel: Record<string, string> = {
  abort: 'route-abort',
  delay: 'delay beyond 5 s',
  '500': 'fulfill 500',
  '429': 'fulfill 429',
};

test.describe('AC-2 — failure classes fall back to the seeded cache @1440', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const mode of ['abort', 'delay', 500, 429] as const) {
    test(`AC-2 ${failureClassLabel[String(mode)]}: cached copy paints, settles < 6 s, one request, no logs`, async ({ page }) => {
      await expectCachedFallback(page, mode);
    });
  }
});

test.describe('AC-3 — cleared storage shows the no-copy state @1440', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('AC-3: empty band, in-grid notice with Retry, no stray text, no spinner, no uncaught error', async ({ page, context }) => {
    const collectors = attachCollectors(page);
    await context.clearCookies();
    await wipeStorage(page);
    await page.route(ACTIVITY_URL, route => void route.abort().catch(() => undefined));

    await page.goto(HOME_URL);
    await expect(page.locator('.activity-notice')).toBeVisible();

    // the band reserves its height but carries no text
    await expect(page.locator('.activity-status-band')).toHaveText('');
    // the in-grid notice is the §9 unavailable message with a Retry button
    await expect(page.locator('.activity-notice')).toContainText(UNAVAILABLE_NOTICE);
    await expect(page.locator('.activity-retry')).toBeVisible();
    // toolbar, tiles and splits are present but contain no text
    await expect(page.locator('.activity-measure-block')).toHaveText('');
    await expect(page.locator('.activity-totals-block')).toHaveText('');
    await expect(page.locator('.activity-splits-block')).toHaveText('');
    // nothing anywhere in the section renders NaN, and no spinner survives settle
    const sectionText = await page
      .locator('section[aria-labelledby="activity-heading"]')
      .evaluate(el => el.textContent ?? '');
    expect(sectionText).not.toContain('NaN');
    await expect(page.locator('.activity-spinner')).toHaveCount(0);

    expect(collectors.requests).toHaveLength(1);
    expect(collectors.errors).toEqual([]);
    expect(collectors.logs).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * Task 21 — geometry gate. Band tiers (activity.css): 139 px base,
 * 95 px from 640, 74 px from 768; grid block 122 px fine / 184 px
 * coarse. The six states: loading (held route), live (fixture),
 * zero-data (rows []), offline (seeded cache + abort), unavailable
 * (no cache + abort) and retrying-frozen (Retry clicked, response
 * held). Sampling is document-relative (US-7 pattern); everything
 * compares ±0 against the loading sample of the same viewport.
 * ------------------------------------------------------------------ */

interface GeometrySample {
  band: number;
  grid: number;
  cardBottom: number;
}

async function sampleGeometry(page: Page): Promise<GeometrySample> {
  await page.evaluate(() => document.fonts.ready);
  const data = await page.evaluate(() => {
    const rect = (sel: string): { height: number; y: number } => {
      const el = document.querySelector(sel);
      if (el === null) throw new Error(`${sel} has no geometry`);
      const r = el.getBoundingClientRect();
      return { height: r.height, y: r.y + window.scrollY };
    };
    const band = rect('.activity-status-band');
    const grid = rect('.activity-grid-block');
    const card = rect('.activity-card');
    return { band: band.height, grid: grid.height, cardBottom: card.y + card.height };
  });
  expect(typeof data.band).toBe('number'); // guard vacuous compares
  expect(typeof data.grid).toBe('number');
  expect(typeof data.cardBottom).toBe('number');
  return data;
}

async function collectGeometry(
  browser: Browser,
  options: { viewport: { width: number; height: number }; hasTouch?: boolean; isMobile?: boolean },
): Promise<Record<'loading' | 'live' | 'zeroData' | 'offline' | 'retrying' | 'unavailable', GeometrySample>> {
  const samples = {} as Record<'loading' | 'live' | 'zeroData' | 'offline' | 'retrying' | 'unavailable', GeometrySample>;

  // seeded context: loading, live, zero-data, offline, retrying-frozen
  const seeded = await browser.newContext(options);
  const page = await seeded.newPage();
  await seedCache(page);

  let t0 = 0;
  const releaseLoading = await holdActivity(page, () => {
    if (t0 === 0) t0 = Date.now();
  });
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
  samples.loading = await sampleGeometry(page);

  releaseLoading(fixtureBody());
  await expect(page.locator('[data-day]')).toHaveCount(366);
  samples.live = await sampleGeometry(page);

  await page.unroute(ACTIVITY_URL);
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({ contentType: 'application/json', body: emptyBody() }).catch(() => undefined),
  );
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-tile')).toHaveCount(5);
  samples.zeroData = await sampleGeometry(page);

  await page.unroute(ACTIVITY_URL);
  await page.route(ACTIVITY_URL, route => void route.abort().catch(() => undefined));
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-status-band--warning')).toBeVisible();
  samples.offline = await sampleGeometry(page);

  // retrying-frozen: hold the Retry response so the band settles into its
  // busy form and stays there while sampled.
  await page.unroute(ACTIVITY_URL);
  let releaseRetry!: (body: string) => void;
  const retryHeld = new Promise<string>(resolve => {
    releaseRetry = resolve;
  });
  await page.route(ACTIVITY_URL, route => {
    void retryHeld.then(body =>
      route.fulfill({ contentType: 'application/json', body }).catch(() => undefined),
    );
  });
  await page.locator('.activity-retry').click();
  await expect(page.locator('.activity-retry')).toHaveAttribute('aria-busy', 'true');
  samples.retrying = await sampleGeometry(page);
  releaseRetry(fixtureBody());
  await expect(page.locator('.activity-status-band--warning')).toHaveCount(0);
  await seeded.close();

  // fresh context (no storage at all): unavailable
  const bare = await browser.newContext(options);
  const page2 = await bare.newPage();
  await page2.route(ACTIVITY_URL, route => void route.abort().catch(() => undefined));
  await page2.goto(HOME_URL);
  await expect(page2.locator('.activity-notice')).toBeVisible();
  samples.unavailable = await sampleGeometry(page2);
  await bare.close();

  return samples;
}

test.describe('UI-3/UI-9 — geometry gate: six states identical', () => {
  const tiers = [
    { label: '1440 fine', options: { viewport: { width: 1440, height: 900 } }, band: 74, grid: 122 },
    { label: '700 fine', options: { viewport: { width: 700, height: 900 } }, band: 95, grid: 122 },
    {
      label: '360 coarse',
      options: { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true },
      band: 139,
      grid: 184,
    },
  ];

  for (const tier of tiers) {
    test(`AC-3 no layout shift ${tier.label}: band ${tier.band} px and grid ${tier.grid} px identical across all six states`, async ({ browser }) => {
      const samples = await collectGeometry(browser, tier.options);
      const states = Object.keys(samples) as Array<keyof typeof samples>;
      for (const state of states) {
        expect(samples[state].band).toBe(tier.band);
        expect(samples[state].grid).toBe(tier.grid);
        // card-bottom document y identical (±0) against the loading state
        expect(samples[state].cardBottom).toBe(samples.loading.cardBottom);
      }
    });
  }
});
