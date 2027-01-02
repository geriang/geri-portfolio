/**
 * US-28 acceptance (AC-1 to AC-9). Run with the frontend jest config:
 *   cd frontend && npx jest -c jest.config.js --roots $PWD/../tests/acceptance --rootDir $PWD --modulePaths $PWD/node_modules us28
 * @jest-environment jsdom
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { TextDecoder, TextEncoder } from 'util';
import Layout from '@/components/Layout';
import HomePage from '@/app/page';
import { metadata } from '@/app/layout';

Object.assign(globalThis, { TextEncoder, TextDecoder });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { renderToString } = require('react-dom/server') as typeof import('react-dom/server');

jest.mock('next/navigation', () => ({ usePathname: () => '/' }));

const SRC = path.join(process.cwd(), 'src');

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === '__tests__' || e.name === 'node_modules') continue;
      walk(p, out);
    } else if (!/\.test\./.test(e.name)) out.push(p);
  }
  return out;
}

function lum(hex: string) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe('US-28', () => {
  beforeEach(() => {
    (global as any).fetch = jest.fn(() => new Promise(() => {}));
    (window as any).scrollTo = jest.fn();
  });
  afterEach(() => jest.useRealTimers());

  it('AC-1 brand link and title', () => {
    render(<Layout><p>x</p></Layout>);
    const brand = screen.getByRole('link', { name: 'Traverser' });
    expect(brand).toHaveAttribute('href', '/');
    expect(metadata.title).toBe('Traverser');
  });

  it('AC-2 description', () => {
    expect(metadata.description).toBe('A personal outlet for thinking out loud about open-source AI.');
  });

  it('AC-3 footer text with current year, old text absent', () => {
    const { container } = render(<Layout><p>x</p></Layout>);
    const footer = container.querySelector('footer')!;
    expect(footer.textContent!.replace(/\s+/g, ' ').trim()).toBe(`Copyright ${new Date().getFullYear()} Traverser`);
    expect(container.textContent).not.toContain('Personal All Rights Reserved');
  });

  it.each([
    ['2026-12-31T23:59:00', '2026'],
    ['2027-01-01T00:00:00', '2027'],
  ])('AC-4 year at %s, no console warnings through hydration', async (when, year) => {
    jest.useFakeTimers({ now: new Date(when) });
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const html = renderToString(<Layout><p>x</p></Layout>);
    const el = document.createElement('div');
    el.innerHTML = html;
    document.body.appendChild(el);
    await act(async () => {
      hydrateRoot(el, <Layout><p>x</p></Layout>);
    });
    expect(el.querySelector('footer')!.textContent!.replace(/\s+/g, ' ')).toContain(`Copyright ${year} Traverser`);
    expect(err).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    err.mockRestore(); warn.mockRestore();
    document.body.removeChild(el);
  });

  it('AC-5 accent tokens and no old green / dark text on accent', () => {
    const css = fs.readFileSync(path.join(SRC, 'app', 'globals.css'), 'utf8');
    expect(css).toMatch(/--color-accent:\s*#ff5c5c/i);
    expect(css).toMatch(/--color-on-accent:\s*#0a0a0a/i);
    for (const f of walk(SRC)) expect(fs.readFileSync(f, 'utf8').toLowerCase()).not.toContain('#18d26e');
    for (const f of ['components/Layout.tsx', 'components/SocialLinks.tsx'])
      expect(fs.readFileSync(path.join(SRC, f), 'utf8')).not.toMatch(/text-black|text-\[#000/);
  });

  it('AC-6 forbidden strings absent from source', () => {
    for (const f of walk(SRC)) {
      const t = fs.readFileSync(f, 'utf8');
      expect(t).not.toContain('Tech Portfolio');
      expect(t).not.toContain('Personal All Rights Reserved');
    }
  });

  it('AC-7 contrast', () => {
    expect(ratio('#0a0a0a', '#ff5c5c')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('#ff5c5c', '#000000')).toBeGreaterThanOrEqual(3);
    expect(ratio('#ff5c5c', '#0a0a0a')).toBeGreaterThanOrEqual(3);
  });

  it('AC-8 LinkedIn and GitHub in hero and footer', () => {
    const { container } = render(<HomePage />);
    const footer = container.querySelector('footer') as HTMLElement;
    const main = container.querySelector('main') as HTMLElement;
    for (const scope of [main, footer]) {
      const li = within(scope).getByRole('link', { name: 'LinkedIn' });
      const gh = within(scope).getByRole('link', { name: 'GitHub' });
      expect(li.getAttribute('href')).toMatch(/linkedin\.com/);
      expect(gh.getAttribute('href')).toMatch(/github\.com/);
    }
  });

  it('AC-9 chat button and scroll-to-top', () => {
    render(<Layout><p>x</p></Layout>);
    expect(screen.getByRole('button', { name: /chat/i })).toBeInTheDocument();
    const top = screen.getByRole('link', { name: 'Scroll to top' });
    expect(top.className).toContain('invisible');
    act(() => { (window as any).scrollY = 150; window.dispatchEvent(new Event('scroll')); });
    expect(top.className).not.toContain('invisible');
    top.click();
    expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    (window as any).scrollY = 0;
  });
});
