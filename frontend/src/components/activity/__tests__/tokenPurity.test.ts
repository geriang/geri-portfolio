/**
 * US-6 task 9: token purity + parity (AC-4 lint check; design "token-gated
 * stylesheet" pattern).
 *
 * (a) no `#hex` literal anywhere under src/components/activity/** in .ts/.tsx
 *     — except the single read-point activityTokens.ts, the fixture module
 *     and these tests (marker bait needs marker-shaped strings);
 * (b) every px number in activity.css must be a value that exists in
 *     docs/ux/tokens.json or a documented arithmetic derivation from it —
 *     any drift between the hand-written stylesheet and the tokens fails
 *     the build;
 * (c) activity.css itself carries no hex: colours arrive via CSS custom
 *     properties set from the facade.
 */
import * as fs from 'fs';
import * as path from 'path';
import tokens from '../../../../../docs/ux/tokens.json';
import { heatColor, statusColor, surfaceColor, tokenPx, tokenValue } from '../activityTokens';

const ACTIVITY_DIR = path.join(__dirname, '..');
const CSS_FILE = path.join(ACTIVITY_DIR, 'activity.css');

/** Single read-point + generated data + tests are the only allowed hex homes. */
const HEX_SCAN_EXEMPT = ['activityTokens.ts'];

function listSourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === '__fixtures__') {
        continue;
      }
      found.push(...listSourceFiles(full));
    } else if (/\.tsx?$/.test(entry.name) && !HEX_SCAN_EXEMPT.includes(entry.name)) {
      found.push(full);
    }
  }
  return found;
}

describe('US-34: no first-person intro wording in front-end source', () => {
  test('"how much I work" does not appear in any non-test source file', () => {
    const SRC_DIR = path.join(ACTIVITY_DIR, '..', '..');
    const offenders = listSourceFiles(SRC_DIR)
      .filter(file => fs.readFileSync(file, 'utf8').includes('how much I work'))
      .map(file => path.relative(SRC_DIR, file));
    expect(offenders).toEqual([]);
  });
});

describe('hex purity (AC-4 lint scan)', () => {
  test('no #hex literals in any component or pure module', () => {
    const offenders = listSourceFiles(ACTIVITY_DIR)
      .filter(file => /#[0-9a-fA-F]{3,8}/.test(fs.readFileSync(file, 'utf8')))
      .map(file => path.relative(ACTIVITY_DIR, file));
    expect(offenders).toEqual([]);
  });

  test('the stylesheet carries no hex either (colours are CSS custom properties)', () => {
    expect(fs.readFileSync(CSS_FILE, 'utf8')).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  });
});

/** Every px value that appears verbatim in tokens.json. */
function tokenPxValues(node: unknown, acc: number[] = []): number[] {
  if (typeof node === 'string') {
    const match = /^(\d+(?:\.\d+)?)px$/.exec(node);
    if (match) {
      acc.push(Number(match[1]));
    }
  } else if (Array.isArray(node)) {
    for (const item of node) {
      tokenPxValues(item, acc);
    }
  } else if (typeof node === 'object' && node !== null) {
    for (const value of Object.values(node)) {
      tokenPxValues(value, acc);
    }
  }
  return acc;
}

describe('activity.css px ↔ tokens.json parity', () => {
  const cellFine = tokenPx('heatCellFine');
  const gapFine = tokenPx('heatGapFine');
  const cellCoarse = tokenPx('heatCellCoarse');
  const gapCoarse = tokenPx('heatGapCoarse');
  const px = (path: string): number => Number(String(tokenValue(path)).replace('px', ''));
  // Task 17: the month band + its bottom gap are custom properties on the
  // grid block (--heat-band / --heat-band-gap), derived from the spacing
  // scale, not bare numbers.
  const bandHeight = px('spacing.4'); // --heat-band
  const bandGap = px('spacing.1'); // --heat-band-gap

  // Design Grid-geometry table — each derived number is proven here, so a
  // token change forces the stylesheet (and this test) to move with it.
  const gridHeightFine = 7 * cellFine + 6 * gapFine;
  const gridHeightCoarse = 7 * cellCoarse + 6 * gapCoarse;
  const derived: Record<number, string> = {};
  const allow = (value: number, why: string): void => {
    derived[value] = why;
  };

  test('design-table derivations hold against the tokens', () => {
    expect(gridHeightFine).toBe(102);
    expect(gridHeightCoarse).toBe(164);
    expect(bandHeight).toBe(16); // --heat-band = spacing.4
    expect(bandGap).toBe(4); // --heat-band-gap = spacing.1
    expect(bandHeight + bandGap + gridHeightFine).toBe(122);
    expect(bandHeight + bandGap + gridHeightCoarse).toBe(184);
    expect(cellFine + gapFine).toBe(15); // fine pitch
    expect(cellCoarse + gapCoarse).toBe(24); // coarse pitch
  });

  // US-7 (design Patterns — named derivations for the SCR-3 geometry):
  // R2 reserved heights are fixed by the UX screen spec; every other US-7
  // px is a token value the tokenPxValues scan already admits, named here
  // for its derivation so the design table and the stylesheet move
  // together. Row heights (21 = 14×1.5) are asserted as unitless
  // line-heights, never px, so they stay out of this scan.
  const r2Fine = 176; // UX screen spec fixed
  const r2Coarse = 200; // UX screen spec fixed
  const closeFine = tokenPx('controlHeight'); // 40
  const closeCoarse = tokenPx('controlHeightCoarse'); // 44
  allow(r2Fine, 'R2 reserved height fine (UX screen spec SCR-3b fixed; content budget per design geometry addendum)');
  allow(r2Coarse, 'R2 reserved height coarse (UX screen spec SCR-3b fixed)');
  allow(tokenPx('tooltipMax'), 'tooltip max width = size.tooltipMax');
  allow(Number(String(tokenValue('radius.md')).replace('px', '')), 'tooltip/panel radius = radius.md');
  allow(Number(String(tokenValue('spacing.3')).replace('px', '')), 'tooltip padding, panel head gap = spacing.3');
  allow(closeFine, 'close control fine box = size.controlHeight');
  allow(closeCoarse, 'close control coarse box = size.controlHeightCoarse');
  allow(closeFine - 4, 'head row fine derivation = controlHeight − 4 (close negative margin, design addendum)');
  allow(closeCoarse - 4, 'head row coarse derivation = controlHeightCoarse − 4 (design addendum)');
  allow(Number(String(tokens.font.size.lg).replace('px', '')), 'panel date title = font.size.lg');
  allow(Number(String(tokens.font.size.xl).replace('px', '')), 'panel stat value = font.size.xl');
  allow(Number(String(tokens.font.size.sm).replace('px', '')), 'panel/tooltip row text = font.size.sm');

  // US-8 (US-8 screen Geometry table): the R0 reserved block heights are
  // fixed by the UX screen spec per WIDTH band (state never changes them).
  // Every other US-8 px (12/16/24 spacing, 14/16/22 font sizes, the 640/768
  // breakpoints) is a verbatim tokens.json value the scan already admits.
  allow(92, 'R0 totals block reserved height ≥640 px (US-8 screen spec fixed: heading 24 + 16 + tile row 52)');
  allow(240, 'R0 totals block reserved height <640 px (US-8 screen spec fixed: 2-line heading 48 + 12 + 3×52 + 2×12)');

  // US-9 (US-9 screen Geometry table): toolbar and split-block derivations.
  // 44/48 block heights are verbatim controlHeightCoarse/spacing.12 values
  // the scan already admits; the rest reuse the closeFine/closeCoarse token
  // sizes declared above and add the named derivations below.
  allow(closeFine - 2, 'measure radio fine = controlHeight − 2 (fills the pill minus its 1 px border)');
  allow(closeCoarse - 2, 'measure radio coarse = controlHeightCoarse − 2 (design geometry table)');
  allow(33, 'meter row = 21 name/figure line + 4 bar margin + 8 bar (US-9 screen Geometry fixed)');
  allow(21, 'meter name/figure line = font.size.sm × lineHeight normal (14 × 1.5, geometry-table line height)');
  allow(197, 'rows viewport = 5 × 33 + 4 × 8 (US-9 screen Geometry fixed)');
  allow(255, 'split sub-block = 21.6 heading + 8 + 197 + 4 + 24 (US-9 screen Geometry fixed)');
  allow(526, 'splits region reserves the stacked pair 2 × 255 + 16 gap while loading (no-shift, UI-5)');

  // US-11 (US-11 screen Geometry table): the R-N status band reserves one
  // height per WIDTH band, identical across every state (UI-9). The
  // arithmetic below mirrors the approved screen's derivation lines.
  {
    const smLine = 21; // sm 14 × lineHeight normal 1.5 (US-9 meter-line precedent)
    allow(74, 'R-N band height ≥768 px = padding 12×2 + rows (1 + 1 lines = 42) + gap 8 → 24 + 42 + 8 (US-11 screen Geometry fixed)');
    allow(95, 'R-N band height 640–767 px = zero-data worst case 24 + 3×21 + 8 → 24 + 63 + 8 (US-11 screen Geometry fixed)');
    allow(139, 'R-N band height <640 px = offline 24 + 3×21 + 8 + 44 Retry row → ' + (24 + 3 * smLine + 8 + 44) + ' (US-11 screen Geometry fixed)');
    allow(px('breakpoints.sm') - 1, 'sub-md stacked-Retry rule boundary = breakpoints.sm − 1 (the max-width side of the 640 px tier, US-11 screen Responsive table)');
  }

  // US-12 (US-12 screen Geometry table): the R-L legend/toggle row reserves
  // one height per (width, pointer) pair, identical across every state
  // (UI-9), and the ≥768 table carries the screen's per-column minimum sum.
  // 44/48 (≥768 R-L) are numerically controlHeightCoarse/spacing.12 values
  // the scan already admits; 123/127/71/728 register below with the
  // screen's own derivation lines.
  {
    const smLine = 21; // sm 14 × lineHeight normal 1.5 (US-9 meter-line precedent)
    const legendBudget = smLine + 4 + (2 * smLine + 4); // range-chip line keeps the 2-sm budget
    const blockPadding = 2 * px('size.focusRingWidth'); // US-9 toolbar block: 2 px all round
    allow(legendBudget, 'R-L legend stacked reserve = sm line 21 + spacing.1 4 + 2 sm lines + spacing.2 4 → 21 + 4 + 46 = 71 (US-12 screen Geometry fixed)');
    allow(legendBudget + 8 + closeFine + blockPadding, 'R-L height <768 fine = legend 71 + spacing.2 8 + toggle controlHeight 40 + 2×2 block padding → 123 (US-12 screen Geometry fixed)');
    allow(legendBudget + 8 + closeCoarse + blockPadding, 'R-L height <768 coarse = legend 71 + spacing.2 8 + toggle controlHeightCoarse 44 + 2×2 block padding → 127 (US-12 screen Geometry fixed)');
    allow(93 + 100 + 110 + 65 + 120 * 3, 'table min-width ≥768 = sum of the screen per-column minimums Date 93 + Input 100 + Output 110 + Prompts 65 + 3×120 flex floors (US-12 screen Geometry fixed)');
  }

  test('the US-12 screen derivations hold against the tokens', () => {
    const smLine = 21;
    const legendBudget = smLine + 4 + (2 * smLine + 4);
    const blockPadding = 2 * px('size.focusRingWidth');
    expect(legendBudget).toBe(71); // R-L legend stacked reserve
    expect(legendBudget + 8 + closeFine + blockPadding).toBe(123); // R-L <768 fine
    expect(legendBudget + 8 + closeCoarse + blockPadding).toBe(127); // R-L <768 coarse
    expect(93 + 100 + 110 + 65 + 120 * 3).toBe(728); // table min-width ≥768
  });

  // US-10 (US-10 screen Geometry table): the R-F filter block and the R-C
  // chip band reserve one height per (width, pointer) pair, identical
  // across every state (UI-13); the R-M info notice rides the US-12
  // table-open growth precedent instead of reserving. 24 (chip), 16, 12,
  // 8, 6, 4, 2, 14 and 40/44 are tokens; the six block heights below are
  // arithmetic derivations, mirroring the screen's derivation lines.
  {
    const smLine = 21; // sm 14 × lineHeight normal 1.5 (US-9 meter-line precedent)
    const ringRoom = 2 * px('size.focusRingWidth'); // 2 px all round (US-9 block rule)
    allow(px('breakpoints.md') - 1, 'sub-md chip-wrap rule boundary = breakpoints.md − 1 (max-width side of the 768 px tier, US-10 screen Responsive table)');
    allow(smLine + 4 + closeFine + ringRoom, 'R-F block ≥640 fine = label 21 + 4 + select 40 + 2×2 ring room → 69 (US-10 screen Geometry fixed)');
    allow(smLine + 4 + closeCoarse + ringRoom, 'R-F block ≥640 coarse = 21 + 4 + 44 + 4 → 73 (US-10 screen Geometry fixed)');
    allow(2 * (smLine + 4 + closeFine) + 16 + ringRoom, 'R-F block <640 fine = 2 × (21 + 4 + 40) + 16 row gap + 4 → 150 (US-10 screen Geometry fixed)');
    allow(2 * (smLine + 4 + closeCoarse) + 16 + ringRoom, 'R-F block <640 coarse = 2 × (21 + 4 + 44) + 16 + 4 → 158 (US-10 screen Geometry fixed)');
    allow(closeFine + ringRoom, 'R-C band ≥768 fine = Clear 40 + 2×2 ring room → 44 (US-10 screen Geometry fixed)');
    allow(closeCoarse + ringRoom, 'R-C band ≥768 coarse = 44 + 4 → 48 (US-10 screen Geometry fixed)');
    allow(px('size.minTarget') + 8 + closeFine + ringRoom, 'R-C band <768 fine = chip 24 + 8 + Clear 40 + 2×2 → 76 (US-10 screen Geometry fixed)');
    allow(closeCoarse + 8 + closeCoarse + ringRoom, 'R-C band <768 coarse = 44 + 8 + 44 + 4 → 100 (US-10 screen Geometry fixed)');
    allow(px('size.minTarget'), 'chip height fine = size.minTarget 24 (WCAG 2.2 minimum, US-10 screen Geometry)');
  }

  test('the US-10 screen derivations hold against the tokens', () => {
    const smLine = 21;
    const ringRoom = 2 * px('size.focusRingWidth');
    expect(smLine + 4 + closeFine + ringRoom).toBe(69); // R-F ≥640 fine
    expect(smLine + 4 + closeCoarse + ringRoom).toBe(73); // R-F ≥640 coarse
    expect(2 * (smLine + 4 + closeFine) + 16 + ringRoom).toBe(150); // R-F <640 fine
    expect(2 * (smLine + 4 + closeCoarse) + 16 + ringRoom).toBe(158); // R-F <640 coarse
    expect(closeFine + ringRoom).toBe(44); // R-C ≥768 fine
    expect(closeCoarse + ringRoom).toBe(48); // R-C ≥768 coarse
    expect(px('size.minTarget') + 8 + closeFine + ringRoom).toBe(76); // R-C <768 fine
    expect(closeCoarse + 8 + closeCoarse + ringRoom).toBe(100); // R-C <768 coarse
    const css = fs.readFileSync(CSS_FILE, 'utf8');
    for (const height of [69, 73, 150, 158, 44, 48, 76, 100]) {
      expect(css).toMatch(new RegExp(`height:\\s*${height}px`));
    }
    expect(css).toMatch(/max-width:\s*767px/); // sub-md chip-wrap tier
    expect(css).toMatch(/color-scheme:\s*dark/); // native dropdown follows the dark card
  });

  const allowedSet = (): Map<number, string> => {
    const map = new Map<number, string>();
    for (const value of tokenPxValues(tokens)) {
      map.set(value, 'tokens.json');
    }
    allow(cellFine + gapFine, 'fine pitch = heatCellFine + heatGapFine');
    allow(gridHeightFine, 'fine 7-row grid = 7*cell + 6*gap (design geometry table)');
    allow(gridHeightCoarse, 'coarse 7-row grid = 7*cell + 6*gap (design geometry table)');
    allow(bandHeight + bandGap + gridHeightFine, 'fine grid block = band + gap + grid');
    allow(bandHeight + bandGap + gridHeightCoarse, 'coarse grid block = band + gap + grid');
    allow(1, 'card 1 px border (UX screen spec R1: "1 px color.border")');
    for (const [value, why] of Object.entries(derived)) {
      map.set(Number(value), why);
    }
    return map;
  };

  test('every px in activity.css is a token value or a documented derivation', () => {
    const allowed = allowedSet();
    const css = fs.readFileSync(CSS_FILE, 'utf8');
    const used = [...css.matchAll(/(\d+(?:\.\d+)?)px/g)].map(match => Number(match[1]));
    expect(used.length).toBeGreaterThan(25); // the stylesheet really is written
    const drifted = used.filter(value => !allowed.has(value));
    expect(drifted.map(value => `${value}px (${allowed.get(value) ?? 'UNKNOWN'})`)).toEqual([]);
  });

  test('the frozen block heights are actually present in the stylesheet', () => {
    const css = fs.readFileSync(CSS_FILE, 'utf8');
    expect(css).toMatch(/height:\s*122px/);
    expect(css).toMatch(/height:\s*184px/);
    expect(css).toMatch(/pointer:\s*coarse/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce/);
    expect(css).toMatch(/animation:\s*heat-pulse\s+200ms\s+ease-out\s+infinite/);
    // US-11: the three reserved R-N band heights are really written into the
    // stylesheet at their width tiers (US-11 screen Geometry table).
    expect(css).toMatch(/height:\s*74px/);
    expect(css).toMatch(/height:\s*95px/);
    expect(css).toMatch(/height:\s*139px/);
    // US-12: the reserved R-L heights (stacked tiers) and the table
    // min-width are really written into the stylesheet (US-12 screen
    // Geometry table).
    expect(css).toMatch(/height:\s*123px/);
    expect(css).toMatch(/height:\s*127px/);
    expect(css).toMatch(/min-width:\s*728px/);
    // US-12: the container tab stop is gone with its focus rule.
    expect(css).not.toMatch(/\.activity-grid-scroll:focus-visible/);
  });

  test('the facade returns tokens.json values byte-for-byte', () => {
    expect(heatColor(0)).toBe(tokens.color.heat.level0);
    expect(heatColor(1)).toBe(tokens.color.heat.level1);
    expect(heatColor(2)).toBe(tokens.color.heat.level2);
    expect(heatColor(3)).toBe(tokens.color.heat.level3);
    expect(heatColor(4)).toBe(tokens.color.heat.level4);
    expect(surfaceColor('surfaceRaised')).toBe(tokens.color.surfaceRaised);
    expect(surfaceColor('surface')).toBe(tokens.color.surface);
    expect(surfaceColor('border')).toBe(tokens.color.border);
    expect(surfaceColor('focusRing')).toBe(tokens.color.focusRing);
    // US-11 task 7: the §2 status surfaces the notices paint (offline
    // warning on the band, in-grid info) come from the facade byte-for-byte.
    expect(statusColor('warning')).toBe(tokens.color.statusSurface.warning);
    expect(statusColor('info')).toBe(tokens.color.statusSurface.info);
    expect(tokenPx('heatCellFine')).toBe(12);
    expect(tokenPx('heatGapFine')).toBe(3);
    expect(tokenPx('heatCellCoarse')).toBe(20);
    expect(tokenPx('heatGapCoarse')).toBe(4);
    expect(tokenValue('motion.base')).toBe(tokens.motion.base);
  });
});
