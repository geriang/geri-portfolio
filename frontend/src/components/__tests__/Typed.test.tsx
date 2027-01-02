import { render, act } from '@testing-library/react';
import { Typed } from '@/components/Typed';
import { SITE } from '@/data/content';

// Timing constants of components/Typed.tsx (kept unchanged by US-29):
// 100 ms per character typing, 2 s hold, 50 ms per character deleting,
// 500 ms pause before the next word.
const TYPE_MS = 100;
const HOLD_MS = 2000;
const DELETE_MS = 50;
const PAUSE_MS = 500;

function advance(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

/** The visible word span inside the aria-hidden wrapper. */
function wordSpanOf(container: HTMLElement) {
  return container.querySelector('[aria-hidden="true"] > span:first-child') as HTMLElement;
}

/** Advance from "word fully typed" to "next word fully typed". */
const toNextWord = (word: string, next: string) =>
  HOLD_MS + word.length * DELETE_MS + PAUSE_MS + next.length * TYPE_MS;

describe('Typed with the US-29 hero words', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('cycles domains, roles, environments in that order (AC-2)', () => {
    const { container } = render(<Typed items={[...SITE.typedWords]} />);
    const wordSpan = wordSpanOf(container);
    const [first, second, third] = SITE.typedWords;
    expect([...SITE.typedWords]).toEqual(['domains', 'roles', 'environments']);

    const seen: string[] = [];
    advance(first.length * TYPE_MS);
    seen.push(wordSpan.textContent ?? '');
    advance(toNextWord(first, second));
    seen.push(wordSpan.textContent ?? '');
    advance(toNextWord(second, third));
    seen.push(wordSpan.textContent ?? '');

    expect(seen).toEqual(['domains', 'roles', 'environments']);
  });

  test('keeps the screen-reader word list and the caret span', () => {
    const { container } = render(<Typed items={[...SITE.typedWords]} />);
    expect(container.querySelector('.sr-only')?.textContent).toBe(SITE.typedWords.join(', '));
    const caret = container.querySelector('.typed-cursor');
    expect(caret).not.toBeNull();
    expect(caret?.textContent).toBe('|');
  });

  test('the typed word is empty between words while the screen-reader list stays', () => {
    const { container } = render(<Typed items={[...SITE.typedWords]} />);
    const wordSpan = wordSpanOf(container);
    const [first, second] = SITE.typedWords;
    advance(first.length * TYPE_MS + HOLD_MS + first.length * DELETE_MS);
    expect(wordSpan.textContent).toBe('');
    expect(container.querySelector('.sr-only')?.textContent).toBe(SITE.typedWords.join(', '));
    advance(PAUSE_MS + second.length * TYPE_MS);
    expect(wordSpan.textContent).toBe(second);
  });
});
