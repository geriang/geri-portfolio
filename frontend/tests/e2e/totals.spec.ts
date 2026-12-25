/**
 * US-8 task 7: Playwright suite for the reserved totals block (UI-6 + the
 * no-shift support of AC-1/AC-4/AC-5). /activity is always route-intercepted
 * with the generated fixtures — fully offline and deterministic (US-6/US-7
 * posture). Geometry truth lives here, not in jsdom.
 *
 * States sampled per viewport width: loading (delayed route), ready (full
 * fixture) and empty-payload — the block height must be identical (92 px
 * from 640 px, 240 px below, US-8 screen Geometry table) and the footer /
 * card-bottom document y identical (±0) across all three. Positions are
 * document-relative (viewport y + scrollY), guarded against vacuous
 * undefined-compares with typeof checks (US-6 pattern).
 */
import { test, expect } from '@playwright/test';
import {
  emptyRowsFixture,
  FIXTURE_FROM_DAY,
  FIXTURE_TO_DAY,
  fixturePayload,
} from '../../src/components/activity/__fixtures__/activityFixture';
import { formatCount } from '../../src/components/activity/dayDetails';
import { STREAK_UNIT_PLURAL, STREAK_UNIT_SINGULAR } from '../../src/components/activity/activityCopy';

const HOME_URL = 'http://localhost:3000';
const ACTIVITY_URL = 'http://localhost:8080/activity';

const fixtureBody = (): string => JSON.stringify(fixturePayload());
const emptyBody = (): string => JSON.stringify(emptyRowsFixture());

/** Test-side static month table (§9 "in text", no Intl). */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateInText = (day: string): string =>
  `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

/** Whole-range sums recomputed test-side from the fixture rows. */
function fixtureSums(): { input: number; output: number; prompts: number } {
  const rows = fixturePayload().rows;
  return {
    input: rows.reduce((s, r) => s + r.input_tokens, 0),
    output: rows.reduce((s, r) => s + r.output_tokens, 0),
    prompts: rows.reduce((s, r) => s + r.prompt_count, 0),
  };
}

/** The AC-2 streak rule over day_local sums, recomputed test-side. */
function fixtureStreaks(): { current: number; longest: number } {
  const payload = fixturePayload();
  // anchoring at the last used day equals the asOf rule only because the
  // fixture's asOfDate IS its to-day (guard keeps that equivalence honest)
  expect(payload.metadata.asOfDate).toBe(FIXTURE_TO_DAY);
  const prompts = new Map<string, number>();
  for (const r of payload.rows) {
    prompts.set(r.day_local, (prompts.get(r.day_local) ?? 0) + r.prompt_count);
  }
  const used = (d: string): boolean => (prompts.get(d) ?? 0) > 0;
  const days: string[] = [];
  for (
    let t = Date.parse(`${FIXTURE_FROM_DAY}T00:00:00Z`);
    t <= Date.parse(`${FIXTURE_TO_DAY}T00:00:00Z`);
    t += 24 * 60 * 60 * 1000
  ) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  let longest = 0;
  let run = 0;
  for (const d of days) {
    run = used(d) ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  let anchor = -1;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    if (used(days[i])) {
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

interface BlockSample {
  height: number;
  footer: number;
  cardBottom: number;
}

/**
 * Block height + document-relative bottom edges (US-7 ySamples pattern:
 * viewport y + scrollY, so Playwright's own actionability scrolling can
 * never fake a shift — or hide one).
 */
async function sampleBlock(page: import('@playwright/test').Page): Promise<BlockSample> {
  const data = await page.evaluate(() => {
    const rect = (sel: string): { height: number; y: number } | null => {
      const el = document.querySelector(sel);
      if (el === null) {
        return null;
      }
      const r = el.getBoundingClientRect();
      return { height: r.height, y: r.y + window.scrollY };
    };
    const block = rect('.activity-totals-block');
    const footer = rect('footer');
    const card = rect('.activity-card');
    if (block === null || footer === null || card === null) {
      throw new Error('totals block, footer or card has no geometry');
    }
    return {
      height: block.height,
      footer: footer.y,
      cardBottom: card.y + card.height,
    };
  });
  expect(typeof data.height).toBe('number'); // guard vacuous compares
  expect(typeof data.footer).toBe('number');
  expect(typeof data.cardBottom).toBe('number');
  return data;
}

/**
 * Delayed /activity route: resolves only when the returned release fires,
 * so the loading sample is taken while the request is genuinely pending.
 */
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

/**
 * The text a screen reader actually receives for each tile: all text under
 * the li EXCEPT subtrees marked aria-hidden="true" (the abbreviated span;
 * design-system §8 / US-8 screen Accessibility). The role query is the real
 * browser's getByRole listitem — list items are not named-from-content, so
 * the assertion reads the browser's own AT text, not a naming attribute.
 */
async function tileAccessibleTexts(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const atText = (el: Element): string => {
      let out = '';
      for (const child of Array.from(el.childNodes)) {
        if (child instanceof HTMLElement && child.getAttribute('aria-hidden') === 'true') {
          continue;
        }
        out += child instanceof HTMLElement ? atText(child) : (child.textContent ?? '');
      }
      return out;
    };
    return Array.from(document.querySelectorAll('.activity-tiles li')).map(atText);
  });
}

/** Full three-state no-shift pass at one viewport (used at 1440 and 360). */
async function expectNoShiftAcrossStates(page: import('@playwright/test').Page): Promise<void> {
  const release = await delayActivity(page);
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const loading = await sampleBlock(page);

  release(fixtureBody());
  await expect(page.locator('[data-day]')).toHaveCount(366);
  await page.evaluate(() => document.fonts.ready);
  const ready = await sampleBlock(page);

  // empty-payload state: fresh navigation, immediate empty-rows answer
  await page.unroute(ACTIVITY_URL);
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({ contentType: 'application/json', body: emptyBody() }),
  );
  await page.goto(HOME_URL);
  await expect(page.locator('.activity-tile')).toHaveCount(5);
  await page.evaluate(() => document.fonts.ready);
  const empty = await sampleBlock(page);

  for (const sample of [loading, ready, empty]) {
    expect(sample.height).toBe(loading.height); // ±0 — state never shifts (NFR-8)
    expect(sample.footer).toBe(loading.footer);
    expect(sample.cardBottom).toBe(loading.cardBottom);
  }
}

test.describe('fine pointer @1440 — reserved 92 px, zero shift', () => {
  test.use({ viewport: { width: 1440, height: 720 } });

  test('UI-6: block height and footer/card y identical across loading/ready/empty', async ({ page }) => {
    await expectNoShiftAcrossStates(page);
    // and the height really is the screen's 92 px (not just "constant")
    expect((await page.locator('.activity-totals-block').boundingBox())?.height).toBe(92);
  });

  test('AC-1/AC-5: tile AT texts carry the full fixture sums; heading names the period', async ({ page }) => {
    await page.route(ACTIVITY_URL, route =>
      route.fulfill({ contentType: 'application/json', body: fixtureBody() }),
    );
    await page.goto(HOME_URL);
    await expect(page.locator('.activity-tile')).toHaveCount(5);
    await page.evaluate(() => document.fonts.ready);

    const sums = fixtureSums();
    const streaks = fixtureStreaks();
    const streakText = (n: number): string =>
      `${n} ${n === 1 ? STREAK_UNIT_SINGULAR : STREAK_UNIT_PLURAL}`;
    // role query scoped to the tiles list — the page carries other lists
    // (footer), and list items are not named-from-content, so the AT-text
    // assertion below reads what a screen reader really receives per tile.
    const tilesByRole = page.locator('ul.activity-tiles').getByRole('listitem');
    await expect(tilesByRole).toHaveCount(5);
    expect(await tileAccessibleTexts(page)).toEqual([
      'Input tokens' + formatCount(sums.input),
      'Output tokens' + formatCount(sums.output),
      'Prompts' + formatCount(sums.prompts),
      'Current streak' + streakText(streaks.current), // as-of is the fixture's TO day
      'Longest streak' + streakText(streaks.longest),
    ]);
    await expect(
      page.locator('.activity-totals-heading'),
    ).toHaveText(
      `${formatCount(sums.prompts)} prompts from ${dateInText(FIXTURE_FROM_DAY)} to ${dateInText(FIXTURE_TO_DAY)}`,
    );
  });

  test('AC-4: empty-rows route shows the literal zero state', async ({ page }) => {
    await page.route(ACTIVITY_URL, route =>
      route.fulfill({ contentType: 'application/json', body: emptyBody() }),
    );
    await page.goto(HOME_URL);
    await expect(page.locator('.activity-tile')).toHaveCount(5);
    expect(await tileAccessibleTexts(page)).toEqual([
      'Input tokens0',
      'Output tokens0',
      'Prompts0',
      'Current streak0 days',
      'Longest streak0 days',
    ]);
    await expect(page.locator('.activity-totals-heading')).toHaveText(
      `0 prompts from ${dateInText(FIXTURE_FROM_DAY)} to ${dateInText(FIXTURE_TO_DAY)}`,
    );
  });

  test('UI-7: loading leaves the block text-free (US-6 textContent pin)', async ({ page }) => {
    const release = await delayActivity(page);
    await page.goto(HOME_URL);
    await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
    expect(await page.locator('.activity-totals-block').textContent()).toBe('');
    release(fixtureBody());
    await expect(page.locator('[data-day]')).toHaveCount(366);
  });
});

test.describe('coarse touch @360 — reserved 240 px, no page h-scroll', () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

  test('UI-6: identical heights and bottom edges across the three states', async ({ page }) => {
    await expectNoShiftAcrossStates(page);
    expect((await page.locator('.activity-totals-block').boundingBox())?.height).toBe(240);
  });

  test('NFR-8: no page-level horizontal scroll in any state', async ({ page }) => {
    const release = await delayActivity(page);
    await page.goto(HOME_URL);
    await expect(page.locator('.activity-skel-cell').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    release(fixtureBody());
    await expect(page.locator('[data-day]')).toHaveCount(366);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
});
