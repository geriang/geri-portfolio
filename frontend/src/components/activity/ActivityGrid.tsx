/**
 * US-6 presentational day grid (design §Modules + Grid geometry) + US-7
 * interaction seams (design §Modules). One span per served calendar day
 * with stable `data-day`/`data-level` hooks; background comes only from
 * the token facade's `heatColor` (AC-4). The scroll container is the
 * single positioned focusable region (tabIndex 0, role group, approved
 * OQ-U6-4 label) and parks far right at the most recent week with a
 * direct scrollLeft assignment — instant in every motion mode (UI-7);
 * never a smooth scroll call.
 *
 * US-7 adds: cells are programmatically focusable (tabIndex -1 — US-12
 * replaces with roving tabindex), the cell grid carries ONE delegated
 * handler set (pointerover/out, focus/blur, click) resolving the cell via
 * closest('.activity-cell') behind an isValidYmd gate, the preview
 * tooltip mounts after the cell grid (portal lives in DayPreview), and a
 * pinned day's cell is scrolled into view by direct scrollLeft
 * assignment inside its own container only.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { isValidYmd, monthOfYmd, weekdayOfYmd } from './dayGrid';
import type { DayCell, Ymd } from './dayGrid';
import { levelFor } from './intensity';
import type { Quartiles } from './intensity';
import { DEFAULT_MEASURE } from './measure';
import type { Measure } from './measure';
import { heatColor, tokenValue } from './activityTokens';
import { GRID_LABEL } from './activityCopy';
import { detailFor } from './dayDetails';
import type { DayDetail } from './dayDetails';
import type { DayDetailsControls } from './useDayDetails';
import { DayPreview } from './DayPreview';
import { TOOLTIP_ID } from './DayPreview';
import { scrollForPin } from './overlayPlacement';

export interface ActivityGridProps {
  cells: DayCell[];
  quartiles: Quartiles | null;
  previewDay: Ymd | null;
  pinnedDay: Ymd | null;
  details: Map<Ymd, DayDetail>;
  controls: DayDetailsControls;
  /**
   * US-9: the shading measure the container's memo already levelled the
   * quartiles for. Optional with the shipped default so pre-US-9 callers
   * ({cells, quartiles, …}) keep their exact behaviour — same optional-
   * parameter posture the design adopted for levelFor's prompts field.
   */
  measure?: Measure;
  /**
   * US-11 (owner-approved): the section may lend its own RefObject so the
   * post-Retry focus effect can move focus to the scroll container. The
   * grid falls back to its private ref when none is supplied, so every
   * US-6/US-7 direct construction is untouched.
   */
  scrollRef?: React.RefObject<HTMLDivElement | null>;
}

/** spacing.2 of slack on each side when scrolling a pinned cell into view. */
const PIN_MARGIN = Number(String(tokenValue('spacing.2')).replace('px', ''));

/**
 * UX SCR-3a trigger rule: the preview is fine-pointer only — `pointer:
 * fine` AND pointerType mouse/pen. Touch activation focuses the cell
 * (tabIndex -1), so the focus path needs the same media gate as the hover
 * path or a tap would show the preview (AC-2 forbids it).
 */
function isFinePointer(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
}

/** Resolve the event target to a validated cell day, else null. */
function dayFromEvent(target: EventTarget | null): Ymd | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const cell = target.closest<HTMLElement>('.activity-cell');
  if (cell === null) {
    return null;
  }
  const day = cell.getAttribute('data-day');
  return isValidYmd(day) ? day : null;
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

/**
 * Minimum distance, in week columns, between the starts of two rendered
 * month labels. Derived from the design Grid-geometry table: a three-
 * character caption at font.size.xs is wider than one fine pitch
 * (measured up to ~25 px against the 15 px fine pitch in the task-17
 * diagnostic), so labels must sit at least two columns apart — a span of
 * MONTH_LABEL_MIN_COLUMN_GAP columns each (with the band's clipping) can
 * then never let one label paint over its neighbour.
 */
export const MONTH_LABEL_MIN_COLUMN_GAP = 2;

export function ActivityGrid({
  cells,
  quartiles,
  previewDay,
  pinnedDay,
  details,
  controls,
  measure = DEFAULT_MEASURE,
  scrollRef,
}: ActivityGridProps): React.JSX.Element {
  const ownScrollRef = useRef<HTMLDivElement | null>(null);
  // US-11: the section's lent ref wins when present (post-Retry focus
  // target); otherwise the grid keeps its own — behaviour is identical.
  const scrollRefCurrent = scrollRef ?? ownScrollRef;

  // Far-right park: most recent week visible on arrival, direct assignment.
  useEffect(() => {
    const el = scrollRefCurrent.current;
    if (el !== null) {
      el.scrollLeft = el.scrollWidth - el.clientWidth;
    }
  }, [cells]);

  // US-7 UI-10: a pinned day's cell is scrolled into view inside its OWN
  // container (the page never scrolls), by direct scrollLeft assignment —
  // instant in every motion mode, same posture as the park above. Cell
  // position is read against the container via rects (design component-
  // coupling: components compute nothing except getBoundingClientRect).
  useEffect(() => {
    if (pinnedDay === null) {
      return;
    }
    const el = scrollRefCurrent.current;
    const cellEl = el === null ? null : el.querySelector<HTMLElement>(`[data-day="${pinnedDay}"]`);
    if (el === null || cellEl === null) {
      return;
    }
    const view = el.getBoundingClientRect();
    const cell = cellEl.getBoundingClientRect();
    el.scrollLeft = scrollForPin(
      el.scrollLeft,
      el.scrollWidth,
      el.clientWidth,
      cell.left - view.left + el.scrollLeft,
      cell.width,
      PIN_MARGIN,
    );
  }, [pinnedDay]);

  // One delegated handler set for the whole cell grid (design delegation
  // table): every event resolves the cell behind the isValidYmd gate.
  const handlePointerOver = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      // touch never previews (AC-2); only mouse/pen schedule the 100 ms open
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') {
        return;
      }
      // UX trigger rule: pointer: fine AND pointerType mouse/pen. A desktop
      // browser in touch emulation, or a touchscreen laptop, must not preview.
      if (!isFinePointer()) {
        return;
      }
      const day = dayFromEvent(event.target);
      if (day !== null) {
        controls.requestPreview(day);
      }
    },
    [controls],
  );

  const handlePointerOut = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      const day = dayFromEvent(event.target);
      if (day !== null) {
        controls.cancelPreview();
      }
    },
    [controls],
  );

  const handleFocus = useCallback(
    (event: React.FocusEvent<HTMLDivElement>): void => {
      // the focus preview belongs to keyboard use on fine-pointer devices;
      // touch activation also focuses the cell, and must never preview (AC-2)
      if (!isFinePointer()) {
        return;
      }
      const day = dayFromEvent(event.target);
      if (day !== null) {
        controls.openPreviewNow(day);
      }
    },
    [controls],
  );

  const handleBlur = useCallback(
    (event: React.FocusEvent<HTMLDivElement>): void => {
      const day = dayFromEvent(event.target);
      if (day !== null) {
        controls.cancelPreview();
      }
    },
    [controls],
  );

  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>): void => {
      const day = dayFromEvent(event.target);
      if (day !== null) {
        controls.activate(day);
      }
    },
    [controls],
  );

  // Preview anchor lookup — previewDay is isValidYmd-proven before mount,
  // so the unquoted attribute selector is injection-safe.
  const getAnchor = useCallback(
    (): HTMLElement | null => document.querySelector<HTMLElement>(`[data-day="${previewDay as string}"]`),
    [previewDay],
  );

  const startWeekday = cells.length === 0 ? 0 : weekdayOfYmd(cells[0].day);

  // Month band: one label per month start, at its start week column
  // (+1 for CSS grid). Bounded shift rule (owner decision 2026-12-24,
  // spec task 18 — GitHub-parity): EVERY month-start label renders, none
  // is ever dropped. A label that would sit fewer than
  // MONTH_LABEL_MIN_COLUMN_GAP week columns after the last rendered one
  // is advanced forward one column at a time until the gap holds, bounded
  // by the canvas's last week column — never wrapped, duplicated or
  // omitted. A shifted label may therefore sit a column or two after its
  // true month start (owner-accepted); the first label keeps its column.
  const monthLabels: Array<{ key: string; label: string; col: number }> = [];
  let previousMonth = -1;
  let lastRenderedColumn = Number.NEGATIVE_INFINITY;
  const lastWeekColumn = Math.ceil((startWeekday + cells.length) / 7) - 1;
  cells.forEach((cell, index) => {
    const month = monthOfYmd(cell.day);
    if (month !== previousMonth) {
      previousMonth = month;
      const weekColumn = Math.floor((startWeekday + index) / 7);
      const col = Math.min(
        Math.max(weekColumn, lastRenderedColumn + MONTH_LABEL_MIN_COLUMN_GAP),
        lastWeekColumn,
      );
      monthLabels.push({ key: `${month}-${col}`, label: MONTH_LABELS[month], col: col + 1 });
      lastRenderedColumn = col;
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
        ref={scrollRefCurrent}
      >
        <div className="activity-canvas">
          <div className="activity-month-row" aria-hidden={true}>
            {monthLabels.map(entry => (
              <span
                key={entry.key}
                className="activity-month-label"
                // gridColumn: col / span MONTH_LABEL_MIN_COLUMN_GAP, written
                // as its two longhands (same declaration, robust CSSOM reads)
                style={{ gridColumnStart: entry.col, gridColumnEnd: `span ${MONTH_LABEL_MIN_COLUMN_GAP}` }}
              >
                {entry.label}
              </span>
            ))}
          </div>
          <div
            className="activity-cell-grid"
            onPointerOver={handlePointerOver}
            onPointerOut={handlePointerOut}
            onFocus={handleFocus}
            onBlur={handleBlur}
            onClick={handleClick}
          >
            {cells.map((cell, index) => {
              const level = levelFor(cell, quartiles, measure);
              const style: CSSProperties =
                index === 0
                  ? { backgroundColor: heatColor(level), gridRowStart: startWeekday + 1 }
                  : { backgroundColor: heatColor(level) };
              return (
                <span
                  key={cell.day}
                  data-day={cell.day}
                  data-level={level}
                  tabIndex={-1}
                  aria-describedby={previewDay === cell.day ? TOOLTIP_ID : undefined}
                  className={
                    'activity-cell' + (cell.day === pinnedDay ? ' activity-cell--pinned' : '')
                  }
                  style={style}
                />
              );
            })}
          </div>
          {previewDay !== null ? (
            <DayPreview key={previewDay} detail={detailFor(details, previewDay)} getAnchor={getAnchor} />
          ) : null}
        </div>
      </div>
    </div>
  );
}
