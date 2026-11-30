/**
 * US-6 presentational day grid (design §Modules + Grid geometry). One span
 * per served calendar day with stable `data-day`/`data-level` hooks (US-7 /
 * US-12 seams); background comes only from the token facade's `heatColor`
 * (AC-4). The scroll container is the single positioned focusable region
 * (tabIndex 0, role group, approved OQ-U6-4 label) and parks far right at
 * the most recent week with a direct scrollLeft assignment — instant in
 * every motion mode (UI-7); never a smooth scroll call.
 */
import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { monthOfYmd, weekdayOfYmd } from './dayGrid';
import type { DayCell } from './dayGrid';
import { levelFor } from './intensity';
import type { Quartiles } from './intensity';
import { heatColor } from './activityTokens';
import { GRID_LABEL } from './activityCopy';

export interface ActivityGridProps {
  cells: DayCell[];
  quartiles: Quartiles | null;
}

/** Static weekday table (never toLocaleString on a Date — BR-4 posture). */
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** UX screen spec: Mon/Wed/Fri labels align to cell rows 2/4/6, non-scrolling. */
const WEEKDAY_TEXT_ROWS: ReadonlyArray<{ label: string; row: number }> = [
  { label: WEEKDAY_LABELS[1], row: 2 },
  { label: WEEKDAY_LABELS[3], row: 4 },
  { label: WEEKDAY_LABELS[5], row: 6 },
];

/** Static month band labels keyed by monthOfYmd (never locale formatting). */
const MONTH_LABELS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;

export function ActivityGrid({ cells, quartiles }: ActivityGridProps): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Far-right park: most recent week visible on arrival, direct assignment.
  useEffect(() => {
    const el = scrollRef.current;
    if (el !== null) {
      el.scrollLeft = el.scrollWidth - el.clientWidth;
    }
  }, [cells]);

  const startWeekday = cells.length === 0 ? 0 : weekdayOfYmd(cells[0].day);

  // Month band: label at each month's first week column (+1 for CSS grid);
  // a label is skipped when it would land on the column just taken (two
  // months sharing a week column must never overlap).
  const monthLabels: Array<{ key: string; label: string; col: number }> = [];
  let previousMonth = -1;
  let lastLabelColumn = -1;
  cells.forEach((cell, index) => {
    const month = monthOfYmd(cell.day);
    if (month !== previousMonth) {
      const weekColumn = Math.floor((startWeekday + index) / 7);
      if (weekColumn !== lastLabelColumn) {
        monthLabels.push({ key: `${month}-${weekColumn}`, label: MONTH_LABELS[month], col: weekColumn + 1 });
        lastLabelColumn = weekColumn;
      }
      previousMonth = month;
    }
  });

  return (
    <div className="activity-grid-flex">
      <div className="activity-weekday-col" aria-hidden={true}>
        {WEEKDAY_TEXT_ROWS.map(entry => (
          <span key={entry.label} className="activity-weekday-label" style={{ gridRowStart: entry.row }}>
            {entry.label}
          </span>
        ))}
      </div>
      <div
        className="activity-grid-scroll"
        tabIndex={0}
        role="group"
        aria-label={GRID_LABEL}
        ref={scrollRef}
      >
        <div className="activity-canvas">
          <div className="activity-month-row" aria-hidden={true}>
            {monthLabels.map(entry => (
              <span key={entry.key} className="activity-month-label" style={{ gridColumnStart: entry.col }}>
                {entry.label}
              </span>
            ))}
          </div>
          <div className="activity-cell-grid">
            {cells.map((cell, index) => {
              const level = levelFor(cell, quartiles);
              const style: CSSProperties =
                index === 0
                  ? { backgroundColor: heatColor(level), gridRowStart: startWeekday + 1 }
                  : { backgroundColor: heatColor(level) };
              return (
                <span key={cell.day} data-day={cell.day} data-level={level} className="activity-cell" style={style} />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
