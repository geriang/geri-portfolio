/**
 * US-10 task 1: pure unit suite for activityFilter.ts (design Test strategy
 * "Unit" row). The seven screen-fixture rows are the AND table's input;
 * every expectation is computed IN-TEST from those row literals (AC-3's
 * independence rule — the tests never call production helpers to build
 * expected values). Includes the byte-equality cases, the deep-frozen
 * non-mutation posture, the isNoMatch trigger boundary, filterStats day
 * counting and per-measure sums, the chip-order prune pair and the
 * zero-tolerance BR-4 source scan of the module itself.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  UNFILTERED,
  applyFilter,
  filterChangeIsNoop,
  filterStats,
  isFilterActive,
  isNoMatch,
  pruneFilter,
  removedFilterValues,
} from '../activityFilter';
import type { FilterState } from '../activityFilter';
import type { ActivityGroupRow, ActivityMetadata } from '../activityTypes';
import type { Measure } from '../measure';

/* ------------------------------------------------------------------ *
 * The screen's seven wireframe rows (docs/ux/screens/US-10-*.md,
 * Display fixture) as test-side literals — generated values, not real
 * usage. Expectations below are derived from these rows by plain loops,
 * never by the production module under test.
 * ------------------------------------------------------------------ */

const A = 'example/Model-A';
const B = 'example/Model-B';
const C = 'example/Model-C';
const CODING = 'Coding/implementation';
const DEBUGGING = 'Debugging/fixing';
const UNCAT = 'Uncategorised';

function row(
  day_local: string,
  model: string,
  task_type: string,
  input_tokens: number,
  output_tokens: number,
  prompt_count: number,
): ActivityGroupRow {
  return {
    day_local,
    tool: 'fixture-tool-a',
    model,
    task_type,
    input_tokens,
    output_tokens,
    prompt_count,
  };
}

const ROWS: readonly ActivityGroupRow[] = [
  row('2026-12-21', A, CODING, 4000, 6000, 60),
  row('2026-12-21', B, DEBUGGING, 1000, 400, 20),
  row('2026-12-22', A, CODING, 2000, 3000, 40),
  row('2026-12-22', A, UNCAT, 500, 500, 10),
  row('2026-12-23', C, CODING, 900, 300, 8),
  row('2026-12-24', B, UNCAT, 300, 100, 5),
  row('2026-12-27', A, CODING, 1500, 900, 15),
];

const METADATA: ActivityMetadata = {
  timeZone: 'Asia/Singapore',
  asOfDate: '2026-12-27',
  lastUpdated: '2026-12-27T15:30:00.000Z',
  from: '2025-12-27',
  to: '2026-12-27',
  taskTypes: [CODING, DEBUGGING, UNCAT],
  models: [A, B, C],
  tools: ['fixture-tool-a'],
};

const filterOf = (model: string | null, taskType: string | null): FilterState => ({
  model,
  taskType,
});

/** Test-side AND reference over the literals (never the module under test). */
function andRows(model: string | null, taskType: string | null): ActivityGroupRow[] {
  return ROWS.filter(
    r => (model === null || r.model === model) && (taskType === null || r.task_type === taskType),
  );
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value as Record<string, unknown>)) {
      deepFreeze(inner);
    }
    Object.freeze(value);
  }
  return value;
}

describe('isFilterActive / UNFILTERED', () => {
  test('UNFILTERED is the shared empty answer; every other state is active', () => {
    expect(UNFILTERED).toEqual({ model: null, taskType: null });
    expect(isFilterActive(UNFILTERED)).toBe(false);
    expect(isFilterActive(filterOf(A, null))).toBe(true);
    expect(isFilterActive(filterOf(null, CODING))).toBe(true);
    expect(isFilterActive(filterOf(A, CODING))).toBe(true);
  });
});

describe('applyFilter — AND semantics over the wireframe rows', () => {
  const table: ReadonlyArray<{
    name: string;
    model: string | null;
    taskType: string | null;
    want: number[]; // expected [day, day, ...] identity of matching rows
  }> = [
    { name: 'none', model: null, taskType: null, want: [0, 1, 2, 3, 4, 5, 6] },
    { name: 'model A', model: A, taskType: null, want: [0, 2, 3, 6] },
    { name: 'model B', model: B, taskType: null, want: [1, 5] },
    { name: 'model C', model: C, taskType: null, want: [4] },
    { name: 'task Coding', model: null, taskType: CODING, want: [0, 2, 4, 6] },
    { name: 'task Uncategorised', model: null, taskType: UNCAT, want: [3, 5] },
    { name: 'task Debugging', model: null, taskType: DEBUGGING, want: [1] },
    { name: 'B AND Coding (empty)', model: B, taskType: CODING, want: [] },
    { name: 'A AND Coding', model: A, taskType: CODING, want: [0, 2, 6] },
    { name: 'A AND Uncategorised', model: A, taskType: UNCAT, want: [3] },
  ];

  for (const entry of table) {
    test(`${entry.name} selects exactly the AND-matching rows`, () => {
      const expected = entry.want.map(index => ROWS[index] as ActivityGroupRow);
      const result = applyFilter(ROWS, filterOf(entry.model, entry.taskType));
      expect(result).toEqual(expected);
      // same row objects, not clones (display-only pass-through)
      entry.want.forEach((index, position) => {
        expect(result[position]).toBe(ROWS[index]);
      });
    });
  }

  test('identity when unfiltered — the SAME reference, no copy', () => {
    expect(applyFilter(ROWS, UNFILTERED)).toBe(ROWS);
    expect(applyFilter(ROWS, filterOf(null, null))).toBe(ROWS);
  });

  test('byte-equality: case- and space-variants never match (BR-5/BR-6)', () => {
    const lookalikes: readonly FilterState[] = [
      filterOf('Example/Model-A', null),
      filterOf('example/model-a', null),
      filterOf('example/Model-A ', null),
      filterOf(' example/Model-A', null),
      filterOf(null, 'coding/implementation'),
      filterOf(null, 'Coding / implementation'),
      filterOf(null, 'Coding/implementation '),
      filterOf(A, 'coding/Implementation'),
    ];
    for (const filter of lookalikes) {
      expect(applyFilter(ROWS, filter)).toEqual([]);
    }
  });

  test('a deep-frozen payload is never mutated by filtering (US-11 cache posture)', () => {
    const fresh = JSON.parse(JSON.stringify(ROWS)) as ActivityGroupRow[];
    const frozen = deepFreeze(fresh);
    const before = JSON.parse(JSON.stringify(frozen));
    const filtered = applyFilter(frozen, filterOf(A, CODING));
    expect(filtered.length).toBe(3);
    expect(JSON.parse(JSON.stringify(frozen))).toEqual(before);
  });
});

describe('filterChangeIsNoop', () => {
  test('re-selecting the shown value (or All over All) is the no-op', () => {
    expect(filterChangeIsNoop(filterOf(A, CODING), 'model', A)).toBe(true);
    expect(filterChangeIsNoop(filterOf(A, CODING), 'taskType', CODING)).toBe(true);
    expect(filterChangeIsNoop(UNFILTERED, 'model', null)).toBe(true);
    expect(filterChangeIsNoop(UNFILTERED, 'taskType', null)).toBe(true);
  });

  test('every other change is real', () => {
    expect(filterChangeIsNoop(filterOf(A, CODING), 'model', B)).toBe(false);
    expect(filterChangeIsNoop(filterOf(A, CODING), 'model', null)).toBe(false);
    expect(filterChangeIsNoop(filterOf(A, CODING), 'taskType', null)).toBe(false);
    expect(filterChangeIsNoop(UNFILTERED, 'model', A)).toBe(false);
  });
});

describe('isNoMatch — the R-M trigger boundary', () => {
  test('fires only for active filter + non-empty payload + empty filtered set', () => {
    expect(isNoMatch(ROWS, andRows(B, CODING), filterOf(B, CODING))).toBe(true);
    expect(isNoMatch(ROWS, andRows(A, null), filterOf(A, null))).toBe(false);
  });

  test('rows: [] never raises the notice (that is US-11 "No data yet")', () => {
    expect(isNoMatch([], [], filterOf(A, CODING))).toBe(false);
    expect(isNoMatch([], [], UNFILTERED)).toBe(false);
  });

  test('an unfiltered empty filtered set never raises it either', () => {
    expect(isNoMatch(ROWS, [], UNFILTERED)).toBe(false);
  });
});

describe('filterStats — day counting and per-measure sums', () => {
  /** Test-side reference implementations over the literals. */
  const refStats = (
    model: string | null,
    taskType: string | null,
    measure: Measure,
  ): { activeDays: number; figure: number } => {
    const days = new Set<string>();
    let figure = 0;
    for (const r of andRows(model, taskType)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(r.day_local)) {
        days.add(r.day_local);
      }
      figure += measure === 'tokens' ? r.input_tokens + r.output_tokens : r.prompt_count;
    }
    return { activeDays: days.size, figure };
  };

  const cases: ReadonlyArray<[string, string | null, string | null]> = [
    ['unfiltered', null, null],
    ['model A', A, null],
    ['model B', B, null],
    ['task Uncategorised', null, UNCAT],
    ['A AND Coding', A, CODING],
  ];

  for (const [name, model, taskType] of cases) {
    test(`${name}: ≥1-row day counting and tokens sums`, () => {
      expect(filterStats(andRows(model, taskType), 'tokens')).toEqual(
        refStats(model, taskType, 'tokens'),
      );
    });
    test(`${name}: prompts sums over the same matching rows`, () => {
      expect(filterStats(andRows(model, taskType), 'prompts')).toEqual(
        refStats(model, taskType, 'prompts'),
      );
    });
  }

  test('the screen-pinned announcement figures (full numbers)', () => {
    expect(filterStats(andRows(A, null), 'tokens')).toEqual({ activeDays: 3, figure: 18400 });
    expect(filterStats(andRows(null, UNCAT), 'tokens')).toEqual({ activeDays: 2, figure: 1400 });
    expect(filterStats(andRows(null, null), 'tokens')).toEqual({ activeDays: 5, figure: 21400 });
    expect(filterStats(andRows(A, null), 'prompts')).toEqual({ activeDays: 3, figure: 125 });
  });

  test('a day counts on ≥ 1 matching row even when the measure sums to zero', () => {
    const zero = [row('2026-12-21', A, CODING, 0, 0, 0), row('2026-12-22', A, CODING, 10, 10, 2)];
    expect(filterStats(zero, 'prompts')).toEqual({ activeDays: 2, figure: 2 });
  });

  test('a malformed day_local never keys a day but still feeds the figure', () => {
    const mixed = [row('2026-12-21', A, CODING, 10, 10, 1), row('not-a-date', A, CODING, 5, 5, 4)];
    expect(filterStats(mixed, 'tokens')).toEqual({ activeDays: 1, figure: 30 });
    expect(filterStats(mixed, 'prompts')).toEqual({ activeDays: 1, figure: 5 });
  });

  test('the empty answer is { 0, 0 }, never undefined/NaN', () => {
    expect(filterStats([], 'tokens')).toEqual({ activeDays: 0, figure: 0 });
  });
});

describe('pruneFilter / removedFilterValues — Retry keep-and-clear', () => {
  test('values still listed are kept (identity reference)', () => {
    const filter = filterOf(A, CODING);
    expect(pruneFilter(filter, METADATA)).toBe(filter);
    expect(removedFilterValues(filter, METADATA)).toEqual([]);
  });

  test('a vanished model value is dropped, the task value kept', () => {
    const gone = 'example/Model-Gone';
    expect(pruneFilter(filterOf(gone, CODING), METADATA)).toEqual({ model: null, taskType: CODING });
    expect(removedFilterValues(filterOf(gone, CODING), METADATA)).toEqual([gone]);
  });

  test('a vanished task value is dropped, the model value kept', () => {
    const gone = 'Documentation/writing';
    expect(pruneFilter(filterOf(A, gone), METADATA)).toEqual({ model: A, taskType: null });
    expect(removedFilterValues(filterOf(A, gone), METADATA)).toEqual([gone]);
  });

  test('both gone: both pruned, removals in chip order (Model first — OQ-D1)', () => {
    const both = filterOf('example/Model-Gone', 'Documentation/writing');
    expect(pruneFilter(both, METADATA)).toEqual({ model: null, taskType: null });
    expect(removedFilterValues(both, METADATA)).toEqual(['example/Model-Gone', 'Documentation/writing']);
  });

  test('pruning is idempotent — the prune of a pruned filter is identity (StrictMode)', () => {
    const both = filterOf('example/Model-Gone', 'Documentation/writing');
    const once = pruneFilter(both, METADATA);
    expect(pruneFilter(once, METADATA)).toBe(once);
    expect(removedFilterValues(once, METADATA)).toEqual([]);
  });

  test('byte-equality on metadata too: a case variant of a kept value is pruned', () => {
    expect(pruneFilter(filterOf('Example/Model-A', null), METADATA)).toEqual({
      model: null,
      taskType: null,
    });
  });
});

describe('BR-4 zero-tolerance source scan (activityFilter.ts)', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'activityFilter.ts'), 'utf8');

  test('the module carries no clock construction, locale machinery or date parsing at all', () => {
    expect(source).not.toMatch(/new Date\(/);
    expect(source).not.toMatch(/Intl\./);
    expect(source).not.toMatch(/toLocaleString/);
    expect(source).not.toMatch(/Date\.parse|Date\.UTC|getTime\(/);
  });
});
