import Database from 'better-sqlite3';
import { ToolAdapter } from './adapter';
import { ConflictUpdate, initActivitySchema, openActivityDb, upsertUsageEvents } from './activityDb';
import { DEFAULT_TIMEZONE, toDayLocal } from './dayLocal';
import { toUsageEvent } from './normalize';
import { TaskRulesConfig, loadTaskRulesConfig } from './taskRules';
import { UsageEvent } from './types';

/**
 * One import run, one Unit of Work: insert the import_run row (running) →
 * pull records from the given adapters over the window → normalize via US-2
 * toUsageEvent → upsert ALL events in ONE transaction → finalize the run row
 * (success/failed, counts, sanitized error) → WAL checkpoint. A failure
 * anywhere before the upsert leaves 0 partial rows (NFR-12); the next run's
 * sliding window re-reads and recovers (AC-5).
 */

/** Story default: the daily run re-reads the last 7 days (NFR-12 recovery). */
export const DEFAULT_WINDOW_DAYS = 7;

/** Import window: inclusive `sinceUtc`, exclusive `untilUtc`, ISO UTC. */
export interface ImportWindow {
  sinceUtc: string;
  untilUtc: string;
}

/**
 * Sliding window ending at `now` (injectable for deterministic tests),
 * `days` days wide.
 */
export function computeWindow(now: Date = new Date(), days: number = DEFAULT_WINDOW_DAYS): ImportWindow {
  if (!Number.isInteger(days) || days <= 0) {
    throw new RangeError(`window days must be a positive integer, got ${String(days)}`);
  }
  const untilMs = now.getTime();
  const since = new Date(untilMs - days * 24 * 60 * 60 * 1000);
  if (Number.isNaN(untilMs)) {
    throw new RangeError(`invalid window end date: ${String(now)}`);
  }
  return { sinceUtc: since.toISOString(), untilUtc: now.toISOString() };
}

/** Story default: US-15's first-run window is 12 calendar months (FR-13). */
export const DEFAULT_BACKFILL_MONTHS = 12;

/**
 * US-15: the first-run backfill window — `months` CALENDAR months wide,
 * ending at `now` (injectable for deterministic tests). `sinceUtc` is the
 * UTC instant of `Asia/Singapore` midnight of the SGT calendar day `months`
 * calendar months before `now`'s SGT day; the zone is fixed UTC+8 with no
 * DST (dayLocal.ts), so `Date.parse('<YYYY-MM-DD>T00:00:00+08:00')` is
 * exact. A day-of-month the target month lacks is clamped to its last day.
 * The merged daily computeWindow above stays untouched; both new US-15
 * commands default their window here.
 */
export function computeBackfillWindow(
  now: Date = new Date(),
  months: number = DEFAULT_BACKFILL_MONTHS,
): ImportWindow {
  if (!Number.isInteger(months) || months <= 0) {
    throw new RangeError(`backfill window months must be a positive integer, got ${String(months)}`);
  }
  const untilMs = now.getTime();
  if (Number.isNaN(untilMs)) {
    throw new RangeError(`invalid window end date: ${String(now)}`);
  }
  const [year, month, day] = toDayLocal(now.toISOString(), DEFAULT_TIMEZONE)
    .split('-')
    .map((part) => Number(part));
  const totalMonths = year * 12 + (month - 1) - months;
  const sinceYear = Math.floor(totalMonths / 12);
  const sinceMonth = totalMonths - sinceYear * 12 + 1;
  const lastDayOfMonth = new Date(Date.UTC(sinceYear, sinceMonth, 0)).getUTCDate();
  const pad = (value: number, width: number) => String(value).padStart(width, '0');
  const sinceDay = `${pad(sinceYear, 4)}-${pad(sinceMonth, 2)}-${pad(
    Math.min(day, lastDayOfMonth),
    2,
  )}`;
  // Fixed UTC+8 offset per dayLocal.ts: no Intl lookup, no DST, exact.
  const sinceMs = Date.parse(`${sinceDay}T00:00:00+08:00`);
  if (Number.isNaN(sinceMs)) {
    throw new RangeError(`backfill window start is not a valid date: ${sinceDay}`);
  }
  return { sinceUtc: new Date(sinceMs).toISOString(), untilUtc: now.toISOString() };
}

/**
 * US-15 (FR-18, ADR-7): the constant a reclassify run's import_run row
 * carries in the existing free-text `error` column on success, so the api's
 * freshness query (LAST_SUCCESS_RUN_SQL) can tell a bounded re-import apart
 * from a daily import without any schema change. Failed reclassify rows
 * prepend `reclassify: ` to their sanitized error. Only constants go into
 * this column on a success row (markAbandonedRuns already writes one).
 */
export const RECLASSIFY_RUN_MARKER = 'reclassify';

/** Thrown by the `failAfter` test seam right before the upsert (AC-4). */
export class ImportFailureInjectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportFailureInjectedError';
  }
}

export interface ImportRunOptions {
  /** Adapter INSTANCES — runImport knows no tool names (registry-agnostic). */
  adapters: readonly ToolAdapter[];
  /** Precedence into openActivityDb: option > env ACTIVITY_DB_PATH. */
  activityDbPath?: string;
  /** The CLI passes computeWindow(...). */
  window: ImportWindow;
  /** Default: loadTaskRulesConfig(). */
  rulesConfig?: TaskRulesConfig;
  /** Test seam: throw after N records pulled (pre-upsert, post-count). */
  failAfter?: number;
  /** Default: () => new Date() — started/finished stamps. */
  now?: () => Date;
  /**
   * US-15 (ADR-7): which DO UPDATE arm upsertUsageEvents uses. Default
   * 'full' keeps the merged daily-import behavior byte-for-byte; the
   * reclassify CLI passes 'taskTypeOnly'.
   */
  conflictUpdate?: ConflictUpdate;
  /**
   * US-15 (FR-18): tags the import_run row written by this run's own
   * lifecycle. Default 'import'; 'reclassify' carries RECLASSIFY_RUN_MARKER
   * in the existing error column on success and reports the sourcesAged
   * skip tally.
   */
  runKind?: 'import' | 'reclassify';
}

export interface ImportRunSummary {
  /** import_run.id */
  runId: number;
  tools: string[];
  status: 'success' | 'failed';
  /** ISO Z */
  startedAt: string;
  /** ISO Z */
  finishedAt: string;
  sinceUtc: string;
  untilUtc: string;
  eventsSeen: number;
  eventsWritten: number;
  /** Distinct day_local values touched by this run, ascending. */
  days: string[];
  /**
   * US-23: total fallback rows across the run's adapters (sum of each
   * adapter's modelFallbackCount) — a number-only signal, present on
   * success runs only. Never carries any source value (NFR-5).
   */
  modelFallbacks?: number;
  /**
   * US-24: summed adapter unresolvedInstantCount (rows read whose preferred
   * instant was unresolvable and got skipped). Adapters without a counter
   * contribute 0. Success runs only, numbers only (NFR-5).
   */
  instantsUnresolved?: number;
  /**
   * US-24: summed adapter instantTruncationCount (yielded rows stored with a
   * sub-millisecond fraction truncated toward zero). Success runs only.
   */
  instantsTruncated?: number;
  /**
   * US-25: summed adapter instantRescaleCount (yielded rows whose instant was
   * scaled from the epoch-seconds band). Adapters without a counter
   * contribute 0. Success runs only, numbers only (NFR-5).
   */
  instantsRescaled?: number;
  /**
   * US-26: summed adapter foldedRowCount (same-basis rows folded into an
   * already-held event by the token-preserving fold). Adapters without a
   * counter contribute 0. Success runs only, numbers only (NFR-5).
   */
  rowsFolded?: number;
  /**
   * US-18: summed adapter tokenMissingCount (yielded rows with no usable
   * token key on either side). Adapters without a counter contribute 0.
   * Success runs only, numbers only (NFR-5).
   */
  tokensMissing?: number;
  /**
   * US-18: summed adapter usageSkippedCount (in-window rows skipped for a
   * present-but-unusable usage value). Adapters without a counter contribute
   * 0. Success runs only, numbers only (NFR-5).
   */
  usageSkipped?: number;
  /**
   * US-15 (ADR-7): stored window-scope rows the adapters did not re-yield —
   * rows whose source record aged out. A number and nothing else (NFR-5):
   * no ids, no values. Reclassify success runs only; absence means 0.
   */
  sourcesAged?: number;
  /**
   * Sanitized error text (sanitizeRunError), present only on failed runs —
   * the CLI's stderr line needs it because runImport never throws for
   * run-level errors. Never contains source content (NFR-5).
   */
  error?: string;
}

/**
 * `name: first line of message` truncated to 500 chars. Errors constructed
 * by US-3 carry ids/timestamps/column names only; an unexpected throw is
 * reduced to one sanitized line so `import_run.error` never echoes rows.
 */
export function sanitizeRunError(err: unknown): string {
  const name = err instanceof Error && err.name ? err.name : 'Error';
  const message = err instanceof Error ? err.message : String(err);
  const firstLine = message.split('\n', 1)[0].trim();
  const text = firstLine === '' ? name : `${name}: ${firstLine}`;
  return text.slice(0, 500);
}

/**
 * Sweep import_run rows left `running` by a killed process: status → failed,
 * error → 'abandoned run'. Returns the number of rows swept.
 */
export function markAbandonedRuns(db: Database.Database, now: () => Date = () => new Date()): number {
  const info = db
    .prepare(
      "UPDATE import_run SET status = 'failed', finished_at = ?, error = 'abandoned run' WHERE status = 'running'",
    )
    .run(now().toISOString());
  return info.changes;
}

/**
 * US-15 (decision 3): the reclassify skip tally, computed BEFORE the upsert.
 * Read-only SELECT of the run tools' stored rows inside the window, minus
 * the (tool, source_id) pairs this run pulled — the exact [sinceUtc,
 * untilUtc) `occurred_at_utc` predicate the adapters themselves filter on,
 * so the comparison is exact. Tool names arrive as bound parameters only;
 * the result is a number and nothing else (NFR-5).
 */
function countAgedSources(
  db: Database.Database,
  tools: readonly string[],
  window: ImportWindow,
  pulled: readonly UsageEvent[],
): number {
  if (tools.length === 0) {
    return 0;
  }
  const params: Record<string, string> = { sinceUtc: window.sinceUtc, untilUtc: window.untilUtc };
  const placeholders = tools
    .map((tool, index) => {
      params[`tool${index}`] = tool;
      return `@tool${index}`;
    })
    .join(', ');
  const stored = db
    .prepare(
      `SELECT tool, source_id FROM usage_event WHERE tool IN (${placeholders}) ` +
        'AND occurred_at_utc >= @sinceUtc AND occurred_at_utc < @untilUtc',
    )
    .all(params) as Array<{ tool: string; source_id: string }>;
  const pulledKeys = new Set(pulled.map((event) => `${event.tool}\u0000${event.sourceId}`));
  return stored.reduce(
    (aged, row) => aged + (pulledKeys.has(`${row.tool}\u0000${row.source_id}`) ? 0 : 1),
    0,
  );
}

/**
 * Run one import over `options.window`. Returns an ImportRunSummary and
 * NEVER throws for run-level errors (adapter/upsert failures mark the run
 * failed). Config errors (e.g. missing ACTIVITY_DB_PATH) propagate from
 * openActivityDb before any run row exists.
 */
export function runImport(options: ImportRunOptions): ImportRunSummary {
  const stamp = options.now ?? (() => new Date());
  const kind = options.runKind ?? 'import';
  const db = openActivityDb({ path: options.activityDbPath });
  try {
    initActivitySchema(db);
    markAbandonedRuns(db, stamp);

    const startedAt = stamp().toISOString();
    const runInfo = db
      .prepare("INSERT INTO import_run (started_at, status) VALUES (?, 'running')")
      .run(startedAt);
    const runId = Number(runInfo.lastInsertRowid);

    const tools = options.adapters.map((adapter) => adapter.tool);
    const base = {
      runId,
      tools,
      sinceUtc: options.window.sinceUtc,
      untilUtc: options.window.untilUtc,
      startedAt,
    };

    const rulesConfig = options.rulesConfig ?? loadTaskRulesConfig();
    let eventsSeen = 0;
    try {
      const events: UsageEvent[] = [];
      for (const adapter of options.adapters) {
        for (const record of adapter.readEvents(options.window.sinceUtc, options.window.untilUtc)) {
          eventsSeen += 1;
          if (options.failAfter !== undefined && eventsSeen === options.failAfter) {
            throw new ImportFailureInjectedError(
              `import failure injected after ${options.failAfter} events`,
            );
          }
          events.push(toUsageEvent(record, adapter.tool, rulesConfig));
        }
      }
      // US-15 (ADR-7): the reclassify skip tally is read from the stored
      // rows BEFORE the upsert, while the pulled set is fully known.
      const sourcesAged =
        kind === 'reclassify'
          ? countAgedSources(db, tools, options.window, events)
          : undefined;
      // ONE transaction (US-2): an error above means nothing was inserted.
      const result = upsertUsageEvents(db, events, options.conflictUpdate);
      // US-23: numeric-only fallback signal, read after the pull loop, on
      // success runs only. Adapters without a counter contribute 0.
      const modelFallbacks = options.adapters.reduce(
        (total, adapter) =>
          total + ((adapter as { modelFallbackCount?: number }).modelFallbackCount ?? 0),
        0,
      );
      // US-24/US-25: the three instant signals, duck-typed exactly like
      // modelFallbacks above (same success-only, numbers-only contract;
      // opencode has none of them).
      const instantsUnresolved = options.adapters.reduce(
        (total, adapter) =>
          total + ((adapter as { unresolvedInstantCount?: number }).unresolvedInstantCount ?? 0),
        0,
      );
      const instantsTruncated = options.adapters.reduce(
        (total, adapter) =>
          total + ((adapter as { instantTruncationCount?: number }).instantTruncationCount ?? 0),
        0,
      );
      // US-25: the rescale signal, duck-typed exactly like the two above.
      const instantsRescaled = options.adapters.reduce(
        (total, adapter) =>
          total + ((adapter as { instantRescaleCount?: number }).instantRescaleCount ?? 0),
        0,
      );
      // US-26: the fold tally, duck-typed exactly like the three above;
      // adapters without a counter contribute 0.
      const rowsFolded = options.adapters.reduce(
        (total, adapter) =>
          total + ((adapter as { foldedRowCount?: number }).foldedRowCount ?? 0),
        0,
      );
      // US-18: the two usage signals, duck-typed exactly like the five above;
      // adapters without a counter contribute 0.
      const tokensMissing = options.adapters.reduce(
        (total, adapter) =>
          total + ((adapter as { tokenMissingCount?: number }).tokenMissingCount ?? 0),
        0,
      );
      const usageSkipped = options.adapters.reduce(
        (total, adapter) =>
          total + ((adapter as { usageSkippedCount?: number }).usageSkippedCount ?? 0),
        0,
      );
      const finishedAt = stamp().toISOString();
      if (kind === 'reclassify') {
        // FR-18 (ADR-7): the reclassify row is distinguishable — it carries
        // the fixed RECLASSIFY_RUN_MARKER constant in the existing free-text
        // error column, so the api's freshness query keeps reporting the
        // finish time of the latest successful daily import.
        db.prepare(
          'UPDATE import_run SET finished_at = ?, status = ?, events_seen = ?, events_written = ?, error = ? WHERE id = ?',
        ).run(finishedAt, 'success', eventsSeen, result.written, RECLASSIFY_RUN_MARKER, runId);
      } else {
        db.prepare(
          'UPDATE import_run SET finished_at = ?, status = ?, events_seen = ?, events_written = ? WHERE id = ?',
        ).run(finishedAt, 'success', eventsSeen, result.written, runId);
      }
      // ADR-6 end-of-run checkpoint.
      db.pragma('wal_checkpoint(TRUNCATE)');
      return {
        ...base,
        finishedAt,
        status: 'success',
        eventsSeen,
        eventsWritten: result.written,
        days: [...new Set(events.map((event) => event.dayLocal))].sort(),
        modelFallbacks,
        instantsUnresolved,
        instantsTruncated,
        instantsRescaled,
        rowsFolded,
        tokensMissing,
        usageSkipped,
        ...(sourcesAged === undefined ? {} : { sourcesAged }),
      };
    } catch (err) {
      const finishedAt = stamp().toISOString();
      const error = sanitizeRunError(err);
      // US-15: a failed reclassify row keeps its distinction too — the
      // marker goes in as a `reclassify: ` prefix on the sanitized error
      // (same TEXT column, constants plus sanitized text only).
      const storedError = kind === 'reclassify' ? `${RECLASSIFY_RUN_MARKER}: ${error}` : error;
      db.prepare(
        'UPDATE import_run SET finished_at = ?, status = ?, events_seen = ?, events_written = 0, error = ? WHERE id = ?',
      ).run(finishedAt, 'failed', eventsSeen, storedError, runId);
      return {
        ...base,
        finishedAt,
        status: 'failed',
        eventsSeen,
        eventsWritten: 0,
        days: [],
        error: storedError,
      };
    }
  } finally {
    db.close();
  }
}
