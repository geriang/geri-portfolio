/**
 * US-9 splits region (design §Modules): the R-S block after the day-details
 * block — Models first in DOM at all widths (reading order matches visual
 * order), Task types second; one grid below 768 px, two columns at/above.
 *
 * Each SplitPanel renders ALL entries always, inside the fixed 197 px rows
 * viewport (design no-shift contract: collapsed clips with overflow hidden,
 * expanded makes the SAME window scrollable, focusable (tabIndex 0 + the
 * approved accessible name) and never grows). The disclosure follows its
 * viewport in DOM, carries aria-expanded/aria-controls, and is only rendered
 * when the dimension has more than TOP_N entries — the outer 255 px height
 * holds either way.
 *
 * Figures follow the US-8 full/short pattern: the visible short figure is
 * aria-hidden, the exact formatCount figure + unit + whole percent lives in
 * the activity-sr-only span, and the 8 px bar is decorative — meaning lives
 * in text (NFR-9). Presentational only: props in, local disclosure state,
 * all strings from activityCopy, zero derivations (the container memo owns
 * every figure).
 */
import { useState } from 'react';
import { formatCount } from './dayDetails';
import { formatCountShort } from './summaryStats';
import { TOP_N } from './splits';
import type { SplitEntry } from './splits';
import type { Measure } from './measure';
import {
  ALL_MODELS,
  ALL_TASK_TYPES,
  PROMPT_UNIT_PLURAL,
  SPLIT_MODELS,
  SPLIT_TASK_TYPES,
  TOKEN_UNIT,
  barWidth,
  meterFigureAt,
  meterFigureShort,
  meterName,
  showAllModels,
  showAllTaskTypes,
  showFirstModels,
  showFirstTaskTypes,
} from './activityCopy';

export interface SplitsBlockProps {
  readonly measure: Measure;
  readonly models: readonly SplitEntry[];
  readonly taskTypes: readonly SplitEntry[];
}

/** Stable viewport ids for aria-controls wiring (TOOLTIP_ID precedent). */
export const MODELS_VIEWPORT_ID = 'activity-split-viewport-models';
export const TASK_TYPES_VIEWPORT_ID = 'activity-split-viewport-task-types';

interface SplitPanelProps {
  readonly heading: string;
  readonly scrollName: string;
  readonly entries: readonly SplitEntry[];
  readonly measure: Measure;
  readonly viewportId: string;
  readonly disclosureAll: (count: number) => string;
  readonly disclosureFirst: (top: number) => string;
}

function SplitPanel({
  heading,
  scrollName,
  entries,
  measure,
  viewportId,
  disclosureAll,
  disclosureFirst,
}: SplitPanelProps): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const unitWord = measure === 'tokens' ? TOKEN_UNIT : PROMPT_UNIT_PLURAL;

  return (
    <section className="activity-split-block">
      <h3 className="activity-split-heading">{heading}</h3>
      <div
        id={viewportId}
        className={expanded ? 'activity-split-viewport activity-split-viewport--expanded' : 'activity-split-viewport'}
        tabIndex={expanded ? 0 : undefined}
        role="group"
        aria-label={expanded ? scrollName : undefined}
      >
        <ul className="activity-split-rows">
          {entries.map(entry => (
            <li key={entry.name} className="activity-meter-row">
              <span className="activity-meter-name" title={entry.name}>
                {meterName(entry.name)}
              </span>
              <span className="activity-meter-figure">
                <span aria-hidden={true}>
                  {meterFigureShort(formatCountShort(entry.value), entry.sharePercent)}
                </span>
                <span className="activity-sr-only">
                  {meterFigureAt(formatCount(entry.value), unitWord, entry.sharePercent)}
                </span>
              </span>
              <div className="activity-meter-bar" aria-hidden={true}>
                <i style={{ width: barWidth(entry.sharePercent) }} />
              </div>
            </li>
          ))}
        </ul>
      </div>
      {entries.length > TOP_N ? (
        <button
          type="button"
          className="activity-split-more"
          aria-expanded={expanded}
          aria-controls={viewportId}
          onClick={() => {
            setExpanded(previous => !previous);
          }}
        >
          {expanded ? disclosureFirst(TOP_N) : disclosureAll(entries.length)}
        </button>
      ) : null}
    </section>
  );
}

export function SplitsBlock({ measure, models, taskTypes }: SplitsBlockProps): React.JSX.Element {
  return (
    <div className="activity-splits-block">
      <SplitPanel
        heading={SPLIT_MODELS}
        scrollName={ALL_MODELS}
        entries={models}
        measure={measure}
        viewportId={MODELS_VIEWPORT_ID}
        disclosureAll={showAllModels}
        disclosureFirst={showFirstModels}
      />
      <SplitPanel
        heading={SPLIT_TASK_TYPES}
        scrollName={ALL_TASK_TYPES}
        entries={taskTypes}
        measure={measure}
        viewportId={TASK_TYPES_VIEWPORT_ID}
        disclosureAll={showAllTaskTypes}
        disclosureFirst={showFirstTaskTypes}
      />
    </div>
  );
}
