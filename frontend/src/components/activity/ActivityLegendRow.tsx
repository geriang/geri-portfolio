/**
 * US-12 "R-L": the legend + table-toggle row (design §DOM/ARIA
 * contracts). The legend part is fully static — swatches are decorative
 * (aria-hidden) and the range lines are REAL text, so shading is never
 * the sole carrier of meaning (AC-5): level 0 reads `None`, levels 1–4
 * read `min–max <unit>` taken from the days levelFor actually assigned
 * (legendModel partitions with the grid's own bucketing — the legend
 * cannot disagree with the colours).
 *
 * The toggle is the row's only control: §5 secondary button, label pair
 * verbatim §9, `aria-expanded` always and `aria-controls` ONLY while the
 * table exists (a collapsed toggle pointing at a removed id would fail
 * axe's aria-valid-attr-value). The button node is reached through the
 * section's lent ref so a table collapse can always return focus to it
 * (flows F-6) — the same one-way ref posture US-11 introduced.
 */
import { legendRanges } from './legendModel';
import { formatCountShort } from './summaryStats';
import { heatColor } from './activityTokens';
import { DATA_TABLE_ID } from './ActivityDataTable';
import {
  HIDE_TABLE,
  LEGEND_LESS,
  LEGEND_MORE,
  LEGEND_NO_RANGE,
  LEGEND_NONE,
  PROMPT_UNIT_PLURAL,
  SHOW_TABLE,
  TOKEN_UNIT,
  legendRangeLine,
} from './activityCopy';
import type { DayCell } from './dayGrid';
import type { HeatLevel, Quartiles } from './intensity';
import type { Measure } from './measure';

export interface ActivityLegendRowProps {
  readonly cells: readonly DayCell[];
  readonly quartiles: Quartiles | null;
  readonly measure: Measure;
  readonly tableOpen: boolean;
  readonly onToggleTable: () => void;
  /** Lent by the section so table collapse can return focus (US-11
   *  lent-ref posture, mirrored direction). */
  readonly toggleRef: React.RefObject<HTMLButtonElement | null>;
}

export function ActivityLegendRow({
  cells,
  quartiles,
  measure,
  tableOpen,
  onToggleTable,
  toggleRef,
}: ActivityLegendRowProps): React.JSX.Element {
  // The five lines: the fixed 'None' for level 0, then the four ranges
  // for the measure currently shaded — recomputed per render from the
  // grid's own cells, so a measure switch updates them with no request.
  const unit = measure === 'tokens' ? TOKEN_UNIT : PROMPT_UNIT_PLURAL;
  const ranges = legendRanges(cells, quartiles, measure);
  const lines = [
    LEGEND_NONE,
    ...ranges.map(range =>
      range.min === null || range.max === null
        ? LEGEND_NO_RANGE
        : legendRangeLine(formatCountShort(range.min), formatCountShort(range.max), unit),
    ),
  ];

  return (
    <div className="activity-legend-row">
      <div className="activity-legend">
        <span className="activity-legend-end">{LEGEND_LESS}</span>
        {lines.map((line, index) => (
          <span key={index} className="activity-legend-group">
            <span className="activity-legend-swatch" aria-hidden={true} style={{ backgroundColor: heatColor(index as HeatLevel) }} />
            <span className="activity-legend-range">{line}</span>
          </span>
        ))}
        <span className="activity-legend-end">{LEGEND_MORE}</span>
      </div>
      <button
        type="button"
        className="activity-table-toggle"
        ref={toggleRef}
        aria-expanded={tableOpen}
        aria-controls={tableOpen ? DATA_TABLE_ID : undefined}
        onClick={onToggleTable}
      >
        {tableOpen ? HIDE_TABLE : SHOW_TABLE}
      </button>
    </div>
  );
}
