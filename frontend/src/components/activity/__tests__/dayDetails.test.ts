/**
 * US-7 task 2: dayDetails unit suite (AC-1/AC-4 content halves, UI-6).
 * Sums are checked against the single fixtures module (the only payload
 * source), formatting against hand-written tables, and the BR-4 posture is
 * locked by a source scan of the module itself.
 */
import * as fs from 'fs';
import * as path from 'path';
import { buildDayDetails, detailFor, formatCount, formatDayLabel } from '../dayDetails';
import type { DayDetail } from '../dayDetails';
import { fixturePayload, markerDayFixture } from '../__fixtures__/activityFixture';
import { parseActivityPayload } from '../activityTypes';
import type { ActivityGroupRow } from '../activityTypes';

const rows = fixturePayload().rows;

/** Independent test-side sums (mirror of the AC-1 wording, not the module). */
function expectedFor(day: string) {
  const dayRows = rows.filter(row => row.day_local === day);
  const models: string[] = [];
  const taskTypes: string[] = [];
  for (const row of dayRows) {
    if (!models.includes(row.model)) models.push(row.model);
    if (!taskTypes.includes(row.task_type)) taskTypes.push(row.task_type);
  }
  return {
    inputTokens: dayRows.reduce((sum, row) => sum + row.input_tokens, 0),
    outputTokens: dayRows.reduce((sum, row) => sum + row.output_tokens, 0),
    prompts: dayRows.reduce((sum, row) => sum + row.prompt_count, 0),
    models,
    taskTypes,
    rowCount: dayRows.length,
  };
}

const row = (over: Partial<ActivityGroupRow>): ActivityGroupRow => ({
  day_local: '2026-11-27',
  tool: 'fixture-tool-a',
  model: 'fixture-model-a',
  task_type: 'Coding/implementation',
  input_tokens: 10,
  output_tokens: 5,
  prompt_count: 2,
  ...over,
});

describe('buildDayDetails (AC-1)', () => {
  test('sums input/output tokens and prompts across the day’s rows, over many days', () => {
    const details = buildDayDetails(rows);
    const days = [...new Set(rows.map(r => r.day_local))];
    expect(days.length).toBeGreaterThan(100);
    for (const day of days.slice(0, 40)) {
      const detail = details.get(day) as DayDetail;
      const want = expectedFor(day);
      expect(detail).toBeDefined();
      expect(detail.isEmpty).toBe(false);
      expect(detail.inputTokens).toBe(want.inputTokens);
      expect(detail.outputTokens).toBe(want.outputTokens);
      expect(detail.prompts).toBe(want.prompts);
    }
  });

  test('multi-row day: sums, distinct models/task types in first-occurrence payload order', () => {
    const details = buildDayDetails([
      row({ model: 'fixture-model-a', task_type: 'Debugging/fixing', input_tokens: 100, output_tokens: 10, prompt_count: 3 }),
      row({ model: 'fixture-model-b', task_type: 'Coding/implementation', input_tokens: 200, output_tokens: 20, prompt_count: 4 }),
      row({ model: 'fixture-model-a', task_type: 'Uncategorised', input_tokens: 300, output_tokens: 30, prompt_count: 5 }),
    ]);
    const detail = details.get('2026-11-27') as DayDetail;
    expect(detail.inputTokens).toBe(600);
    expect(detail.outputTokens).toBe(60);
    expect(detail.prompts).toBe(12);
    // first-occurrence order — a sort() regression changes this list
    expect(detail.models).toEqual(['fixture-model-a', 'fixture-model-b']);
    expect(detail.taskTypes).toEqual(['Debugging/fixing', 'Coding/implementation', 'Uncategorised']);
  });

  test('rows with an invalid day_local never key a detail', () => {
    const details = buildDayDetails([
      row({ day_local: 'MK-activity-not-a-date' }),
      row({ day_local: '2026-02-30' }),
      row({ day_local: '2026-1-5' }),
      row({ day_local: '2026-11-27' }),
    ]);
    expect([...details.keys()]).toEqual(['2026-11-27']);
  });

  test('the map covers exactly the payload’s valid days of the fixture', () => {
    const details = buildDayDetails(rows);
    const validDays = new Set(rows.filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.day_local)).map(r => r.day_local));
    expect(new Set(details.keys())).toEqual(validDays);
  });
});

describe('detailFor (AC-4 null object)', () => {
  test('a gap day returns the zero-filled empty detail', () => {
    const details = buildDayDetails([row({})]);
    const gap = detailFor(details, '2026-11-26');
    expect(gap).toEqual({
      day: '2026-11-26',
      isEmpty: true,
      inputTokens: 0,
      outputTokens: 0,
      prompts: 0,
      models: [],
      taskTypes: [],
    });
  });

  test('a known day maps through unchanged', () => {
    const details = buildDayDetails([row({})]);
    expect(detailFor(details, '2026-11-27')).toEqual(details.get('2026-11-27'));
  });
});

describe('formatDayLabel (UI-6, BR-4 static tables)', () => {
  const table: Array<[string, string]> = [
    ['2026-11-27', 'Fri 27 Nov 2026'],
    ['2026-12-22', 'Tue 22 Dec 2026'],
    ['2028-02-29', 'Tue 29 Feb 2028'], // leap day
    ['2026-01-01', 'Thu 01 Jan 2026'],
    ['2025-11-27', 'Thu 27 Nov 2025'],
  ];
  test.each(table)('%s → %s', (day, label) => {
    expect(formatDayLabel(day)).toBe(label);
  });

  test('throws RangeError on invalid Ymd (never silently formats)', () => {
    for (const bad of ['2026-02-30', 'not-a-date', '2026-1-5', '']) {
      expect(() => formatDayLabel(bad)).toThrow(RangeError);
    }
  });
});

describe('formatCount (design-system §9 grouping)', () => {
  const table: Array<[number, string]> = [
    [0, '0'],
    [999, '999'],
    [1000, '1,000'],
    [18240, '18,240'],
    [1234567, '1,234,567'],
  ];
  test.each(table)('%i → %s', (value, text) => {
    expect(formatCount(value)).toBe(text);
  });

  test('throws RangeError on non-integer or negative input', () => {
    expect(() => formatCount(1.5)).toThrow(RangeError);
    expect(() => formatCount(-1)).toThrow(RangeError);
    expect(() => formatCount(Number.NaN)).toThrow(RangeError);
  });
});

describe('BR-4 source scan (no clock/locale formatting in the module)', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'dayDetails.ts'), 'utf8');

  test('the module contains no new Date(, toLocaleString or Intl.', () => {
    expect(source).not.toMatch(/new Date\(/);
    expect(source).not.toMatch(/toLocaleString/);
    expect(source).not.toMatch(/Intl\./);
  });

  test('formatDayLabel/formatCount themselves never mention Date', () => {
    expect(formatDayLabel.toString()).not.toMatch(/Date/);
    expect(formatCount.toString()).not.toMatch(/Date/);
  });
});

describe('markerDayFixture stays parseable (task 4)', () => {
  test('the US-4 allow-list parser accepts it (bait only in never-displayed fields)', () => {
    expect(parseActivityPayload(markerDayFixture())).not.toBeNull();
    expect(parseActivityPayload(fixturePayload())).not.toBeNull();
  });
});
