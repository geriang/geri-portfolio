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
import {
  TaskRulesConfigError,
  defaultTaskRulesConfigPath,
  loadTaskRulesConfig,
} from './taskRules';

/**
 * US-15 reclassify CLI (FR-14, ADR-7): the explicit one-off bounded
 * re-import. It re-runs the SAME merged adapters and the SAME ordered ADR-4
 * rule engine over the stored span capped at twelve months and, on the
 * UNIQUE(tool, source_id) conflict, updates only task_type — driven through
 * runImport's own path via its additive conflictUpdate/runKind options.
 * There is no parallel window, adapter, upsert or classifier code.
 *
 * AC-4's refuse-before-touch: the rules config is loaded HERE, in the CLI,
 * BEFORE any adapter is constructed and before runImport ever opens
 * activity.db. `--rules-config` takes precedence over
 * TASK_RULES_CONFIG_PATH > the repo default exactly as loadTaskRulesConfig
 * documents; a malformed config (unparseable JSON or a rule shape ADR-4
 * rejects) ends the command with one sanitised line naming the config file
 * and the failure KIND only — no source content, no JSON parser fragment
 * (NFR-5) — and exit 1.
 *
 * The one stdout line is the merged summary line plus the success-only
 * ` wall_ms=<n>` suffix and the reclassify-only numeric ` sources_aged=<n>`
 * suffix (printed when > 0; absence means 0). Exit codes mirror the merged
 * CLI: 0 | 1 (run failed / bad value / refused config) | 2 (bad flags).
 */

/** Parser default for --window-days: the day count of the 12-month cap. */
export const DEFAULT_BACKFILL_WINDOW_DAYS = 365;

const RULES_CONFIG_FLAG = '--rules-config';

/** How the config failed, named as a fixed kind (the message is never echoed). */
export type RefusalKind = 'unreadable' | 'invalid-json' | 'invalid-rule-shape';

/** Map a TaskRulesConfigError to its fixed refusal kind (NFR-5). */
export function refusalKindOf(message: string): RefusalKind {
  if (message.startsWith('cannot read config file')) return 'unreadable';
  if (message.includes('is not valid JSON')) return 'invalid-json';
  return 'invalid-rule-shape';
}

/** Pull --rules-config <path> out of argv before the shared parser sees it. */
function extractRulesConfigFlag(
  argv: readonly string[],
  err: (line: string) => void,
): { rest: string[]; configPath?: string; bad: boolean } {
  const rest: string[] = [];
  let configPath: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] !== RULES_CONFIG_FLAG) {
      rest.push(argv[index]);
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      err(`reclassify:error ${RULES_CONFIG_FLAG} requires a value`);
      err(USAGE);
      return { rest, bad: true };
    }
    configPath = value;
    index += 1;
  }
  return { rest, configPath, bad: false };
}

/** Run one reclassify; mirrors the merged main(): side effects are io + run. */
export function main(argv: readonly string[], io: CliIo = {}): number {
  const out = io.out ?? ((line: string) => process.stdout.write(`${line}\n`));
  const err = io.err ?? ((line: string) => process.stderr.write(`${line}\n`));

  const { rest, configPath, bad } = extractRulesConfigFlag(argv, err);
  if (bad) return 2;

  const parsed = parseFlags(rest, err, DEFAULT_BACKFILL_WINDOW_DAYS);
  if (!parsed.ok) return parsed.exitCode;
  const { tools, dbs, windowDays, nowIso, failAfter } = parsed.flags;

  for (const tool of tools) {
    if (!(tool in ADAPTER_FACTORIES)) {
      err(`reclassify:error unknown tool "${tool}"`);
      err(USAGE);
      return 2;
    }
  }
  for (const [index, tool] of tools.entries()) {
    const dbPath = dbs[index];
    if (dbPath === undefined) {
      err(`reclassify:error --db <path> is required for --tool ${tool}`);
      err(USAGE);
      return 2;
    }
    if (!fs.existsSync(dbPath)) {
      err(`reclassify:error --db path not found for --tool ${tool}: ${dbPath}`);
      err(USAGE);
      return 2;
    }
  }

  // AC-4 refuse point: the rules config loads BEFORE any adapter exists and
  // before runImport opens activity.db — a bad config touches neither the
  // tools' databases nor the stored rows.
  const resolvedConfigPath =
    configPath ?? process.env.TASK_RULES_CONFIG_PATH ?? defaultTaskRulesConfigPath();
  let rulesConfig;
  try {
    rulesConfig = loadTaskRulesConfig(configPath);
  } catch (configErr) {
    if (!(configErr instanceof TaskRulesConfigError)) {
      err(`reclassify:failed ${sanitizeRunError(configErr)}`);
      return 1;
    }
    // One sanitised line: config file + failure kind, nothing else (NFR-5).
    err(`reclassify:refused config="${resolvedConfigPath}" kind=${refusalKindOf(configErr.message)}`);
    return 1;
  }

  const now = nowIso === undefined ? new Date() : new Date(nowIso);
  let window;
  try {
    window =
      windowDays === DEFAULT_BACKFILL_WINDOW_DAYS
        ? computeBackfillWindow(now, DEFAULT_BACKFILL_MONTHS)
        : computeWindow(now, windowDays);
  } catch (flagErr) {
    err(`reclassify:error ${(flagErr as Error).message}`);
    return 1;
  }

  // Composition Root wiring, same as the merged CLI.
  clearToolAdapters();
  const adapters = tools.map((tool, index) =>
    ADAPTER_FACTORIES[tool]({ sourceDbPath: dbs[index] as string }),
  );
  for (const adapter of adapters) registerToolAdapter(adapter);

  const wallStart = Date.now();
  let summary;
  try {
    summary = runImport({
      adapters,
      window,
      rulesConfig,
      failAfter,
      conflictUpdate: 'taskTypeOnly',
      runKind: 'reclassify',
    });
  } catch (runErr) {
    // Config-level failure before any run row (e.g. ACTIVITY_DB_PATH unset).
    err(`reclassify:failed ${sanitizeRunError(runErr)}`);
    return 1;
  }
  const wallMs = Date.now() - wallStart;

  let line = summaryLine(summary);
  if (summary.status === 'success') {
    line += ` wall_ms=${wallMs}`;
    // The skip signal: a count and nothing else (AC-5); absence means 0.
    if ((summary.sourcesAged ?? 0) > 0) {
      line += ` sources_aged=${summary.sourcesAged}`;
    }
  }
  out(line);
  if (summary.status === 'failed') {
    // The sanitized error line goes to stderr, never stdout (AC-6).
    err(`reclassify:failed run_id=${summary.runId} ${summary.error ?? 'see import_run.error'}`);
    return 1;
  }
  return 0;
}

if (require.main === module) {
  process.exit(main(process.argv.slice(2)));
}
