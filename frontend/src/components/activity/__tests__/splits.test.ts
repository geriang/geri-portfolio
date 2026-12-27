/**
 * US-9 task 4: splits aggregation suite (design §Modules). Hand-computed
 * marginal tables, metadata-decoy exclusion both directions, invalid
 * day_local gating, and the largest-remainder boundary cases (drift-prone
 * sums, exact ties, all-zero, total-0 without NaN). Figures are recomputed
 * test-side from the same rows the module consumes — never hard-coded from
 * a run of the module itself.
 */
import * as fs from 'fs';
import * as path from 'path';
import { TOP_N, computeSplits, largestRemainderShares } from '../splits';
import { computeQuartiles, levelFor } from '../intensity';
import { parseActivityPayload } from '../activityTypes';
import type { ActivityGroupRow } from '../activityTypes';
import type { Measure } from '../measure';
import {
  SPLITS_LAST_UPDATED,
  SPLITS_METADATA_DECOY,
  SPLITS_MODELS,
  SPLITS_TASK_TYPES,
  splitsFixture,
} from '../__fixtures__/activityFixture';

const row = (
  day_local: string,
  model: string,
  task_type: string,
  input_tokens: number,
  output_tokens: number,
  prompt_count: number,
): ActivityGroupRow => ({
  day_local,
  tool: 'fixture-tool-a',
  model,
  task_type,
  input_tokens,
  output_tokens,
  prompt_count,
});

/**
 * The hand-designed marginal set (per-row tokens = input+output):
 *  models  tokens: alpha 1,000+40 = 1,040 · beta 200 · gamma 0 (Σ 1,240)
 *  models  prompts: alpha 3+1 = 4 · beta 2 · gamma 5 (Σ 11)
 *  tasks   tokens: Coding 1,000+0 · Uncat 40+700+122 = 862 · Debugging 200 (Σ 2,062)
 *  tasks   prompts: Coding 3+5 = 8 · Uncat 1+4+7 = 12 · Debugging 2 (Σ 22)
 * Rows r5 (malformed day_local) contributes nothing anywhere; r6's model is
 * absent from metadata (row-side decoy) but its TASK still counts; r7's
 * model is absent from metadata too; metadata carries `p/decoy-no-rows`
 * which no row ever carries (metadata-side decoy).
 */
const ROWS: readonly ActivityGroupRow[] = [
  row('2026-11-01', 'p/alpha', 'Coding/implementation', 600, 400, 3), // r1
  row('2026-11-01', 'p/beta', 'Debugging/fixing', 150, 50, 2), // r2
  row('2026-11-02', 'p/alpha', 'Uncategorised', 30, 10, 1), // r3
  row('2026-11-02', 'p/gamma', 'Coding/implementation', 0, 0, 5), // r4 — value 0 but listed
  row('MK-activity-not-a-date', 'p/alpha', 'Coding/implementation', 5000, 5000, 9), // r5 — dropped
  row('2026-11-03', 'p/unlisted', 'Uncategorised', 700, 0, 4), // r6 — model decoy (task still counts)
  row('2026-11-04', 'p/phantom', 'Uncategorised', 111, 11, 7), // r7 — model decoy (task still counts)
];

const MODEL_VALUES = ['p/alpha', 'p/beta', 'p/gamma', 'p/decoy-no-rows'];
// r6's `p/unlisted` and r7's `p/phantom` are IN rows but absent from this
// list (row-side decoys); `p/decoy-no-rows` is in this list with no rows
// (metadata-side decoy).

const TASK_VALUES = ['Coding/implementation', 'Debugging/fixing', 'Uncategorised', 'Decoy/no-rows'];

describe('TOP_N (owner decision 2026-12-26)', () => {
  test('the collapsed view is the first five entries', () => {
    expect(TOP_N).toBe(5);
  });
});

describe('computeSplits — models dimension (hand-computed marginals)', () => {
  const table: Array<[Measure, Array<[string, number, number]>]> = [
    // [measure, [name, value, sharePercent]…] share-desc then name-asc
    ['tokens', [['p/alpha', 1040, 84], ['p/beta', 200, 16], ['p/gamma', 0, 0]]],
    ['prompts', [['p/gamma', 5, 46], ['p/alpha', 4, 36], ['p/beta', 2, 18]]],
  ];

  for (const [measure, expected] of table) {
    test(`${measure}: figures and shares equal the fixture-derived table`, () => {
      const entries = computeSplits(ROWS, MODEL_VALUES, 'model', measure as Measure);
      expect(entries.map(e => [e.name, e.value, e.sharePercent])).toEqual(expected);
      expect(entries.reduce((s, e) => s + e.sharePercent, 0)).toBe(100);
    });
  }

  test('enumeration is metadata ∩ rows in BOTH decoy directions', () => {
    const names = computeSplits(ROWS, MODEL_VALUES, 'model', 'tokens').map(e => e.name);
    expect(names).not.toContain('p/decoy-no-rows'); // metadata without rows → out
    expect(names).not.toContain('p/unlisted'); // rows without metadata → out
  });

  test('r5 (malformed day_local) contributes to no figure — and a name that only it carries is absent', () => {
    const entries = computeSplits(ROWS, MODEL_VALUES, 'model', 'tokens');
    const alpha = entries.find(e => e.name === 'p/alpha');
    expect(alpha?.value).toBe(1040); // would be 11,040 if the malformed row leaked
    const badOnly = row('not-a-date', 'p/only-bad-day', 'Uncategorised', 5, 5, 1);
    const withBad = computeSplits([...ROWS, badOnly], [...MODEL_VALUES, 'p/only-bad-day'], 'model', 'tokens');
    expect(withBad.map(e => e.name)).not.toContain('p/only-bad-day');
  });

  test('a present name whose selected-measure sum is 0 still enumerates with 0 · 0 %', () => {
    const gamma = computeSplits(ROWS, MODEL_VALUES, 'model', 'tokens').find(e => e.name === 'p/gamma');
    expect(gamma).toEqual({ name: 'p/gamma', value: 0, sharePercent: 0 });
  });
});

describe('computeSplits — task_type dimension', () => {
  test('tokens and prompts figures equal the fixture-derived table (name-asc on equal values)', () => {
    expect(
      computeSplits(ROWS, TASK_VALUES, 'task_type', 'tokens').map(e => [e.name, e.value, e.sharePercent]),
    ).toEqual([
      ['Coding/implementation', 1000, 48],
      ['Uncategorised', 862, 42],
      ['Debugging/fixing', 200, 10],
    ]);
    expect(
      computeSplits(ROWS, TASK_VALUES, 'task_type', 'prompts').map(e => [e.name, e.value, e.sharePercent]),
    ).toEqual([
      ['Uncategorised', 12, 55],
      ['Coding/implementation', 8, 36],
      ['Debugging/fixing', 2, 9],
    ]);
  });

  test('the Decoy/no-rows metadata entry stays out of the task split', () => {
    expect(computeSplits(ROWS, TASK_VALUES, 'task_type', 'prompts').map(e => e.name)).not.toContain(
      'Decoy/no-rows',
    );
  });
});

describe('computeSplits — ordering', () => {
  test('equal values order by name ascending (code-unit compare)', () => {
    const rows = [
      row('2026-11-01', 'p/tie-b', 'Uncategorised', 100, 0, 1),
      row('2026-11-01', 'p/tie-a', 'Uncategorised', 100, 0, 1),
      row('2026-11-01', 'p/tie-C', 'Uncategorised', 100, 0, 1), // code-unit: 'C' (0x43) < 'a' (0x61)
    ];
    const names = ['p/tie-a', 'p/tie-b', 'p/tie-C'];
    expect(computeSplits(rows, names, 'model', 'tokens').map(e => e.name)).toEqual([
      'p/tie-C',
      'p/tie-a',
      'p/tie-b',
    ]);
  });
});

describe('largestRemainderShares (AC-3 shares)', () => {
  const cases: Array<[string, readonly number[], readonly number[]]> = [
    ['empty in → empty out', [], []],
    ['all-zero short-circuits before any division', [0, 0, 0], [0, 0, 0]],
    ['naïve rounding drifts to 99 — LR pads the earliest index', [1, 1, 1], [34, 33, 33]],
    ['naïve half-up rounding drifts to 102 — LR floors then pads', [3, 3, 1, 1], [38, 38, 12, 12]],
    ['seven-way drift (98 → +2 seats, earlier indices win)', [1, 1, 1, 1, 1, 1, 1], [15, 15, 14, 14, 14, 14, 14]],
    ['exact division is untouched', [2, 2, 1], [40, 40, 20]],
    ['a lone zero among positives keeps its zero seat', [0, 5], [0, 100]],
    ['single value takes the whole hundred', [7], [100]],
  ];

  for (const [name, input, expected] of cases) {
    test(name, () => {
      const shares = largestRemainderShares(input);
      expect(shares).toEqual([...expected]);
      const total = input.reduce((s, v) => s + v, 0);
      expect(shares.reduce((s, v) => s + v, 0)).toBe(total === 0 ? 0 : 100);
    });
  }

  test('total 0 answers all-zero with no NaN anywhere', () => {
    const shares = largestRemainderShares([0, 0, 0, 0]);
    expect(shares).toEqual([0, 0, 0, 0]);
    for (const share of shares) {
      expect(Number.isFinite(share)).toBe(true);
    }
  });

  test('exact ties break by earlier index (stable)', () => {
    // All four remainders are equal here: the two seats go to indices 0 and 1.
    expect(largestRemainderShares([3, 3, 1, 1])).toEqual([38, 38, 12, 12]);
    // Equal remainders among the three ones: the single seat goes to index 0.
    expect(largestRemainderShares([1, 1, 1, 0])).toEqual([34, 33, 33, 0]);
  });

  test('visible + hidden together always sum to 100 (the 9-model table shape)', () => {
    const values = [12410, 8600, 4000, 2300, 1400, 1100, 900, 700, 500];
    const shares = largestRemainderShares(values);
    expect(shares).toEqual([39, 27, 13, 7, 4, 3, 3, 2, 2]);
    expect(shares.reduce((s, v) => s + v, 0)).toBe(100);
  });
});

describe('splitsFixture self-pins (design §Fixtures — AC-3/AC-4 support)', () => {
  const payload = splitsFixture();

  test('parseable by the allow-list parser (exact key sets)', () => {
    expect(parseActivityPayload(payload)).not.toBeNull();
  });

  test('two builds serialize byte-identically (transportation determinism)', () => {
    expect(JSON.stringify(splitsFixture())).toBe(JSON.stringify(splitsFixture()));
  });

  const modelTable: Array<[Measure, Array<[string, number, number]>]> = [
    [
      'tokens',
      [
        ['example/Model-A', 12410, 39],
        ['example/Model-B', 8600, 27],
        ['example/Model-C', 4000, 13],
        ['example/Model-D', 2300, 7],
        ['example/Model-E', 1400, 4],
        ['example/Model-F', 1100, 3],
        ['example/model-g', 900, 3],
        ['example/Model-H', 700, 2],
        ['example/Model-{I}', 500, 2],
      ],
    ],
    [
      'prompts',
      [
        ['example/Model-A', 620, 30],
        ['example/Model-B', 420, 21],
        ['example/Model-C', 260, 13],
        ['example/Model-D', 230, 11],
        ['example/Model-E', 200, 10],
        ['example/Model-F', 120, 6],
        ['example/model-g', 90, 4],
        ['example/Model-H', 70, 3],
        ['example/Model-{I}', 40, 2],
      ],
    ],
  ];
  const taskTable: Array<[Measure, Array<[string, number, number]>]> = [
    [
      'tokens',
      [
        ['Coding/implementation', 17200, 54],
        ['Debugging/fixing', 8000, 25],
        ['Uncategorised', 6710, 21],
      ],
    ],
    [
      'prompts',
      [
        ['Coding/implementation', 900, 44],
        ['Debugging/fixing', 640, 31],
        ['Uncategorised', 510, 25],
      ],
    ],
  ];

  for (const [measure, expected] of modelTable) {
    test(`models/${measure}: marginals recomputed from the rows equal the UX table`, () => {
      const entries = computeSplits(payload.rows, payload.metadata.models, 'model', measure);
      expect(entries.map(e => [e.name, e.value, e.sharePercent])).toEqual(expected);
      expect(entries.reduce((s, e) => s + e.sharePercent, 0)).toBe(100);
    });
  }

  for (const [measure, expected] of taskTable) {
    test(`task_type/${measure}: marginals recomputed from the rows equal the UX table`, () => {
      const entries = computeSplits(payload.rows, payload.metadata.taskTypes, 'task_type', measure);
      expect(entries.map(e => [e.name, e.value, e.sharePercent])).toEqual(expected);
      expect(entries.reduce((s, e) => s + e.sharePercent, 0)).toBe(100);
    });
  }

  test('the metadata decoy sits in metadata.models and in NO split', () => {
    expect(payload.metadata.models).toContain(SPLITS_METADATA_DECOY);
    for (const measure of ['tokens', 'prompts'] as const) {
      const names = computeSplits(payload.rows, payload.metadata.models, 'model', measure).map(e => e.name);
      expect(names).not.toContain(SPLITS_METADATA_DECOY);
      expect(new Set(names)).toEqual(new Set<string>(SPLITS_MODELS));
    }
  });

  test('lastUpdated is a UTC instant whose UTC date ≠ its Asia/Singapore date', () => {
    const utcDate = SPLITS_LAST_UPDATED.slice(0, 10);
    const sgtDate = new Date(Date.parse(SPLITS_LAST_UPDATED) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
    expect(utcDate).toBe('2026-11-26');
    expect(sgtDate).toBe('2026-11-27');
  });

  test('the day series spans the quartile levels under BOTH measures (5-level spread)', () => {
    for (const measure of ['tokens', 'prompts'] as const) {
      const byDay = new Map<string, { tokens: number; prompts: number }>();
      for (const row of payload.rows) {
        const prev = byDay.get(row.day_local) ?? { tokens: 0, prompts: 0 };
        byDay.set(row.day_local, {
          tokens: prev.tokens + row.input_tokens + row.output_tokens,
          prompts: prev.prompts + row.prompt_count,
        });
      }
      const cells = [...byDay.values()];
      const quartiles = computeQuartiles(
        cells.map(cell => (measure === 'tokens' ? cell.tokens : cell.prompts)).filter(v => v > 0),
      );
      expect(quartiles).not.toBeNull();
      const levels = new Set(
        cells.map(cell =>
          levelFor({ tokens: cell.tokens, prompts: cell.prompts, isEmpty: false }, quartiles, measure),
        ),
      );
      for (const level of [1, 2, 3, 4]) {
        expect(levels.has(level as 1 | 2 | 3 | 4)).toBe(true);
      }
    }
  });

  test('no MK- bait sits in any displayed field (marker lives in tool only)', () => {
    for (const row of payload.rows) {
      expect(row.model).not.toMatch(/MK-/);
      expect(row.task_type).not.toMatch(/MK-/);
      expect(row.day_local).not.toMatch(/MK-/);
      expect(row.tool).toMatch(/MK-/); // planted bait — never displayed
    }
    expect(payload.metadata.models.some(n => /MK-/.test(n))).toBe(false);
    expect(payload.metadata.taskTypes.some(n => /MK-/.test(n))).toBe(false);
  });
});

describe('BR-4 source scan (AC-4, NFR-11)', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'splits.ts'), 'utf8');

  test('the module carries no locale formatting, clock construction, network or UI imports at all', () => {
    expect(source).not.toMatch(/new Date\(/);
    expect(source).not.toMatch(/Intl\./);
    expect(source).not.toMatch(/toLocaleString/);
    expect(source).not.toMatch(/fetch\(/);
    expect(source).not.toMatch(/react/i);
  });

  test('the only authorities it uses are dayGrid and measure', () => {
    const imports = new Set(source.match(/from '\.\/[^']+'/g) ?? []);
    expect([...imports].sort()).toEqual(["from './activityTypes'", "from './dayGrid'", "from './measure'"]);
  });
});
