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
import { ACTIVITY_HEADING, ACTIVITY_INTRO, SHOWING_PROMPTS, SHOWING_TOKENS } from './activityCopy';
import { fontFamily, statusColor, surfaceColor, tokenValue } from './activityTokens';
import { buildDayDetails, detailFor } from './dayDetails';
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

  // The single derivation point (US-6/7/8 convention): keyed [state, measure],
  // so grid, splits and announcement can never disagree — and switching the
  // measure is pure recomputation over the already-parsed payload (ADR-5:
  // exactly one GET per mount, zero re-fetch).
  const model = useMemo(() => {
    if (state.status !== 'ready') {
      return null;
    }
    const range = resolveRange(state.payload.metadata, new Date());
    const cells = buildDayCells(range, state.payload.rows);
    // Per-measure quartile input: the tokens path reproduces the shipped
    // US-6/7 filter exactly (!isEmpty && tokens > 0).
    const quartiles = computeQuartiles(
      cells
        .filter(cell => !cell.isEmpty && measureValue(cell, measure) > 0)
        .map(cell => measureValue(cell, measure)),
    );
    return {
      cells,
      quartiles,
      details: buildDayDetails(state.payload.rows),
      // US-8: totals/streaks over the SAME parsed payload and the same
      // resolveRange result the grid renders (one fetch, zero new requests);
      // the current streak anchors at metadata.asOfDate ?? applied to.
      range,
      totals: computeTotals(state.payload.rows),
      streaks: computeStreaks(state.payload.rows, {
        from: range.from,
        to: range.to,
        asOf: state.payload.metadata.asOfDate ?? range.to,
      }),
      // US-9: splits over the SERVED RANGE (story Notes) of the whole
      // payload, enumerated metadata ∩ rows (design OQ-D2).
      splitsModels: computeSplits(state.payload.rows, state.payload.metadata.models, 'model', measure),
      splitsTaskTypes: computeSplits(
        state.payload.rows,
        state.payload.metadata.taskTypes,
        'task_type',
        measure,
      ),
      // US-12: the table alternative over the SAME parsed payload rows
      // (ADR-5 — opening the table renders these, it never re-fetches).
      tableRows: buildTableRows(state.payload.rows),
    };
  }, [state, measure]);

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
           * AFTER the first measure switch, so US-6's loading pin is
           * untouched and every switch re-announces (§8.7).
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
