/**
 * US-7 SCR-3b pinned panel (design §Modules): prompt / pinned / pinned-empty
 * renderings inside the reserved R2 block. The section region is
 * `aria-live="polite"` labelled DAY_DETAILS_LABEL, so pinning, replacing and
 * unpinning announce the new content (NFR-9); the close control is the only
 * focusable element and carries the approved accessible name.
 *
 * Empty-day rule (AC-4): date title, the zero-usage statement between head
 * and stats, three `0` stat values — the Models/Task types rows are omitted
 * (UX SCR-3b: no payload values to display). Content arrives only through
 * dayDetails formatting + activityCopy; nothing else is ever rendered.
 */
import { XMarkIcon } from '@heroicons/react/24/outline';
import { formatCount, formatDayLabel } from './dayDetails';
import type { DayDetail } from './dayDetails';
import {
  CLOSE_DAY,
  DAY_DETAILS_LABEL,
  NO_ACTIVITY,
  PANEL_PROMPT,
  ROW_INPUT,
  ROW_MODELS,
  ROW_OUTPUT,
  ROW_PROMPTS,
  ROW_TASK_TYPES,
} from './activityCopy';

export interface DayDetailsPanelProps {
  readonly detail: DayDetail | null;
  readonly onUnpin: () => void;
  /**
   * US-10 (design Patterns, screen OQ-U10-5): false in the commit a
   * filter action produced, so the panel never double-announces with
   * the section's single polite filter region. Optional with the
   * shipped default — the same owner-adopted optional-parameter posture
   * as ActivityGrid's measure?/scrollRef? — absent ⇔ the US-7 shipped
   * aria-live="polite"; the section always passes live={!muted}.
   */
  readonly live?: boolean;
}

export function DayDetailsPanel({
  detail,
  onUnpin,
  live = true,
}: DayDetailsPanelProps): React.JSX.Element {
  const stats: Array<{ label: string; value: string }> =
    detail === null
      ? []
      : [
          { label: ROW_INPUT, value: formatCount(detail.inputTokens) },
          { label: ROW_OUTPUT, value: formatCount(detail.outputTokens) },
          { label: ROW_PROMPTS, value: formatCount(detail.prompts) },
        ];
  const lists: Array<{ label: string; values: readonly string[] }> =
    detail === null || detail.isEmpty
      ? []
      : [
          { label: ROW_MODELS, values: detail.models },
          { label: ROW_TASK_TYPES, values: detail.taskTypes },
        ];

  return (
    <section
      className="activity-panel"
      aria-label={DAY_DETAILS_LABEL}
      aria-live={live ? 'polite' : 'off'}
    >
      {/* One head in every state (flex row: day/prompt left, close right). */}
      <div className="activity-panel-head">
        {detail === null ? (
          <p className="activity-panel-prompt">{PANEL_PROMPT}</p>
        ) : (
          <h3 className="activity-panel-date">{formatDayLabel(detail.day)}</h3>
        )}
        {/* UX screen: a keyboard activation of the close control keeps focus
            on it. The button therefore never unmounts — in the prompt state
            it is faded out (visibility:hidden would blur it, verified on the
            built export), click-dead, off the tab order (tabIndex -1) and
            out of the a11y tree (aria-hidden), so the DOM node — and its
            focus — survives the unpin. */}
        <button
          type="button"
          className={detail === null ? 'activity-panel-close activity-panel-close--idle' : 'activity-panel-close'}
          aria-label={CLOSE_DAY}
          aria-hidden={detail === null}
          tabIndex={detail === null ? -1 : 0}
          onClick={onUnpin}
        >
          <XMarkIcon aria-hidden={true} className="activity-panel-close-icon" />
        </button>
      </div>
      {detail !== null && detail.isEmpty ? <p className="activity-panel-none">{NO_ACTIVITY}</p> : null}
      {detail === null ? null : (
        <div className="activity-panel-stats">
          {stats.map(stat => (
            <div key={stat.label} className="activity-panel-stat">
              <span className="activity-panel-label">{stat.label}</span>
              <span className="activity-panel-value">{stat.value}</span>
            </div>
          ))}
        </div>
      )}
      {lists
        .filter(list => list.values.length > 0)
        .map(list => (
          <p key={list.label} className="activity-panel-list">
            <span className="activity-panel-label">{`${list.label}: `}</span>
            <span className="activity-panel-values">{list.values.join(', ')}</span>
          </p>
        ))}
    </section>
  );
}
