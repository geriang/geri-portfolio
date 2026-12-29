/**
 * US-10 "R-C": the active-filter chip band (design §Interfaces). At most
 * TWO chips exist (one per dimension, Model first — chip order), so no
 * inner scroll or disclosure is ever needed here. Presentational only:
 * state, focus rules and the one-announcement policy all sit in the
 * section; this leaf renders props.
 *
 * Each chip names its filter in words, never by colour alone (§8.8):
 * the visible label span is aria-hidden (it may ellipsize to one line)
 * while a visually-hidden sibling carries the UNTRUNCATED full string,
 * so assistive tech never hears a clipped model name (US-8/US-9 owner
 * pattern). The remove button is named `Remove filter Model: X` per
 * §8.6; the decorative XMark icon is aria-hidden. The Clear filters
 * button renders only while `showClear` — the no-match notice owns the
 * one Clear at a time while a no-match is showing (owner decision,
 * resolving §7 against §9; OQ-U10-3).
 */
import { XMarkIcon } from '@heroicons/react/24/outline';
import {
  ACTIVE_FILTERS_LIST,
  CLEAR_FILTERS,
  MODEL_FIELD_LABEL,
  TASK_FIELD_LABEL,
  chipRemoveName,
  chipText,
} from './activityCopy';
import type { FilterState } from './activityFilter';

export interface ActiveFilterChipsProps {
  readonly filter: FilterState;
  /** false while R-M is showing (owner decision: one Clear at a time). */
  readonly showClear: boolean;
  readonly onClearModel: () => void; // section handlers also move focus
  readonly onClearTaskType: () => void;
  readonly onClearAll: () => void;
}

export function ActiveFilterChips({
  filter,
  showClear,
  onClearModel,
  onClearTaskType,
  onClearAll,
}: ActiveFilterChipsProps): React.JSX.Element {
  // Chip order is deterministic: Model first, then Task type.
  const chips: Array<{
    readonly dimensionWord: string;
    readonly value: string;
    readonly onClear: () => void;
  }> = [];
  if (filter.model !== null) {
    chips.push({ dimensionWord: MODEL_FIELD_LABEL, value: filter.model, onClear: onClearModel });
  }
  if (filter.taskType !== null) {
    chips.push({
      dimensionWord: TASK_FIELD_LABEL,
      value: filter.taskType,
      onClear: onClearTaskType,
    });
  }

  return (
    <div className="activity-chip-band">
      <ul className="activity-chip-list" aria-label={ACTIVE_FILTERS_LIST}>
        {chips.map(chip => (
          <li key={chip.dimensionWord} className="activity-chip">
            <span className="activity-chip-label" aria-hidden={true}>
              {chipText(chip.dimensionWord, chip.value)}
            </span>
            {/* the untruncated full string for AT (never ellipsised) */}
            <span className="activity-sr-only">{chipText(chip.dimensionWord, chip.value)}</span>
            <button
              type="button"
              className="activity-chip-remove"
              aria-label={chipRemoveName(chip.dimensionWord, chip.value)}
              onClick={chip.onClear}
            >
              <XMarkIcon aria-hidden={true} className="activity-chip-remove-icon" />
            </button>
          </li>
        ))}
      </ul>
      {showClear ? (
        <button type="button" className="activity-clear-filters" onClick={onClearAll}>
          {CLEAR_FILTERS}
        </button>
      ) : null}
    </div>
  );
}
