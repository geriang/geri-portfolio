/**
 * US-6 task 17(a): label-skip RTL test. The fixture's served range starts
 * mid-month at 2025-11-27 (a Thursday), which is exactly where the owner's
 * visual pass caught "NOV"/"DEC" printing on top of each other: the old
 * gate only rejected SAME-column landings, and a three-character
 * font.size.xs caption is wider than one fine pitch.
 *
 * jsdom has no layout, so this test asserts the DOM contract the fix
 * depends on: the width-aware skip gate (grid-column starts pairwise at
 * least MONTH_LABEL_MIN_COLUMN_GAP apart in document order, covering the
 * first two labels) and the per-label span the clipped band needs. Pixel
 * positions are asserted in the Playwright label-position spec.
 */
import { render } from '@testing-library/react';
import { ActivityGrid, MONTH_LABEL_MIN_COLUMN_GAP } from '../ActivityGrid';
import { buildDayCells } from '../dayGrid';
import { computeQuartiles } from '../intensity';
import { FIXTURE_FROM_DAY, FIXTURE_TO_DAY, fixturePayload } from '../__fixtures__/activityFixture';

const rows = fixturePayload().rows;

const cellsOver = (from: string, to: string) => {
  const cells = buildDayCells({ from, to }, rows);
  const quartiles = computeQuartiles(
    cells.filter(cell => !cell.isEmpty && cell.tokens > 0).map(cell => cell.tokens),
  );
  return { cells, quartiles };
};

const monthLabelEls = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('.activity-month-label'));

const labelStarts = (container: HTMLElement): number[] =>
  monthLabelEls(container).map(el => Number(el.style.gridColumnStart));

const labelTexts = (container: HTMLElement): string[] => monthLabelEls(container).map(el => el.textContent as string);

/** Assert consecutive starts are at least MONTH_LABEL_MIN_COLUMN_GAP apart. */
const expectPairwiseSpaced = (starts: number[]): void => {
  for (let i = 1; i < starts.length; i += 1) {
    expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(MONTH_LABEL_MIN_COLUMN_GAP);
  }
};

describe('ActivityGrid month-label skip gate (task 17)', () => {
  test('mid-month start 2025-11-27: NOV/DEC pair is spaced or skipped, starts pairwise >= the gap, texts at most once', () => {
    // Sub-range starting exactly at the owner-reported mid-month start,
    // ending before the next November so "at most once" is meaningful
    // (in a full 12-month span a month label legitimately recurs).
    const model = cellsOver(FIXTURE_FROM_DAY, '2026-03-15');
    const { container } = render(<ActivityGrid cells={model.cells} quartiles={model.quartiles} />);

    const texts = labelTexts(container);
    const starts = labelStarts(container);
    // Exact rendered set for this sub-range: December (one week column
    // after NOV) is dropped by the gate; NOV/JAN/FEB/MAR start on the
    // columns the geometry table prescribes.
    expect(texts).toEqual(['NOV', 'JAN', 'FEB', 'MAR']);
    expect(starts).toEqual([1, 6, 11, 15]);

    // The first two labels are the "NOV then DEC" case: DEC would land one
    // week column after NOV (adjacent columns overlap for a ~21 px caption
    // at the 15 px fine pitch), so the gate must drop it.
    expect(texts[0]).toBe('NOV');
    expect(texts[1]).not.toBe('DEC');

    // Every rendered label — including the first two — is at least
    // MONTH_LABEL_MIN_COLUMN_GAP week columns after its predecessor.
    expectPairwiseSpaced(starts);

    // No month label text is painted twice in this range.
    expect(new Set(texts).size).toBe(texts.length);

    // The fix also gives each label a span so the clipped band can reserve
    // gap columns around it.
    for (const el of monthLabelEls(container)) {
      expect(el.style.gridColumnEnd).toBe(`span ${MONTH_LABEL_MIN_COLUMN_GAP}`);
    }
  });

  test('the full 12-month fixture range renders exactly the gated label set, spaced apart', () => {
    const model = cellsOver(FIXTURE_FROM_DAY, FIXTURE_TO_DAY);
    const { container } = render(<ActivityGrid cells={model.cells} quartiles={model.quartiles} />);

    const starts = labelStarts(container);
    const texts = labelTexts(container);
    // EXACT rendered set (round-4 strengthening): twelve labels — December is
    // dropped by the gate at the mid-month start, the start month NOV
    // legitimately recurs at the range end. A regression that silently
    // swallows any other month fails here, not just a too-close pair.
    expect(texts).toEqual(['NOV', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV']);
    expectPairwiseSpaced(starts);
  });
});
