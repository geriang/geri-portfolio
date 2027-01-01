import fs from 'fs';
import { clearToolAdapters, registerToolAdapter } from './adapter';
import { ADAPTER_FACTORIES, CliIo, USAGE, parseFlags, summaryLine } from './cli';
import {
  DEFAULT_BACKFILL_MONTHS,
  computeBackfillWindow,
  computeWindow,
  runImport,
  sanitizeRunError,
} from './runImport';

/**
 * US-15 backfill CLI (FR-13): the first-run import over up to twelve months
 * of tool history. It is an ADDITIVE entry point over the merged import
 * surface — the same parseFlags/summaryLine, the same ADAPTER_FACTORIES
 * composition and the same runImport Unit of Work; there is no second
 * window, adapter, upsert or classification implementation anywhere.
 *
 * Default window: computeBackfillWindow(now, 12) — twelve CALENDAR months
 * anchored to Asia/Singapore midnight. The parser's defaultWindowDays is
 * DEFAULT_BACKFILL_WINDOW_DAYS (the day count of that 12-month cap): with
 * no --window-days the run gets the calendar-month backfill window, and an
 * explicit --window-days switches to the merged day-based computeWindow,
 * exactly the way the daily CLI uses it.
 *
 * Exit codes mirror the merged import:usage CLI: 0 success | 1 run failed /
 * bad flag value | 2 unknown tool / missing required flag / unreadable
 * source. The one stdout line is the merged summary line plus the
 * success-only ` wall_ms=<n>` suffix (AC-2's printed wall time, integer ms
 * on the container's own clock).
 */

/**
 * Parser default for --window-days: the day count of the 12-month cap.
 * Omitting the flag (== this value) keeps the calendar-month backfill
 * window; any other explicit value runs the merged day-based window.
 */
export const DEFAULT_BACKFILL_WINDOW_DAYS = 365;

/** Run one backfill; mirrors the merged main(): side effects are io + run. */
export function main(argv: readonly string[], io: CliIo = {}): number {
  const out = io.out ?? ((line: string) => process.stdout.write(`${line}\n`));
  const err = io.err ?? ((line: string) => process.stderr.write(`${line}\n`));

  const parsed = parseFlags(argv, err, DEFAULT_BACKFILL_WINDOW_DAYS);
  if (!parsed.ok) return parsed.exitCode;
  const { tools, dbs, windowDays, nowIso, failAfter } = parsed.flags;

  for (const tool of tools) {
    if (!(tool in ADAPTER_FACTORIES)) {
      err(`backfill:error unknown tool "${tool}"`);
      err(USAGE);
      return 2;
    }
  }
  for (const [index, tool] of tools.entries()) {
    const dbPath = dbs[index];
    if (dbPath === undefined) {
      err(`backfill:error --db <path> is required for --tool ${tool}`);
      err(USAGE);
      return 2;
    }
    if (!fs.existsSync(dbPath)) {
      err(`backfill:error --db path not found for --tool ${tool}: ${dbPath}`);
      err(USAGE);
      return 2;
    }
  }

  const now = nowIso === undefined ? new Date() : new Date(nowIso);
  let window;
  try {
    window =
      windowDays === DEFAULT_BACKFILL_WINDOW_DAYS
        ? computeBackfillWindow(now, DEFAULT_BACKFILL_MONTHS)
        : computeWindow(now, windowDays);
  } catch (flagErr) {
    err(`backfill:error ${(flagErr as Error).message}`);
    return 1;
  }

  // Composition Root wiring, same as the merged CLI: clear then register
  // the factory-built adapters; runImport itself takes instances only.
  clearToolAdapters();
  const adapters = tools.map((tool, index) =>
    ADAPTER_FACTORIES[tool]({ sourceDbPath: dbs[index] as string }),
  );
  for (const adapter of adapters) registerToolAdapter(adapter);

  const wallStart = Date.now();
  let summary;
  try {
    summary = runImport({ adapters, window, failAfter });
  } catch (runErr) {
    // Config-level failure before any run row (e.g. ACTIVITY_DB_PATH unset).
    err(`backfill:failed ${sanitizeRunError(runErr)}`);
    return 1;
  }
  const wallMs = Date.now() - wallStart;

  const suffix = summary.status === 'success' ? ` wall_ms=${wallMs}` : '';
  out(summaryLine(summary) + suffix);
  if (summary.status === 'failed') {
    // The sanitized error line goes to stderr, never stdout (AC-6).
    err(`backfill:failed run_id=${summary.runId} ${summary.error ?? 'see import_run.error'}`);
    return 1;
  }
  return 0;
}

if (require.main === module) {
  process.exit(main(process.argv.slice(2)));
}
