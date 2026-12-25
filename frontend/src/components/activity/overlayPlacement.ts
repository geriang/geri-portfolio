/**
 * US-7 pure overlay placement + into-view scroll maths (design §Modules).
 * No DOM: boxes and viewport sizes arrive as plain numbers (the components
 * read getBoundingClientRect and hand the numbers over), so the clamping
 * and minimal-shift rules are unit-testable without a layout engine.
 */

/** A measured rectangle in viewport coordinates. */
export interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export type Placement = 'above' | 'below';

export interface Placed {
  readonly top: number;
  readonly left: number;
  readonly placement: Placement;
}

function clamp(value: number, min: number, max: number): number {
  // Math.min first keeps the result >= min even when max < min
  // (degenerate zero-width containers in jsdom-like environments).
  return Math.max(min, Math.min(value, max));
}

/**
 * Place the tooltip for `cell`: horizontally centred on the cell, `gap`
 * above it; when that would sit closer to the viewport top than `gutter`,
 * flip below at `cell.top + cell.height + gap`. The box is always clamped
 * to stay at least `gutter` away from both viewport edges (never NaN for a
 * degenerate viewport: the clamp keeps `left` at the gutter).
 */
export function placeTooltip(
  cell: Box,
  tip: { width: number; height: number },
  viewport: { width: number; height: number },
  gap: number,
  gutter: number,
): Placed {
  const left = clamp(
    cell.left + cell.width / 2 - tip.width / 2,
    gutter,
    viewport.width - gutter - tip.width,
  );
  const above = cell.top - gap - tip.height;
  if (above < gutter) {
    return { top: cell.top + cell.height + gap, left, placement: 'below' };
  }
  return { top: above, left, placement: 'above' };
}

/**
 * Minimal scrollLeft putting the pinned cell (plus `margin` of slack on
 * each side) inside the container's visible window: unchanged when the
 * cell is already fully in view, otherwise the smallest shift toward the
 * cell, clamped to [0, scrollWidth − clientWidth]. Never NaN: every input
 * is forced through Number.isFinite and a bad input leaves scrollLeft
 * untouched (degenerate/zero-width containers).
 */
export function scrollForPin(
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number,
  cellLeft: number,
  cellWidth: number,
  margin: number,
): number {
  const values = [scrollLeft, scrollWidth, clientWidth, cellLeft, cellWidth, margin];
  if (values.some(value => !Number.isFinite(value))) {
    return scrollLeft;
  }
  const maxScroll = Math.max(0, scrollWidth - clientWidth);
  const viewLeft = scrollLeft;
  const viewRight = scrollLeft + clientWidth;
  const needLeft = cellLeft - margin;
  const needRight = cellLeft + cellWidth + margin;
  let next = scrollLeft;
  if (needLeft < viewLeft) {
    // cell is off the left edge (or the margin is): shift back minimally
    next = needLeft;
  } else if (needRight > viewRight) {
    // cell is off the right edge (or the margin is): shift forward minimally
    next = needRight - clientWidth;
  }
  return clamp(next, 0, maxScroll);
}
