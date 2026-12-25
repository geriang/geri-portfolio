/**
 * US-7 Playwright suite (design Test-strategy E2E row; static export served
 * by the test:e2e pipeline). /activity is always route-intercepted with the
 * generated fixtures — the activity e2e stays fully offline and
 * deterministic (US-6 posture). Geometry truth lives here, not in jsdom.
 *
 * Pin/hover drivers:
 *  - JS element.click() pins without Playwright's actionability scrolling
 *    (so the into-view assignment is the ONLY thing that may move the
 *    container) and opens no preview;
 *  - page.mouse.move drives the real pointerover path with pointerType
 *    mouse; coarse tests use page.tap (pointerType touch, UI-2).
 */
import { test, expect } from '@playwright/test';
import {
  FIXTURE_DETAIL_DAY,
  FIXTURE_GAP_DAY,
  fixturePayload,
  markerDayFixture,
} from '../../src/components/activity/__fixtures__/activityFixture';
import { enumerateDays, weekdayOfYmd } from '../../src/components/activity/dayGrid';
import { formatCount, formatDayLabel } from '../../src/components/activity/dayDetails';
import { CLOSE_DAY, NO_ACTIVITY, PANEL_PROMPT } from '../../src/components/activity/activityCopy';
import { FIXTURE_FROM_DAY, FIXTURE_TO_DAY } from '../../src/components/activity/__fixtures__/activityFixture';

const HOME_URL = 'http://localhost:3000';
const ACTIVITY_URL = 'http://localhost:8080/activity';

const fixtureBody = (): string => JSON.stringify(fixturePayload());
const markerBody = (): string => JSON.stringify(markerDayFixture());

async function mockActivity(page: import('@playwright/test').Page, body = fixtureBody()): Promise<void> {
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({ contentType: 'application/json', body }),
  );
}

/** Sums computed from the payload module on the test side, never from the DOM. */
function expectValuesFor(day: string) {
  const rows = fixturePayload().rows.filter(r => r.day_local === day);
  expect(rows.length).toBeGreaterThan(0);
  const models: string[] = [];
  const taskTypes: string[] = [];
  for (const row of rows) {
    if (!models.includes(row.model)) models.push(row.model);
    if (!taskTypes.includes(row.task_type)) taskTypes.push(row.task_type);
  }
  return {
    label: formatDayLabel(day),
    values: [
      formatCount(rows.reduce((s, r) => s + r.input_tokens, 0)),
      formatCount(rows.reduce((s, r) => s + r.output_tokens, 0)),
      formatCount(rows.reduce((s, r) => s + r.prompt_count, 0)),
    ],
    models: models.join(', '),
    taskTypes: taskTypes.join(', '),
  };
}

async function settle(page: import('@playwright/test').Page): Promise<void> {
  await page.goto(HOME_URL);
  await expect(page.locator('[data-day]')).toHaveCount(366);
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Bottom-edge samples that must never move (AC-5/UI-5). Positions are
 * reported document-relative (viewport y + window.scrollY): Playwright's
 * own actionability scrolling moves the viewport, and any real layout
 * shift shows up in the document-relative number regardless.
 */
async function ySamples(page: import('@playwright/test').Page) {
  const footer = (await page.locator('footer').boundingBox())?.y;
  const card = await page.locator('.activity-card').boundingBox();
  const scrollY = await page.evaluate(() => window.scrollY);
  // guard the y-compare against vacuous undefined-compares (US-6 pattern)
  if (typeof footer !== 'number' || card === null) {
    throw new Error('footer or card has no geometry');
  }
  return { footer: footer + scrollY, cardBottom: card.y + card.height + scrollY };
}

/**
 * A compliant pinned panel must fit the reserved block without an inner
 * scrollbar (design geometry addendum: fine 142 ≤ 144, coarse 146 ≤ 168).
 * The owner's manual pass caught a two-line P3 list producing one.
 */
async function expectNoInnerScroll(page: import('@playwright/test').Page): Promise<void> {
  const geom = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('section.activity-panel');
    if (panel === null) {
      throw new Error('panel missing');
    }
    return { scrollHeight: panel.scrollHeight, clientHeight: panel.clientHeight };
  });
  expect(geom.scrollHeight).toBeLessThanOrEqual(geom.clientHeight);
}

/** Pin through a JS click: no actionability scroll, no preview. */
async function jsClick(page: import('@playwright/test').Page, day: string): Promise<void> {
  await page.evaluate((d: string) => {
    const el = document.querySelector<HTMLElement>(`[data-day="${d}"]`);
    if (el === null) {
      throw new Error(`no cell for ${d}`);
    }
    el.click();
  }, day);
}

/**
 * Real hover through the mouse pointer (pointerType mouse) WITHOUT
 * actionability scrolling: locator.hover() runs CDP scrollIntoViewIfNeeded
 * first and recentres the page, which races the deliberate window
 * placements the flip test performs. A cell sitting under the fixed site
 * header is first lifted below it with an instant window scroll (what a
 * visitor does; ySamples is document-relative, so window motion never
 * masks a layout shift).
 */
async function hoverCell(page: import('@playwright/test').Page, day: string): Promise<void> {
  await page.evaluate((d: string) => {
    const el = document.querySelector<HTMLElement>(`[data-day="${d}"]`);
    const header = document.querySelector('header');
    if (el === null || header === null) {
      throw new Error(`cell or header missing for ${d}`);
    }
    const clearance = header.getBoundingClientRect().bottom;
    const r = el.getBoundingClientRect();
    // outside the viewport in either direction, or under the fixed header:
    // park it just below the header (clamped by the document, as a visitor's
    // own scroll would be)
    if (r.top < clearance || r.bottom > window.innerHeight) {
      window.scrollTo({
        top: window.scrollY + r.top - clearance - 2,
        left: 0,
        behavior: 'instant',
      });
    }
  }, day);
  const box = await page.locator(`[data-day="${day}"]`).boundingBox();
  if (box === null) {
    throw new Error(`cell ${day} has no geometry (off the container window?)`);
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(150);
}

const RANGE_DAYS = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);

/**
 * A day whose cell is inside the parked scroll container's visible window.
 * filter(day) picks candidates from the enumerated range (the weekday
 * authority stays on the test side — the page is never asked about dates).
 */
async function visibleDayMatching(
  page: import('@playwright/test').Page,
  filter: (day: string) => boolean,
  prefer: 'newest' | 'rightmost' = 'rightmost',
): Promise<string> {
  const visible = await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('.activity-grid-scroll');
    if (scroller === null) {
      throw new Error('scroller missing');
    }
    const win = scroller.getBoundingClientRect();
    const out: Array<{ day: string; left: number; right: number }> = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-day]'))) {
      const r = el.getBoundingClientRect();
      if (r.left >= win.left && r.right <= win.right) {
        out.push({ day: el.getAttribute('data-day') as string, left: r.left, right: r.right });
      }
    }
    return out;
  });
  const matching = visible.filter(entry => filter(entry.day));
  expect(matching.length).toBeGreaterThan(0);
  if (prefer === 'newest') {
    return matching.reduce((a, b) => (a.day > b.day ? a : b)).day;
  }
  return matching.reduce((a, b) => (a.right > b.right ? a : b)).day;
}

test.describe('fine pointer @1440 — no shift, reserved heights', () => {
  test.use({ viewport: { width: 1440, height: 720 } });

  test('AC-5/UI-5: footer and card bottom identical across prompt→pin→hover→close→unpin', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    const samples: Array<Awaited<ReturnType<typeof ySamples>>> = [await ySamples(page)];

    await jsClick(page, FIXTURE_DETAIL_DAY); // pin
    samples.push(await ySamples(page));

    await hoverCell(page, FIXTURE_GAP_DAY); // hovered preview open
    await expect(page.locator('[role="tooltip"]')).toHaveCount(1); // guard a vacuous sample
    samples.push(await ySamples(page));

    await page.getByRole('button', { name: CLOSE_DAY }).click(); // close → prompt
    samples.push(await ySamples(page));

    await jsClick(page, FIXTURE_DETAIL_DAY); // re-pin…
    await jsClick(page, FIXTURE_DETAIL_DAY); // …and unpin
    samples.push(await ySamples(page));

    for (const s of samples) {
      expect(s.footer).toBe(samples[0].footer); // ±0 (NFR-8)
      expect(s.cardBottom).toBe(samples[0].cardBottom);
    }
  });

  test('UI-5: the R2 block is exactly 176 px in prompt and pinned states', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    expect((await page.locator('.activity-details-block').boundingBox())?.height).toBe(176);
    await jsClick(page, FIXTURE_DETAIL_DAY);
    expect((await page.locator('.activity-details-block').boundingBox())?.height).toBe(176);
    await expectNoInnerScroll(page); // wireframe P3 rows: no inner scrollbar
  });

  test('UI-8: the portaled tooltip paints the raised surface (portal inherits no section vars)', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    await hoverCell(page, FIXTURE_DETAIL_DAY);
    const paint = await page.evaluate(() => {
      const tip = document.querySelector<HTMLElement>('[role="tooltip"]');
      const panel = document.querySelector<HTMLElement>('section.activity-panel');
      if (tip === null || panel === null) {
        throw new Error('tooltip or panel missing');
      }
      const cs = getComputedStyle(tip);
      return {
        parent: tip.parentElement === null ? '' : tip.parentElement.tagName,
        tipBg: cs.backgroundColor,
        tipShadow: cs.boxShadow,
        tipBorder: cs.borderTopColor,
        // the panel sits INSIDE the section, where the inline custom
        // properties do inherit: its background is the same token value,
        // read by the browser rather than restated in this test
        panelBg: getComputedStyle(panel).backgroundColor,
        panelBorder: getComputedStyle(panel).borderTopColor,
      };
    });
    expect(paint.parent).toBe('BODY'); // overlay layer (design §8.4)
    expect(paint.tipBg).toBe(paint.panelBg); // both surfaceRaised — red as rgba(0,0,0,0) before the fix
    expect(paint.tipBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(paint.tipShadow).not.toBe('none');
    // the owner's report also saw the border fall back to the text colour
    expect(paint.tipBorder).toBe(paint.panelBorder); // both border token
    expect(paint.tipBorder).not.toBe(paint.tipBg); // visibly distinct from the fill
  });

  test('UI-8: right-edge hover keeps the tooltip inside the 16 px gutter', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    const day = await visibleDayMatching(page, () => true);
    await hoverCell(page, day);
    const geom = await page.evaluate(() => {
      const tipEl = document.querySelector<HTMLElement>('[role="tooltip"]');
      if (tipEl === null) {
        throw new Error('tooltip did not open');
      }
      return { right: tipEl.getBoundingClientRect().right, vw: window.innerWidth };
    });
    expect(geom.right).toBeLessThanOrEqual(geom.vw - 16 + 1);
  });

  test('UI-10: pinning a far day keeps the cell inside its own container window, page never scrolls', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    // scroll the grid back to the far left, then pin the far-right day
    await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.activity-grid-scroll');
      if (scroller === null) {
        throw new Error('scroller missing');
      }
      scroller.scrollLeft = 0;
    });
    const farDay = RANGE_DAYS[RANGE_DAYS.length - 1]; // newest = far right
    await jsClick(page, farDay);
    // wait for the pin to commit (panel leaves the prompt state)
    await expect(page.locator('section.activity-panel')).toContainText(formatDayLabel(farDay));
    const geom = await page.evaluate((d: string) => {
      const scroller = document.querySelector<HTMLElement>('.activity-grid-scroll');
      const cell = document.querySelector<HTMLElement>(`[data-day="${d}"]`);
      if (scroller === null || cell === null) {
        throw new Error('containers missing');
      }
      const win = scroller.getBoundingClientRect();
      const r = cell.getBoundingClientRect();
      return {
        inView: r.left >= win.left && r.right <= win.right,
        scrollLeft: scroller.scrollLeft,
        maxScroll: scroller.scrollWidth - scroller.clientWidth,
        x: window.scrollX,
        y: window.scrollY,
      };
    }, farDay);
    expect(geom.inView).toBe(true); // the cell sits inside the container window
    // the assignment can only sit inside the container's scrollable range
    expect(geom.scrollLeft).toBeGreaterThanOrEqual(0);
    expect(geom.scrollLeft).toBeLessThanOrEqual(geom.maxScroll);
    expect(geom.x).toBe(0); // the page itself never scrolled
    expect(geom.y).toBe(0);
  });
  test('UX screen: a keyboard-activated close keeps focus on the control', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    await jsClick(page, FIXTURE_DETAIL_DAY); // pin
    await expect(page.locator('section.activity-panel')).toContainText(
      formatDayLabel(FIXTURE_DETAIL_DAY),
    );
    const close = page.getByRole('button', { name: CLOSE_DAY });
    await close.focus();
    await page.keyboard.press('Enter'); // real keyboard activation
    await expect(page.locator('.activity-panel-prompt')).toHaveText(PANEL_PROMPT);
    const focus = await page.evaluate(() => {
      const el = document.activeElement;
      return {
        cls: el === null ? null : el.className,
        label: el === null ? null : el.getAttribute('aria-label'),
        tabIndex: el === null ? null : (el as HTMLElement).tabIndex,
      };
    });
    expect(focus.label).toBe(CLOSE_DAY); // focus stayed on the close control
    expect(String(focus.cls)).toContain('activity-panel-close--idle'); // faded out…
    expect(focus.tabIndex).toBe(-1); // …and off the tab order
    // invisible to pointer and AT alike: no role query finds it
    expect(await page.getByRole('button', { name: CLOSE_DAY }).count()).toBe(0);
    // clicking the faded control is dead: a hit-test at its centre misses it
    const dead = await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('.activity-panel-close--idle');
      if (btn === null) {
        throw new Error('idle control vanished');
      }
      const r = btn.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== btn;
    });
    expect(dead).toBe(true); // pointer-events: none
  });
});

test.describe('fine pointer @1440 short viewport — tooltip flip near the top', () => {
  // short viewport so the window can carry a top-row cell above the point
  // where a tooltip would fit: the flip rule must engage (UI-8)
  test.use({ viewport: { width: 1440, height: 400 } });

  test('UI-8: a top-row day hovered near the viewport top flips below at the cell bottom', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    // Sunday (weekdayOfYmd 0 = first cell row) inside the parked view
    const day = await visibleDayMatching(page, d => weekdayOfYmd(d) === 0, 'newest');
    // Scroll the window so the cell sits directly under the fixed site
    // header (a real visitor can hover no closer to the top than that):
    // still high enough that placeTooltip cannot fit its 214 px box above,
    // so the flip rule must engage. The site sets scroll-behavior: smooth,
    // so opt out or the hover would race the animation.
    await page.evaluate((d: string) => {
      const el = document.querySelector<HTMLElement>(`[data-day="${d}"]`);
      const header = document.querySelector('header');
      if (el === null || header === null) {
        throw new Error('cell or header vanished');
      }
      const top = header.getBoundingClientRect().bottom + 2;
      window.scrollTo({
        top: window.scrollY + el.getBoundingClientRect().top - top,
        left: 0,
        behavior: 'instant',
      });
    }, day);
    await page.waitForTimeout(50);
    await hoverCell(page, day);
    const tip = page.locator('[role="tooltip"]');
    await expect(tip).toHaveCount(1);
    await expect(tip).toHaveAttribute('data-placement', 'below');
    const check = await page.evaluate((d: string) => {
      const tipEl = document.querySelector<HTMLElement>('[role="tooltip"]');
      const cellEl = document.querySelector<HTMLElement>(`[data-day="${d}"]`);
      if (tipEl === null || cellEl === null) {
        throw new Error('tooltip or cell vanished');
      }
      return {
        tipTop: tipEl.getBoundingClientRect().top,
        cellBottom: cellEl.getBoundingClientRect().bottom,
      };
    }, day);
    expect(check.tipTop).toBeGreaterThanOrEqual(check.cellBottom - 1);
  });
});

test.describe('coarse touch @360 — tap pins, never previews', () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

  test('AC-2/UI-2/UI-5: tap pins with the full answer, no tooltip, 200 px block, no shift, no page h-scroll', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    const want = expectValuesFor(FIXTURE_DETAIL_DAY);
    const samples: Array<Awaited<ReturnType<typeof ySamples>>> = [await ySamples(page)];
    expect((await page.locator('.activity-details-block').boundingBox())?.height).toBe(200);

    await page.tap(`[data-day="${FIXTURE_DETAIL_DAY}"]`);
    await page.waitForTimeout(150);
    expect(await page.locator('[role="tooltip"]').count()).toBe(0); // touch never previews
    const panel = page.locator('section.activity-panel');
    await expect(panel).toContainText(want.label);
    for (const value of want.values) {
      await expect(panel).toContainText(value);
    }
    await expect(panel).toContainText(want.models);
    await expect(panel).toContainText(want.taskTypes);
    samples.push(await ySamples(page));

    // replace: tap another visible day
    const other = await visibleDayMatching(page, d => d !== FIXTURE_DETAIL_DAY);
    await page.tap(`[data-day="${other}"]`);
    await page.waitForTimeout(150);
    expect(await page.locator('[role="tooltip"]').count()).toBe(0);
    samples.push(await ySamples(page));

    // close via the named control
    await page.getByRole('button', { name: CLOSE_DAY }).tap();
    await expect(page.locator('.activity-panel-prompt')).toHaveText(PANEL_PROMPT);
    samples.push(await ySamples(page));

    for (const s of samples) {
      expect(s.footer).toBe(samples[0].footer);
      expect(s.cardBottom).toBe(samples[0].cardBottom);
    }
    const pageScroll = await page.evaluate(() => {
      const doc = document.documentElement;
      return doc.scrollWidth - doc.clientWidth;
    });
    expect(pageScroll).toBe(0); // no page horizontal scroll (NFR-8)
  });

  test('UI-4/AC-4: tapping the gap day answers with date, statement and three zeros', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    // bring the (older) gap day into the container's window, then tap it
    // (the day travels as an evaluate argument: module bindings do not
    // cross into the page)
    await page.evaluate((gapDay: string) => {
      const scroller = document.querySelector<HTMLElement>('.activity-grid-scroll');
      const cell = document.querySelector<HTMLElement>(`[data-day="${gapDay}"]`);
      if (scroller === null || cell === null) {
        throw new Error('containers missing');
      }
      const win = scroller.getBoundingClientRect();
      const r = cell.getBoundingClientRect();
      scroller.scrollLeft += r.left - win.left - 8;
    }, FIXTURE_GAP_DAY);
    await page.tap(`[data-day="${FIXTURE_GAP_DAY}"]`);
    const panel = page.locator('section.activity-panel');
    await expect(panel).toContainText(formatDayLabel(FIXTURE_GAP_DAY));
    await expect(panel).toContainText(NO_ACTIVITY);
    expect(await page.locator('.activity-panel-value').allTextContents()).toEqual(['0', '0', '0']);
    expect(await page.locator('[role="tooltip"]').count()).toBe(0);
  });
});

test.describe('fine pointer — marker payload', () => {
  test.use({ viewport: { width: 1440, height: 720 } });

  test('AC-6/UI-7: no MK- marker reaches the page in any interaction mode', async ({ page }) => {
    await mockActivity(page, markerBody());
    await settle(page);

    // hover mode (mouse pointer + debounce)
    await hoverCell(page, FIXTURE_DETAIL_DAY);
    expect(await page.locator('[role="tooltip"]').count()).toBe(1);
    expect(await page.content()).not.toMatch(/MK-/);
    await page.mouse.move(0, 0); // pointer-out closes
    await page.waitForTimeout(150);

    // pin mode (click)
    await jsClick(page, FIXTURE_DETAIL_DAY);
    await expect(page.locator('section.activity-panel')).toContainText(formatDayLabel(FIXTURE_DETAIL_DAY));
    expect(await page.content()).not.toMatch(/MK-/);

    // keyboard mode (focus without any pointer)
    await page.evaluate(() => {
      const cells = document.querySelectorAll<HTMLElement>('[data-day]');
      const el = cells.item(10);
      if (el === null) {
        throw new Error('no cells');
      }
      el.focus();
    });
    await expect(page.locator('[role="tooltip"]')).toHaveCount(1);
    expect(await page.content()).not.toMatch(/MK-/);
  });
});

test.describe('fine pointer — prefers-reduced-motion', () => {
  // 800 px (fine pointer): the canvas overflows the container here (it fits
  // at 1440), so this is where the into-view assignment must be final on the
  // very first sample (UI-10, owner decision).
  test.use({ viewport: { width: 800, height: 720 }, reducedMotion: 'reduce' });

  test('UI-10: the into-view assignment is already final on the first sample', async ({ page }) => {
    await mockActivity(page);
    await settle(page);
    const farDay = RANGE_DAYS[RANGE_DAYS.length - 1];
    // sanity: at this width the day really starts off the visible window
    const offView = await page.evaluate((d: string) => {
      const scroller = document.querySelector<HTMLElement>('.activity-grid-scroll');
      if (scroller === null) {
        throw new Error('scroller missing');
      }
      scroller.scrollLeft = 0;
      const cell = document.querySelector<HTMLElement>(`[data-day="${d}"]`);
      if (cell === null) {
        throw new Error('cell missing');
      }
      const win = scroller.getBoundingClientRect();
      const r = cell.getBoundingClientRect();
      return r.right > win.right;
    }, farDay);
    expect(offView).toBe(true);

    await jsClick(page, farDay);
    await expect(page.locator('section.activity-panel')).toContainText(formatDayLabel(farDay));
    // first sample right after the pin: the assignment already happened
    const first = await page.evaluate((d: string) => {
      const scroller = document.querySelector<HTMLElement>('.activity-grid-scroll');
      const cell = document.querySelector<HTMLElement>(`[data-day="${d}"]`);
      if (scroller === null || cell === null) {
        throw new Error('containers missing');
      }
      const win = scroller.getBoundingClientRect();
      const r = cell.getBoundingClientRect();
      return {
        left: scroller.scrollLeft,
        behavior: getComputedStyle(scroller).scrollBehavior,
        inView: r.left >= win.left && r.right <= win.right,
        windowScroll: window.scrollX + window.scrollY,
      };
    }, farDay);
    expect(first.inView).toBe(true); // cell inside the container window at once
    expect(first.left).toBeGreaterThan(0); // the assignment really moved it
    expect(first.behavior).toBe('auto'); // direct assignment, never smooth
    expect(first.windowScroll).toBe(0); // the page itself never moved
    // and it stays exactly there: no animation catching up later
    await page.waitForTimeout(400);
    const later = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.activity-grid-scroll');
      return (scroller as HTMLElement).scrollLeft;
    });
    expect(later).toBe(first.left);
  });
});

/** range sanity: the far-right pin candidate really is the newest day. */
test('spec sanity: enumerated range ends at the fixture to-day', () => {
  expect(RANGE_DAYS[RANGE_DAYS.length - 1]).toBe(FIXTURE_TO_DAY);
  expect(FIXTURE_GAP_DAY >= FIXTURE_FROM_DAY && FIXTURE_GAP_DAY <= FIXTURE_TO_DAY).toBe(true);
});
