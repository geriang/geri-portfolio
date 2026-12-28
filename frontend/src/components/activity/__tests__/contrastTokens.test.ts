/**
 * US-12 task 10 (AC-4 token leg, UI-4): the heat levels the grid shades
 * must stay distinguishable from the card surface WITHOUT colour alone
 * carrying the meaning — WCAG 2.1 non-text contrast (3:1) for every level
 * a legend range labels, computed straight from docs/ux/tokens.json so a
 * token recolour that breaks the ratio fails the build.
 *
 * The formulas are the WCAG relative-luminance definition, implemented
 * here (no new dependency): RsRGB = R/255, Rlin = RsRGB/12.92 below the
 * 0.03928 threshold else ((RsRGB+0.055)/1.055)^2.4;
 * L = 0.2126R + 0.7152G + 0.0722B; ratio = (L1+0.05)/(L2+0.05), lighter on
 * top. The level-0 empty cell is the owner-confirmed exemption (flows
 * OQ-3 of the approved US-12 screen): the empty day is additionally
 * carried by the cell's §6 `… : no activity` name, so its 1.3:1 fill
 * against the surface is NOT a contrast failure — pinned below, never
 * silently skipped.
 */
import tokens from '../../../../../docs/ux/tokens.json';

const hexChannel = (hex: string, start: number): number =>
  parseInt(hex.slice(start, start + 2), 16) / 255;

const channelLuminance = (channel: number): number =>
  channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);

function relativeLuminance(hex: string): number {
  const r = channelLuminance(hexChannel(hex, 1));
  const g = channelLuminance(hexChannel(hex, 3));
  const b = channelLuminance(hexChannel(hex, 5));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('AC-4 (token leg): heat levels vs the card surface', () => {
  const surface = tokens.color.surface;

  test('level 1 keeps WCAG 3:1 non-text contrast against the surface', () => {
    expect(contrastRatio(tokens.color.heat.level1, surface)).toBeGreaterThanOrEqual(3);
  });

  test('level 2 keeps WCAG 3:1 non-text contrast against the surface', () => {
    expect(contrastRatio(tokens.color.heat.level2, surface)).toBeGreaterThanOrEqual(3);
  });

  test('level 3 keeps WCAG 3:1 non-text contrast against the surface', () => {
    expect(contrastRatio(tokens.color.heat.level3, surface)).toBeGreaterThanOrEqual(3);
  });

  test('level 4 keeps WCAG 3:1 non-text contrast against the surface', () => {
    expect(contrastRatio(tokens.color.heat.level4, surface)).toBeGreaterThanOrEqual(3);
  });

  test('levels are ordered by luminance (adjacent levels are distinguishable)', () => {
    const lums = [1, 2, 3, 4].map(level =>
      relativeLuminance(tokens.color.heat[`level${level}` as 'level1']),
    );
    for (let i = 1; i < lums.length; i += 1) {
      expect(lums[i]).toBeGreaterThan(lums[i - 1]);
    }
  });

  test('level 0 stays the documented owner-exemption: its ratio is BELOW 3 (flows OQ-3)', () => {
    // Pinned on purpose: the empty-cell fill (#2e2e2e vs the #1a1a1a
    // surface) is the one level exempted from 3:1 by the owner (approved
    // US-12 screen, flows OQ-3). Its meaning does not ride on colour:
    // the cell name carries "… : no activity" (§6). If a token change
    // lifts this ratio to ≥ 3, the exemption is stale — delete this pin.
    expect(contrastRatio(tokens.color.heat.level0, surface)).toBeLessThan(3);
  });
});
