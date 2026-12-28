/**
 * US-8 unit suite for the pure summaryStats module (AC-1..AC-5 unit halves).
 * Table-driven, deterministic: every expectation is recomputed test-side
 * from the same rows the module is handed — never from the module's own
 * output. The single fixtures module stays the only payload source for
 * whole-payload cases; hand-built rows drive the streak/formatter tables.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  computeStreaks,
  computeTotals,
  formatCachedDate,
  formatCountShort,
  formatDateInText,
  formatLastUpdated,
  formatPeriodLabel,
} from '../summaryStats';
import { formatCount } from '../dayDetails';
import {
  emptyRowsFixture,
  fixturePayload,
  STREAK_PATTERNS,
  streakPatternFixture,
} from '../__fixtures__/activityFixture';
import { parseActivityPayload } from '../activityTypes';
import {
  TILE_CURRENT_STREAK,
  TILE_INPUT,
  TILE_LONGEST_STREAK,
  TILE_OUTPUT,
  TILE_PROMPTS,
} from '../activityCopy';
import type { ActivityGroupRow } from '../activityTypes';

/** Hand-built row (fixed vocabulary, explicit prompts) for the tables. */
function row(day_local: string, prompt_count: number, input = 10, output = 5): ActivityGroupRow {
  return {
    day_local,
    tool: 'fixture-tool-a',
    model: 'fixture-model-a',
    task_type: 'Uncategorised',
    input_tokens: input,
    output_tokens: output,
    prompt_count,
  };
}

/** Every Ymd from `from` to `to` inclusive (lexicographic, validated by dayGrid). */
function span(from: string, to: string): string[] {
  const days: string[] = [];
  for (let t = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
    t <= Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
    t += 24 * 60 * 60 * 1000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

describe('computeTotals (AC-1)', () => {
  test('sums match figures recomputed test-side from the fixture rows', () => {
    const rows = fixturePayload().rows;
    const expected = {
      inputTokens: rows.reduce((s, r) => s + r.input_tokens, 0),
      outputTokens: rows.reduce((s, r) => s + r.output_tokens, 0),
      prompts: rows.reduce((s, r) => s + r.prompt_count, 0),
    };
    expect(expected.inputTokens).toBeGreaterThan(0); // the fixture really has rows
    expect(computeTotals(rows)).toEqual(expected);
  });

  test('empty rows give zero totals, never NaN/undefined (AC-4)', () => {
    expect(computeTotals([])).toEqual({ inputTokens: 0, outputTokens: 0, prompts: 0 });
  });

  test('every parsed row counts, whatever its day_local (rows are summed whole)', () => {
    const rows = [row('2026-03-01', 2), row('not-a-date', 3, 7, 1)];
    expect(computeTotals(rows)).toEqual({ inputTokens: 17, outputTokens: 6, prompts: 5 });
  });
});

describe('computeStreaks (AC-2) — hand-designed patterns', () => {
  interface StreakCase {
    readonly name: string;
    readonly rows: ActivityGroupRow[];
    readonly bounds: { from: string; to: string; asOf: string | null };
    readonly expected: { current: number; longest: number };
  }

  const march = { from: '2026-03-01', to: '2026-03-31' };
  const usedRows = (days: string[]): ActivityGroupRow[] => days.flatMap(d => [row(d, 2), row(d, 1, 4, 2)]);

  const cases: StreakCase[] = [
    {
      name: 'all-populated: every day in range used, asOf on the range end',
      rows: usedRows(span(march.from, march.to)),
      bounds: { ...march, asOf: march.to },
      expected: { current: 31, longest: 31 },
    },
    {
      name: 'gap-terminated: run ends 6 days before asOf',
      rows: usedRows(span(march.from, '2026-03-25')),
      bounds: { ...march, asOf: march.to },
      expected: { current: 25, longest: 25 },
    },
    {
      name: 'mid-range gap: 10-day run, 2-day hole, 8-day run ending at asOf',
      rows: usedRows([...span(march.from, '2026-03-10'), ...span('2026-03-13', '2026-03-20')]),
      bounds: { ...march, asOf: march.to },
      expected: { current: 8, longest: 10 },
    },
    {
      name: 'no usage: token-only rows (prompt_count 0) are not used days',
      rows: usedRows(span(march.from, march.to)).map(r => ({ ...r, prompt_count: 0 })),
      bounds: { ...march, asOf: march.to },
      expected: { current: 0, longest: 0 },
    },
    {
      name: 'no rows at all → 0 / 0 (AC-4)',
      rows: [],
      bounds: { ...march, asOf: march.to },
      expected: { current: 0, longest: 0 },
    },
    {
      name: 'single used day exactly at from; asOf at to',
      rows: usedRows([march.from]),
      bounds: { ...march, asOf: march.to },
      expected: { current: 1, longest: 1 },
    },
    {
      name: 'single used day exactly at to == asOf',
      rows: usedRows([march.to]),
      bounds: { ...march, asOf: march.to },
      expected: { current: 1, longest: 1 },
    },
    {
      name: 'used days after asOf never extend current',
      rows: usedRows([...span('2026-03-01', '2026-03-05'), ...span('2026-03-20', '2026-03-31')]),
      bounds: { ...march, asOf: '2026-03-10' },
      expected: { current: 5, longest: 12 },
    },
    {
      name: 'asOf null falls back to the applied to (documented rule)',
      rows: usedRows(span('2026-03-05', '2026-03-10')),
      bounds: { ...march, asOf: null },
      expected: { current: 6, longest: 6 },
    },
    {
      name: 'a prompt_count-0 day inside a run splits the streak',
      rows: [
        ...usedRows(['2026-03-01', '2026-03-02']),
        row('2026-03-03', 0, 50, 50),
        ...usedRows(['2026-03-04']),
      ],
      bounds: { ...march, asOf: march.to },
      expected: { current: 1, longest: 2 },
    },
    {
      name: 'multi-row days aggregate across tool/model/task rows',
      rows: [
        { ...row('2026-03-30', 0), tool: 'fixture-tool-b' },
        { ...row('2026-03-31', 0), model: 'fixture-model-a' },
        { ...row('2026-03-31', 3), task_type: 'Coding/implementation' },
      ],
      bounds: { ...march, asOf: march.to },
      expected: { current: 1, longest: 1 },
    },
    {
      name: 'malformed day_local rows never key a day',
      rows: [...usedRows(span('2026-03-28', '2026-03-31')), row('MK-not-a-date', 9)],
      bounds: { ...march, asOf: march.to },
      expected: { current: 4, longest: 4 },
    },
  ];

  for (const c of cases) {
    test(`${c.name} → current ${c.expected.current}, longest ${c.expected.longest}`, () => {
      expect(computeStreaks(c.rows, c.bounds)).toEqual(c.expected);
    });
  }

  test('month- and year-straddling runs count day_local adjacency (BR-4)', () => {
    // Feb 2028 is a leap month: the 29th must bridge Feb→Mar, and a
    // Dec→Jan run must bridge the year boundary.
    const febMar = [
      ...usedRows(['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02']),
    ];
    expect(
      computeStreaks(febMar, { from: '2028-02-20', to: '2028-03-05', asOf: '2028-03-05' }),
    ).toEqual({ current: 5, longest: 5 });
    const yearEnd = usedRows(['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02']);
    expect(
      computeStreaks(yearEnd, { from: '2025-12-20', to: '2026-01-05', asOf: '2026-01-05' }),
    ).toEqual({ current: 4, longest: 4 });
  });

  test('bounds are validated: invalid endpoints throw (RangeError)', () => {
    expect(() => computeStreaks([], { from: 'nope', to: '2026-03-31', asOf: null })).toThrow(RangeError);
    expect(() => computeStreaks([], { from: '2026-03-31', to: '2026-03-01', asOf: null })).toThrow(RangeError);
  });
});

describe('formatCountShort (AC-5)', () => {
  test.each([
    [0, '0'],
    [999, '999'],
    [1_000, '1,000'],
    [9_999, '9,999'],
    [10_000, '10k'],
    [10_049, '10k'],
    [10_050, '10.1k'],
    [18_240, '18.2k'],
    [999_500, '999.5k'],
    [999_949, '999.9k'],
    [999_950, '1M'],
    [999_999, '1M'],
    [1_000_000, '1M'],
    [1_004_999, '1M'],
    [1_005_000, '1.01M'],
    [1_050_000, '1.05M'],
    [1_500_000, '1.5M'],
    [1_234_567, '1.23M'],
    [12_345_678, '12.35M'],
  ] as Array<[number, string]>)('%i → %s', (value, expected) => {
    expect(formatCountShort(value)).toBe(expected);
  });

  test('below 10 000 is byte-identical to dayDetails.formatCount', () => {
    for (const n of [0, 1, 42, 999, 1_000, 4_096, 9_999]) {
      expect(formatCountShort(n)).toBe(formatCount(n));
    }
  });

  test('non-integer or negative input throws (RangeError), like formatCount', () => {
    for (const bad of [1.5, -1, NaN, Infinity, -0.5]) {
      expect(() => formatCountShort(bad)).toThrow(RangeError);
    }
  });

  test('round-trip: the short form re-parses within half a last-decimal unit (random-free sweep)', () => {
    const parseShort = (text: string): number => {
      const comma = /^[\d,]+$/.exec(text);
      if (comma !== null) {
        return Number(text.replace(/,/g, ''));
      }
      const k = /^(\d+(?:\.\d)?)k$/.exec(text);
      if (k !== null) {
        return Number(k[1]) * 1_000;
      }
      const m = /^(\d+(?:\.\d{1,2})?)M$/.exec(text);
      if (m !== null) {
        return Number(m[1]) * 1_000_000;
      }
      throw new Error(`unparseable short form: ${text}`);
    };
    const unit = (text: string): number => {
      if (text.endsWith('k')) return 100; // one decimal in k → 100 per digit step
      if (text.endsWith('M')) return 10_000; // up to two decimals in M
      return 1; // full grouped figure must round-trip exactly
    };
    const sweep: number[] = [];
    for (let n = 0; n <= 10_499; n += 1) sweep.push(n);
    for (let n = 9_900; n <= 10_600; n += 1) sweep.push(n);
    for (let n = 999_000; n <= 1_002_500; n += 1) sweep.push(n);
    for (let n = 1_200_000; n <= 1_209_999; n += 7) sweep.push(n);
    for (const n of sweep) {
      const short = formatCountShort(n);
      const drift = Math.abs(parseShort(short) - n);
      if (drift > unit(short) / 2) {
        throw new Error(`round-trip broke: ${n} → ${short} (off by ${drift})`);
      }
      expect(drift).toBeLessThanOrEqual(unit(short) / 2);
    }
  });
});

describe('formatPeriodLabel (AC-1)', () => {
  test('names the applied from/to in the §9 "in text" form', () => {
    expect(formatPeriodLabel('2025-12-01', '2026-11-30')).toBe('from 1 Dec 2025 to 30 Nov 2026');
  });

  test('a same-day period collapses to "on D Mon YYYY"', () => {
    expect(formatPeriodLabel('2026-03-05', '2026-03-05')).toBe('on 5 Mar 2026');
  });

  test('leap day renders via the static month table', () => {
    expect(formatPeriodLabel('2028-02-29', '2028-02-29')).toBe('on 29 Feb 2028');
    expect(formatPeriodLabel('2028-02-28', '2028-03-01')).toBe('from 28 Feb 2028 to 1 Mar 2028');
  });

  test('single-digit days carry no leading zero', () => {
    expect(formatPeriodLabel('2026-01-02', '2026-01-09')).toBe('from 2 Jan 2026 to 9 Jan 2026');
  });

  test('unvalidated dates throw instead of being formatted', () => {
    expect(() => formatPeriodLabel('2026-02-30', '2026-03-01')).toThrow(RangeError);
    expect(() => formatPeriodLabel('garbage', '2026-03-01')).toThrow(RangeError);
  });
});

describe('US-8 fixtures (task 3 support)', () => {
  test('every streak pattern and the empty-rows payload parse; two loads serialize byte-identically', () => {
    for (const pattern of STREAK_PATTERNS) {
      const first = streakPatternFixture(pattern.name, pattern.usedDays, pattern.bounds);
      expect(parseActivityPayload(first)).not.toBeNull();
      const again = streakPatternFixture(pattern.name, pattern.usedDays, pattern.bounds);
      expect(JSON.stringify(again)).toBe(JSON.stringify(first));
    }
    const empty = emptyRowsFixture();
    expect(parseActivityPayload(empty)).not.toBeNull();
    expect(JSON.stringify(emptyRowsFixture())).toBe(JSON.stringify(empty));
  });

  test('each pattern marks exactly its used days and answers its precomputed streaks', () => {
    for (const pattern of STREAK_PATTERNS) {
      const payload = streakPatternFixture(pattern.name, pattern.usedDays, pattern.bounds);
      const used = [...new Set(payload.rows.filter(r => r.prompt_count > 0).map(r => r.day_local))].sort();
      expect(used).toEqual([...pattern.usedDays].sort());
      expect(
        computeStreaks(payload.rows, {
          from: pattern.bounds.from,
          to: pattern.bounds.to,
          asOf: pattern.bounds.asOfDate,
        }),
      ).toEqual({ current: pattern.current, longest: pattern.longest });
    }
  });

  test('tile labels are byte-identical to the design-system §9 Summary labels row', () => {
    const doc = fs.readFileSync(path.join(__dirname, '../../../../../docs/ux/design-system.md'), 'utf8');
    const row = doc.split('\n').find(line => line.startsWith('| Summary labels |'));
    expect(row).toBeDefined();
    for (const label of [
      TILE_INPUT,
      TILE_OUTPUT,
      TILE_PROMPTS,
      TILE_CURRENT_STREAK,
      TILE_LONGEST_STREAK,
    ]) {
      expect((row as string).includes(`${label},`) || (row as string).endsWith(`${label} |`)).toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ *
 * US-11 spec task 5: the last-updated labels. Table-driven; the pinning
 * case is the instant whose SGT calendar date differs from its UTC date.
 * ------------------------------------------------------------------ */
describe('US-11 date/time labels (AC-1, AC-4, AC-6)', () => {
  test('formatDateInText keeps the §9 "in text" form and rejects unvalidated days', () => {
    expect(formatDateInText('2024-03-12')).toBe('12 Mar 2024');
    expect(formatDateInText('2026-11-28')).toBe('28 Nov 2026');
    expect(() => formatDateInText('not-a-date')).toThrow(RangeError);
  });

  test('formatLastUpdated reads the instant in Asia/Singapore: UTC date ≠ SGT date', () => {
    // 2026-11-27T16:15Z is 2026-11-28 00:15 SGT.
    expect(formatLastUpdated('2026-11-27T16:15:00.000Z')).toBe('28 Nov 2026, 00:15');
    // minutes zero-padded; midnight and 23:59 boundaries.
    expect(formatLastUpdated('2026-11-27T16:05:00.000Z')).toBe('28 Nov 2026, 00:05');
    expect(formatLastUpdated('2026-11-27T15:59:00.000Z')).toBe('27 Nov 2026, 23:59');
    expect(formatLastUpdated('2026-11-26T16:00:00.000Z')).toBe('27 Nov 2026, 00:00');
  });

  test('formatCachedDate answers with the Singapore CALENDAR DAY, not the UTC date part', () => {
    // the naive slice(0, 10) would wrongly say '2026-11-27' here.
    expect(formatCachedDate('2026-11-27T16:15:00.000Z')).toBe('2026-11-28');
    expect(formatCachedDate('2026-11-27T15:59:59.000Z')).toBe('2026-11-27');
  });

  test('null/garbage instants answer null — never NaN, never Invalid Date', () => {
    for (const garbage of [null, 'not-a-date', '', 'nonsense', '2026-13-45T99:99:99Z']) {
      expect(formatLastUpdated(garbage)).toBeNull();
      expect(formatCachedDate(garbage)).toBeNull();
    }
    for (const output of [
      formatLastUpdated('2026-11-27T16:15:00.000Z'),
      formatCachedDate('2026-11-27T16:15:00.000Z'),
    ]) {
      expect(String(output)).not.toMatch(/NaN|Invalid Date/);
    }
  });
});

describe('BR-4 source scan (AC-3, NFR-11)', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'summaryStats.ts'), 'utf8');
  // US-11 spec task 5 added the last-updated labels below an explicit
  // boundary. The day-figure half keeps the original zero-tolerance scan;
  // the label half may read the PAYLOAD's instant through Intl in the client
  // zone only (the dayGrid.todayInTimeZone precedent) — never the clock.
  const BOUNDARY = '/* BR-4 scan boundary */';

  test('the module carries no locale formatting and no clock construction at all', () => {
    const [dayFigureHalf] = source.split(BOUNDARY);
    expect(dayFigureHalf).toBeDefined();
    expect(dayFigureHalf).not.toBe(source); // the boundary really exists
    expect(dayFigureHalf).not.toMatch(/toLocaleString/);
    expect(dayFigureHalf).not.toMatch(/Intl\./);
    // stricter than required (dayGrid's UTC-from-components pattern is
    // allowed but unnecessary here): this half never touches Date.
    expect(dayFigureHalf).not.toMatch(/new Date\(/);
    expect(dayFigureHalf).not.toMatch(/Date\.parse\(/);
  });

  test('the US-11 label half never touches the clock and formats through Intl only', () => {
    const [, labelHalf] = source.split(BOUNDARY);
    expect(labelHalf).toBeDefined();
    expect(labelHalf).not.toMatch(/toLocaleString/);
    expect(labelHalf).not.toMatch(/Date\.now/);
    expect(labelHalf).not.toMatch(/new Date\(\s*\)/); // no clock construction
    // every instant read is the guarded payload string, via Intl in the
    // client zone (formatToParts), never a locale-named output.
    expect(labelHalf).toMatch(/Intl\.DateTimeFormat/);
    expect(labelHalf).toMatch(/timeZone: CLIENT_TIME_ZONE/);
    expect(labelHalf).toMatch(/formatToParts/);
  });

  test('the only date authorities it uses are dayGrid and dayDetails', () => {
    const imports = source.match(/from '\.\/[^']+'/g) ?? [];
    for (const specifier of imports) {
      expect(['./dayGrid', './dayDetails', './activityTypes']).toContain(specifier.slice(6, -1));
    }
  });
});
