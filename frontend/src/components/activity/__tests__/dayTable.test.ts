/**
 * US-12 task 4: dayTable suite (design Test strategy — pure unit row).
 * Rows diff against `fixturePayload()` sums grouped by day_local (AC-3),
 * newest first; empty days are absent; malformed day_locals never key;
 * `[] → []`; lists are unique first-occurrence.
 */
import { buildTableRows } from '../dayTable';
import { enumerateDays, isValidYmd } from '../dayGrid';
import type { ActivityGroupRow } from '../activityTypes';
import {
  FIXTURE_FROM_DAY,
  FIXTURE_TO_DAY,
  FIXTURE_TOOLS,
  fixturePayload,
} from '../__fixtures__/activityFixture';

const PAYLOAD = fixturePayload();

/** Test-side independent grouping (no shared code with dayTable). */
function expectedRows(rows: readonly ActivityGroupRow[]) {
  const byDay = new Map<string, { input: number; output: number; prompts: number; models: string[]; tasks: string[]; tools: string[] }>();
  for (const row of rows) {
    if (!isValidYmd(row.day_local)) continue;
    const entry = byDay.get(row.day_local) ?? { input: 0, output: 0, prompts: 0, models: [], tasks: [], tools: [] };
    entry.input += row.input_tokens;
    entry.output += row.output_tokens;
    entry.prompts += row.prompt_count;
    if (!entry.models.includes(row.model)) entry.models.push(row.model);
    if (!entry.tasks.includes(row.task_type)) entry.tasks.push(row.task_type);
    if (!entry.tools.includes(row.tool)) entry.tools.push(row.tool);
    byDay.set(row.day_local, entry);
  }
  return [...byDay.keys()].sort().reverse().map(day => ({ day, ...byDay.get(day)! }));
}

describe('buildTableRows vs the fixture payload (AC-3)', () => {
  const rows = buildTableRows(PAYLOAD.rows);
  const expected = expectedRows(PAYLOAD.rows);

  test('one body row per populated payload day, values equal to the test-side sums', () => {
    expect(rows.map(r => r.day)).toEqual(expected.map(r => r.day));
    for (let i = 0; i < rows.length; i += 1) {
      expect(rows[i]).toEqual({
        day: expected[i].day,
        dateText: rows[i].dateText, // format pinned separately below
        inputTokens: expected[i].input,
        outputTokens: expected[i].output,
        prompts: expected[i].prompts,
        models: expected[i].models,
        taskTypes: expected[i].tasks,
        tools: expected[i].tools,
      });
    }
  });

  test('newest first, strictly descending, starting at the newest populated day', () => {
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i - 1].day > rows[i].day).toBe(true);
    }
    expect(rows[0].day).toBe(FIXTURE_TO_DAY);
  });

  test('empty range days are absent from the table (and only exist in the grid)', () => {
    const populated = new Set(PAYLOAD.rows.map(r => r.day_local));
    const emptyDays = enumerateDays(FIXTURE_FROM_DAY, FIXTURE_TO_DAY).filter(d => !populated.has(d));
    expect(emptyDays.length).toBeGreaterThanOrEqual(100); // the fixture really has gaps
    const tableDays = new Set(rows.map(r => r.day));
    for (const day of emptyDays) {
      expect(tableDays.has(day)).toBe(false);
    }
  });

  test('Tools carries the fixture tool vocabulary (payload allow-list, BR-1)', () => {
    const tools = new Set(rows.flatMap(r => r.tools));
    for (const tool of tools) {
      expect(FIXTURE_TOOLS as readonly string[]).toContain(tool);
    }
    expect(tools.size).toBe(FIXTURE_TOOLS.length);
  });

  test('Date text is the §9 "in text" form (no weekday, unpadded day)', () => {
    expect(rows[0].dateText).toBe('27 Nov 2026');
    for (const row of rows) {
      expect(row.dateText).toMatch(/^\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}$/);
      expect(row.dateText).not.toMatch(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) /);
    }
  });
});

describe('malformed day_locals and empty payloads', () => {
  test('a malformed day_local never keys (row dropped, honest days unaffected)', () => {
    const rows = PAYLOAD.rows.map((row, i) => (i === 0 ? { ...row, day_local: 'MK-not-a-date' } : row));
    const built = buildTableRows(rows);
    const expected = expectedRows(rows);
    expect(built.map(r => r.day)).toEqual(expected.map(r => r.day));
    // the first fixture day keeps only its surviving row's sums
    const survivor = PAYLOAD.rows.slice(1).find(r => r.day_local === PAYLOAD.rows[0].day_local);
    const row = built.find(r => r.day === PAYLOAD.rows[0].day_local);
    expect(row?.inputTokens).toBe(survivor?.input_tokens ?? 0);
  });

  test('an all-malformed payload answers []', () => {
    const rows = PAYLOAD.rows.slice(0, 5).map(row => ({ ...row, day_local: '2026-02-30' }));
    expect(buildTableRows(rows)).toEqual([]);
  });

  test('[] answers [] (caption + header render over an honest empty tbody)', () => {
    expect(buildTableRows([])).toEqual([]);
  });
});

describe('unique first-occurrence lists (buildDayDetails convention)', () => {
  test('models/taskTypes/tools keep payload order, never sorted, never duplicated', () => {
    const day = '2026-05-05';
    const rows: ActivityGroupRow[] = [
      { day_local: day, tool: 'fixture-tool-b', model: 'example-provider/example-model-a', task_type: 'Debugging/fixing', input_tokens: 5, output_tokens: 5, prompt_count: 1 },
      { day_local: day, tool: 'fixture-tool-a', model: 'example-provider/example-model-a', task_type: 'Coding/implementation', input_tokens: 10, output_tokens: 0, prompt_count: 2 },
      { day_local: day, tool: 'fixture-tool-b', model: 'fixture-model-a', task_type: 'Uncategorised', input_tokens: 1, output_tokens: 2, prompt_count: 1 },
    ];
    const [row] = buildTableRows(rows);
    expect(row.models).toEqual(['example-provider/example-model-a', 'fixture-model-a']);
    expect(row.taskTypes).toEqual(['Debugging/fixing', 'Coding/implementation', 'Uncategorised']);
    expect(row.tools).toEqual(['fixture-tool-b', 'fixture-tool-a']);
    expect(row).toMatchObject({ day, inputTokens: 16, outputTokens: 7, prompts: 4, dateText: '5 May 2026' });
  });
});
