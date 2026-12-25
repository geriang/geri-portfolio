/**
 * US-8 summary tiles (design §Component tree, US-8 screen SCR-2 "R0"):
 * the whole-range totals and streaks above the grid — one heading naming
 * the payload's APPLIED period plus five borderless label/value tiles
 * inside the US-6 section card. Static presentation only: nothing here is
 * focusable, tappable or interactive (screen: Interactions table).
 *
 * Every figure reaches assistive tech in full unabbreviated form (AC-5):
 * visible spans carry the short form and are aria-hidden, the exact
 * formatCount figure lives in the activity-sr-only span; streak values are
 * never abbreviated, so they need no hidden twin (screen Content table).
 * No copy literals, no colours and no Date here — all copy comes from
 * activityCopy, all geometry from activity.css, all figures from the pure
 * summaryStats/dayDetails modules over the already-parsed payload.
 */
import { formatCount } from './dayDetails';
import type { ActivityRange } from './dayGrid';
import { formatCountShort, formatPeriodLabel } from './summaryStats';
import type { Streaks, Totals } from './summaryStats';
import {
  PROMPT_UNIT_PLURAL,
  PROMPT_UNIT_SINGULAR,
  STREAK_UNIT_PLURAL,
  STREAK_UNIT_SINGULAR,
  TILE_CURRENT_STREAK,
  TILE_INPUT,
  TILE_LONGEST_STREAK,
  TILE_OUTPUT,
  TILE_PROMPTS,
} from './activityCopy';

export interface SummaryTilesProps {
  readonly totals: Totals;
  readonly streaks: Streaks;
  /** The applied [from, to] the grid already renders (never wall clock). */
  readonly range: ActivityRange;
}

/** The single singular rule for both composition strings (screen table). */
const unit = (count: number, singular: string, plural: string): string =>
  count === 1 ? singular : plural;

export function SummaryTiles({ totals, streaks, range }: SummaryTilesProps): React.JSX.Element {
  const heading = `${formatCount(totals.prompts)} ${unit(totals.prompts, PROMPT_UNIT_SINGULAR, PROMPT_UNIT_PLURAL)} ${formatPeriodLabel(range.from, range.to)}`;
  const figures: ReadonlyArray<{ readonly label: string; readonly value: number }> = [
    { label: TILE_INPUT, value: totals.inputTokens },
    { label: TILE_OUTPUT, value: totals.outputTokens },
    { label: TILE_PROMPTS, value: totals.prompts },
  ];
  const streakTiles: ReadonlyArray<{ readonly label: string; readonly days: number }> = [
    { label: TILE_CURRENT_STREAK, days: streaks.current },
    { label: TILE_LONGEST_STREAK, days: streaks.longest },
  ];

  return (
    <>
      <p className="activity-totals-heading">{heading}</p>
      <ul className="activity-tiles">
        {figures.map(tile => (
          <li key={tile.label} className="activity-tile">
            <span className="activity-tile-label">{tile.label}</span>
            <span className="activity-tile-value">
              <span aria-hidden={true}>{formatCountShort(tile.value)}</span>
              <span className="activity-sr-only">{formatCount(tile.value)}</span>
            </span>
          </li>
        ))}
        {streakTiles.map(tile => (
          <li key={tile.label} className="activity-tile">
            <span className="activity-tile-label">{tile.label}</span>
            <span className="activity-tile-value">{`${tile.days} ${unit(tile.days, STREAK_UNIT_SINGULAR, STREAK_UNIT_PLURAL)}`}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
