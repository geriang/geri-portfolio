import { test, expect, Page } from '@playwright/test';

const BASE = 'http://localhost:3000';

async function noHorizontalScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

async function axeHeader(page: Page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await (window as any).axe.run('header');
    return r.violations.map((v: { id: string }) => v.id);
  });
}

test.describe('navigation at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('three links in order and no menu button', async ({ page }) => {
    await page.goto(BASE);
    const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
    await expect(links).toHaveText(['Home', 'About', 'Logs']);
    await expect(links).toHaveCount(3);
    const hrefs = await links.evaluateAll(els => els.map(e => e.getAttribute('href')));
    expect(hrefs).toEqual(['/', '/about', '/logs']);
    await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
    await noHorizontalScroll(page);
  });

  test('axe reports no violations in the header', async ({ page }) => {
    await page.goto(BASE);
    expect(await axeHeader(page)).toEqual([]);
  });
});

test.describe('navigation at 360 px', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('links hidden, button opens and closes the list', async ({ page }) => {
    await page.goto(BASE);
    const nav = page.getByRole('navigation', { name: 'Main' });
    const button = page.getByRole('button', { name: 'Menu' });
    await expect(button).toBeVisible();
    await expect(nav.getByRole('link', { includeHidden: true })).toHaveCount(3);
    for (const name of ['Home', 'About', 'Logs']) {
      const link = nav.getByRole('link', { name, includeHidden: true });
      await expect(link).toHaveCount(1);
      await expect(link).toBeHidden();
    }
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    for (const name of ['Home', 'About', 'Logs']) {
      await expect(nav.getByRole('link', { name })).toBeVisible();
    }
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    const about = nav.getByRole('link', { name: 'About', includeHidden: true });
    await expect(about).toHaveCount(1);
    await expect(about).toBeHidden();
    await noHorizontalScroll(page);
  });

  test('axe reports no violations in the header, closed and open', async ({ page }) => {
    await page.goto(BASE);
    expect(await axeHeader(page)).toEqual([]);
    await page.getByRole('button', { name: 'Menu' }).click();
    expect(await axeHeader(page)).toEqual([]);
  });
});
