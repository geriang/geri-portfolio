/**
 * US-9 task 3: measure accessor suite (design §Modules — measure.ts).
 * The accessor is the whole module's public surface: one series selected
 * from the pair buildDayCells pre-computed, zero arithmetic of its own.
 */
import { DEFAULT_MEASURE, measureValue } from '../measure';
import type { Measure } from '../measure';

describe('DEFAULT_MEASURE (flows OQ-7 via the approved UX screen)', () => {
  test('the section default is Tokens', () => {
    expect(DEFAULT_MEASURE).toBe('tokens');
  });
});

describe('measureValue', () => {
  const cell = { tokens: 12410, prompts: 620 };

  test('tokens selects the input+output series', () => {
    expect(measureValue(cell, 'tokens')).toBe(12410);
  });

  test('prompts selects the prompt_count series', () => {
    expect(measureValue(cell, 'prompts')).toBe(620);
  });

  test('it is exhaustive over the two-option union', () => {
    const measures: readonly Measure[] = ['tokens', 'prompts'];
    expect(measures.map(measure => measureValue(cell, measure))).toEqual([12410, 620]);
  });

  test('zeroes pass through untouched (never defaulted)', () => {
    expect(measureValue({ tokens: 0, prompts: 0 }, 'tokens')).toBe(0);
    expect(measureValue({ tokens: 0, prompts: 0 }, 'prompts')).toBe(0);
    expect(measureValue({ tokens: 500, prompts: 0 }, 'prompts')).toBe(0);
    expect(measureValue({ tokens: 0, prompts: 7 }, 'tokens')).toBe(0);
  });
});
