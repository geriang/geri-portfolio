/**
 * US-11 task 6: copy-purity suite (design "token-gated stylesheet" scan
 * convention, applied to copy). Every US-11 constant must exist verbatim in
 * the docs/ux/design-system.md §9 approved set — or be a byte-exact
 * fragment of one of its strings — and no constant may introduce a sentence
 * §9 does not already carry (§7 "never show codes", US-11 AC-2/AC-3/AC-4).
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  EARLY_DATA_NOTE,
  LAST_UPDATED_PREFIX,
  NOTICE_SENTENCE_END,
  NO_DATA_YET,
  OFFLINE_NOTICE_LEAD,
  RETRY,
  RETRYING,
  SINGAPORE_TIME_SUFFIX,
  UNAVAILABLE_NOTICE,
} from '../activityCopy';

const DOC = fs.readFileSync(path.join(__dirname, '../../../../../docs/ux/design-system.md'), 'utf8');

/** The §9 "Microcopy rules" region, up to the §10 change log. */
function sectionNine(): string {
  const start = DOC.indexOf('## 9. Microcopy rules');
  const end = DOC.indexOf('## 10.', start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return DOC.slice(start, end);
}

const NINE = sectionNine();

/** Split on sentence-final periods + following space (fragments survive whole). */
function sentences(value: string): string[] {
  return value
    .split(/(?<=\.)\s+/)
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length > 0);
}

const US11_COPY: ReadonlyArray<{ name: string; value: string }> = [
  { name: 'OFFLINE_NOTICE_LEAD', value: OFFLINE_NOTICE_LEAD },
  { name: 'UNAVAILABLE_NOTICE', value: UNAVAILABLE_NOTICE },
  { name: 'NO_DATA_YET', value: NO_DATA_YET },
  { name: 'EARLY_DATA_NOTE', value: EARLY_DATA_NOTE },
  { name: 'LAST_UPDATED_PREFIX', value: LAST_UPDATED_PREFIX },
  { name: 'SINGAPORE_TIME_SUFFIX', value: SINGAPORE_TIME_SUFFIX },
  { name: 'NOTICE_SENTENCE_END', value: NOTICE_SENTENCE_END },
  { name: 'RETRY', value: RETRY },
  { name: 'RETRYING', value: RETRYING },
];

describe('US-11 copy purity (§9 approved set only)', () => {
  test('the nine constants are the whole US-11 addition (count pin)', () => {
    expect(US11_COPY).toHaveLength(9);
  });

  for (const { name, value } of US11_COPY) {
    test(`${name} exists verbatim in §9 (or is a byte-exact fragment of one of its strings)`, () => {
      expect(NINE).toContain(value);
    });

    test(`${name} introduces no sentence absent from §9`, () => {
      for (const sentence of sentences(value)) {
        expect(NINE).toContain(sentence);
      }
    });
  }

  test('the composed offline notice equals §9\'s Offline notice row verbatim', () => {
    // statusBand.ts composes exactly: LEAD + ' ' + PREFIX + <date> + END.
    const row = NINE.split('\n').find(line => line.startsWith('| Offline notice |'));
    expect(row).toBeDefined();
    const approved = (row as string).split('|')[2].trim().replace(/ \[Retry\]$/, '');
    expect(OFFLINE_NOTICE_LEAD + ' ' + LAST_UPDATED_PREFIX + '12 Mar 2024' + NOTICE_SENTENCE_END).toBe(approved);
  });

  test('the composed last-updated line equals §9\'s Last updated row verbatim', () => {
    const row = NINE.split('\n').find(line => line.startsWith('| Last updated |'));
    expect(row).toBeDefined();
    const approved = (row as string).split('|')[2].trim();
    expect(LAST_UPDATED_PREFIX + '12 Mar 2024, 00:15' + SINGAPORE_TIME_SUFFIX).toBe(approved);
  });

  test('the unavailable notice and its Retry match §9\'s Unavailable row', () => {
    const row = NINE.split('\n').find(line => line.startsWith('| Unavailable |'));
    expect(row).toBeDefined();
    const approved = (row as string).split('|')[2].trim();
    expect(UNAVAILABLE_NOTICE + ' [' + RETRY + ']').toBe(approved);
  });
});
