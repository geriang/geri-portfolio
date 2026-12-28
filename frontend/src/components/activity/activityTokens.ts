/**
 * US-6 token facade (design §Modules — the "Token facade" pattern): the one
 * allowed direct import of docs/ux/tokens.json. Every colour/font/size the
 * section uses flows through this module, so the AC-4 hex scan can allow-list
 * exactly this file (plus fixtures/tests) and reject any other source.
 *
 * Typed re-export: `tokens.color.heat.*` / `tokens.size.*` are accessed via
 * the compiler-checked JSON type, so a renamed token key fails the build at
 * compile time (design Error-handling table).
 */
import tokens from '../../../../docs/ux/tokens.json';
import type { HeatLevel } from './intensity';

/** Names of `tokens.size` entries the section reads as pixel numbers. */
export type PxSizeName =
  | 'heatCellFine'
  | 'heatGapFine'
  | 'heatCellCoarse'
  | 'heatGapCoarse'
  | 'focusRingWidth'
  | 'focusRingOffset'
  | 'minTarget'
  | 'containerMax'
  | 'controlHeight'
  | 'controlHeightCoarse'
  | 'tooltipMax';

/** Flat `tokens.color` entries the section paints directly. */
export type SurfaceColorName =
  | 'page'
  | 'surface'
  | 'surfaceRaised'
  | 'text'
  | 'textMuted'
  | 'textDisabled'
  | 'border'
  | 'borderStrong'
  | 'focusRing';

/** Non-heat font families read by the section. */
export type FontFamilyName = 'body' | 'heading' | 'nav' | 'mono';

/**
 * US-11: the §2 status surface names (Notice component fills). Same facade
 * posture as everything else — the stylesheet only ever sees the value
 * through a CSS custom property set in ActivitySection.tsx.
 */
export type StatusSurfaceName = 'warning' | 'info' | 'error';

/**
 * The five heat ramp colours, verbatim from tokens.json. Cells receive only
 * this returned string (never a component-side literal).
 */
export function heatColor(level: HeatLevel): string {
  switch (level) {
    case 0:
      return tokens.color.heat.level0;
    case 1:
      return tokens.color.heat.level1;
    case 2:
      return tokens.color.heat.level2;
    case 3:
      return tokens.color.heat.level3;
    case 4:
      return tokens.color.heat.level4;
  }
}

/** Flat surface/border/text colour by approved name (skeleton, card chrome). */
export function surfaceColor(name: SurfaceColorName): string {
  return tokens.color[name];
}

/**
 * US-11: §2 status surface colour by approved name (offline warning fill,
 * in-grid info notice). Verbatim from tokens.json — components never
 * restate the hex (the tokenPurity hex scan keeps allowing this file only).
 */
export function statusColor(name: StatusSurfaceName): string {
  return tokens.color.statusSurface[name];
}

/** Font family stack by approved name. */
export function fontFamily(name: FontFamilyName): string {
  return tokens.font.family[name];
}

function parsePx(raw: string, name: string): number {
  if (!/^\d+(\.\d+)?px$/.test(raw)) {
    throw new Error(`token ${name} is not a plain px value: ${raw}`);
  }
  return Number(raw.slice(0, -2));
}

/** tokens.json `size` entry as a number (e.g. '12px' → 12). */
export function tokenPx(name: PxSizeName): number {
  return parsePx(tokens.size[name], `size.${name}`);
}

/**
 * Generic dot-path lookup into the approved token document (e.g.
 * 'motion.base', 'radius.lg'). Throws on unknown paths so drift surfaces
 * loudly in development instead of rendering an unset value.
 */
export function tokenValue(path: string): string | number {
  let node: unknown = tokens;
  for (const segment of path.split('.')) {
    if (typeof node !== 'object' || node === null || !Object.prototype.hasOwnProperty.call(node, segment)) {
      throw new Error(`unknown token path: ${path}`);
    }
    node = (node as Record<string, unknown>)[segment];
  }
  if (typeof node !== 'string' && typeof node !== 'number') {
    throw new Error(`token path does not resolve to a value: ${path}`);
  }
  return node;
}
