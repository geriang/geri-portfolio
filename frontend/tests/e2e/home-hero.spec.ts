/**
 * US-29 Playwright hero suite (UI-6, UI-7, UI-8). The static export is
 * served by the test:e2e pipeline on :3000 with
 * NEXT_PUBLIC_API_URL=http://localhost:8080 baked in, so the activity
 * request is always intercepted with the generated fixture — the backend
 * never serves real data here, and only the fixture module feeds payloads.
 */
import { test, expect, Page, Locator, ElementHandle } from '@playwright/test';
import { fixturePayload } from '../../src/components/activity/__fixtures__/activityFixture';

const BASE = 'http://localhost:3000';
const ACTIVITY_URL = 'http://localhost:8080/activity';
const LEAD = 'Traversing';
const LONGEST_WORD = 'environments';

async function mockActivity(page: Page): Promise<void> {
  await page.route(ACTIVITY_URL, route =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(fixturePayload()),
    }),
  );
}

async function noHorizontalScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

const hero = (page: Page): Locator => page.locator('main section').first();

/** A box fully inside the viewport horizontally and not above it. */
async function expectInsideViewport(loc: Locator | ElementHandle, viewportWidth: number) {
  const box = await loc.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewportWidth);
  expect(box!.y).toBeGreaterThanOrEqual(0);
}

/**
 * The four hero text lines: h1, then the pronunciation, typed and note
 * paragraphs in document order.
 */
function heroLines(page: Page) {
  const section = hero(page);
  return {
    h1: section.locator('h1'),
    pronunciation: section.locator('p').nth(0),
    typed: section.locator('p').nth(1),
    note: section.locator('p').nth(2),
  };
}

test.describe('home hero at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('no horizontal scroll and the four text lines are inside the viewport (UI-6)', async ({ page }) => {
    await mockActivity(page);
    await page.goto(BASE);
    await noHorizontalScroll(page);
    const lines = heroLines(page);
    await expect(lines.h1).toHaveText('Traverser');
    for (const line of [lines.h1, lines.pronunciation, lines.typed, lines.note]) {
      await expectInsideViewport(line, 1280);
    }
  });
});

test.describe('home hero at 360 px', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('no horizontal scroll and the four text lines are inside the viewport (UI-6)', async ({ page }) => {
    await mockActivity(page);
    await page.goto(BASE);
    await noHorizontalScroll(page);
    const lines = heroLines(page);
    await expect(lines.h1).toHaveText('Traverser');
    for (const line of [lines.h1, lines.pronunciation, lines.typed, lines.note]) {
      await expectInsideViewport(line, 360);
    }
  });

  test('the longest typed state stays inside the viewport (UI-7)', async ({ page }) => {
    await mockActivity(page);
    await page.goto(BASE);
    // The first cycle reaches the longest word in about 9 s at the
    // existing timing; the default 30 s timeout suffices.
    const handle = await page.waitForFunction(
      (expected: string) => {
        // Visible text of a <p> minus the screen-reader word list
        // (.sr-only) and the typing caret (.typed-cursor), which live in
        // the typed line's markup. Self-contained: Playwright serializes
        // this callback into the page.
        const skip = (el: Element) =>
          el.classList.contains('sr-only') || el.classList.contains('typed-cursor');
        const visible = (p: Element): string => {
          let out = '';
          p.childNodes.forEach(node => {
            if (node.nodeType === Node.TEXT_NODE) {
              out += node.textContent;
              return;
            }
            if (node instanceof Element && skip(node)) return;
            node.childNodes.forEach(child => {
              if (child.nodeType === Node.TEXT_NODE) out += child.textContent;
              else if (child instanceof Element && !skip(child)) out += child.textContent;
            });
          });
          return out.trim();
        };
        return (
          Array.from(document.querySelectorAll('main section p')).find(p => visible(p) === expected) || null
        );
      },
      `${LEAD} ${LONGEST_WORD}`,
      { timeout: 30000, polling: 250 },
    );
    const typedP = handle.asElement();
    expect(typedP).not.toBeNull();
    await expectInsideViewport(typedP!, 360);
  });
});

test.describe('hero request log', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the hero adds no network request of its own (UI-8)', async ({ page }) => {
    await mockActivity(page);
    const requests: { url: string; method: string }[] = [];
    page.on('request', req => requests.push({ url: req.url(), method: req.method() }));
    const activitySettled = page.waitForResponse(ACTIVITY_URL);
    await page.goto(BASE);
    await activitySettled;

    // Pre-existing requests only: the document, same-origin Next static
    // scripts and stylesheets, the Google Fonts preconnect/stylesheet/font
    // files from layout.tsx, and the activity API GET (US-6 behaviour).
    const allowed = (url: string) =>
      url === `${BASE}/` ||
      url === `${BASE}/index.html` ||
      url.startsWith(`${BASE}/_next/static/`) ||
      url.startsWith('https://fonts.googleapis.com/') ||
      url.startsWith('https://fonts.gstatic.com/') ||
      url === ACTIVITY_URL;
    const offenders = requests.filter(r => !allowed(r.url));
    expect(offenders).toEqual([]);

    const activityRequests = requests.filter(r => r.url === ACTIVITY_URL);
    expect(activityRequests.length).toBeGreaterThan(0);
    expect(activityRequests.every(r => r.method === 'GET')).toBe(true);

    await expect(hero(page).locator('img')).toHaveCount(0);
  });
});
