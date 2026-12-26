/**
 * US-9 task 10: Playwright suite for the measure toolbar (R-T) and the
 * splits region (R-S). /activity is always route-intercepted with the
 * generated fixtures — fully offline and deterministic (US-6/7/8 posture).
 * Geometry truth lives here, not in jsdom.
 *
 * UI-5 (no-shift): the measure block (44 px fine / 48 px coarse) and each
 * split sub-block (255 px, stacked pair 526 px below 768 px) heights are
 * identical across delayed-loading / ready / empty-payload, and the
 * document-relative card-bottom y is identical (±0) — sampled while the
 * request is genuinely pending (delayActivity), so a real loading state is
 * measured, not a snapshot. Positions are viewport y + scrollY (US-6/7
 * pattern) so Playwright's actionability scroll can never fake or hide a
 * shift. The 9-model fixture is used so the disclosure lives inside the
 * fixed viewport in the ready sample.
 */
import { test, expect } from '@playwright/test';
import {
  emptyRowsFixture,
  splitsFixture,
} from '../../src/components/activity/__fixtures__/activityFixture';
import { SHOWING_PROMPTS, SHOWING_TOKENS, showAllModels, showFirstModels } from '../../src/components/activity/activityCopy';

const HOME_URL = 'http://localhost:3000';
const ACTIVITY_URL = 'http://localhost:8080/activity';

const splitsBody = (): string => JSON.stringify(splitsFixture());
const emptyBody = (): string => JSON.stringify(emptyRowsFixture());

/** Delayed /activity route: resolves only when the returned release fires. */
async function delayActivity(
  page: import('@playwright/test').Page,
): Promise<(body: string) => void> {
  let fulfill!: (body: string) => void;
  const release = new Promise<string>(resolve => {
    fulfill = resolve;
  });
  await page.route(ACTIVITY_URL, route => {
    void release.then(body => route.fulfill({ contentType: 'application/json', body }));
  });
  return body => fulfill(body);
}

async function serveImmediately(
  page: import('@playwright/test').Page,
  body: string,
): Promise<void> {
  await page.unroute(ACTIVITY_URL);
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({ contentType: 'application/json', body }),
  );
}

interface GeometrySample {
  measureHeight: number;
  splitHeights: number[];
  regionHeight: number;
  cardBottom: number;
}

/**
 * Measure-block height, each split sub-block height, the splits-region
 * height and the document-relative card-bottom y. Guarded against vacuous
 * undefined-compares with typeof checks (US-6 pattern).
 */
async function sampleGeometry(page: import('@playwright/test').Page): Promise<GeometrySample> {
  const data = await page.evaluate(() => {
    const rect = (sel: string): { height: number; y: number } | null => {
      const el = document.querySelector(sel);
      if (el === null) {
        return null;
      }
      const r = el.getBoundingClientRect();
      return { height: r.height, y: r.y + window.scrollY };
    };
    const measure = rect('.activity-measure-block');
    const region = rect('.activity-splits-block');
    const card = rect('.activity-card');
    if (measure === null || region === null || card === null) {
      throw new Error('measure block, splits region or card has no geometry');
    }
    const splitHeights = Array.from(
      document.querySelectorAll('.activity-split-block'),
      el => el.getBoundingClientRect().height,
    );
    return {
      measureHeight: measure.height,
      splitHeights,
      regionHeight: region.height,
      cardBottom: card.y + card.height,
    };
  });
  expect(typeof data.measureHeight).toBe('number');
  expect(typeof data.regionHeight).toBe('number');
  expect(typeof data.cardBottom).toBe('number');
  return data;
}

/**
 * Full three-state no-shift pass at one viewport (used at 1440 fine and
 * 360 coarse). Loading is sampled with the request pending; ready uses the
 * 9-model fixture; empty-payload uses the zero-row fixture.
 */
async function expectNoShiftAcrossStates(page: import('@playwright/test').Page): Promise<void> {
  const release = await delayActivity(page);
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const loading = await sampleGeometry(page);

  release(splitsBody());
  await expect(page.locator('[data-day]')).toHaveCount(366);
  await page.evaluate(() => document.fonts.ready);
  const ready = await sampleGeometry(page);

  await serveImmediately(page, emptyBody());
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-tile')).toHaveCount(5);
  await page.evaluate(() => document.fonts.ready);
  const empty = await sampleGeometry(page);

  // Every state agrees with loading: state never shifts geometry (NFR-8).
  for (const sample of [ready, empty]) {
    expect(sample.measureHeight).toBe(loading.measureHeight);
    expect(sample.regionHeight).toBe(loading.regionHeight);
    expect(sample.cardBottom).toBe(loading.cardBottom);
  }
}

test.describe('fine pointer @1440 — side-by-side splits, 44 px toolbar', () => {
  test.use({ viewport: { width: 1440, height: 720 } });

  test('UI-5: measure 44 px, each split 255 px, card bottom ±0 across the three states', async ({
    page,
  }) => {
    await expectNoShiftAcrossStates(page);
    // and the heights really are the screen's numbers, not just "constant".
    const g = await sampleGeometry(page);
    expect(g.measureHeight).toBe(44);
    expect(g.splitHeights).toEqual([255, 255]);
  });

  test('UI-5: the two split sub-blocks sit side by side (identical top y) at 1440', async ({
    page,
  }) => {
    await serveImmediately(page, splitsBody());
    await page.goto(HOME_URL);
    await expect(page.locator('[data-day]')).toHaveCount(366);
    const tops = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.activity-split-block')).map(
        el => el.getBoundingClientRect().top,
      ),
    );
    expect(tops).toHaveLength(2);
    expect(tops[0]).toBeCloseTo(tops[1], 6); // same row
  });

  test('UI-2 e2e leg: exactly one GET across a Tokens→Prompts→Tokens walk', async ({
    page,
  }) => {
    await serveImmediately(page, splitsBody());
    let requests = 0;
    page.on('request', req => {
      if (req.method() === 'GET' && req.url() === ACTIVITY_URL) {
        requests += 1;
      }
    });
    await page.goto(HOME_URL);
    await expect(page.locator('[data-day]')).toHaveCount(366);
    expect(requests).toBe(1);

    await page.getByRole('radio', { name: 'Prompts' }).click();
    await expect(page.locator('p[role="status"]')).toHaveText(SHOWING_PROMPTS);
    expect(requests).toBe(1); // switching re-derives, never re-fetches (AC-2)

    await page.getByRole('radio', { name: 'Tokens' }).click();
    await expect(page.locator('p[role="status"]')).toHaveText(SHOWING_TOKENS);
    expect(requests).toBe(1);
  });

  test('UI-1 e2e leg: loading region is text-free (US-6 textContent pin)', async ({ page }) => {
    const release = await delayActivity(page);
    await page.goto(HOME_URL);
    await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
    expect(await page.locator('.activity-splits-block').textContent()).toBe('');
    expect(await page.locator('.activity-measure-block').textContent()).toBe('');
    release(splitsBody());
    await expect(page.locator('[data-day]')).toHaveCount(366);
  });
});

test.describe('coarse touch @360 — stacked splits (526 px pair), 48 px toolbar', () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

  test('UI-5: measure 48 px, each split 255 px, region stacks to 526 px, card bottom ±0', async ({
    page,
  }) => {
    await expectNoShiftAcrossStates(page);
    const g = await sampleGeometry(page);
    expect(g.measureHeight).toBe(48);
    expect(g.splitHeights).toEqual([255, 255]);
    expect(g.regionHeight).toBe(526); // 2 × 255 + 16 gap, stacked below 768 px
  });

  test('UI-5: the two split sub-blocks stack (Models above Task types) at 360', async ({
    page,
  }) => {
    await serveImmediately(page, splitsBody());
    await page.goto(HOME_URL);
    await expect(page.locator('[data-day]')).toHaveCount(366);
    const ys = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.activity-split-block')).map(
        el => el.getBoundingClientRect().top,
      ),
    );
    expect(ys).toHaveLength(2);
    expect(ys[0]).toBeLessThan(ys[1]); // Models first, Task types below
  });

  test('NFR-8: no page-level horizontal scroll across the three states', async ({ page }) => {
    const release = await delayActivity(page);
    await page.goto(HOME_URL);
    await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
    const noHScroll = async (): Promise<void> => {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBe(0);
    };
    await noHScroll();
    release(splitsBody());
    await expect(page.locator('[data-day]')).toHaveCount(366);
    await noHScroll();
    await serveImmediately(page, emptyBody());
    await page.goto(HOME_URL);
    await expect(page.locator('.activity-tile')).toHaveCount(5);
    await noHScroll();
  });
});

test.describe('UI-7 — expand the 9-model models split (fine pointer)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  async function gotoReadyNine(page: import('@playwright/test').Page): Promise<void> {
    await serveImmediately(page, splitsBody());
    await page.goto(HOME_URL);
    await expect(page.locator('[data-day]')).toHaveCount(366);
  }

  test('Show all 9 → Show first 5: relabel, aria-expanded, inner scroll at fixed 197 px, card still', async ({
    page,
  }) => {
    await gotoReadyNine(page);
    const cardBottomCollapsed = (await sampleGeometry(page)).cardBottom;

    const viewport = page.locator('#activity-split-viewport-models');
    await expect(viewport).toHaveCSS('height', '197px');
    const viewportBoxCollapsed = await viewport.boundingBox();

    // Stable node locator (class, not name) — the label flips on expand, so
    // a name-based locator would lose the element after the click.
    const disclosure = page
      .locator('.activity-split-block')
      .first()
      .locator('button.activity-split-more');
    await expect(disclosure).toHaveText(showAllModels(9));
    await disclosure.click();

    await expect(disclosure).toHaveText(showFirstModels(5));
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    await expect(viewport).toHaveAttribute('tabindex', '0');
    await expect(viewport).toHaveAccessibleName('All models');

    // Scrollable at the SAME fixed 197 px: content overflows, box does not grow.
    const metrics = await viewport.evaluate(el => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      height: el.getBoundingClientRect().height,
    }));
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
    expect(metrics.clientHeight).toBe(197);
    const viewportBoxExpanded = await viewport.boundingBox();
    expect(viewportBoxExpanded?.height).toBe(viewportBoxCollapsed?.height);

    // list semantics intact inside the scroll container.
    await expect(viewport.locator('ul.activity-split-rows > li.activity-meter-row')).toHaveCount(9);

    // outer geometry unchanged by expansion (UI-5 holds through UI-7).
    expect((await sampleGeometry(page)).cardBottom).toBe(cardBottomCollapsed);
  });

  test('DOM order keeps the rows viewport BEFORE its disclosure', async ({ page }) => {
    await gotoReadyNine(page);
    const ordered = await page.evaluate(() => {
      const viewport = document.querySelector('#activity-split-viewport-models');
      const block = viewport?.closest('.activity-split-block');
      const button = block?.querySelector('.activity-split-more');
      if (!viewport || !button) {
        return false;
      }
      // viewport precedes button ⇒ DOCUMENT_POSITION_FOLLOWING (0x04).
      return (viewport.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    });
    expect(ordered).toBe(true);
  });

  test('keyboard: Tab into the expanded viewport focuses it (ring) and ArrowDown scrolls inner', async ({
    page,
  }) => {
    await gotoReadyNine(page);
    await page.getByRole('button', { name: showAllModels(9) }).click();

    // The disclosure has focus after the click; one Shift+Tab lands on the
    // viewport that sits immediately before it in DOM order (UI-7 focusable).
    await page.keyboard.press('Shift+Tab');
    const focused = page.locator(':focus');
    await expect(focused).toHaveAttribute('id', 'activity-split-viewport-models');

    // :focus-visible ring: a real key focus paints the 2 px focus outline.
    const ring = await page.evaluate(() => {
      const el = document.querySelector('#activity-split-viewport-models');
      const cs = getComputedStyle(el as Element);
      return { style: cs.outlineStyle, width: cs.outlineWidth };
    });
    expect(ring.style).toBe('solid');
    expect(ring.width).toBe('2px');

    // ArrowDown on the focused viewport scrolls the inner list by one row
    // pitch (the SplitsBlock keydown handler — UX screen Interactions +
    // spec task 10); Home/End jump the ends and the fixed 197 px window
    // never grows (UI-7).
    const scrollTop = async (): Promise<{ top: number; max: number; clientHeight: number }> =>
      page.evaluate(() => {
        const el = document.querySelector('#activity-split-viewport-models') as HTMLElement;
        return {
          top: el.scrollTop,
          max: el.scrollHeight - el.clientHeight,
          clientHeight: el.clientHeight,
        };
      });
    expect((await scrollTop()).top).toBe(0);
    await page.keyboard.press('ArrowDown');
    expect((await scrollTop()).top).toBeGreaterThan(0);
    await page.keyboard.press('End');
    const atEnd = await scrollTop();
    expect(atEnd.top).toBe(atEnd.max); // scrolled to the true bottom
    expect(atEnd.clientHeight).toBe(197); // the window never grew
    await page.keyboard.press('Home');
    expect((await scrollTop()).top).toBe(0);
  });
});

test.describe('prefers-reduced-motion — bars never animate width', () => {
  test.use({ viewport: { width: 1440, height: 720 }, reducedMotion: 'reduce' });

  test('bar width transition is off, fills still carry the share width', async ({ page }) => {
    await serveImmediately(page, splitsBody());
    await page.goto(HOME_URL);
    await expect(page.locator('[data-day]')).toHaveCount(366);

    const fill = page.locator('.activity-meter-bar > i').first();
    const cs = await fill.evaluate(el => {
      const s = getComputedStyle(el);
      return { duration: s.transitionDuration, property: s.transitionProperty };
    });
    const animated = cs.property !== 'none' && !cs.duration.split(',').every(d => parseFloat(d) === 0);
    expect(animated).toBe(false); // no width transition under reduce

    const width = await fill.evaluate(el => el.getAttribute('style'));
    expect(width).toMatch(/width:\s*\d+%/);
  });
});
