import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import Layout from '@/components/Layout';

expect.extend(toHaveNoViolations);

let mockPath = '/';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath,
}));

function renderLayout(path = '/') {
  mockPath = path;
  return render(
    <Layout>
      <div>Test content</div>
    </Layout>
  );
}

const OLD = ['Technical Skill', 'Framework', 'Resume', 'Portfolio'];

test('menu button toggles aria-expanded and the list', async () => {
  const user = userEvent.setup();
  renderLayout();
  const button = screen.getByRole('button', { name: 'Menu' });
  const list = document.getElementById('site-menu') as HTMLElement;
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(button).toHaveAttribute('aria-controls', 'site-menu');
  expect(list.className).toContain('hidden');
  await user.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(list.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  expect(within(list).getAllByRole('link').map(a => a.textContent)).toEqual(['Home', 'About', 'Logs']);
  await user.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(list.className).toContain('hidden');
});

test.each([
  ['/', 'Home'],
  ['/about', 'About'],
  ['/logs', 'Logs'],
])('on %s only %s is the current page', async (path, label) => {
  const user = userEvent.setup();
  renderLayout(path);
  await user.click(screen.getByRole('button', { name: 'Menu' }));
  const current = document.querySelectorAll('#site-menu [aria-current="page"]');
  expect(current).toHaveLength(1);
  expect(current[0].textContent).toBe(label);
  expect(current[0].className).toContain('text-accent');
});

test('keyboard: Tab, Enter, Space, entries and Escape', async () => {
  const user = userEvent.setup();
  renderLayout();
  await user.tab(); // brand link
  await user.tab(); // menu button
  const button = screen.getByRole('button', { name: 'Menu' });
  expect(button).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(button).toHaveAttribute('aria-expanded', 'true');
  await user.keyboard(' ');
  expect(button).toHaveAttribute('aria-expanded', 'false');
  await user.keyboard('{Enter}');
  for (const name of ['Home', 'About', 'Logs']) {
    await user.tab();
    expect(screen.getByRole('link', { name })).toHaveFocus();
  }
  await user.keyboard('{Escape}');
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(button).toHaveFocus();
});

test('old entries are absent closed and open', async () => {
  const user = userEvent.setup();
  renderLayout();
  for (const old of OLD) expect(screen.queryByText(old)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Menu' }));
  for (const old of OLD) expect(screen.queryByText(old)).toBeNull();
});

test('header has no axe violations closed and open', async () => {
  const user = userEvent.setup();
  renderLayout('/about');
  const header = document.querySelector('header') as HTMLElement;
  expect(await axe(header)).toHaveNoViolations();
  await user.click(screen.getByRole('button', { name: 'Menu' }));
  expect(await axe(header)).toHaveNoViolations();
});
