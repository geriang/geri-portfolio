/**
 * US-7 task 3: overlayPlacement unit suite (UI-8/UI-10 support — pure
 * numbers, no DOM). Pixel truth stays in the Playwright spec.
 */
import { placeTooltip, scrollForPin } from '../overlayPlacement';
import type { Box } from '../overlayPlacement';

const VIEW = { width: 1000, height: 800 };
const TIP = { width: 280, height: 150 };
const GAP = 8;
const GUTTER = 16;

const cellAt = (top: number, left: number): Box => ({ top, left, width: 12, height: 12 });

describe('placeTooltip', () => {
  test('horizontally centred on the cell, gap-sized above it', () => {
    const placed = placeTooltip(cellAt(400, 500), TIP, VIEW, GAP, GUTTER);
    expect(placed.left).toBe(500 + 6 - 140); // cell centre minus half the tip
    expect(placed.top).toBe(400 - GAP - TIP.height);
    expect(placed.placement).toBe('above');
  });

  test('clamps keep the box at least `gutter` from both viewport edges', () => {
    const nearLeft = placeTooltip(cellAt(400, 4), TIP, VIEW, GAP, GUTTER);
    expect(nearLeft.left).toBe(GUTTER);
    const nearRight = placeTooltip(cellAt(400, 996), TIP, VIEW, GAP, GUTTER);
    expect(nearRight.left).toBe(VIEW.width - GUTTER - TIP.width);
    expect(nearRight.left + TIP.width).toBe(VIEW.width - GUTTER);
  });

  test('top < gutter flips below at cell.top + cell.height + gap', () => {
    // above would land at 100 − 8 − 150 = −58 < 16 → below
    const flipped = placeTooltip(cellAt(100, 500), TIP, VIEW, GAP, GUTTER);
    expect(flipped.placement).toBe('below');
    expect(flipped.top).toBe(100 + 12 + GAP);
    // exact boundary: above lands at `gutter` itself → still above
    const exact = placeTooltip(cellAt(GUTTER + GAP + TIP.height, 500), TIP, VIEW, GAP, GUTTER);
    expect(exact.placement).toBe('above');
    // one pixel under the boundary flips
    const under = placeTooltip(cellAt(GUTTER + GAP + TIP.height - 1, 500), TIP, VIEW, GAP, GUTTER);
    expect(under.placement).toBe('below');
  });

  test('degenerate zero-width viewport never produces NaN (jsdom-like)', () => {
    const placed = placeTooltip(cellAt(0, 0), TIP, { width: 0, height: 0 }, GAP, GUTTER);
    expect(Number.isFinite(placed.left)).toBe(true);
    expect(Number.isFinite(placed.top)).toBe(true);
  });
});

describe('scrollForPin', () => {
  const SW = 5550; // fixture canvas width at the fine pitch
  const CW = 1000;

  test('cell fully in view → scrollLeft unchanged', () => {
    expect(scrollForPin(200, SW, CW, 300, 12, 8)).toBe(200);
    // inclusive edges: exactly at the margin limits still counts as in view
    expect(scrollForPin(200, SW, CW, 208, 12, 8)).toBe(200); // needLeft = 200
    expect(scrollForPin(200, SW, CW, 1180, 12, 8)).toBe(200); // needRight = 1200
  });

  test('minimal shift off the right edge, clamped to [0, scrollWidth − clientWidth]', () => {
    // cell at 5000 starts past the window (200..1200): shift so the cell
    // (plus margin) sits exactly inside: 5000 + 12 + 8 − 1000 = 4020
    expect(scrollForPin(200, SW, CW, 5000, 12, 8)).toBe(4020);
    // past the end of the canvas: clamped to scrollWidth − clientWidth
    expect(scrollForPin(200, SW, CW, 5540, 12, 8)).toBe(SW - CW);
    // zero margin from the extreme right cell still clamps
    expect(scrollForPin(0, SW, CW, SW - 12, 12, 0)).toBe(SW - CW);
  });

  test('minimal shift off the left edge, clamped at 0', () => {
    // scrolled far right, pin a far-left cell: shift back to cellLeft − margin
    expect(scrollForPin(5000, SW, CW, 100, 12, 8)).toBe(92);
    expect(scrollForPin(5000, SW, CW, 0, 12, 8)).toBe(0); // negative clamps to 0
    expect(scrollForPin(5000, SW, CW, -50, 12, 8)).toBe(0);
  });

  test('never NaN for degenerate inputs (zero-width container, junk numbers)', () => {
    const cases: Array<[number, number, number, number, number, number]> = [
      [0, 0, 0, 0, 0, 0],
      [0, 1000, 0, 500, 12, 8],
      [0, Number.NaN, 1000, 500, 12, 8],
      [5, 1000, 1000, Number.NaN, 12, 8],
      [0, 1000, 1000, 500, 12, Number.POSITIVE_INFINITY],
    ];
    for (const [sl, sw, cw, cl, cwi, m] of cases) {
      const result = scrollForPin(sl, sw, cw, cl, cwi, m);
      expect(Number.isNaN(result)).toBe(false);
    }
    // finite-but-junk inputs leave the scroll position untouched
    expect(scrollForPin(7, 1000, 1000, Number.NaN, 12, 8)).toBe(7);
  });

  test('scrollWidth < clientWidth (no overflow) clamps to 0, never negative', () => {
    expect(scrollForPin(0, 500, 1000, 400, 12, 8)).toBe(0);
  });
});
