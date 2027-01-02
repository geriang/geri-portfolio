import { render, screen, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import HomePage from '@/app/page';
import { SITE } from '@/data/content';

expect.extend(toHaveNoViolations);

// FR-27 draft copy pinned from docs/product/stories/US-29-home-hero-wording.md,
// independent of the data module; the data module is separately asserted to
// hold exactly these values (AC-1, AC-3).
const PRONUNCIATION = '/trəˈvəːsə/ · noun · one who travels across, over or through something';
const TYPED_LEAD = 'Traversing';
const TYPED_WORDS = ['domains', 'roles', 'environments'];
const NOTE = 'A personal outlet for thinking out loud about open-source AI.';

function renderHero() {
  const result = render(<HomePage />);
  // The hero is the first <section> of the page (the activity section follows).
  const hero = result.container.querySelector('section') as HTMLElement;
  return { ...result, hero };
}

test('the content data module holds the FR-27 hero copy (AC-3)', () => {
  expect(SITE.title).toBe('Traverser');
  expect(SITE.heroPronunciation).toBe(PRONUNCIATION);
  expect(SITE.typedLead).toBe(TYPED_LEAD);
  expect([...SITE.typedWords]).toEqual(TYPED_WORDS);
  expect(SITE.note).toBe(NOTE);
});

test('the hero shows the name as the page\u2019s only h1 (AC-1)', () => {
  const { hero } = renderHero();
  expect(within(hero).getByRole('heading', { level: 1, name: 'Traverser' })).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
});

test('the hero shows the pronunciation line (AC-1)', () => {
  const { hero } = renderHero();
  expect(within(hero).getByText(SITE.heroPronunciation)).toBeInTheDocument();
  expect(within(hero).getByText(PRONUNCIATION)).toBeInTheDocument();
});

test('the typed line shows the lead on first render and the words for screen readers (AC-1, AC-2)', () => {
  const { hero } = renderHero();
  // On first render the typed word is still empty; the static lead keeps the
  // line from collapsing.
  expect(hero.textContent).toContain(TYPED_LEAD);
  const srOnly = hero.querySelector('.sr-only') as HTMLElement;
  expect(srOnly.textContent).toBe(SITE.typedWords.join(', '));
  expect([...SITE.typedWords]).toEqual(['domains', 'roles', 'environments']);
});

test('the hero shows the note (AC-1)', () => {
  const { hero } = renderHero();
  expect(within(hero).getByText(SITE.note)).toBeInTheDocument();
  expect(within(hero).getByText(NOTE)).toBeInTheDocument();
});

test('the hero keeps the LinkedIn and GitHub links with the same targets (AC-4)', () => {
  const { hero } = renderHero();
  const links = within(hero).getAllByRole('link');
  expect(links).toHaveLength(2);
  expect(within(hero).getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', SITE.linkedin);
  expect(within(hero).getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', SITE.github);
});

test('the sample name and role copy are absent from the hero (AC-5)', () => {
  const { hero } = renderHero();
  const gone = ['Alex Morgan', 'Data & Product', 'Explorer, Designer, Maker, Mentor', 'Sample portfolio generated'];
  for (const text of gone) {
    expect(within(hero).queryByText(text, { exact: false })).toBeNull();
  }
});

test('the hero has no axe violations', async () => {
  const { hero } = renderHero();
  expect(await axe(hero)).toHaveNoViolations();
});
