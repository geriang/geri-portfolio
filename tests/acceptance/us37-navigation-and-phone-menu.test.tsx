/**
 * US-37 acceptance (AC-1 to AC-8; AC-9 is owner-run). Run with the frontend jest config:
 *   cd frontend && npx jest -c jest.config.js --roots $PWD/../tests/acceptance --rootDir $PWD --modulePaths $PWD/node_modules us37
 * Browser-only halves (Playwright widths, scrollWidth) are not covered here; see the report.
 * @jest-environment jsdom
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import Layout from '@/components/Layout';
import { NAV } from '@/data/content';
import type { NavItem } from '@/data/content';

expect.extend(toHaveNoViolations);

let mockPath = '/';
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }));

const OLD = ['Technical Skill', 'Framework', 'Resume', 'Portfolio'];
const EXPECTED = [
  ['Home', '/'],
  ['About', '/about'],
  ['Logs', '/logs'],
];

function renderAt(p = '/') {
  mockPath = p;
  return render(
    <Layout>
      <div>content</div>
    </Layout>,
  );
}
const header = () => document.querySelector('header') as HTMLElement;
const button = () => within(header()).getByRole('button', { name: 'Menu' });

describe('US-37 AC-1 header entries', () => {
  it('NAV data is exactly Home, About, Logs in order', () => {
    expect(NAV.map(n => [n.label, n.href])).toEqual(EXPECTED);
  });
  it.each(['/', '/about', '/logs', '/other'])('header at %s has exactly three nav links with the right hrefs', p => {
    renderAt(p);
    const links = within(within(header()).getByRole('navigation')).getAllByRole('link', { hidden: true });
    expect(links.map(l => [l.textContent, l.getAttribute('href')])).toEqual(EXPECTED);
  });
});

describe('US-37 AC-2 phone menu toggles', () => {
  it('list is hidden-by-class when closed, opens on click, closes on second click', async () => {
    renderAt('/');
    const list = document.getElementById(button().getAttribute('aria-controls') as string) as HTMLElement;
    expect(list).not.toBeNull();
    // closed: not displayed below xl (class "hidden" without an open-state class)
    expect(list.className).toMatch(/(^|\s)hidden(\s|$)/);
    await userEvent.click(button());
    expect(list.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(within(list).getAllByRole('link').map(l => l.textContent)).toEqual(['Home', 'About', 'Logs']);
    await userEvent.click(button());
    expect(list.className).toMatch(/(^|\s)hidden(\s|$)/);
  });
});

describe('US-37 AC-3 current page', () => {
  it.each([['/', 'Home'], ['/about', 'About'], ['/logs', 'Logs']])('at %s only %s is current', async (p, label) => {
    renderAt(p);
    await userEvent.click(button());
    const cur = within(header()).getAllByRole('link').filter(l => l.getAttribute('aria-current') === 'page');
    expect(cur.map(l => l.textContent)).toEqual([label]);
    expect(cur[0].className).toMatch(/text-accent/);
    within(header()).getAllByRole('link').filter(l => l !== cur[0] && l.textContent !== 'Traverser')
      .forEach(l => expect(l.className).not.toMatch(/(^|\s)text-accent(\s|$)/));
  });
  it('no entry is current on an unknown path', async () => {
    renderAt('/about-x');
    await userEvent.click(button());
    const cur = within(header()).getAllByRole('link').filter(l => l.getAttribute('aria-current') === 'page');
    expect(cur.map(l => l.textContent)).toEqual([]);
  });
});

describe('US-37 AC-4 keyboard', () => {
  it('button exposes state, Enter and Space toggle, entries reachable, Escape closes and refocuses', async () => {
    const user = userEvent.setup();
    renderAt('/');
    const b = button();
    expect(b.tagName).toBe('BUTTON');
    expect(b).toHaveAttribute('aria-expanded', 'false');
    // reach the button with Tab (brand link first)
    for (let i = 0; i < 5 && document.activeElement !== b; i++) await user.tab();
    expect(b).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(b).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard(' ');
    expect(b).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('{Enter}');
    for (const label of ['Home', 'About', 'Logs']) {
      await user.tab();
      expect(screen.getByRole('link', { name: label })).toHaveFocus();
    }
    await user.keyboard('{Escape}');
    expect(b).toHaveAttribute('aria-expanded', 'false');
    expect(b).toHaveFocus();
  });
  it('Escape closes when focus is still on the button', async () => {
    const user = userEvent.setup();
    renderAt('/');
    await user.click(button());
    await user.keyboard('{Escape}');
    expect(button()).toHaveAttribute('aria-expanded', 'false');
  });
  it('axe reports no violations in the header, closed and open', async () => {
    const user = userEvent.setup();
    renderAt('/about');
    expect(await axe(header())).toHaveNoViolations();
    await user.click(button());
    expect(await axe(header())).toHaveNoViolations();
  });
});

describe('US-37 AC-6 optional children, nothing rendered', () => {
  it('type allows children on an entry', () => {
    const sample: NavItem = { href: '/logs', label: 'Logs', children: [{ href: '/logs/x', label: 'SubEntryX' }] };
    expect(sample.children).toHaveLength(1);
    expect(NAV.every(n => n.children === undefined || Array.isArray(n.children))).toBe(true);
  });
  it('compiler rejects a wrong children type', () => {
    // @ts-expect-error children must be NavItem[]
    const bad: NavItem = { href: '/', label: 'x', children: 'nope' };
    expect(bad).toBeDefined();
  });
  it('a children entry is not rendered (source does not read children)', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/Layout.tsx'), 'utf8');
    expect(src).not.toMatch(/\.children\b.*NAV|item\.children/);
  });
});

describe('US-37 AC-7 old entries gone', () => {
  it('not in NAV', () => {
    const all = JSON.stringify(NAV);
    OLD.forEach(o => expect(all).not.toContain(o));
  });
  it('not in header closed or open', async () => {
    renderAt('/');
    OLD.forEach(o => expect(header().textContent).not.toContain(o));
    await userEvent.click(button());
    OLD.forEach(o => expect(header().textContent).not.toContain(o));
  });
});

describe('US-37 AC-8 no redirect, rewrite or server setting', () => {
  it('next.config has none and still exports statically', () => {
    const cfg = fs.readFileSync(path.join(process.cwd(), 'next.config.js'), 'utf8');
    expect(cfg).not.toMatch(/redirects|rewrites|headers/);
    expect(cfg).toMatch(/output:\s*['"]export['"]/);
    expect(fs.existsSync(path.join(process.cwd(), 'src/middleware.ts'))).toBe(false);
    expect(fs.existsSync(path.join(process.cwd(), 'middleware.ts'))).toBe(false);
  });
});
