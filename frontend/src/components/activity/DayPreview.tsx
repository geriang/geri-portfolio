/**
 * US-7 SCR-3a preview (design §Modules): a `role="tooltip"` overlay portal
 * rendered into document.body — never a scroll-container descendant, so it
 * cannot be clipped (design-system §8.4) and can never shift page content
 * (AC-5). The parent keys it by day, so it remounts per previewed day.
 *
 * Layout-phase placement: anchor rect + own offset box feed the pure
 * placeTooltip; the box paints `visibility: hidden` until measured so a
 * never-flickering position arrives in the first paint. Server/static
 * render returns null (the section prerenders with no preview open).
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { formatCount, formatDayLabel } from './dayDetails';
import type { DayDetail } from './dayDetails';
import { placeTooltip } from './overlayPlacement';
import type { Placed } from './overlayPlacement';
import { surfaceColor, fontFamily, tokenValue } from './activityTokens';
import {
  NO_ACTIVITY,
  ROW_INPUT,
  ROW_MODELS,
  ROW_OUTPUT,
  ROW_PROMPTS,
  ROW_TASK_TYPES,
} from './activityCopy';

/** The stable tooltip id the described cell points at (UI-11). */
export const TOOLTIP_ID = 'activity-day-tooltip';

/**
 * The tooltip is portaled into document.body, OUTSIDE the section that
 * carries the inline --a-* custom properties — and custom properties
 * inherit down the DOM tree, never into a portal from the visual ancestor.
 * Without these on the portal root the stylesheet's var() references
 * resolve to nothing (the owner's manual pass saw it: a fully transparent
 * tooltip overlapping the page text). Same facade reads as the section's
 * SECTION_VARS, declared on the element that needs them; the stylesheet
 * keeps consuming them via var().
 */
const TOOLTIP_VARS = {
  '--a-raised': surfaceColor('surfaceRaised'),
  '--a-border': surfaceColor('border'),
  '--a-tooltip-shadow': String(tokenValue('shadow.tooltip')),
  '--a-text': surfaceColor('text'),
  '--a-muted': surfaceColor('textMuted'),
  '--a-font-heading': fontFamily('heading'),
  '--a-font-body': fontFamily('body'),
} as CSSProperties;

/** spacing.2 above the cell; spacing.4 viewport gutter (UX SCR-3a). */
const px = (path: string): number => Number(String(tokenValue(path)).replace('px', ''));
const TIP_GAP = px('spacing.2');
const TIP_GUTTER = px('spacing.4');

export interface DayPreviewProps {
  readonly detail: DayDetail;
  readonly getAnchor: () => HTMLElement | null;
}

export function DayPreview({ detail, getAnchor }: DayPreviewProps): React.JSX.Element | null {
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [placed, setPlaced] = useState<Placed | null>(null);

  useLayoutEffect(() => {
    const tip = tipRef.current;
    const anchor = getAnchor();
    if (tip === null || anchor === null) {
      return;
    }
    const cell = anchor.getBoundingClientRect();
    const box = tip.getBoundingClientRect();
    setPlaced(
      placeTooltip(
        { top: cell.top, left: cell.left, width: cell.width, height: cell.height },
        { width: box.width, height: box.height },
        { width: window.innerWidth, height: window.innerHeight },
        TIP_GAP,
        TIP_GUTTER,
      ),
    );
  }, [getAnchor]);

  // Server/static render: no overlay exists yet (US-6 prerender unaffected).
  if (typeof window === 'undefined') {
    return null;
  }
  // Anchor cell gone (e.g. period change mid-hover): render nothing (design).
  if (getAnchor() === null) {
    return null;
  }

  const rows: Array<{ label: string; value: string }> = [
    { label: ROW_INPUT, value: formatCount(detail.inputTokens) },
    { label: ROW_OUTPUT, value: formatCount(detail.outputTokens) },
    { label: ROW_PROMPTS, value: formatCount(detail.prompts) },
  ];
  if (!detail.isEmpty) {
    if (detail.models.length > 0) {
      rows.push({ label: ROW_MODELS, value: detail.models.join(', ') });
    }
    if (detail.taskTypes.length > 0) {
      rows.push({ label: ROW_TASK_TYPES, value: detail.taskTypes.join(', ') });
    }
  }

  return createPortal(
    <div
      ref={tipRef}
      id={TOOLTIP_ID}
      role="tooltip"
      className="activity-tooltip"
      data-placement={placed === null ? 'above' : placed.placement}
      style={{
        ...TOOLTIP_VARS,
        top: placed === null ? 0 : placed.top,
        left: placed === null ? 0 : placed.left,
        visibility: placed === null ? 'hidden' : 'visible',
      }}
    >
      <div className="activity-tooltip-title">{formatDayLabel(detail.day)}</div>
      {detail.isEmpty ? <p className="activity-tooltip-none">{NO_ACTIVITY}</p> : null}
      <div className="activity-tooltip-rows">
        {rows.map(row => (
          <div key={row.label} className="activity-tooltip-row">
            <span className="activity-tooltip-label">{row.label}</span>
            <span className="activity-tooltip-value">{row.value}</span>
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}
