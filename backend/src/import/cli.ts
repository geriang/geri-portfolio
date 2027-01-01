import fs from 'fs';
import { ToolAdapter, clearToolAdapters, registerToolAdapter } from './adapter';
import { OPENCODE_TOOL, OpenCodeAdapter } from './adapters/opencodeAdapter';
import { AGENT_TOOL, AgentToolAdapter } from './adapters/agentToolAdapter';
import { CHAT_TOOL, ChatToolAdapter } from './adapters/chatToolAdapter';
import {
  DEFAULT_WINDOW_DAYS,
  ImportWindow,
  ImportRunSummary,
  computeWindow,
  runImport,
  sanitizeRunError,
} from './runImport';
import {
  BACKUP_DESTINATION_ENV,
  BackupFailureKind,
  runBackupStep,
} from './backupActivityDb';

/**
 * Import CLI (Composition Root): the ONLY file that wires adapter factories
 * to CLI flags. Parses argv, registers factory-built adapter instances,
 * calls runImport and prints EXACTLY one stdout summary line of counts and
 * dates (AC-6). The sanitized error line goes to stderr, never stdout.
 *
 * Exit codes: 0 success | 1 run failed / bad flag value | 2 unknown tool /
 * missing required flag / unreadable source.
 */

export interface CliIo {
  out?: (line: string) => void;
  err?: (line: string) => void;
}

export interface AdapterFactoryOptions {
  sourceDbPath: string;
}

export type AdapterFactory = (options: AdapterFactoryOptions) => ToolAdapter;

/**
 * Composition Root: one factory entry per tool (US-17/US-18 add one line
 * each). `--db` interpretation lives here, never in runImport.
 */
export const ADAPTER_FACTORIES: Record<string, AdapterFactory> = {
  [OPENCODE_TOOL]: (options) => new OpenCodeAdapter(options),
  [AGENT_TOOL]: (options) => new AgentToolAdapter(options),
  [CHAT_TOOL]: (options) => new ChatToolAdapter(options),
};

export const USAGE =
  'usage: import:usage --tool <name> --db <path> [--tool <name> --db <path> ...] ' +
  '[--window-days <n>] [--now <iso>] [--fail-after <n>]' +
  ` | known tools: ${Object.keys(ADAPTER_FACTORIES).join(', ')}` +
  ' | ACTIVITY_DB_PATH locates activity.db';

export interface FlagState {
  tools: string[];
  dbs: Array<string | undefined>;
  windowDays: number;
  nowIso?: string;
  failAfter?: number;
}

/** argv parse result: flags, or an exit code once usage/error was printed. */
export type Parsed = { ok: true; flags: FlagState } | { ok: false; exitCode: number };

/**
 * US-15: exported for the backfill/reclassify CLIs (reused, not copied).
 * `defaultWindowDays` is the only widening: this CLI keeps calling it with
 * the merged DEFAULT_WINDOW_DAYS, so behavior is unchanged; the new
 * commands pass their own default to seed the parsed flags.
 */
export function parseFlags(
  argv: readonly string[],
  err: (line: string) => void,
  defaultWindowDays: number = DEFAULT_WINDOW_DAYS,
): Parsed {
  const flags: FlagState = { tools: [], dbs: [], windowDays: defaultWindowDays };
  const missingValue = (flag: string): Parsed => {
    err(`import:error ${flag} requires a value`);
    err(USAGE);
    return { ok: false, exitCode: 2 };
  };
  const badValue = (flag: string, value: string | undefined): Parsed => {
    err(`import:error ${flag} expects ${JSON.stringify(value)}`);
    return { ok: false, exitCode: 1 };
  };

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    const valueMissing = value === undefined || value.startsWith('--');
    switch (flag) {
      case '--tool': {
        if (valueMissing) return missingValue(flag);
        flags.tools.push(value);
        flags.dbs.push(undefined);
        index += 1;
        break;
      }
      case '--db': {
        if (valueMissing) return missingValue(flag);
        if (flags.tools.length === 0) {
          err('import:error --db must follow a --tool');
          err(USAGE);
          return { ok: false, exitCode: 2 };
        }
        flags.dbs[flags.dbs.length - 1] = value;
        index += 1;
        break;
      }
      case '--window-days': {
        const parsed = value === undefined ? Number.NaN : Number(value);
        if (!Number.isInteger(parsed) || parsed <= 0) return badValue(flag, value);
        flags.windowDays = parsed;
        index += 1;
        break;
      }
      case '--now': {
        if (valueMissing) return missingValue(flag);
        if (Number.isNaN(Date.parse(value))) return badValue(flag, value);
        flags.nowIso = value;
        index += 1;
        break;
      }
      case '--fail-after': {
        // Test seam (documented as such in the design): injects a run failure.
        const parsed = value === undefined ? Number.NaN : Number(value);
        if (!Number.isInteger(parsed) || parsed <= 0) return badValue(flag, value);
        flags.failAfter = parsed;
        index += 1;
        break;
      }
      default: {
        err(`import:error unknown flag ${flag}`);
        err(USAGE);
        return { ok: false, exitCode: 2 };
      }
    }
  }

  if (flags.tools.length === 0) {
    err('import:error at least one --tool is required');
    err(USAGE);
    return { ok: false, exitCode: 2 };
  }
  return { ok: true, flags };
}

/**
 * The single stdout summary line: counts and dates only (AC-6). US-15:
 * exported for the backfill/reclassify CLIs to reuse verbatim (the
 * success-only suffixes those commands append come after this fixed text).
 */
export function summaryLine(summary: {
  status: 'success' | 'failed';
  tools: string[];
  sinceUtc: string;
  untilUtc: string;
  eventsSeen: number;
  eventsWritten: number;
  days: string[];
  modelFallbacks?: number;
  instantsUnresolved?: number;
  instantsTruncated?: number;
  instantsRescaled?: number;
  rowsFolded?: number;
  tokensMissing?: number;
  usageSkipped?: number;
  /**
   * US-21: the numeric backup-failure counter, success-only and printed only
   * when > 0 (one step per run, so today it is 0 or 1). The fixed message
   * beside it names the destination VARIABLE and the failure KIND only —
   * never a path, never a reason string (NFR-5).
   */
  backupsFailed?: number;
  backupFailureKind?: BackupFailureKind;
}): string {
  const line =
    `import:${summary.status} tools=${summary.tools.join(',')} ` +
    `window=${summary.sinceUtc}/${summary.untilUtc} ` +
    `events_seen=${summary.eventsSeen} events_written=${summary.eventsWritten} ` +
    `days=${summary.days.join(',')}`;
  if (summary.status !== 'success') {
    return line;
  }
  // US-23: optional numeric suffix, only when a SUCCESSFUL run had fallback
  // rows; with none the line stays byte-identical to the pre-US-23 contract.
  const withFallbacks =
    (summary.modelFallbacks ?? 0) > 0 ? `${line} model_fallbacks=${summary.modelFallbacks}` : line;
  // US-24/US-25: the three instant signals follow the same pattern —
  // success-only, numbers-only, printed only when > 0, in the fixed order
  // unresolved, truncated, rescaled — so adapters without the counters
  // (opencode) keep their summary line byte-identical.
  const withUnresolved =
    (summary.instantsUnresolved ?? 0) > 0
      ? `${withFallbacks} instants_unresolved=${summary.instantsUnresolved}`
      : withFallbacks;
  const withTruncated =
    (summary.instantsTruncated ?? 0) > 0
      ? `${withUnresolved} instants_truncated=${summary.instantsTruncated}`
      : withUnresolved;
  const withRescaled =
    (summary.instantsRescaled ?? 0) > 0
      ? `${withTruncated} instants_rescaled=${summary.instantsRescaled}`
      : withTruncated;
  // US-26: the fold tally follows the same contract and prints last, so the
  // line stays byte-identical for adapters without the counter (opencode)
  // and for runs without folds.
  const withFolded =
    (summary.rowsFolded ?? 0) > 0
      ? `${withRescaled} rows_folded=${summary.rowsFolded}`
      : withRescaled;
  // US-18: the two usage signals follow the same pattern — success-only,
  // numbers-only, printed only when > 0, tokens_missing then usage_skipped
  // — so adapters without them (opencode, agent-tool) keep their line
  // byte-identical.
  const withMissing =
    (summary.tokensMissing ?? 0) > 0
      ? `${withFolded} tokens_missing=${summary.tokensMissing}`
      : withFolded;
  const withSkipped =
    (summary.usageSkipped ?? 0) > 0
      ? `${withMissing} usage_skipped=${summary.usageSkipped}`
      : withMissing;
  // US-21: the backup signal follows the same success-only, numbers-only
  // contract and prints LAST, so every pre-US-21 line stays byte-identical
  // (a run with no destination configured, or a healthy copy, carries
  // neither token). The message names the destination variable and the kind
  // enum only: a failed backup never fails the committed import (AC-4).
  return (summary.backupsFailed ?? 0) > 0
    ? `${withSkipped} backups_failed=${summary.backupsFailed} ` +
        `backup_failure=${BACKUP_DESTINATION_ENV}:${summary.backupFailureKind}`
    : withSkipped;
}

const defaultOut = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

const defaultErr = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

/**
 * Outcome of the shared argv core. `printed: true` means the core already
 * emitted every line it was going to (the flag/config error arms and the
 * failed-run arms print exactly what the merged `main()` prints); `printed:
 * false` hands the committed success summary back so the caller can print
 * the one stdout line itself.
 */
type CoreOutcome =
  | { printed: true; exitCode: number }
  | { printed: false; exitCode: number; summary: ImportRunSummary };

/**
 * The argv core, shared by `main()` and `mainWithBackup()` (one code path,
 * zero behavior change): parse → validate → register the factory-built
 * adapters → `runImport` → print. Only the success line's print is deferred
 * to the caller, which is what lets the US-21 backup step run between the
 * committed run and the single stdout line.
 */
function runArgvCore(argv: readonly string[], io: CliIo): CoreOutcome {
  const out = io.out ?? defaultOut;
  const err = io.err ?? defaultErr;

  const parsed = parseFlags(argv, err);
  if (!parsed.ok) return { printed: true, exitCode: parsed.exitCode };
  const { tools, dbs, windowDays, nowIso, failAfter } = parsed.flags;

  for (const tool of tools) {
    if (!(tool in ADAPTER_FACTORIES)) {
      err(`import:error unknown tool "${tool}"`);
      err(USAGE);
      return { printed: true, exitCode: 2 };
    }
  }
  for (const [index, tool] of tools.entries()) {
    const dbPath = dbs[index];
    if (dbPath === undefined) {
      err(`import:error --db <path> is required for --tool ${tool}`);
      err(USAGE);
      return { printed: true, exitCode: 2 };
    }
    if (!fs.existsSync(dbPath)) {
      err(`import:error --db path not found for --tool ${tool}: ${dbPath}`);
      err(USAGE);
      return { printed: true, exitCode: 2 };
    }
  }

  let window: ImportWindow;
  try {
    window = computeWindow(nowIso === undefined ? new Date() : new Date(nowIso), windowDays);
  } catch (flagErr) {
    err(`import:error ${(flagErr as Error).message}`);
    return { printed: true, exitCode: 1 };
  }

  // Composition Root wiring: clear then register the factory-built adapters
  // (the registry documents what a run covers; runImport itself takes instances).
  clearToolAdapters();
  const adapters = tools.map((tool, index) =>
    ADAPTER_FACTORIES[tool]({ sourceDbPath: dbs[index] as string }),
  );
  for (const adapter of adapters) registerToolAdapter(adapter);

  let summary;
  try {
    summary = runImport({ adapters, window, failAfter });
  } catch (runErr) {
    // Config-level failure before any run row (e.g. ACTIVITY_DB_PATH unset).
    err(`import:failed ${sanitizeRunError(runErr)}`);
    return { printed: true, exitCode: 1 };
  }

  if (summary.status === 'failed') {
    // Exactly one stdout line, and the sanitized error line goes to stderr,
    // never stdout (AC-6).
    out(summaryLine(summary));
    err(`import:failed run_id=${summary.runId} ${summary.error ?? 'see import_run.error'}`);
    return { printed: true, exitCode: 1 };
  }
  return { printed: false, exitCode: 0, summary };
}

/**
 * Run one import. Side-effect-free except the io out/err calls and the
 * import run itself; returns the process exit code. `main()` is re-entrant:
 * the adapter registry is cleared and refilled on every call. It never
 * touches the US-21 backup step — that is `mainWithBackup`'s job.
 */
export function main(argv: readonly string[], io: CliIo = {}): number {
  const core = runArgvCore(argv, io);
  if (core.printed) {
    return core.exitCode;
  }
  (io.out ?? defaultOut)(summaryLine(core.summary));
  return core.exitCode;
}

/** The commit↔backup seam (the documented AC-4(i) fault-injection point). */
export interface BackupSeams {
  beforeBackup?: () => void;
}

/**
 * US-21 entry layer: the merged argv core plus the verified-copy step. The
 * step runs ONLY after `runImport` returned a success summary (so a failed
 * run never reaches it) and BEFORE the one stdout line prints, so the numeric
 * backup signal can ride that line. A backup failure never fails a committed
 * import: the exit code stays the core's (0) and the line carries the counter
 * plus `backup_failure=<destination variable>:<kind>` (AC-4).
 *
 * The step is the async half of the CLI, which is why the merged synchronous
 * `main()` above stays exactly as merged: `better-sqlite3`'s `db.backup()` is
 * asynchronous and the merged core is pinned synchronous.
 */
export async function mainWithBackup(
  argv: readonly string[],
  io: CliIo = {},
  seams?: BackupSeams,
): Promise<number> {
  const core = runArgvCore(argv, io);
  if (core.printed) {
    return core.exitCode;
  }
  const { summary } = core;

  let backupsFailed = 0;
  let backupFailureKind: BackupFailureKind | undefined;
  // On a committed run ACTIVITY_DB_PATH is necessarily set (runImport opened
  // it); the empty fallback only keeps the argument total, and an unopenable
  // path yields a backup_error outcome, never a throw.
  const outcome = await runBackupStep({
    activityDbPath: process.env.ACTIVITY_DB_PATH ?? '',
    runId: summary.runId,
    now: () => new Date(summary.finishedAt),
    destinationDir: undefined,
    beforeBackup: seams?.beforeBackup,
  });
  if (outcome !== undefined && !outcome.ok) {
    backupsFailed = 1;
    backupFailureKind = outcome.kind;
  }

  (io.out ?? defaultOut)(summaryLine({ ...summary, backupsFailed, backupFailureKind }));
  return core.exitCode;
}

if (require.main === module) {
  void mainWithBackup(process.argv.slice(2)).then((code) => process.exit(code));
}
