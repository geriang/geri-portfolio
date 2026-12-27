/**
 * US-9 measure toolbar (design §Modules): the R-T radiogroup inside the
 * reserved measure block. APG single-select pattern — two button[role=radio]
 * in one pill, ONE tab stop (roving tabIndex: the checked radio is 0, the
 * other -1); Arrow Left/Right/Up/Down move AND select (a two-option group:
 * any arrow activates the other option), focusing it. Click/Space/Enter fire
 * onSelect for the UNSELECTED option only; the container's selectMeasure is
 * the no-op guard for the selected one.
 *
 * Selected state is carried by fill AND the check glyph AND the word itself
 * (§8.8 — never colour alone). The component is presentational: no 'use
 * client' directive (rides the ActivitySection boundary), no state, no
 * copy literals (all strings come from activityCopy), no colours beyond the
 * custom properties the section stylesheet consumes.
 */
import { useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { CheckIcon } from '@heroicons/react/24/outline';
import { MEASURE_LABEL, MEASURE_PROMPTS, MEASURE_TOKENS } from './activityCopy';
import type { Measure } from './measure';

export interface MeasureToolbarProps {
  readonly measure: Measure;
  /** Fires only for the UNSELECTED option (container guards no-ops). */
  readonly onSelect: (measure: Measure) => void;
}

const ARROW_KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/** Radiogroup label id for the aria-labelledby wiring (TOOLTIP_ID precedent). */
export const MEASURE_LABEL_ID = 'activity-measure-label';

const OPTION_TOKENS: { readonly measure: 'tokens'; readonly label: string } = {
  measure: 'tokens',
  label: MEASURE_TOKENS,
};
const OPTION_PROMPTS: { readonly measure: 'prompts'; readonly label: string } = {
  measure: 'prompts',
  label: MEASURE_PROMPTS,
};

export function MeasureToolbar({ measure, onSelect }: MeasureToolbarProps): React.JSX.Element {
  const tokensRef = useRef<HTMLButtonElement | null>(null);
  const promptsRef = useRef<HTMLButtonElement | null>(null);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!ARROW_KEYS.includes(event.key)) {
      return;
    }
    event.preventDefault();
    // Two-option group: any arrow activates the other option (APG) and
    // focuses it; the container re-derives shading and splits from the
    // already-loaded payload (AC-2: zero requests).
    const next: Measure = measure === 'tokens' ? 'prompts' : 'tokens';
    onSelect(next);
    const target = next === 'tokens' ? tokensRef : promptsRef;
    target.current?.focus();
  };

  const renderRadio = (
    option: { readonly measure: 'tokens' | 'prompts'; readonly label: string },
    ref: React.MutableRefObject<HTMLButtonElement | null>,
  ): React.JSX.Element => {
    const checked = measure === option.measure;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={checked}
        tabIndex={checked ? 0 : -1}
        className="activity-measure-radio"
        ref={ref}
        onClick={() => {
          if (!checked) {
            onSelect(option.measure);
          }
        }}
      >
        {checked ? <CheckIcon aria-hidden={true} className="activity-measure-check" /> : null}
        {option.label}
      </button>
    );
  };

  return (
    <div className="activity-measure-block">
      <span className="activity-measure-label" id="activity-measure-label">
        {MEASURE_LABEL}
      </span>
      <div
        className="activity-measure-pill"
        role="radiogroup"
        aria-labelledby="activity-measure-label"
        onKeyDown={handleKeyDown}
      >
        {renderRadio(OPTION_TOKENS, tokensRef)}
        {renderRadio(OPTION_PROMPTS, promptsRef)}
      </div>
    </div>
  );
}
