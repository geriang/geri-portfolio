/**
 * US-10 "R-F": the filter toolbar (design §Interfaces). Two native
 * labelled selects — Model then Task type — inside one block that sits
 * directly after US-9's measure toolbar and before US-11's status band,
 * so reading and tab order run Measure → Model → Task type (screen
 * position, §7 control order).
 *
 * Presentational only (no 'use client': it rides the section boundary):
 * option lists arrive VERBATIM from the payload metadata in metadata
 * order (BR-5/BR-6 — nothing re-mapped, trimmed, cased or sorted here),
 * the "All" first option carries `value=""` so no sentinel can collide
 * with a payload string, and each select is disabled when its dimension
 * list is empty (§5 disabled rule, screen States "ready, zero payload").
 * The selects keep their native keyboard surface (type-ahead, arrows,
 * Enter commits, Escape closes) — no custom listbox (design Patterns).
 */
import { FILTER_ALL, MODEL_FIELD_LABEL, TASK_FIELD_LABEL } from './activityCopy';
import type { FilterState } from './activityFilter';

/** Stable select ids for the label wiring + the section's focus targets. */
export const MODEL_SELECT_ID = 'activity-filter-model';
export const TASK_SELECT_ID = 'activity-filter-task';

export interface FilterToolbarProps {
  /** metadata.models verbatim — never rows (screen § Filter state). */
  readonly models: readonly string[];
  /** metadata.taskTypes verbatim — never rows. */
  readonly taskTypes: readonly string[];
  readonly filter: FilterState;
  /** '' from the select maps to null; the container guards no-ops. */
  readonly onSelectModel: (value: string | null) => void;
  readonly onSelectTaskType: (value: string | null) => void;
  /** Section-owned refs (US-12 tableToggleRef posture): focus targets
   *  for chip-x and Clear-filters activation (focus is never destroyed). */
  readonly modelSelectRef: React.MutableRefObject<HTMLSelectElement | null>;
  readonly taskSelectRef: React.MutableRefObject<HTMLSelectElement | null>;
}

interface FieldProps {
  readonly label: string;
  readonly selectId: string;
  readonly values: readonly string[];
  readonly selected: string | null;
  readonly onSelect: (value: string | null) => void;
  readonly selectRef: React.MutableRefObject<HTMLSelectElement | null>;
}

/** One labelled select: All first, then the metadata list verbatim. */
function FilterField({ label, selectId, values, selected, onSelect, selectRef }: FieldProps): React.JSX.Element {
  return (
    <div className="activity-filter-field">
      <label className="activity-filter-label" htmlFor={selectId}>
        {label}
      </label>
      <select
        id={selectId}
        className="activity-filter-select"
        ref={selectRef}
        value={selected ?? ''}
        disabled={values.length === 0}
        onChange={event => {
          onSelect(event.target.value === '' ? null : event.target.value);
        }}
      >
        <option value="">{FILTER_ALL}</option>
        {values.map(value => (
          // key === value: a metadata list with duplicates would be a
          // US-23-class payload defect; React surfaces the collision.
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FilterToolbar({
  models,
  taskTypes,
  filter,
  onSelectModel,
  onSelectTaskType,
  modelSelectRef,
  taskSelectRef,
}: FilterToolbarProps): React.JSX.Element {
  return (
    <div className="activity-filter-block">
      <FilterField
        label={MODEL_FIELD_LABEL}
        selectId={MODEL_SELECT_ID}
        values={models}
        selected={filter.model}
        onSelect={onSelectModel}
        selectRef={modelSelectRef}
      />
      <FilterField
        label={TASK_FIELD_LABEL}
        selectId={TASK_SELECT_ID}
        values={taskTypes}
        selected={filter.taskType}
        onSelect={onSelectTaskType}
        selectRef={taskSelectRef}
      />
    </div>
  );
}
