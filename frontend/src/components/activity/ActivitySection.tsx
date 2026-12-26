'use client';

/**
 * US-6 activity section container (design §Component tree). Server-rendered
 * static export paints the card + approved copy + fixed-height grid block
 * immediately; the single useActivity() fetch starts after mount, so the
 * shell is painted while the request is pending (AC-2). Loading swaps to the
 * ready grid in place with zero geometry change (AC-1) because
 * .activity-grid-block owns the fixed height via pointer media queries.
 *
 * Colours and font stacks reach the stylesheet through CSS custom properties
 * whose values come from the activityTokens facade — the stylesheet itself
 * carries no hex (AC-4) and components carry no copy beyond activityCopy.
 */
import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import { useActivity } from './useActivity';
import { buildDayCells, resolveRange } from './dayGrid';
import { computeQuartiles } from './intensity';
import { computeStreaks, computeTotals } from './summaryStats';
import { ActivityGrid } from './ActivityGrid';
import { ActivitySkeleton } from './ActivitySkeleton';
import { SummaryTiles } from './SummaryTiles';
import { ACTIVITY_HEADING, ACTIVITY_INTRO } from './activityCopy';
import { fontFamily, surfaceColor, tokenValue } from './activityTokens';
import { buildDayDetails, detailFor } from './dayDetails';
import { useDayDetails } from './useDayDetails';
import { DayDetailsPanel } from './DayDetailsPanel';
import './activity.css';

/** Token-derived palette/fonts/shadow for the stylesheet, read once at module load. */
const SECTION_VARS = {
  '--a-surface': surfaceColor('surface'),
  '--a-border': surfaceColor('border'),
  '--a-text': surfaceColor('text'),
  '--a-muted': surfaceColor('textMuted'),
  '--a-focus-ring': surfaceColor('focusRing'),
  '--a-font-heading': fontFamily('heading'),
  '--a-font-body': fontFamily('body'),
  // US-7: raised surface for the panel/tooltip, the tooltip shadow and the
  // pinned-cell outline — all through the facade, none restated here.
  '--a-raised': surfaceColor('surfaceRaised'),
  '--a-tooltip-shadow': String(tokenValue('shadow.tooltip')),
  '--a-pinned-outline': String(tokenValue('color.heat.pinnedOutline')),
  // US-9: toolbar accent set (selected radio, disclosure) and the meter row
  // track/fill — same facade-only posture (design §Modules, tokenPurity).
  '--a-primary': String(tokenValue('color.primary')),
  '--a-primary-hover': String(tokenValue('color.primaryHover')),
  '--a-on-primary': String(tokenValue('color.onPrimary')),
  '--a-border-strong': surfaceColor('borderStrong'),
  '--a-meter-track': String(tokenValue('color.meter.track')),
  '--a-meter-fill': String(tokenValue('color.meter.fill')),
} as CSSProperties;

export default function ActivitySection(): React.JSX.Element {
  const state = useActivity();
  const dayDetails = useDayDetails();

  const model = useMemo(() => {
    if (state.status !== 'ready') {
      return null;
    }
    const range = resolveRange(state.payload.metadata, new Date());
    const cells = buildDayCells(range, state.payload.rows);
    const quartiles = computeQuartiles(
      cells.filter(cell => !cell.isEmpty && cell.tokens > 0).map(cell => cell.tokens),
    );
    return {
      cells,
      quartiles,
      details: buildDayDetails(state.payload.rows),
      // US-8: totals/streaks over the SAME parsed payload and the same
      // resolveRange result the grid renders (one fetch, zero new requests);
      // the current streak anchors at metadata.asOfDate ?? applied to.
      range,
      totals: computeTotals(state.payload.rows),
      streaks: computeStreaks(state.payload.rows, {
        from: range.from,
        to: range.to,
        asOf: state.payload.metadata.asOfDate ?? range.to,
      }),
    };
  }, [state]);

  return (
    <section aria-labelledby="activity-heading" className="activity-section" style={SECTION_VARS}>
      <div
        className="activity-inner"
        // Card-level Escape (design delegation table): covers focus on a
        // cell, the scroll container and the close control alike.
        onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
          if (event.key === 'Escape') {
            dayDetails.handleEscape();
          }
        }}
      >
        <div className="activity-card">
          <h2 id="activity-heading" className="activity-heading">
            {ACTIVITY_HEADING}
          </h2>
          <p className="activity-intro">{ACTIVITY_INTRO}</p>
          {/*
           * R0: the reserved totals block (US-8 AC-1/AC-4, UI-6/UI-7).
           * EMPTY during loading — no text — so US-6's loading-state
           * textContent assertions stay byte-exact; the fixed height comes
           * from the stylesheet per width band, so nothing below shifts
           * when the tiles appear (same rule the R2 details block follows).
           */}
          <div className="activity-totals-block">
            {model === null ? null : (
              <SummaryTiles totals={model.totals} streaks={model.streaks} range={model.range} />
            )}
          </div>
          <div className="activity-grid-block">
            {model === null ? <ActivitySkeleton /> : <ActivityGrid cells={model.cells} quartiles={model.quartiles} previewDay={dayDetails.previewDay} pinnedDay={dayDetails.pinnedDay} details={model.details} controls={dayDetails} />}
          </div>
          {/*
           * R2: the reserved details block (AC-5). EMPTY during loading —
           * no card, no text — so US-6's loading-state textContent
           * assertions stay exact; in every ready state the panel swaps
           * its content inside the fixed height.
           */}
          <div className="activity-details-block">
            {model === null ? null : (
              <DayDetailsPanel
                detail={dayDetails.pinnedDay === null ? null : detailFor(model.details, dayDetails.pinnedDay)}
                onUnpin={dayDetails.unpin}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
