/**
 * US-12 SCR-4 table alternative (design §DOM/ARIA contracts): the
 * disclosure-gated text twin of the grid — a real <table> with caption,
 * seven `th scope="col"` headers and `th scope="row"` dates, rendering
 * the precomposed rows dayTable built from the SAME parsed payload
 * (ADR-5: opening it fires no request). Colours come only from the
 * section's custom properties; copy only from activityCopy.
 *
 * Below 768 px the stylesheet reflows each body row into stacked
 * pair-lines (Date line + label/value lines); the pair labels are REAL
 * text nodes the stylesheet shows/hides (never CSS-generated content —
 * §8.12 single-direction reflow), and the header row goes visually
 * hidden there while the caption keeps naming the table.
 */
import { formatCount } from './dayDetails';
import type { TableRow } from './dayTable';
import {
  COL_DATE,
  ROW_INPUT,
  ROW_MODELS,
  ROW_OUTPUT,
  ROW_PROMPTS,
  ROW_TASK_TYPES,
  ROW_TOOLS,
  TABLE_CAPTION,
} from './activityCopy';

/** aria-controls target + the labelled scroll container's id (§5 Data table). */
export const DATA_TABLE_ID = 'activity-data-table';

/** The seven §8.9 columns: header constant → the row field it renders. */
const COLUMNS: ReadonlyArray<{ readonly header: string; readonly value: (row: TableRow) => string }> = [
  { header: ROW_INPUT, value: row => formatCount(row.inputTokens) },
  { header: ROW_OUTPUT, value: row => formatCount(row.outputTokens) },
  { header: ROW_PROMPTS, value: row => formatCount(row.prompts) },
  { header: ROW_MODELS, value: row => row.models.join(', ') },
  { header: ROW_TASK_TYPES, value: row => row.taskTypes.join(', ') },
  { header: ROW_TOOLS, value: row => row.tools.join(', ') },
];

export interface ActivityDataTableProps {
  readonly rows: readonly TableRow[];
}

export function ActivityDataTable({ rows }: ActivityDataTableProps): React.JSX.Element {
  return (
    <div className="activity-table-block">
      {/* focusable only while expanded (§5 ring on the scroll container);
          named by the same approved caption string. */}
      <div
        className="activity-table-scroll"
        id={DATA_TABLE_ID}
        role="region"
        aria-label={TABLE_CAPTION}
        tabIndex={0}
      >
        <table className="activity-table">
          <caption className="activity-table-caption">{TABLE_CAPTION}</caption>
          <thead>
            <tr>
              <th scope="col">{COL_DATE}</th>
              {COLUMNS.map(column => (
                <th key={column.header} scope="col">
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.day}>
                <th scope="row" className="activity-table-date">
                  {row.dateText}
                </th>
                {COLUMNS.map(column => (
                  <td key={column.header} className="activity-table-cell">
                    {/* real text node: the stacked pair-line label (§8.12) */}
                    <span className="activity-table-cell-label">{column.header}</span>
                    <span className="activity-table-cell-value">{column.value(row)}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
