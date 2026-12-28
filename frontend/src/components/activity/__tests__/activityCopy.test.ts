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
  cellName,
  cellNameEmpty,
  COL_DATE,
  GRID_NAME,
  HIDE_TABLE,
  LEGEND_LESS,
  LEGEND_MORE,
  LEGEND_NO_RANGE,
  LEGEND_NONE,
  legendRangeLine,
  ROW_TOOLS,
  SHOW_TABLE,
  TABLE_CAPTION,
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
    // bandModel.ts composes exactly: LEAD + ' ' + PREFIX + <date> + END.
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

/*
 * US-12 task 5: copy purity for the legend/toggle/cell-name strings. The
 * shipped-set constants are checked verbatim against the approved
 * design-system §9 rows and §6 heatmap specification; the three
 * screen-sourced strings (GRID_NAME, TABLE_CAPTION, COL_DATE — owner
 * approved 2026-12-26) are checked byte-for-byte against the approved
 * US-12 screen file, which is their only source.
 */
const SCREEN = fs.readFileSync(
  path.join(__dirname, '../../../../../docs/ux/screens/US-12-keyboard-table-alternative.md'),
  'utf8',
);

/** The §6 "Heatmap grid specification" region. */
function sectionSix(): string {
  const start = DOC.indexOf('## 6. Heatmap grid specification');
  const end = DOC.indexOf('## 7.', start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return DOC.slice(start, end);
}

const SIX = sectionSix();
const nineRow = (prefix: string): string => {
  const row = NINE.split('\n').find(line => line.startsWith(prefix));
  expect(row).toBeDefined();
  return (row as string).split('|')[2].trim();
};

describe('US-12 copy purity (§9/§6 shipped set + approved screen file)', () => {
  test('the toggle pair matches §9\'s Table toggle row verbatim (asymmetric pair kept)', () => {
    expect(nineRow('| Table toggle |')).toBe(`${SHOW_TABLE} / ${HIDE_TABLE}`);
  });

  test('Less/More match §9\'s Legend row verbatim', () => {
    expect(nineRow('| Legend |')).toBe(`${LEGEND_LESS} … ${LEGEND_MORE}`);
  });

  test('§6 names the legend parts and the range pattern the composers emit', () => {
    expect(SIX).toContain(`"${LEGEND_LESS}"`);
    expect(SIX).toContain(`"${LEGEND_MORE}"`);
    expect(SIX).toContain(`level 0 reads "${LEGEND_NONE}"`);
    // §6's own example goes through the composer unchanged (en dash + unit).
    expect(legendRangeLine('1', '4k', 'tokens')).toBe('1\u20134k tokens');
    expect(SIX).toContain('"1\u20134k"');
  });

  test('the cell name composers reproduce §6\'s accessible-name examples byte-for-byte', () => {
    expect(cellName('Tue 12 Mar 2024', '18,240', '12')).toBe('Tue 12 Mar 2024: 18,240 tokens, 12 prompts');
    expect(cellNameEmpty('Tue 12 Mar 2024')).toBe('Tue 12 Mar 2024: no activity');
    expect(SIX).toContain(`"${cellName('Tue 12 Mar 2024', '18,240', '12')}"`);
    expect(SIX).toContain(`"${cellNameEmpty('Tue 12 Mar 2024')}"`);
  });

  test('legendRangeLine keeps the single-value form for equal endpoints (screen Legend)', () => {
    expect(legendRangeLine('58', '58', 'tokens')).toBe('58 tokens');
    expect(legendRangeLine('12', '48', 'prompts')).toBe('12\u201348 prompts');
  });

  test('the not-computable glyph is §5\'s Summary-tile "–" (no new copy)', () => {
    expect(LEGEND_NO_RANGE).toBe('\u2013');
    const tileRow = DOC.split('\n').find(line => line.startsWith('| Summary tile |'));
    expect(tileRow).toBeDefined();
    expect(tileRow as string).toContain(`Value shows "${LEGEND_NO_RANGE}" when unavailable`);
  });

  test('the six §9 panel-row siblings already shipped; ROW_TOOLS is the seventh', () => {
    expect(nineRow('| Panel rows |')).toBe('Input tokens, Output tokens, Prompts, Models, Task types, Tools');
    expect(ROW_TOOLS).toBe('Tools');
  });

  for (const [name, value] of [
    ['GRID_NAME', GRID_NAME],
    ['TABLE_CAPTION', TABLE_CAPTION],
    ['COL_DATE', COL_DATE],
  ] as const) {
    test(`${name} appears verbatim in the approved US-12 screen file (its only source)`, () => {
      expect(SCREEN).toContain(`\`${value}\``);
    });
  }

  test('the screen\'s seven §8.9 column headers are the six siblings plus Date and Tools', () => {
    const headerRow = SCREEN.split('\n').find(line => line.startsWith('| Column headers |'));
    expect(headerRow).toBeDefined();
    for (const header of [COL_DATE, 'Input tokens', 'Output tokens', 'Prompts', 'Models', 'Task types', ROW_TOOLS]) {
      expect(headerRow as string).toContain(`\`${header}\``);
    }
  });
});
