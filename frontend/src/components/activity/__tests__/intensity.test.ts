/**
 * US-6 task 4: quartile shading contract suite (design §Intensity mapping).
 * Covers q1/q2/q3 boundaries, tie stability, the n = 1..4 special case
 * (every active day ≥ level 1 by construction), the all-empty case and the
 * zero-token active-day case — then maps the fixture bucket days through
 * `heatColor` and asserts byte equality with docs/ux/tokens.json values
 * (AC-4). The test itself may read tokens.json: it lives in __tests__, which
 * the hex purity scan allow-lists alongside the facade.
 */
import tokens from '../../../../../docs/ux/tokens.json';
import { computeQuartiles, levelFor } from '../intensity';
import { heatColor } from '../activityTokens';
import { FIXTURE_BUCKET_DAYS, fixtureDayTotals } from '../__fixtures__/activityFixture';

describe('computeQuartiles (nearest-rank-low)', () => {
  test('q1/q2/q3 use floor indices, no interpolation', () => {
    // V = [1..9]: q1=V[floor(8·0.25)]=V[2], q2=V[4], q3=V[6].
    expect(computeQuartiles([1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual({ q1: 3, q2: 5, q3: 7 });
  });

  test('input order is irrelevant and non-positive values are excluded', () => {
    expect(computeQuartiles([9, 1, 7, 3, 5, 0, -4])).toEqual({ q1: 3, q2: 5, q3: 7 });
  });

  test('null when fewer than one positive value', () => {
    expect(computeQuartiles([])).toBeNull();
    expect(computeQuartiles([0, -1, 0])).toBeNull();
  });

  test('small n mirrors the documented index maths', () => {
    expect(computeQuartiles([10])).toEqual({ q1: 10, q2: 10, q3: 10 });
    expect(computeQuartiles([10, 20])).toEqual({ q1: 10, q2: 10, q3: 10 });
    expect(computeQuartiles([10, 20, 30])).toEqual({ q1: 10, q2: 20, q3: 20 });
    expect(computeQuartiles([10, 20, 30, 40])).toEqual({ q1: 10, q2: 20, q3: 30 });
  });
});

describe('levelFor', () => {
  const quartiles = { q1: 3, q2: 5, q3: 7 };

  test('boundaries at q1/q2/q3 with `≤` comparisons', () => {
    expect(levelFor({ tokens: 1, isEmpty: false }, quartiles)).toBe(1);
    expect(levelFor({ tokens: 3, isEmpty: false }, quartiles)).toBe(1);
    expect(levelFor({ tokens: 4, isEmpty: false }, quartiles)).toBe(2);
    expect(levelFor({ tokens: 5, isEmpty: false }, quartiles)).toBe(2);
    expect(levelFor({ tokens: 6, isEmpty: false }, quartiles)).toBe(3);
    expect(levelFor({ tokens: 7, isEmpty: false }, quartiles)).toBe(3);
    expect(levelFor({ tokens: 8, isEmpty: false }, quartiles)).toBe(4);
    expect(levelFor({ tokens: 999, isEmpty: false }, quartiles)).toBe(4);
  });

  test('duplicate totals can never straddle a boundary: ties share the level', () => {
    // Comparison-based mapping: equal totals are equal by every `≤` test.
    expect(levelFor({ tokens: 3, isEmpty: false }, quartiles)).toBe(levelFor({ tokens: 3, isEmpty: false }, quartiles));
    expect(levelFor({ tokens: 7, isEmpty: false }, quartiles)).toBe(levelFor({ tokens: 7, isEmpty: false }, quartiles));
    const q = computeQuartiles([3, 3, 5, 5, 7, 7]);
    const levelOf = (value: number) => levelFor({ tokens: value, isEmpty: false }, q);
    expect(new Set([3, 3, 5, 5, 7, 7].map(levelOf))).toEqual(new Set([levelOf(3), levelOf(5), levelOf(7)]));
    // The fixture's deliberate duplicate ladder totals land on one level each.
    const totals = fixtureDayTotals();
    const byTotal = new Map<number, string[]>();
    for (const [day, total] of totals) {
      byTotal.set(total, [...(byTotal.get(total) ?? []), day]);
    }
    const tied = [...byTotal.values()].filter(days => days.length > 1);
    expect(tied.length).toBeGreaterThan(0);
    for (const days of tied) {
      const levels = new Set(days.map(day => levelFor({ tokens: totals.get(day) as number, isEmpty: false }, computeQuartiles([...totals.values()]))));
      expect(levels.size).toBe(1);
    }
  });

  test('n = 1..4 all-active-days-≥-level-1 (design-system §6 special case)', () => {
    for (const totals of [[7], [3, 9], [1, 5, 12], [2, 4, 8, 16]]) {
      const q = computeQuartiles(totals);
      expect(q).not.toBeNull();
      for (const tokensValue of totals) {
        const level = levelFor({ tokens: tokensValue, isEmpty: false }, q);
        expect(level).toBeGreaterThanOrEqual(1);
        expect(level).toBeLessThanOrEqual(4);
      }
    }
  });

  test('a day with rows but zero tokens is still activity → level 1', () => {
    expect(levelFor({ tokens: 0, isEmpty: false }, quartiles)).toBe(1);
    expect(levelFor({ tokens: -2, isEmpty: false }, quartiles)).toBe(1);
    expect(levelFor({ tokens: 0, isEmpty: false }, null)).toBe(1);
  });

  test('empty days are level 0 regardless of quartiles', () => {
    expect(levelFor({ tokens: 0, isEmpty: true }, null)).toBe(0);
    expect(levelFor({ tokens: 0, isEmpty: true }, quartiles)).toBe(0);
    expect(levelFor({ tokens: 500, isEmpty: true }, quartiles)).toBe(0);
  });

  test('an active cell with null quartiles floors at level 1', () => {
    expect(levelFor({ tokens: 42, isEmpty: false }, null)).toBe(1);
  });
});

describe('fixture buckets map onto the exact tokens.json heat values (AC-4)', () => {
  const totals = fixtureDayTotals();
  const quartiles = computeQuartiles([...totals.values()]);

  test('quartiles exist for the fixture ladder', () => {
    expect(quartiles).not.toBeNull();
  });

  const cases: Array<['level1' | 'level2' | 'level3' | 'level4', 1 | 2 | 3 | 4]> = [
    ['level1', 1],
    ['level2', 2],
    ['level3', 3],
    ['level4', 4],
  ];

  for (const [key, level] of cases) {
    test(`${key} day shades with color.heat.level${level}`, () => {
      const day = FIXTURE_BUCKET_DAYS[key];
      const total = totals.get(day);
      expect(total).toBeDefined();
      expect(levelFor({ tokens: total as number, isEmpty: false }, quartiles)).toBe(level);
      expect(heatColor(level)).toBe(tokens.color.heat[key]);
      const cellColor = heatColor(levelFor({ tokens: total as number, isEmpty: false }, quartiles));
      expect(cellColor).toBe(tokens.color.heat[key]);
    });
  }

  test('heatColor(0) is the level-0 (empty day) token value', () => {
    expect(heatColor(0)).toBe(tokens.color.heat.level0);
    expect(levelFor({ tokens: 0, isEmpty: true }, quartiles)).toBe(0);
  });

  test('the same level always returns the identical colour string', () => {
    expect(heatColor(2)).toBe(heatColor(2));
    expect(new Set(([0, 1, 2, 3, 4] as const).map(heatColor)).size).toBe(5);
  });
});

/* ------------------------------------------------------------------ *
 * US-9 task 3 (design §Modules + owner-accepted OQ-U9-4): per-measure
 * level tables. The two-argument calls above are the legacy pins and
 * stay byte-identical; everything below passes the measure explicitly.
 * ------------------------------------------------------------------ */

describe('levelFor per measure (US-9)', () => {
  const quartiles = { q1: 3, q2: 5, q3: 7 };

  test('an active day with prompts 0 is level 0 under prompts but level 1 under tokens (OQ-U9-4)', () => {
    const cell = { tokens: 3, prompts: 0, isEmpty: false };
    expect(levelFor(cell, quartiles, 'prompts')).toBe(0);
    expect(levelFor(cell, quartiles, 'tokens')).toBe(1);
  });

  test('the mirror case: a tokens-0 day floors at 1 under tokens, buckets by prompts under prompts', () => {
    const cell = { tokens: 0, prompts: 9, isEmpty: false };
    expect(levelFor(cell, quartiles, 'tokens')).toBe(1);
    expect(levelFor(cell, quartiles, 'prompts')).toBe(4);
  });

  test('a missing prompts field reads as 0 (legacy two-field literals)', () => {
    const legacy = { tokens: 9, isEmpty: false };
    expect(levelFor(legacy, quartiles, 'prompts')).toBe(0);
    expect(levelFor(legacy, quartiles, 'tokens')).toBe(4);
  });

  test('an empty day is level 0 in every measure', () => {
    for (const measure of ['tokens', 'prompts'] as const) {
      expect(levelFor({ tokens: 500, prompts: 42, isEmpty: true }, quartiles, measure)).toBe(0);
    }
  });

  test('null quartiles floor an active cell at level 1 under the selected measure', () => {
    expect(levelFor({ tokens: 42, prompts: 0, isEmpty: false }, null, 'tokens')).toBe(1);
    // prompts-0 wins over the quartiles-null floor: the zero rule comes first
    expect(levelFor({ tokens: 42, prompts: 0, isEmpty: false }, null, 'prompts')).toBe(0);
  });

  test('quartiles recomputed per measure from the measureValue series bucket independently', () => {
    // Same three active days: tokens [1,3,9], prompts [9,3,1] — the ordering
    // flips, so identical cells must land on different levels per measure.
    const days = [
      { tokens: 1, prompts: 9, isEmpty: false },
      { tokens: 3, prompts: 3, isEmpty: false },
      { tokens: 9, prompts: 1, isEmpty: false },
    ];
    const series = (measure: 'tokens' | 'prompts'): number[] =>
      days.map(day => (measure === 'tokens' ? day.tokens : day.prompts));
    const levels = (measure: 'tokens' | 'prompts'): number[] => {
      const q = computeQuartiles(series(measure));
      return days.map(day => levelFor(day, q, measure));
    };
    expect(levels('tokens')).toEqual([1, 2, 4]);
    expect(levels('prompts')).toEqual([4, 2, 1]);
  });

  test('ties share their level in both measures', () => {
    const values = [3, 3, 5, 5, 7, 7];
    const q = computeQuartiles(values);
    for (const measure of ['tokens', 'prompts'] as const) {
      const cell = (v: number) => ({ tokens: v, prompts: v, isEmpty: false });
      const levelsOf = values.map(v => levelFor(cell(v), q, measure));
      // equal selected-series values never straddle a boundary
      expect(levelsOf.filter((_, i) => values[i] === 3)).toEqual([levelsOf[0], levelsOf[1]]);
      expect(levelsOf.filter((_, i) => values[i] === 5)).toEqual([levelsOf[2], levelsOf[3]]);
      expect(levelsOf.filter((_, i) => values[i] === 7)).toEqual([levelsOf[4], levelsOf[5]]);
    }
  });

  test('the two-argument legacy calls are byte-identical to the shipped tokens behaviour', () => {
    // Every legacy expectation above re-checked with an EXPLICIT tokens
    // argument — the default parameter must equal the shipped rule exactly.
    const legacyCells: Array<{ tokens: number; isEmpty: boolean; prompts?: number }> = [
      { tokens: 1, isEmpty: false },
      { tokens: 3, isEmpty: false },
      { tokens: 4, isEmpty: false },
      { tokens: 5, isEmpty: false },
      { tokens: 6, isEmpty: false },
      { tokens: 7, isEmpty: false },
      { tokens: 8, isEmpty: false },
      { tokens: 999, isEmpty: false },
      { tokens: 0, isEmpty: false },
      { tokens: -2, isEmpty: false },
      { tokens: 42, isEmpty: false },
      { tokens: 0, isEmpty: true },
      { tokens: 500, isEmpty: true },
    ];
    for (const cell of legacyCells) {
      for (const q of [quartiles, null]) {
        expect(levelFor(cell, q)).toBe(levelFor(cell, q, 'tokens'));
      }
    }
  });
});
