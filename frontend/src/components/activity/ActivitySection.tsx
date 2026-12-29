'use client';

/**
 * US-6 activity section container (design §Component tree). Server-rendered
 * static export paints the card + approved copy + fixed-height grid block
 * immediately; the single useActivity() fetch starts after mount, so the
 * shell is painted while the request is pending (AC-2). Loading swaps to the
 * ready grid in place with zero geometry change (AC-1) because
 * .activity-grid-block owns the fixed height via pointer media queries.
 *
 * Colours and font stacks reach the stylesheet through CSS custom properties
 * whose values come from the activityTokens facade — the stylesheet itself
 * carries no hex (AC-4) and components carry no copy beyond activityCopy.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useActivity } from './useActivity';
import { buildDayCells, resolveRange } from './dayGrid';
import { computeQuartiles } from './intensity';
import { computeStreaks, computeTotals } from './summaryStats';
import { computeSplits } from './splits';
import { DEFAULT_MEASURE, measureValue } from './measure';
import type { Measure } from './measure';
import {
  UNFILTERED,
  applyFilter,
  filterChangeIsNoop,
  filterStats,
  isFilterActive,
  isNoMatch,
  pruneFilter,
  removedFilterValues,
} from './activityFilter';
import type { FilterState } from './activityFilter';
import { FilterToolbar } from './FilterToolbar';
import { ActiveFilterChips } from './ActiveFilterChips';
import { NoMatchNotice } from './NoMatchNotice';
import { ActivityGrid, focusActiveGridCell } from './ActivityGrid';
import { ActivityLegendRow } from './ActivityLegendRow';
import { ActivityDataTable } from './ActivityDataTable';
import { buildTableRows } from './dayTable';
import { ActivitySkeleton } from './ActivitySkeleton';
import { SummaryTiles } from './SummaryTiles';
import { MeasureToolbar } from './MeasureToolbar';
import { SplitsBlock } from './SplitsBlock';
import { StatusBand } from './StatusBand';
import { resolveBandModel } from './bandModel';
import { UnavailableNotice } from './UnavailableNotice';
import {
  ACTIVITY_HEADING,
  ACTIVITY_INTRO,
  MODEL_FIELD_LABEL,
  PROMPT_UNIT_PLURAL,
  SHOWING_PROMPTS,
  SHOWING_TOKENS,
  TASK_FIELD_LABEL,
  TOKEN_UNIT,
  filterClearedAnnouncement,
  filterOnAnnouncement,
  filtersClearedAnnouncement,
  filtersResetAnnouncement,
} from './activityCopy';
import { fontFamily, statusColor, surfaceColor, tokenValue } from './activityTokens';
import { buildDayDetails, detailFor, formatCount } from './dayDetails';
import { useDayDetails } from './useDayDetails';
import { DayDetailsPanel } from './DayDetailsPanel';
import './activity.css';

/** Token-derived palette/fonts/shadow for the stylesheet, read once at module load. */
const SECTION_VARS = {
  '--a-surface': surfaceColor('surface'),
  '--a-border': surfaceColor('border'),
  '--a-text': surfaceColor('text'),
  '--a-muted': surfaceColor('textMuted'),
  '--a-focus-ring': surfaceColor('focusRing'),
  '--a-font-heading': fontFamily('heading'),
  '--a-font-body': fontFamily('body'),
  // US-7: raised surface for the panel/tooltip, the tooltip shadow and the
  // pinned-cell outline — all through the facade, none restated here.
  '--a-raised': surfaceColor('surfaceRaised'),
  '--a-tooltip-shadow': String(tokenValue('shadow.tooltip')),
  '--a-pinned-outline': String(tokenValue('color.heat.pinnedOutline')),
  // US-9: toolbar accent set (selected radio, disclosure) and the meter row
  // track/fill — same facade-only posture (design §Modules, tokenPurity).
  '--a-primary': String(tokenValue('color.primary')),
  '--a-primary-hover': String(tokenValue('color.primaryHover')),
  '--a-on-primary': String(tokenValue('color.onPrimary')),
  '--a-border-strong': surfaceColor('borderStrong'),
  '--a-meter-track': String(tokenValue('color.meter.track')),
  '--a-meter-fill': String(tokenValue('color.meter.fill')),
  // US-11: the §2 status surfaces the band/notice paint (tokenPurity
  // allows only this file + the facade to name colours).
  '--a-status-warning': statusColor('warning'),
  '--a-status-info': statusColor('info'),
  // US-10: the R-M notice icon colour and the disabled select ink —
  // same facade-only posture, none restated in the stylesheet.
  '--a-status-info-icon': String(tokenValue('color.status.info')),
  '--a-text-disabled': surfaceColor('textDisabled'),
} as CSSProperties;

export default function ActivitySection(): React.JSX.Element {
  const view = useActivity();
  const state = view.state;
  const dayDetails = useDayDetails();

  // US-11 (design §Post-Retry focus policy) as amended by US-12 screen
  // OQ-U12-2 (owner-approved): the grid's scroll container lost its tab
  // stop, so the focus target after a SUCCESSFUL Retry is the grid's
  // ACTIVE CELL inside that container (focusActiveGridCell no-ops when
  // there is none — focus is never thrown to body). The wasRetrying edge
  // means the first ready paint never steals focus. On failure focus
  // never left the button (aria-disabled), so no refocus code exists for
  // that leg.
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const wasRetryingRef = useRef(false);
  useEffect(() => {
    if (!view.retrying && wasRetryingRef.current) {
      wasRetryingRef.current = false;
      if (state.status === 'ready' && state.source === 'live') {
        focusActiveGridCell(gridScrollRef.current);
      }
    } else if (view.retrying) {
      wasRetryingRef.current = true;
    }
  }, [view.retrying, state]);

  // US-9: the selected measure and the last measure announcement live in
  // component memory only (owner-accepted OQ-U9-5: reload resets to Tokens,
  // no new localStorage key — the response cache stays the only stored one).
  const [measure, setMeasure] = useState<Measure>(DEFAULT_MEASURE);
  const [announcement, setAnnouncement] = useState<string | null>(null);

  // US-10 (design §Interfaces): the visitor's at-most-one-value-per-
  // dimension choice and the one-shot suppression flag that keeps the
  // US-7 panel region quiet during a filter-driven re-render (OQ-U10-5).
  // Memory only — never storage, never the URL (screen § Filter state).
  const [filter, setFilter] = useState<FilterState>(UNFILTERED);
  const [muted, setMuted] = useState(false);

  // Render-time keep-and-clear (OQ-U10-8): a value the (re-)loaded
  // metadata no longer lists never renders one commit as an active
  // filter — the prune rides the memo, the sync effect below only
  // announces. Prune of a pruned filter is identity (converges).
  const effectiveFilter = useMemo(
    () => (state.status === 'ready' ? pruneFilter(filter, state.payload.metadata) : filter),
    [state, filter],
  );

  // Option lists read the UNFILTERED payload (AC-1/AC-2 literal reading:
  // metadata verbatim, never the row intersection — OQ-U10-6). The only
  // readers of the UNFILTERED state.payload are this list (metadata) and
  // the US-11 cache path (rows as served); every displayed figure comes
  // from the filtered array in the model memo.
  const filterOptions =
    state.status === 'ready'
      ? {
          models: state.payload.metadata.models,
          taskTypes: state.payload.metadata.taskTypes,
        }
      : { models: [] as readonly string[], taskTypes: [] as readonly string[] };

  // The single derivation point (US-6/7/8/9 convention): keyed
  // [state, measure, effectiveFilter], with applyFilter as its FIRST line,
  // so grid cells/quartiles, legend, tiles, splits, preview details, the
  // pinned panel and the table can never disagree — AC-3's "no component
  // shows a stale unfiltered figure" is structural (one filtered array
  // shared by every consumer), not per-component discipline. Measure
  // switches and filter changes share the one recomputation path over the
  // already-parsed payload (ADR-5: one GET per mount, zero re-fetch).
  const model = useMemo(() => {
    if (state.status !== 'ready') {
      return null;
    }
    const servedRows = state.payload.rows;
    const rows = applyFilter(servedRows, effectiveFilter);
    const range = resolveRange(state.payload.metadata, new Date());
    const cells = buildDayCells(range, rows);
    // Per-measure quartile input: the tokens path reproduces the shipped
    // US-6/7 filter exactly (!isEmpty && tokens > 0). Owner start-gate
    // decision 2: the levels RESCALE over the filtered active-day totals
    // — the legend's §6 range lines make the basis self-disclosing.
    const quartiles = computeQuartiles(
      cells
        .filter(cell => !cell.isEmpty && measureValue(cell, measure) > 0)
        .map(cell => measureValue(cell, measure)),
    );
    return {
      cells,
      quartiles,
      details: buildDayDetails(rows),
      // US-8: totals/streaks over the SAME (filtered) parsed payload and
      // the same resolveRange result the grid renders; the current streak
      // anchors at metadata.asOfDate ?? applied to. Streak BOUNDS are
      // filter-invariant (screen Filter-state contract): only the row set
      // narrows, day_local stays the sole grouping authority (AC-4/BR-4).
      range,
      totals: computeTotals(rows),
      streaks: computeStreaks(rows, {
        from: range.from,
        to: range.to,
        asOf: state.payload.metadata.asOfDate ?? range.to,
      }),
      // US-9: splits over the SERVED RANGE (story Notes) of the FILTERED
      // row set, enumerated metadata ∩ filtered rows (design OQ-D2) — the
      // "US-10 will pass a filtered row set" parameterisation.
      splitsModels: computeSplits(rows, state.payload.metadata.models, 'model', measure),
      splitsTaskTypes: computeSplits(rows, state.payload.metadata.taskTypes, 'task_type', measure),
      // US-12: the table alternative over the SAME filtered rows
      // (ADR-5 — opening the table renders these, it never re-fetches).
      tableRows: buildTableRows(rows),
      // R-M trigger (screen boundary): active filter + non-empty payload
      // + empty filtered set. A rows: [] payload stays in US-11's "No
      // data yet" territory and never raises the notice.
      noMatch: isNoMatch(servedRows, rows, effectiveFilter),
    };
  }, [state, measure, effectiveFilter]);

  // US-11: the one band variant for the current state (pure priority table
  // in bandModel.ts — the section interprets nothing itself).
  const bandModel = resolveBandModel(state);

  // Clicking the selected radio is a no-op: no state set, no re-render,
  // nothing announced (screen Interactions table).
  const selectMeasure = (next: Measure): void => {
    if (next === measure) {
      return;
    }
    setMeasure(next);
    setAnnouncement(next === 'tokens' ? SHOWING_TOKENS : SHOWING_PROMPTS);
  };

  // --- US-10 filter handlers (design §Interfaces semantics) -----------
  // Every action sets filter + announcement + muted in ONE batch (the
  // panel goes aria-live="off" in exactly the mutating commit); the
  // announcement always describes the RESULTING row set — what the
  // visitor now sees — in the CURRENT measure, full with separators
  // (§8.13). Re-selecting the shown value (or All over All) is the
  // US-9-posture no-op: nothing recomputes, nothing announces.
  const unitWord = measure === 'tokens' ? TOKEN_UNIT : PROMPT_UNIT_PLURAL;
  const modelSelectRef = useRef<HTMLSelectElement | null>(null);
  const taskSelectRef = useRef<HTMLSelectElement | null>(null);

  /**
   * One filter/clear action, committed as a single batch: the stats of
   * the RESULTING row set (what the visitor now sees) feed the composer,
   * then filter + announcement + the one-shot muted flag are set together
   * (the panel renders aria-live="off" in exactly this commit and the
   * effect below restores it after the paint). The optional focus target
   * is focused SYNCHRONOUSLY before the re-render removes the control the
   * active element sits on — focus is never destroyed, never body (US-12
   * unmount rule).
   */
  const commitFilterAction = (
    next: FilterState,
    announce: (activeDays: number, figureText: string) => string,
    focusTarget: React.MutableRefObject<HTMLSelectElement | null> | null,
  ): void => {
    if (state.status !== 'ready') {
      return;
    }
    const stats = filterStats(applyFilter(state.payload.rows, next), measure);
    setFilter(next);
    setAnnouncement(announce(stats.activeDays, formatCount(stats.figure)));
    setMuted(true);
    focusTarget?.current?.focus();
  };

  const selectModelFilter = (value: string | null): void => {
    if (filterChangeIsNoop(effectiveFilter, 'model', value)) {
      return;
    }
    commitFilterAction(
      { ...effectiveFilter, model: value },
      (activeDays, figureText) =>
        value === null
          ? filterClearedAnnouncement(MODEL_FIELD_LABEL, activeDays, figureText, unitWord)
          : filterOnAnnouncement(MODEL_FIELD_LABEL, activeDays, figureText, unitWord),
      null,
    );
  };

  const selectTaskTypeFilter = (value: string | null): void => {
    if (filterChangeIsNoop(effectiveFilter, 'taskType', value)) {
      return;
    }
    commitFilterAction(
      { ...effectiveFilter, taskType: value },
      (activeDays, figureText) =>
        value === null
          ? filterClearedAnnouncement(TASK_FIELD_LABEL, activeDays, figureText, unitWord)
          : filterOnAnnouncement(TASK_FIELD_LABEL, activeDays, figureText, unitWord),
      null,
    );
  };

  // Chip x (or All in the select): clears ONLY that dimension, announces
  // the same cleared string and focuses that dimension's select (the chip
  // unmounts under the click — the select never does).
  const clearModelFilter = (): void => {
    if (filterChangeIsNoop(effectiveFilter, 'model', null)) {
      return;
    }
    commitFilterAction(
      { ...effectiveFilter, model: null },
      (activeDays, figureText) =>
        filterClearedAnnouncement(MODEL_FIELD_LABEL, activeDays, figureText, unitWord),
      modelSelectRef,
    );
  };

  const clearTaskTypeFilter = (): void => {
    if (filterChangeIsNoop(effectiveFilter, 'taskType', null)) {
      return;
    }
    commitFilterAction(
      { ...effectiveFilter, taskType: null },
      (activeDays, figureText) =>
        filterClearedAnnouncement(TASK_FIELD_LABEL, activeDays, figureText, unitWord),
      taskSelectRef,
    );
  };

  // Clear filters (band or notice): both dimensions clear at once, the
  // chips and a showing R-M unmount, and focus lands on the MODEL select
  // — the Clear button unmounts with the last filter, so its own focus
  // must be moved deliberately (screen Interactions, US-12's rule).
  const clearAllFilters = (): void => {
    if (!isFilterActive(effectiveFilter)) {
      return;
    }
    commitFilterAction(
      UNFILTERED,
      (activeDays, figureText) => filtersClearedAnnouncement(activeDays, figureText, unitWord),
      modelSelectRef,
    );
  };

  // One-shot unmute: the panel's aria-live returns to polite AFTER the
  // filter commit paints, so pin/unpin and Retry keep announcing (the
  // DayDetails US-7 pin stays byte-green — live is true for every
  // non-filter action). setMuted(false) is idempotent (StrictMode-safe).
  useEffect(() => {
    if (muted) {
      setMuted(false);
    }
  }, [muted]);

  // Retry keep-and-clear (OQ-U10-8, design OQ-D1): after a SUCCESSFUL
  // US-11 Retry, filters survive where the new payload still lists the
  // value; a vanished value is already pruned by effectiveFilter (no
  // stale-filter flash) and this effect only syncs the state and names
  // the first removal in chip order (Model first) — the single approved
  // reset line, which fires ONLY on this path, never on a filter action.
  // Focus is moved by the existing Retry focus effect (grid active cell,
  // US-12 OQ-U12-2) — nothing new here.
  useEffect(() => {
    if (state.status === 'ready' && state.source === 'live' && isFilterActive(filter)) {
      const pruned = pruneFilter(filter, state.payload.metadata);
      if (pruned !== filter) {
        const removed = removedFilterValues(filter, state.payload.metadata);
        setFilter(pruned);
        if (removed.length > 0) {
          setAnnouncement(filtersResetAnnouncement(removed[0] as string));
        }
      }
    }
  }, [state, filter]);

  // US-12: the SCR-4 disclosure. The state lives in the section because
  // the toggle (R-L) and the table (SCR-4) are sibling blocks; the toggle
  // node is reached through a lent ref (the US-11 gridScrollRef posture,
  // mirrored direction) so a collapse can ALWAYS restore focus. Memory
  // only — a reload resets it (screen Interactions: no persisted state).
  const [tableOpen, setTableOpen] = useState(false);
  const tableToggleRef = useRef<HTMLButtonElement | null>(null);
  const toggleTable = (): void => {
    const collapsing = tableOpen;
    setTableOpen(!collapsing);
    // The toggle never unmounts, so focusing it is safe in both
    // directions; on collapse this is what keeps focus off <body> when
    // the table node is removed under the active element (flows F-6).
    if (collapsing) {
      tableToggleRef.current?.focus();
    }
  };

  return (
    <section aria-labelledby="activity-heading" className="activity-section" style={SECTION_VARS}>
      <div
        className="activity-inner"
        // Card-level Escape (design delegation table): covers focus on a
        // cell, the scroll container and the close control alike.
        onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
          if (event.key === 'Escape') {
            dayDetails.handleEscape();
          }
        }}
      >
        <div className="activity-card">
          <h2 id="activity-heading" className="activity-heading">
            {ACTIVITY_HEADING}
          </h2>
          <p className="activity-intro">{ACTIVITY_INTRO}</p>
          {/*
           * R-T: the reserved measure toolbar (US-9 AC-1). EMPTY during
           * loading (same fixed-height div, no text) so US-6's loading
           * textContent pin stays byte-exact; ready renders the radiogroup
           * between the intro and the totals block (screen position).
           */}
          {model === null ? (
            <div className="activity-measure-block" />
          ) : (
            <MeasureToolbar measure={measure} onSelect={selectMeasure} />
          )}
          {/*
           * R-F: the reserved filter toolbar (US-10 AC-1/AC-2, UI-1/UI-2).
           * EMPTY during loading/unavailable (same fixed-height div, no
           * labels, no All) so US-6's loading textContent pin stays byte-
           * exact; ready renders the two labelled native selects directly
           * after the measure block, before the status band — reading and
           * tab order run Measure → Model → Task type (screen position).
           * Option lists are the UNFILTERED metadata verbatim (AC-1/AC-2).
           */}
          {model === null ? (
            <div className="activity-filter-block" />
          ) : (
            <FilterToolbar
              models={filterOptions.models}
              taskTypes={filterOptions.taskTypes}
              filter={effectiveFilter}
              onSelectModel={selectModelFilter}
              onSelectTaskType={selectTaskTypeFilter}
              modelSelectRef={modelSelectRef}
              taskSelectRef={taskSelectRef}
            />
          )}
          {/*
           * R-C: the reserved active-filter chip band (US-10 AC-7, UI-8).
           * Reserved-BUT-EMPTY (no text, no button, no tab stop) while no
           * filter is active or the section is not ready — setting the
           * first filter then shifts nothing (OQ-U10-2). Ready with a
           * filter renders ≤ 2 chips (Model first) + Clear filters, which
           * the no-match notice owns while it shows (owner decision,
           * OQ-U10-3: one Clear at a time).
           */}
          {model === null || !isFilterActive(effectiveFilter) ? (
            <div className="activity-chip-band" />
          ) : (
            <ActiveFilterChips
              filter={effectiveFilter}
              showClear={!model.noMatch}
              onClearModel={clearModelFilter}
              onClearTaskType={clearTaskTypeFilter}
              onClearAll={clearAllFilters}
            />
          )}
          {/*
           * R-N: the reserved status band (US-11 AC-1..AC-4, UI-1/UI-9).
           * ONE always-reserved element between the measure and totals
           * blocks carrying exactly one BandModel; during loading and the
           * no-copy failure it is reserved-empty (variant 2's message
           * lives inside the grid block below).
           */}
          <StatusBand model={bandModel} retrying={view.retrying} onRetry={view.retry} />
          {/*
           * R0: the reserved totals block (US-8 AC-1/AC-4, UI-6/UI-7).
           * EMPTY during loading — no text — so US-6's loading-state
           * textContent assertions stay byte-exact; the fixed height comes
           * from the stylesheet per width band, so nothing below shifts
           * when the tiles appear (same rule the R2 details block follows).
           */}
          <div className="activity-totals-block">
            {model === null ? null : (
              <SummaryTiles totals={model.totals} streaks={model.streaks} range={model.range} />
            )}
          </div>
          <div className="activity-grid-block">
            {model === null ? (
              state.status === 'unavailable' ? (
                // §7 "in place of the grid": the info notice + Retry takes
                // the centred band; the skeleton belongs to loading only.
                <UnavailableNotice retrying={view.retrying} onRetry={view.retry} />
              ) : (
                <ActivitySkeleton />
              )
            ) : (
              <ActivityGrid cells={model.cells} quartiles={model.quartiles} previewDay={dayDetails.previewDay} pinnedDay={dayDetails.pinnedDay} details={model.details} controls={dayDetails} measure={measure} scrollRef={gridScrollRef} />
            )}
          </div>
          {/*
           * R-M: the no-match notice (US-10 AC-6, flows F-4) — the sibling
           * directly beneath the day grid, before the legend row: it
           * explains the (still visible, all-level-0) grid, §7's literal
           * reading. NOT height-reserved: it mounts only when a deliberate
           * control change leaves zero matching rows (the US-12 table-open
           * growth precedent). Its role="status" posture was pinned at
           * MOUNT from the muted flag — silent under a filter action (the
           * single region below carries the news), live after a Retry
           * settle (owner start-gate decision 4).
           */}
          {model === null || !model.noMatch ? null : (
            <NoMatchNotice live={!muted} onClear={clearAllFilters} />
          )}
          {/*
           * R-L: the legend + table-toggle row (US-12 AC-5, screen OQ-U12-4
           * owner-approved): RESERVED-BUT-EMPTY during loading and the
           * no-copy unavailable state — hidden-but-reserved like the band
           * and totals blocks. Ready renders the five range lines plus the
           * §5 toggle with the section's lent ref.
           */}
          {model === null ? (
            <div className="activity-legend-row" />
          ) : (
            <ActivityLegendRow
              cells={model.cells}
              quartiles={model.quartiles}
              measure={measure}
              tableOpen={tableOpen}
              onToggleTable={toggleTable}
              toggleRef={tableToggleRef}
            />
          )}
          {/*
           * SCR-4: the disclosure-gated table (owner answer — NOT rendered
           * while collapsed), mounted directly after R-L and before the
           * day-details block so DOM order equals the approved focus
           * order (screen Accessibility). User-initiated growth: the
           * height is deliberately not reserved.
           */}
          {model === null || !tableOpen ? null : <ActivityDataTable rows={model.tableRows} />}
          {/*
           * R2: the reserved details block (AC-5). EMPTY during loading —
           * no card, no text — so US-6's loading-state textContent
           * assertions stay exact; in every ready state the panel swaps
           * its content inside the fixed height.
           */}
          <div className="activity-details-block">
            {model === null ? null : (
              <DayDetailsPanel
                detail={dayDetails.pinnedDay === null ? null : detailFor(model.details, dayDetails.pinnedDay)}
                onUnpin={dayDetails.unpin}
                live={!muted}
              />
            )}
          </div>
          {/*
           * R-S: the reserved splits region (US-9 AC-1/AC-3). EMPTY during
           * loading — no text, no skeleton (owner-accepted OQ-U9-3) — so
           * US-6's loading textContent pin stays exact; ready fills both
           * sub-blocks in place at their fixed 255 px height.
           */}
          {model === null ? (
            <div className="activity-splits-block" />
          ) : (
            <SplitsBlock measure={measure} models={model.splitsModels} taskTypes={model.splitsTaskTypes} />
          )}
          {/*
           * Dedicated polite region (screen Accessibility): mounted only
           * AFTER the first announcement, so US-6's loading pin is
           * untouched and every switch/filter action re-announces (§8.7).
           * US-10: the filter announcements write this SAME region (owner
           * start-gate decision 4 — one polite region for measure and
           * filter news, design-system §8.7).
           */}
          {announcement === null ? null : (
            <p role="status" className="activity-sr-only">
              {announcement}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
