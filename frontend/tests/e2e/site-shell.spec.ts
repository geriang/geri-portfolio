import { test, expect } from '@playwright/test';

const cases: Array<[string, string, string]> = [
  ['2026-12-31T23:59:00', '2026', '31 December 23:59'],
  ['2027-01-01T00:00:00', '2027', '1 January 00:00'],
];

for (const [iso, year, label] of cases) {
  test(`footer shows ${year} at ${label}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await page.clock.install({ time: new Date(iso) });
    await page.goto('http://localhost:3000');
    await expect(page).toHaveTitle('Traverser');
    await expect(page.getByRole('contentinfo')).toContainText(`Copyright ${year} Traverser`);
    expect(errors.filter(e => /hydrat/i.test(e))).toEqual([]);
  });
}
