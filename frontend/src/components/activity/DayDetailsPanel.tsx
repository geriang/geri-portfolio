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
}

export function DayDetailsPanel({ detail, onUnpin }: DayDetailsPanelProps): React.JSX.Element {
  if (detail === null) {
    return (
      <section className="activity-panel" aria-label={DAY_DETAILS_LABEL} aria-live="polite">
        <p className="activity-panel-prompt">{PANEL_PROMPT}</p>
      </section>
    );
  }

  const stats: Array<{ label: string; value: string }> = [
    { label: ROW_INPUT, value: formatCount(detail.inputTokens) },
    { label: ROW_OUTPUT, value: formatCount(detail.outputTokens) },
    { label: ROW_PROMPTS, value: formatCount(detail.prompts) },
  ];
  const lists: Array<{ label: string; values: readonly string[] }> = detail.isEmpty
    ? []
    : [
        { label: ROW_MODELS, values: detail.models },
        { label: ROW_TASK_TYPES, values: detail.taskTypes },
      ];

  return (
    <section className="activity-panel" aria-label={DAY_DETAILS_LABEL} aria-live="polite">
      <div className="activity-panel-head">
        <h3 className="activity-panel-date">{formatDayLabel(detail.day)}</h3>
        <button type="button" className="activity-panel-close" aria-label={CLOSE_DAY} onClick={onUnpin}>
          <XMarkIcon aria-hidden={true} className="activity-panel-close-icon" />
        </button>
      </div>
      {detail.isEmpty ? <p className="activity-panel-none">{NO_ACTIVITY}</p> : null}
      <div className="activity-panel-stats">
        {stats.map(stat => (
          <div key={stat.label} className="activity-panel-stat">
            <span className="activity-panel-label">{stat.label}</span>
            <span className="activity-panel-value">{stat.value}</span>
          </div>
        ))}
      </div>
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
