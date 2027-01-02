import React from 'react';
import { act, render } from '@testing-library/react';
import { TextDecoder, TextEncoder } from 'util';
import { hydrateRoot } from 'react-dom/client';
import { FooterYear, getCurrentYear } from '@/components/FooterYear';

Object.assign(globalThis, { TextEncoder, TextDecoder });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { renderToString } = require('react-dom/server') as typeof import('react-dom/server');

const Footer = () => (
  <footer>
    Copyright <FooterYear /> <strong>Traverser</strong>
  </footer>
);
const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('FooterYear', () => {
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test.each([
    ['2026-12-31T23:59:00', 2026],
    ['2027-01-01T00:00:00', 2027],
  ])('hydrates at %s and shows %i without warnings', async (iso, year) => {
    jest.setSystemTime(new Date(iso));
    const html = renderToString(<Footer />);
    expect(text(Object.assign(document.createElement('div'), { innerHTML: html }))).toBe('Copyright Traverser');

    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    await act(async () => {
      hydrateRoot(container, <Footer />);
    });
    expect(text(container)).toBe(`Copyright ${year} Traverser`);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    container.remove();
  });

  test('falls back to "Copyright Traverser" when the year is unavailable', () => {
    jest.spyOn(Date.prototype, 'getFullYear').mockReturnValue(NaN);
    expect(getCurrentYear()).toBeNull();
    const { container } = render(<Footer />);
    expect(text(container)).toBe('Copyright Traverser');
  });

  test('getCurrentYear returns null when reading the date throws', () => {
    const bad = { getFullYear: () => { throw new Error('x'); } } as unknown as Date;
    expect(getCurrentYear(bad)).toBeNull();
    expect(getCurrentYear(new Date(2030, 5, 1))).toBe(2030);
  });
});
