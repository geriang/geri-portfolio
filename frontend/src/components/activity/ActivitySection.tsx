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
import { ActivityGrid } from './ActivityGrid';
import { ActivitySkeleton } from './ActivitySkeleton';
import { ACTIVITY_HEADING, ACTIVITY_INTRO } from './activityCopy';
import { fontFamily, surfaceColor } from './activityTokens';
import './activity.css';

/** Token-derived palette/fonts for the stylesheet, read once at module load. */
const SECTION_VARS = {
  '--a-surface': surfaceColor('surface'),
  '--a-border': surfaceColor('border'),
  '--a-text': surfaceColor('text'),
  '--a-muted': surfaceColor('textMuted'),
  '--a-focus-ring': surfaceColor('focusRing'),
  '--a-font-heading': fontFamily('heading'),
  '--a-font-body': fontFamily('body'),
} as CSSProperties;

export default function ActivitySection(): React.JSX.Element {
  const state = useActivity();

  const model = useMemo(() => {
    if (state.status !== 'ready') {
      return null;
    }
    const cells = buildDayCells(resolveRange(state.payload.metadata, new Date()), state.payload.rows);
    const quartiles = computeQuartiles(
      cells.filter(cell => !cell.isEmpty && cell.tokens > 0).map(cell => cell.tokens),
    );
    return { cells, quartiles };
  }, [state]);

  return (
    <section aria-labelledby="activity-heading" className="activity-section" style={SECTION_VARS}>
      <div className="activity-inner">
        <div className="activity-card">
          <h2 id="activity-heading" className="activity-heading">
            {ACTIVITY_HEADING}
          </h2>
          <p className="activity-intro">{ACTIVITY_INTRO}</p>
          <div className="activity-grid-block">
            {model === null ? <ActivitySkeleton /> : <ActivityGrid cells={model.cells} quartiles={model.quartiles} />}
          </div>
        </div>
      </div>
    </section>
  );
}
