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
