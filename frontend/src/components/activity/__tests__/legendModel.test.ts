/**
 * US-12 task 3: legendModel suite (design Test strategy — pure unit row).
 * Ranges equal the days `levelFor` assigns (cross-checked against an
 * independently recomputed quartile set and a locally restated bucket
 * comparison), single-day levels read as equal endpoints, fewer than four
 * active days still produce exactly the §6 rank buckets, and `rows: []`
 * answers all-null for both measures.
 */
import { buildDayCells } from '../dayGrid';
import { computeQuartiles } from '../intensity';
import { legendRanges } from '../legendModel';
import { measureValue } from '../measure';
import { emptyRowsFixture, fixturePayload } from '../__fixtures__/activityFixture';

const FIXTURE_RANGE = { from: '2025-11-27', to: '2026-11-27' };
const CELLS = buildDayCells(FIXTURE_RANGE, fixturePayload().rows);

const cell = (day: string, tokens: number, prompts: number, isEmpty = false) => ({ day, tokens, prompts, isEmpty });

/** Test-side quartile authority (nearest-rank-low, restated independently). */
function ownQuartiles(values: readonly number[]) {
  const sorted = values.filter(v => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const at = (f: number) => sorted[Math.floor((sorted.length - 1) * f)];
  return { q1: at(0.25), q2: at(0.5), q3: at(0.75) };
}

/** Test-side bucket comparison mirroring the levelFor contract. */
function ownLevel(cell: { tokens: number; prompts: number; isEmpty: boolean }, measure: 'tokens' | 'prompts') {
  if (cell.isEmpty) return 0;
  const value = measureValue(cell, measure);
  const q = ownQuartiles(
    CELLS.filter(c => !c.isEmpty && measureValue(c, measure) > 0).map(c => measureValue(c, measure)),
  );
  if (value <= 0) return measure === 'tokens' ? 1 : 0;
  if (q === null) return 1;
  if (value <= q.q1) return 1;
  if (value <= q.q2) return 2;
  if (value <= q.q3) return 3;
  return 4;
}

/** Expected min–max per level from the test-side partition. */
function expectedRanges(measure: 'tokens' | 'prompts'): Array<{ min: number; max: number } | null> {
  const lows = [Infinity, Infinity, Infinity, Infinity];
  const highs = [0, 0, 0, 0];
  for (const cell of CELLS) {
    const level = ownLevel(cell, measure);
    if (level === 0) continue;
    const v = measureValue(cell, measure);
    lows[level - 1] = Math.min(lows[level - 1], v);
    highs[level - 1] = Math.max(highs[level - 1], v);
  }
  return lows.map((lo, i) => (lo === Infinity ? null : { min: lo, max: highs[i] }));
}

describe('legendRanges over the fixture payload (both measures)', () => {
  for (const measure of ['tokens', 'prompts'] as const) {
    test(`${measure}: ranges equal the independently recomputed per-level min–max`, () => {
      // gate 1: the module quartiles match the test-side recomputation…
      expect(
        computeQuartiles(
          CELLS.filter(c => !c.isEmpty && measureValue(c, measure) > 0).map(c => measureValue(c, measure)),
        ),
      ).toEqual(ownQuartiles(CELLS.map(c => measureValue(c, measure))));
      // gate 2: …and the ranges equal the test-side partition of the grid's
      // own cells (bucket identity with the shading, AC-5).
      const ranges = legendRanges(CELLS, computeQuartiles(
        CELLS.filter(c => !c.isEmpty && measureValue(c, measure) > 0).map(c => measureValue(c, measure)),
      ), measure);
      expect(ranges).toHaveLength(4);
      expect(ranges.map(r => (r.min === null ? null : { min: r.min, max: r.max }))).toEqual(expectedRanges(measure));
      // every level carries at least one day on this rich fixture
      for (const range of ranges) {
        expect(range.min).not.toBeNull();
        expect(range.max).not.toBeNull();
        expect((range.min as number) <= (range.max as number)).toBe(true);
      }
    });
  }

  test('the two measures answer different ranges (measure switch recomputes)', () => {
    const tokens = legendRanges(CELLS, computeQuartiles(
      CELLS.filter(c => !c.isEmpty && c.tokens > 0).map(c => c.tokens),
    ), 'tokens');
    const prompts = legendRanges(CELLS, computeQuartiles(
      CELLS.filter(c => !c.isEmpty && c.prompts > 0).map(c => c.prompts),
    ), 'prompts');
    expect(tokens).not.toEqual(prompts);
  });
});

describe('single-day levels and rank buckets', () => {
  test('a level holding one day reads as a single-value range (equal endpoints)', () => {
    const cells = [cell('2026-01-01', 1, 1), cell('2026-01-02', 10, 1), cell('2026-01-03', 100, 1),
      cell('2026-01-04', 1000, 1), cell('2026-01-05', 10000, 1), cell('2026-01-06', 0, 0, true)];
    const ranges = legendRanges(cells, computeQuartiles([1, 10, 100, 1000, 10000]), 'tokens');
    // ladder 1,10 | 100 | 1000 | 10000 under nearest-rank-low quartiles
    expect(ranges[0]).toEqual({ min: 1, max: 10 });
    expect(ranges[1]).toEqual({ min: 100, max: 100 });
    expect(ranges[2]).toEqual({ min: 1000, max: 1000 });
    expect(ranges[3]).toEqual({ min: 10000, max: 10000 });
  });

  test('fewer than four active days still yield exactly the levelFor rank buckets', () => {
    const cells = [cell('2026-01-01', 5, 5), cell('2026-01-02', 6, 6), cell('2026-01-03', 7, 7)];
    const quartiles = computeQuartiles([5, 6, 7]);
    const ranges = legendRanges(cells, quartiles, 'tokens');
    // levelFor: 5→1, 6→2, 7→4 — level 3 holds no day and renders '–'.
    expect(ranges[0]).toEqual({ min: 5, max: 5 });
    expect(ranges[1]).toEqual({ min: 6, max: 6 });
    expect(ranges[2]).toEqual({ min: null, max: null });
    expect(ranges[3]).toEqual({ min: 7, max: 7 });
  });
});

describe('rows: [] and quartile-null Null Objects', () => {
  const emptyCells = buildDayCells(FIXTURE_RANGE, emptyRowsFixture().rows);

  test('an all-empty grid answers { min: null, max: null } for every level, both measures', () => {
    expect(emptyCells.length).toBeGreaterThan(0); // the grid really is painted
    for (const measure of ['tokens', 'prompts'] as const) {
      const ranges = legendRanges(emptyCells, computeQuartiles([]), measure);
      expect(ranges).toHaveLength(4);
      for (const range of ranges) {
        expect(range).toEqual({ min: null, max: null });
      }
    }
  });

  test('quartiles === null short-circuits to all-null even beside active cells', () => {
    const cells = [cell('2026-01-01', 0, 0, false), cell('2026-01-02', 0, 0, true)];
    expect(legendRanges(cells, null, 'tokens')).toEqual([
      { min: null, max: null }, { min: null, max: null }, { min: null, max: null }, { min: null, max: null },
    ]);
  });

  test('an empty cell list answers all-null', () => {
    expect(legendRanges([], computeQuartiles([1, 2, 3]), 'tokens')).toEqual([
      { min: null, max: null }, { min: null, max: null }, { min: null, max: null }, { min: null, max: null },
    ]);
  });
});
