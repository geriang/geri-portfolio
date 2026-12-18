/**
 * US-6 presentational loading grid (design §Modules; UX states table +
 * OQ-U6-3). Same block geometry as the ready grid so nothing reflows when
 * data arrives (AC-1): uniform muted month bars one per four week columns
 * and full rows of surfaceRaised skeleton cells at the exact cell size and
 * pitch, plus the visually-hidden role="status" loading text (NFR-9 slice).
 *
 * All colours arrive from the activityTokens facade — no hex literals; the
 * container is aria-hidden decoration while the loading announcement lives
 * in the role="status" wrapper outside it.
 */
import { LOADING_TEXT } from './activityCopy';
import { surfaceColor } from './activityTokens';

/** 12-month grid geometry per the design Grid-geometry table: 53 week columns. */
const SKELETON_WEEK_COLUMNS = 53;
/** OQ-U6-3: placeholder month bar every 4 columns. */
const MONTH_BAR_EVERY_COLUMNS = 4;

export function ActivitySkeleton(): React.JSX.Element {
  const muted = surfaceColor('textMuted');
  const raised = surfaceColor('surfaceRaised');

  const bars: React.JSX.Element[] = [];
  for (let col = 0; col < SKELETON_WEEK_COLUMNS; col += MONTH_BAR_EVERY_COLUMNS) {
    const span = Math.min(MONTH_BAR_EVERY_COLUMNS, SKELETON_WEEK_COLUMNS - col);
    bars.push(
      <span
        key={`skel-bar-${col}`}
        className="activity-skel-bar"
        style={{ gridColumn: `span ${span}`, backgroundColor: muted }}
      />,
    );
  }

  const cells: React.JSX.Element[] = [];
  for (let i = 0; i < SKELETON_WEEK_COLUMNS * 7; i += 1) {
    cells.push(
      <span key={`skel-cell-${i}`} className="activity-skel-cell" style={{ backgroundColor: raised }} />,
    );
  }

  return (
    <div className="activity-grid-flex">
      <div className="activity-weekday-col" aria-hidden={true} />
      <div className="activity-grid-scroll" aria-hidden={true}>
        <div className="activity-canvas">
          <div className="activity-month-row">{bars}</div>
          <div className="activity-cell-grid">{cells}</div>
        </div>
      </div>
      <div role="status" className="activity-sr-only">
        {LOADING_TEXT}
      </div>
    </div>
  );
}
