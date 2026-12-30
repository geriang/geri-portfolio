import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { load } from 'js-yaml';
import Database from 'better-sqlite3';
import request from 'supertest';
import { createHardenedActivityApp } from '../src/hardening/publicActivityApp';
import { writeOpencodeFixture, IN_WINDOW_COUNTS } from './fixtures/opencodeDb';
import {
  writeAgentToolFixture,
  EXPECTED_ROWS,
  GRAIN_FACTS,
  STRADDLE_FACTS,
  type AgentToolFixtureInfo,
} from './fixtures/agentToolDb';

/**
 * US-14: the narrow daily-import wrapper under `deploy/`.
 *
 * Every test runs the REAL script through bash with a test-written `docker`
 * stub placed first on `PATH`, so Docker is never involved: a stub asked for
 * anything other than the one allowed command exits 122. The recording stub
 * answers AC-1..AC-3 (argv narrowness, exit-code passthrough, byte-for-byte
 * output passthrough) and the AC-1/AC-4 content scans; the delegating stub
 * answers AC-5 by handing that command to the real importer CLI against a
 * scratch database, over the same staged-mount layout as the US-13
 * entry-point suite. Generated fixtures only (NFR-5).
 */

/* ------------------------------------------------------------------ *
 * The layout under test.
 * ------------------------------------------------------------------ */

const repoRoot = path.resolve(__dirname, '..', '..');
const backendDir = path.join(repoRoot, 'backend');
const deployDir = path.join(repoRoot, 'deploy');
const wrapperPath = path.join(deployDir, 'run-import.sh');
const composePath = path.join(deployDir, 'docker-compose.yml');
const tsNodeBin = path.join(backendDir, 'node_modules', '.bin', 'ts-node');
const cliSource = path.join(backendDir, 'src', 'import', 'cli.ts');

/** The only command the wrapper may run, as the argv after `docker`. */
const IMPORTER_ARGV = ['compose', 'run', '--rm', 'importer'];

/** Fixed run instant: the canonical window of both generated fixtures. */
const NOW_ISO = '2026-11-28T00:00:00Z';
/** One day, for window arithmetic only. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** Child runs are several ts-node spawns deep. */
const RUN_TIMEOUT = 120_000;

/**
 * AC-4: the tokens that would betray a scheduler inside the wrapper. They are
 * matched as shell WORDS — AC-4 names them tokens — never as substrings: the
 * pinned script's own `case` glob word is its pathname test, not cron syntax,
 * while the cron step form (an asterisk, a slash, then digits) still matches.
 */
const SCHEDULER_TOKENS = [
  'sleep',
  'crontab',
  'cron',
  '@daily',
  '@reboot',
  '*/',
  'while',
  'timeout',
  'nohup',
] as const;
const CRON_STEP = /^\*\/\d+$/;

/**
 * AC-1: every word the wrapper may run — the shell builtins its own
 * constructs are written with (`case`/`esac`, `if`/`then`/`fi` are their
 * keywords) plus the single external command.
 */
const SHELL_BUILTINS = new Set([
  'set',
  'cd',
  'case',
  'esac',
  'if',
  'then',
  'fi',
  '[',
  'printf',
  'exit',
]);

const sessionRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us14-'));
const binDir = path.join(sessionRoot, 'bin'); // the PATH dir holding `docker`
const cwdDir = path.join(sessionRoot, 'foreign-cwd'); // an unrelated working dir
const dataDir = path.join(sessionRoot, 'data'); // scratch activity dbs
const recordDir = path.join(sessionRoot, 'records');
const mountRoot = path.join(sessionRoot, 'staged'); // mirrors / (container root)
const openMountDir = path.join(mountRoot, 'tool-data', 'opencode');
const agentMountDir = path.join(mountRoot, 'tool-data', 'agent');
const agentDbFileName = 'fixture-agent-tool.db'; // stands in for ${AGENT_TOOL_DB_FILENAME}
const agentDbPath = path.join(agentMountDir, agentDbFileName);
const agentDecoyPath = path.join(agentMountDir, 'decoy.db');
const parkedDbPath = path.join(agentMountDir, 'parked-good-agent-tool.db');
const parkedDecoyPath = path.join(agentMountDir, 'parked-good-decoy.db');

/** Marker bait for the AC-5 failure injection; a generated constant (NFR-5). */
const FAIL_MARKER = 'MK-us14-injected-7b3d92c4';

/** Closes one stub invocation's argv in the record file. */
const RECORD_SENTINEL = 'US14:END';

/* ------------------------------------------------------------------ *
 * Script content scans (AC-1 narrowness, AC-4 no scheduler).
 * ------------------------------------------------------------------ */

function scriptLines(): string[] {
  return fs.readFileSync(wrapperPath, 'utf8').split(/\r?\n/);
}

/** Blank and `#`-comment lines (the shebang among them) hold no commands. */
function isCommentLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed === '' || trimmed.startsWith('#');
}

function codeLines(): string[] {
  return scriptLines().filter((line) => !isCommentLine(line));
}

const stripQuotes = (word: string): string => word.replace(/^["']/, '').replace(/["']$/, '');

/** A line's shell words, quote-shorn: what a token scan sees. */
function wordsOf(line: string): string[] {
  return (line.trim().match(/\S+/g) ?? []).map(stripQuotes).filter((word) => word !== '');
}

function forbiddenWordsOf(line: string): string[] {
  return wordsOf(line).filter((word) =>
    SCHEDULER_TOKENS.some((token) => word === token || (token === '*/' && CRON_STEP.test(word))),
  );
}

const CONTROL_WORDS = new Set([';', ';;', '&&', '||', '|', '(', ')']);
/** Keywords after which a command word follows. */
const KEYWORDS_BEFORE_COMMAND = new Set(['then', 'else', 'do']);
const isAssignment = (word: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word);

/** Words in a command position: a line's first word, or one after an operator. */
function commandWordsOf(line: string): string[] {
  const raw = line.trim().match(/\S+/g) ?? [];
  const found: string[] = [];
  let atCommand = true;
  for (const word of raw) {
    if (!atCommand) {
      if (CONTROL_WORDS.has(word)) atCommand = true;
      continue;
    }
    const bare = stripQuotes(word);
    if (bare === '' || KEYWORDS_BEFORE_COMMAND.has(bare)) continue; // `then` precedes a command
    if (bare.includes(')')) continue; // a `case` pattern, e.g. the */*) pathname test
    if (isAssignment(bare)) continue; // an assignment names a variable, not an executable
    found.push(bare);
    atCommand = false;
  }
  return found;
}

/* ------------------------------------------------------------------ *
 * The docker stubs. Both are written by this file; neither is Docker.
 * ------------------------------------------------------------------ */

/** Records its cwd and argv, echoes canned output, exits with a canned code. */
const RECORDING_STUB = [
  '#!/bin/sh',
  '# US-14 test stub for the docker CLI: records the cwd and the argv it was',
  '# called with (one arg per line, one invocation per sentinel line), echoes',
  '# the canned output and exits with the canned code.',
  '{',
  "  printf 'CWD %s\\n' \"$PWD\"",
  "  printf '%s\\n' \"$@\"",
  `  printf '%s\\n' '${RECORD_SENTINEL}'`,
  '} >> "$US14_RECORD_FILE"',
  'if [ -n "${US14_STUB_STDOUT-}" ]; then',
  `  printf '%s\\n' "$US14_STUB_STDOUT"`,
  'fi',
  'if [ -n "${US14_STUB_STDERR-}" ]; then',
  `  printf '%s\\n' "$US14_STUB_STDERR" >&2`,
  'fi',
  'exit "${US14_STUB_EXIT-0}"',
  '',
].join('\n');

/** Records its argv; hands the one allowed command to $US14_DELEGATE. */
const DELEGATING_STUB = [
  '#!/bin/sh',
  '# US-14 test stub for the docker CLI: records its argv and, for the ONE',
  '# command the wrapper may run, hands off to the file named by US14_DELEGATE',
  '# (which execs the real importer CLI). Any other argv exits 122, so a',
  '# mis-wire is loud and never reaches a real Docker.',
  '{',
  "  printf '%s\\n' \"$@\"",
  `  printf '%s\\n' '${RECORD_SENTINEL}'`,
  '} >> "$US14_RECORD_FILE"',
  'if [ "$#" -eq 4 ] && [ "$1" = compose ] && [ "$2" = run ] &&',
  '   [ "$3" = --rm ] && [ "$4" = importer ]; then',
  '  . "$US14_DELEGATE"',
  "  printf 'us14-stub: the delegate did not exec\\n' >&2",
  '  exit 123',
  'fi',
  "printf 'us14-stub: unexpected docker argv\\n' >&2",
  'exit 122',
  '',
].join('\n');

type StubPersonality = 'recording' | 'delegating';

function installStub(personality: StubPersonality): void {
  fs.mkdirSync(binDir, { recursive: true });
  const stubPath = path.join(binDir, 'docker');
  fs.rmSync(stubPath, { force: true });
  const source = personality === 'recording' ? RECORDING_STUB : DELEGATING_STUB;
  fs.writeFileSync(stubPath, source);
  fs.chmodSync(stubPath, 0o755);
}

interface Invocation {
  args: string[];
  /** The stub's working directory, when its personality records one. */
  cwd?: string;
}

/**
 * Positive proof the stub — and not a real Docker — ran: every test reads the
 * record file and fails loudly when it is missing.
 */
function readRecord(recordFile: string): Invocation[] {
  if (!fs.existsSync(recordFile)) {
    throw new Error(`the docker stub never ran: no record file ${path.basename(recordFile)}`);
  }
  const lines = fs.readFileSync(recordFile, 'utf8').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const invocations: Invocation[] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (line !== RECORD_SENTINEL) {
      current.push(line);
      continue;
    }
    const [first, ...rest] = current;
    if (first !== undefined && first.startsWith('CWD ')) {
      invocations.push({ args: rest, cwd: first.slice('CWD '.length) });
    } else {
      invocations.push({ args: current });
    }
    current = [];
  }
  if (current.length > 0) {
    throw new Error(`the docker stub left an unterminated record block: ${current.join(' ')}`);
  }
  return invocations;
}

/** The spawn env: a sanitised copy plus whatever the calling test pins. */
function childEnv(overrides: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.ACTIVITY_DB_PATH; // the run's db is pinned per spawn, never inherited
  delete env.TASK_RULES_CONFIG_PATH; // the image bakes its own default
  for (const key of Object.keys(env)) {
    if (key.startsWith('US14_')) delete env[key];
  }
  env.PATH = `${binDir}${path.delimiter}${env.PATH ?? ''}`;
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

interface WrapperRun {
  status: number | null;
  stdout: Buffer;
  stderr: Buffer;
  invocations: Invocation[];
  error?: Error;
}

/** Runs the real wrapper from an unrelated cwd, against a fresh record file. */
function runWrapper(
  personality: StubPersonality,
  env: Record<string, string | undefined>,
  wrapperArgs: string[] = [],
): WrapperRun {
  installStub(personality);
  fs.mkdirSync(recordDir, { recursive: true });
  const recordFile = path.join(
    recordDir,
    `record-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
  );
  // The wrapper's own argv goes to the script, after its path, so the junk it
  // is started with really does reach it (and is still not forwarded).
  const result = spawnSync('bash', [wrapperPath, ...wrapperArgs], {
    env: childEnv({ ...env, US14_RECORD_FILE: recordFile }),
    cwd: cwdDir,
    encoding: 'buffer',
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? Buffer.alloc(0),
    stderr: result.stderr ?? Buffer.alloc(0),
    invocations: readRecord(recordFile),
    error: result.error,
  };
}

const stdoutLines = (run: WrapperRun): string[] =>
  run.stdout
    .toString('utf8')
    .split('\n')
    .filter((line) => line !== '');
const stderrLines = (run: WrapperRun): string[] =>
  run.stderr
    .toString('utf8')
    .split('\n')
    .filter((line) => line !== '');

/** Asserts the wrapper made exactly one docker call, with exactly this argv. */
function expectSingleImporterInvocation(invocations: Invocation[]): void {
  expect(invocations).toHaveLength(1);
  expect(invocations[0].args).toEqual(IMPORTER_ARGV);
}

/* ------------------------------------------------------------------ *
 * AC-5 groundwork: the compose-derived argv, and the per-day totals the
 * merged import must show, read from the exported fixture facts.
 * ------------------------------------------------------------------ */

interface ComposeDoc {
  services: Record<string, { command?: string[] }>;
}

/** The literal argv the importer container runs (parsed, unsubstituted). */
function composeImporterCommand(): string[] {
  const doc = load(fs.readFileSync(composePath, 'utf8')) as ComposeDoc;
  const command = doc.services.importer.command;
  expect(Array.isArray(command)).toBe(true);
  return command as string[];
}

const COMPOSE_COMMAND = composeImporterCommand();

/**
 * Compose command -> staged argv: the flags only, with the ${...} filename
 * tokens substituted and the /tool-data/ prefix rewritten to the staged mount
 * root (the US-13 entry-point pattern).
 */
function stagedArgv(extraFlags: string[]): string[] {
  const substituted = COMPOSE_COMMAND.slice(2).map((arg) =>
    arg
      .replace('${OPENCODE_DB_FILENAME:-opencode.db}', 'opencode.db')
      .replace('${AGENT_TOOL_DB_FILENAME}', agentDbFileName)
      .replace(/^\/tool-data\//, () => `${mountRoot}/tool-data/`),
  );
  return [...substituted, ...extraFlags];
}

function quote(value: string): string {
  if (value.includes("'")) {
    throw new Error(`the delegate file cannot quote an argv containing an apostrophe`);
  }
  return `'${value}'`;
}

/**
 * Writes the file the delegating stub sources for the one allowed command:
 * the real importer CLI through ts-node, over the compose-derived staged argv.
 * `exec` keeps the stub's process, so the CLI's exit code and streams are the
 * wrapper's own.
 */
function writeDelegate(extraFlags: string[]): string {
  const file = path.join(
    sessionRoot,
    `delegate-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}.sh`,
  );
  const line = [
    'exec',
    quote(tsNodeBin),
    quote('--transpile-only'),
    quote(cliSource),
    ...stagedArgv(extraFlags).map(quote),
  ].join(' ');
  fs.writeFileSync(file, `${line}\n`);
  return file;
}

interface Totals {
  count: number;
  input: number;
  output: number;
  prompt: number;
}

interface Fact {
  dayLocal: string;
  inputTokens: number;
  outputTokens: number;
  promptCount: number;
}

function addFact(byDay: Record<string, Totals>, fact: Fact): void {
  const totals = byDay[fact.dayLocal] ?? { count: 0, input: 0, output: 0, prompt: 0 };
  totals.count += 1;
  totals.input += fact.inputTokens;
  totals.output += fact.outputTokens;
  totals.prompt += fact.promptCount;
  byDay[fact.dayLocal] = totals;
}

/** Every Agent-tool fixture fact the canonical window lets through. */
const AGENT_FACTS: Fact[] = [...Object.values(EXPECTED_ROWS), ...GRAIN_FACTS, ...STRADDLE_FACTS];
const AGENT_FACT_EVENTS = AGENT_FACTS.length;

/** The importer's own summary-line shapes (the merged real formats). */
const CANNED_SUCCESS_LINE =
  'import:success tools=opencode,agent-tool ' +
  'window=2026-11-21T00:00:00.000Z/2026-11-28T00:00:00.000Z ' +
  'events_seen=36 events_written=36 days=2026-11-24,2026-11-26,2026-11-27 ' +
  'model_fallbacks=1 instants_unresolved=2 instants_truncated=2 ' +
  'instants_rescaled=2 rows_folded=1';

/** The same shape with none of the optional numeric suffixes. */
const CANNED_SUCCESS_LINE_PLAIN =
  'import:success tools=opencode,agent-tool ' +
  'window=2026-11-21T00:00:00.000Z/2026-11-28T00:00:00.000Z ' +
  'events_seen=9 events_written=9 days=2026-11-26,2026-11-27';

/** The same shape with a middle combination of the optional suffixes. */
const CANNED_SUCCESS_LINE_PARTIAL =
  'import:success tools=opencode,agent-tool ' +
  'window=2026-11-21T00:00:00.000Z/2026-11-28T00:00:00.000Z ' +
  'events_seen=27 events_written=27 days=2026-11-26,2026-11-27 ' +
  'model_fallbacks=1 rows_folded=1';

/** The success-line shapes the wrapper must treat as opaque bytes alike. */
const CANNED_SUCCESS_LINES = [
  CANNED_SUCCESS_LINE,
  CANNED_SUCCESS_LINE_PARTIAL,
  CANNED_SUCCESS_LINE_PLAIN,
];

const CANNED_FAILURE_LINE =
  'import:failed tools=opencode,agent-tool ' +
  'window=2026-11-21T00:00:00.000Z/2026-11-28T00:00:00.000Z ' +
  'events_seen=9 events_written=0 days=';

/* ------------------------------------------------------------------ *
 * Staging: generated fixtures under a layout mirroring the compose mounts.
 * ------------------------------------------------------------------ */

let agentInfo: AgentToolFixtureInfo;

beforeAll(() => {
  for (const dir of [binDir, cwdDir, dataDir, recordDir]) fs.mkdirSync(dir, { recursive: true });
  writeOpencodeFixture({ dir: openMountDir });
  agentInfo = writeAgentToolFixture({ dir: agentMountDir, fileName: agentDbFileName });
  // Parked copies, so the recovery run restores the staged dir byte-exactly.
  fs.copyFileSync(agentDbPath, parkedDbPath);
  fs.copyFileSync(agentDecoyPath, parkedDecoyPath);
}, RUN_TIMEOUT);

afterAll(() => {
  fs.rmSync(sessionRoot, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * AC-1 / AC-4: the script's own content.
 * ------------------------------------------------------------------ */

describe('wrapper script: content scans (AC-1, AC-4)', () => {
  test('the script is the plain-text wrapper itself, mode 755, with no scheduler tokens', () => {
    const content = fs.readFileSync(wrapperPath, 'utf8');
    expect(content.startsWith('#!/usr/bin/env bash')).toBe(true);
    // mode 755: the owner's scheduler runs it directly.
    expect(fs.statSync(wrapperPath).mode & 0o777).toBe(0o755);
    // AC-4: no timer, sleep or cron syntax on any non-comment line.
    const offenders = codeLines().flatMap((line) =>
      forbiddenWordsOf(line).map((word) => `${line.trim()} => ${word}`),
    );
    expect(offenders).toEqual([]);
  });

  test('docker is named once, as one command line, over a builtin-only command set', () => {
    const content = fs.readFileSync(wrapperPath, 'utf8');
    expect(content.split('docker').length - 1).toBe(1); // exactly one mention, ever
    const dockerLines = codeLines().filter((line) => commandWordsOf(line).includes('docker'));
    expect(dockerLines).toHaveLength(1);
    // ...and that one command is exactly `docker compose run --rm importer`.
    expect(wordsOf(dockerLines[0])).toEqual(['docker', ...IMPORTER_ARGV]);
    const foreignCommands = codeLines()
      .flatMap(commandWordsOf)
      .filter((word) => word !== 'docker' && !SHELL_BUILTINS.has(word));
    expect(foreignCommands).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * AC-1 / AC-2 / AC-3 through the recording stub.
 * ------------------------------------------------------------------ */

describe('wrapper script: recording stub (AC-1, AC-2, AC-3)', () => {
  test('argv narrowness: one compose run --rm importer, junk args and a foreign cwd ignored', () => {
    const plain = runWrapper('recording', { US14_STUB_EXIT: '0' });
    expect(plain.error).toBeUndefined();
    expect(plain.status).toBe(0);
    expectSingleImporterInvocation(plain.invocations);
    // The wrapper cd-ed to its own directory before calling docker, so compose
    // finds its file whatever working directory the scheduler started it from.
    expect(plain.invocations[0].cwd).toBe(deployDir);

    const junkArgs = [
      '--help',
      '; rm -rf',
      'docker',
      '-c',
      'ACTIVITY_DB_PATH=/nonexistent/activity.db',
      '../../nope',
    ];
    const junky = runWrapper('recording', { US14_STUB_EXIT: '0' }, junkArgs);
    expect(junky.error).toBeUndefined();
    expect(junky.status).toBe(0);
    expectSingleImporterInvocation(junky.invocations); // the wrapper forwards no argv
    expect(junky.invocations[0].cwd).toBe(deployDir);
    expect(junky.stdout.length).toBe(0);
  });

  test.each([0, 1, 2])('exit code passthrough: the stub exits %i and the wrapper exits %i', (code) => {
    const run = runWrapper('recording', { US14_STUB_EXIT: String(code) });
    expect(run.error).toBeUndefined();
    expectSingleImporterInvocation(run.invocations);
    expect(run.status).toBe(code); // unwidened, unreinterpreted
  });

  test.each(CANNED_SUCCESS_LINES)(
    'stdout passthrough: the canned success line arrives byte-for-byte, nothing added: %s',
    (canned) => {
      const run = runWrapper('recording', { US14_STUB_EXIT: '0', US14_STUB_STDOUT: canned });
      expect(run.error).toBeUndefined();
      expectSingleImporterInvocation(run.invocations);
      // Byte-for-byte, so the wrapper can neither widen nor trim the line.
      expect(run.stdout.equals(Buffer.from(`${canned}\n`))).toBe(true);
      expect(stdoutLines(run)).toEqual([canned]);
      expect(run.stderr.length).toBe(0); // a success adds nothing to either stream
      expect(run.status).toBe(0);
    },
  );

  test('stdout passthrough: the canned failure line arrives byte-for-byte, stderr carries only the wrapper tag', () => {
    const run = runWrapper('recording', {
      US14_STUB_EXIT: '1',
      US14_STUB_STDOUT: CANNED_FAILURE_LINE,
    });
    expect(run.error).toBeUndefined();
    expectSingleImporterInvocation(run.invocations);
    expect(run.stdout.equals(Buffer.from(`${CANNED_FAILURE_LINE}\n`))).toBe(true);
    expect(stdoutLines(run)).toEqual([CANNED_FAILURE_LINE]);
    // The wrapper's own addition: exactly one extra line, and it is on stderr.
    expect(stderrLines(run)).toEqual(['wrapper:exit=1']);
    expect(run.stderr.equals(Buffer.from('wrapper:exit=1\n'))).toBe(true);
    expect(run.status).toBe(1);
  });

  test('stderr passthrough: the stub own lines arrive untouched ahead of the exit tag', () => {
    const cannedError = 'import:failed run_id=7 AgentToolAdapterError: usage table diagnostics';
    const run = runWrapper('recording', {
      US14_STUB_EXIT: '2',
      US14_STUB_STDOUT: CANNED_FAILURE_LINE,
      US14_STUB_STDERR: cannedError,
    });
    expect(run.error).toBeUndefined();
    expectSingleImporterInvocation(run.invocations);
    expect(run.stdout.equals(Buffer.from(`${CANNED_FAILURE_LINE}\n`))).toBe(true);
    expect(run.stderr.equals(Buffer.from(`${cannedError}\nwrapper:exit=2\n`))).toBe(true);
    expect(run.status).toBe(2);
  });
});

/* ------------------------------------------------------------------ *
 * AC-5 through the delegating stub: the real importer CLI over the
 * wrapper's exact command path, against one scratch activity.db.
 *
 * Each stage's preconditions run in its own beforeAll, so `-t` filtering to
 * a single stage still plays the earlier stages of the sequence first.
 * ------------------------------------------------------------------ */

interface RunRow {
  id: number;
  status: string;
  events_written: number;
  finished_at: string | null;
  error: string | null;
}

function readRunRows(dbPath: string): RunRow[] {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db
      .prepare('SELECT id, status, events_written, finished_at, error FROM import_run ORDER BY id')
      .all() as RunRow[];
  } finally {
    db.close();
  }
}

/** Per tool and day_local: how many events and what their token totals are. */
function snapshotOf(dbPath: string): Record<string, Totals> {
  const db = new Database(dbPath, { readonly: true });
  try {
    const rows = db
      .prepare(
        `SELECT tool, day_local, COUNT(*) AS count, SUM(input_tokens) AS input,
                SUM(output_tokens) AS output, SUM(prompt_count) AS prompt
           FROM usage_event GROUP BY tool, day_local`,
      )
      .all() as Array<Totals & { tool: string; day_local: string }>;
    const snapshot: Record<string, Totals> = {};
    for (const row of rows) {
      snapshot[`${row.tool}|${row.day_local}`] = {
        count: row.count,
        input: row.input,
        output: row.output,
        prompt: row.prompt,
      };
    }
    return snapshot;
  } finally {
    db.close();
  }
}

/** The entries of a `tool|day_local` snapshot that belong to one day_local. */
function pickDay(snapshot: Record<string, Totals>, dayLocal: string): Record<string, Totals> {
  const picked: Record<string, Totals> = {};
  for (const [key, totals] of Object.entries(snapshot)) {
    if (key.endsWith(`|${dayLocal}`)) picked[key] = totals;
  }
  return picked;
}

/** The same snapshot with every entry of one day_local dropped. */
function omitDay(snapshot: Record<string, Totals>, dayLocal: string): Record<string, Totals> {
  const kept: Record<string, Totals> = {};
  for (const [key, totals] of Object.entries(snapshot)) {
    if (!key.endsWith(`|${dayLocal}`)) kept[key] = totals;
  }
  return kept;
}

/** The same map, keyed by day_local alone, with one day_local dropped. */
function omitDayKey<T>(byDay: Record<string, T>, dayLocal: string): Record<string, T> {
  const kept: Record<string, T> = {};
  for (const [key, value] of Object.entries(byDay)) {
    if (key !== dayLocal) kept[key] = value;
  }
  return kept;
}

function totalEvents(dbPath: string): number {
  const db = new Database(dbPath, { readonly: true });
  try {
    return (db.prepare('SELECT COUNT(*) AS n FROM usage_event').get() as { n: number }).n;
  } finally {
    db.close();
  }
}

function countOf(snapshot: Record<string, Totals>): number {
  return Object.values(snapshot).reduce((total, totals) => total + totals.count, 0);
}

function dayCountOf(snapshot: Record<string, Totals>, dayLocal: string): number {
  return countOf(pickDay(snapshot, dayLocal));
}

/** The agent-tool half of a snapshot, re-keyed by day_local alone. */
function agentTotalsByDay(snapshot: Record<string, Totals>): Record<string, Totals> {
  const byDay: Record<string, Totals> = {};
  for (const [key, value] of Object.entries(snapshot)) {
    if (!key.startsWith('agent-tool|')) continue;
    byDay[key.slice('agent-tool|'.length)] = value;
  }
  return byDay;
}

function toolEventCount(snapshot: Record<string, Totals>, tool: string): number {
  return Object.entries(snapshot).reduce(
    (total, [key, totals]) => (key.startsWith(`${tool}|`) ? total + totals.count : total),
    0,
  );
}

/** The token sums of a snapshot, without its event counts. */
type Sums = Omit<Totals, 'count'>;

function sumsOnly(snapshot: Record<string, Totals>): Record<string, Sums> {
  const sums: Record<string, Sums> = {};
  for (const [key, totals] of Object.entries(snapshot)) {
    sums[key] = { input: totals.input, output: totals.output, prompt: totals.prompt };
  }
  return sums;
}

/**
 * What the API serves, re-aggregated per tool and day_local. The endpoint
 * groups its rows more finely than `usage_event` (task type and model too), so
 * only the sums are comparable with the stored snapshot.
 */
function servedSums(
  rows: Array<{
    tool: string;
    day_local: string;
    input_tokens: number;
    output_tokens: number;
    prompt_count: number;
  }>,
): Record<string, Sums> {
  const sums: Record<string, Sums> = {};
  for (const row of rows) {
    const key = `${row.tool}|${row.day_local}`;
    const totals = sums[key] ?? { input: 0, output: 0, prompt: 0 };
    totals.input += row.input_tokens;
    totals.output += row.output_tokens;
    totals.prompt += row.prompt_count;
    sums[key] = totals;
  }
  return sums;
}

function servedKeys(
  rows: Array<{ tool: string; day_local: string }>,
): string[] {
  return [...new Set(rows.map((row) => `${row.tool}|${row.day_local}`))].sort();
}

/** What the exported Agent-tool facts say each day_local must total to. */
function dayTotalsFromFacts(): Record<string, Totals> {
  const byDay: Record<string, Totals> = {};
  for (const fact of AGENT_FACTS) addFact(byDay, fact);
  return byDay;
}

/** Every byte the scratch database holds: the file plus its sidecars. */
function databaseBytes(dbPath: string): Buffer {
  const parts: Buffer[] = [];
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${dbPath}${suffix}`;
    if (fs.existsSync(file)) parts.push(fs.readFileSync(file));
  }
  return Buffer.concat(parts);
}

function freshDbPath(label: string): string {
  fs.mkdirSync(dataDir, { recursive: true });
  return path.join(dataDir, `${label}-${Math.random().toString(36).slice(2)}.db`);
}

/** Drives one importer run through the wrapper's exact command path. */
function runImporter(dbPath: string, extraFlags: string[]): WrapperRun {
  return runWrapper('delegating', {
    ACTIVITY_DB_PATH: dbPath,
    US14_DELEGATE: writeDelegate(extraFlags),
  });
}

/** What the sequence has established so far; the stages are idempotent. */
const sequence: {
  dbPath: string;
  missedDay: string;
  narrowDays: number;
  reference: Record<string, Totals> | null;
  afterSuccess: Record<string, Totals> | null;
  successRun: RunRow | null;
  afterFailure: Record<string, Totals> | null;
  failedRun: RunRow | null;
  failedStreams: { stdout: string[]; stderr: string[] } | null;
  afterRecovery: Record<string, Totals> | null;
} = {
  dbPath: '',
  missedDay: '',
  narrowDays: 0,
  reference: null,
  afterSuccess: null,
  successRun: null,
  afterFailure: null,
  failedRun: null,
  failedStreams: null,
  afterRecovery: null,
};

/** runImport's documented default window: what a daily run uses. */
const DEFAULT_WINDOW_DAYS_UNDER_TEST = 7;

/**
 * Derivation run: the fixture's own day set and per-day totals, read back from
 * a one-shot run of the same command path over the default window, and from
 * them the width that drops exactly the oldest in-window day_local. Nothing
 * here is hand-typed, and the run is validated against the exported fixture
 * facts before it is trusted to derive anything.
 */
function stageReferenceRun(): void {
  if (sequence.reference !== null) return;
  const dbPath = freshDbPath('reference');
  const run = runImporter(dbPath, ['--now', NOW_ISO]); // the default 7-day window
  expect(run.error).toBeUndefined();
  expect(run.status).toBe(0);
  expectSingleImporterInvocation(run.invocations);
  expect(stdoutLines(run)).toHaveLength(1);
  expect(stdoutLines(run)[0]).toMatch(/^import:success tools=opencode,agent-tool /);
  const snapshot = snapshotOf(dbPath);

  // Facts first: the one-shot import equals what the fixture builders declare.
  expect(agentInfo.expectedEvents).toBe(AGENT_FACT_EVENTS);
  expect(agentTotalsByDay(snapshot)).toEqual(dayTotalsFromFacts());
  expect(toolEventCount(snapshot, 'agent-tool')).toBe(AGENT_FACT_EVENTS);
  expect(toolEventCount(snapshot, 'opencode')).toBe(IN_WINDOW_COUNTS.events);
  sequence.reference = snapshot;

  // The fixture's day set: every day_local the facts name, plus whatever the
  // run landed from the other tool, so the oldest of them is the day D to miss.
  const days = new Set<string>(AGENT_FACTS.map((fact) => fact.dayLocal));
  for (const key of Object.keys(snapshot)) days.add(key.split('|')[1]);
  const sortedDays = [...days].sort();
  expect(sortedDays.length).toBeGreaterThan(1);
  sequence.missedDay = sortedDays[0];

  // The width that drops exactly D: its window opens at the UTC midnight after
  // D's own date, so every row of D falls outside it. That D alone fell out is
  // proven by the narrowed run's snapshot comparison in stage 1.
  const windowOpensAt = Date.parse(`${sequence.missedDay}T00:00:00Z`) + DAY_MS;
  const width = (Date.parse(NOW_ISO) - windowOpensAt) / DAY_MS;
  expect(Number.isInteger(width)).toBe(true);
  expect(width).toBeGreaterThan(0);
  expect(width).toBeLessThan(DEFAULT_WINDOW_DAYS_UNDER_TEST);
  sequence.narrowDays = width;
}

/** Stage 1: the narrowed success run, with the day it leaves out still absent. */
function stageSuccessRun(): void {
  if (sequence.afterSuccess !== null) return;
  stageReferenceRun();
  const reference = sequence.reference as Record<string, Totals>;
  const missed = sequence.missedDay;
  const dbPath = freshDbPath('ac5');
  sequence.dbPath = dbPath;
  const run = runImporter(dbPath, [
    '--now',
    NOW_ISO,
    '--window-days',
    String(sequence.narrowDays),
  ]);
  expect(run.error).toBeUndefined();
  expect(run.status).toBe(0);
  expectSingleImporterInvocation(run.invocations);
  const lines = stdoutLines(run);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(/^import:success tools=opencode,agent-tool /);
  expect(lines[0]).toContain(`events_written=${countOf(reference) - dayCountOf(reference, missed)}`);
  expect(stderrLines(run)).toEqual([]); // a success adds nothing of the wrapper's own
  const rows = readRunRows(dbPath);
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe('success');
  expect(rows[0].error).toBeNull();
  sequence.successRun = rows[0];
  // The narrowed run dropped D alone: every other day kept its one-shot totals.
  sequence.afterSuccess = snapshotOf(dbPath);
  expect(sequence.afterSuccess).toEqual(omitDay(reference, missed));
}

/** Stage 2: the injected whole-column failure, marker-baited (the US-24 pattern). */
function stageFailureRun(): void {
  if (sequence.afterFailure !== null) return;
  stageSuccessRun();
  writeAgentToolFixture({
    dir: agentMountDir,
    fileName: agentDbFileName,
    allInstantsUnusable: true,
    marker: FAIL_MARKER,
  });
  const run = runImporter(sequence.dbPath, [
    '--now',
    NOW_ISO,
    '--window-days',
    String(sequence.narrowDays),
  ]);
  expect(run.error).toBeUndefined();
  expect(run.status).toBe(1); // the CLI's code, passed through by the wrapper
  const outLines = stdoutLines(run);
  expect(outLines).toHaveLength(1);
  expect(outLines[0].startsWith('import:failed')).toBe(true);
  expect(outLines[0]).toContain('events_written=0');
  const rows = readRunRows(sequence.dbPath);
  expect(rows).toHaveLength(2);
  expect(rows[0].status).toBe('success'); // the earlier success row is intact
  sequence.failedRun = rows[1];
  expect(rows[1].status).toBe('failed');
  expect(rows[1].events_written).toBe(0);
  sequence.afterFailure = snapshotOf(sequence.dbPath);
  // Zero partial rows: the failed run left the stored totals exactly as the
  // success run had put them.
  expect(sequence.afterFailure).toEqual(sequence.afterSuccess);
  // The streams the wrapper handed its caller for this run.
  sequence.failedStreams = { stdout: outLines, stderr: stderrLines(run) };
}

/** Stage 3: the recovery run over the default window, then an identical repeat. */
function stageRecoveryRun(): void {
  if (sequence.afterRecovery !== null) return;
  stageFailureRun();
  fs.copyFileSync(parkedDbPath, agentDbPath); // the good copy back in place
  fs.copyFileSync(parkedDecoyPath, agentDecoyPath);
  const run = runImporter(sequence.dbPath, ['--now', NOW_ISO]); // no --window-days
  expect(run.error).toBeUndefined();
  expect(run.status).toBe(0);
  expectSingleImporterInvocation(run.invocations);
  expect(stdoutLines(run)).toHaveLength(1);
  expect(stdoutLines(run)[0]).toMatch(/^import:success /);
  sequence.afterRecovery = snapshotOf(sequence.dbPath);

  // The repeat run over the same window changes nothing at all (FR-17).
  const repeat = runImporter(sequence.dbPath, ['--now', NOW_ISO]);
  expect(repeat.error).toBeUndefined();
  expect(repeat.status).toBe(0);
  expect(snapshotOf(sequence.dbPath)).toEqual(sequence.afterRecovery);
  expect(totalEvents(sequence.dbPath)).toBe(
    Object.values(sequence.afterRecovery ?? {}).reduce((n, totals) => n + totals.count, 0),
  );
}

/* ------------------------------------------------------------------ *
 * AC-5: success -> injected failure -> recovery, all through the wrapper.
 * ------------------------------------------------------------------ */

describe('wrapper script: importer through the wrapper (AC-5)', () => {
  describe('success run', () => {
    beforeAll(stageSuccessRun, RUN_TIMEOUT);

    test('success run: exit 0, one import:success line, a success row, last-updated follows it', async () => {
      const dbPath = sequence.dbPath;
      const successRow = sequence.successRun;
      expect(successRow).not.toBeNull();
      expect(successRow?.status).toBe('success');
      expect(successRow?.error).toBeNull();
      // The narrowed run left exactly one in-window day unimported, and it is
      // still absent at this point.
      const missed = sequence.missedDay;
      expect(missed).not.toBe('');
      expect(agentTotalsByDay(sequence.afterSuccess ?? {})).toEqual(
        omitDayKey(dayTotalsFromFacts(), missed),
      );
      expect(Object.keys(snapshotOf(dbPath)).some((key) => key.endsWith(`|${missed}`))).toBe(false);
      expect(snapshotOf(dbPath)).toEqual(sequence.afterSuccess);

      const app = createHardenedActivityApp({ dbPath });
      const res = await request(app).get('/activity');
      expect(res.status).toBe(200);
      const body = res.body as {
        metadata: { lastUpdated: string | null; tools: string[] };
        rows: Array<{ day_local: string }>;
      };
      expect(body.metadata.lastUpdated).toBe(successRow?.finished_at);
      expect(new Set(body.metadata.tools)).toEqual(new Set(['agent-tool', 'opencode']));
      expect(body.rows.some((row) => row.day_local === missed)).toBe(false);
    }, RUN_TIMEOUT);
  });

  describe('failure injection', () => {
    beforeAll(stageFailureRun, RUN_TIMEOUT);

    test('failure injection: exit 1, failed row naming table and value types, served data unchanged', async () => {
      const dbPath = sequence.dbPath;
      const failedRow = sequence.failedRun;
      expect(failedRow?.status).toBe('failed');
      const error = failedRow?.error ?? '';
      // NFR-5: the sanitised line names the table and the value TYPE only.
      expect(error).toContain('session_model_usage');
      expect(error).toContain('string');
      expect(error).toMatch(/no row carried a resolvable instant/);
      expect(error).toMatch(/\(\d+ of \d+ rows had an unusable value/);
      expect(error).not.toContain(FAIL_MARKER);
      expect(error).not.toContain('2026-11-26 09:00:00');
      // ...and nothing else is named: the one quoted identifier is the table,
      // and the types list carries type words and row counts, never a value.
      expect(error.match(/"[^"]*"/g)).toEqual(['"session_model_usage"']);
      const typesPart = error.slice(
        error.indexOf('types: ') + 'types: '.length,
        error.lastIndexOf(')'),
      );
      for (const entry of typesPart.split(', ')) {
        expect(entry).toMatch(
          /^(?:string|number|bigint|buffer|object|undefined|null|boolean)(?:\(len \d+\))?$/,
        );
      }

      // The marker reaches no artifact: not the db bytes, not either stream,
      // and the wrapper's own addition is the single exit tag on stderr.
      expect(databaseBytes(dbPath).includes(Buffer.from(FAIL_MARKER))).toBe(false);
      const streams = sequence.failedStreams;
      expect(streams).not.toBeNull();
      expect(streams?.stdout).toHaveLength(1);
      expect(streams?.stdout[0].startsWith('import:failed')).toBe(true);
      // The CLI's own sanitised diagnostic line, then the wrapper's one tag.
      expect(streams?.stderr).toHaveLength(2);
      expect(streams?.stderr[0]).toMatch(/^import:failed run_id=\d+ AgentToolAdapterError: /);
      expect(streams?.stderr[1]).toBe('wrapper:exit=1');
      for (const line of [...(streams?.stdout ?? []), ...(streams?.stderr ?? [])]) {
        expect(line).not.toContain(FAIL_MARKER);
      }
      expect(snapshotOf(dbPath)).toEqual(sequence.afterSuccess); // zero partial rows

      const app = createHardenedActivityApp({ dbPath });
      const res = await request(app).get('/activity');
      expect(res.status).toBe(200);
      const body = res.body as {
        metadata: { lastUpdated: string | null };
        rows: Array<{
          tool: string;
          day_local: string;
          input_tokens: number;
          output_tokens: number;
          prompt_count: number;
        }>;
      };
      // The pre-failure day totals are still served, last-updated unmoved.
      expect(body.metadata.lastUpdated).toBe(sequence.successRun?.finished_at);
      expect(servedKeys(body.rows)).toEqual(Object.keys(sequence.afterFailure ?? {}).sort());
      expect(servedSums(body.rows)).toEqual(sumsOnly(sequence.afterFailure ?? {}));
    }, RUN_TIMEOUT);
  });

  describe('recovery run', () => {
    beforeAll(stageRecoveryRun, RUN_TIMEOUT);

    test('recovery run: the missed day returns exactly once, and a repeat run leaves the snapshot identical', async () => {
      const dbPath = sequence.dbPath;
      const missed = sequence.missedDay;
      const reference = sequence.reference ?? {};
      const recovered = sequence.afterRecovery ?? {};
      expect(Object.keys(recovered).length).toBeGreaterThan(0);
      // The whole per-day snapshot equals the fixture's one-shot import.
      expect(recovered).toEqual(reference);
      // Day D is back, once, with its fixture totals for both tools.
      const missedKeys = Object.keys(reference).filter((key) => key.endsWith(`|${missed}`));
      expect(missedKeys.length).toBeGreaterThan(0);
      for (const key of missedKeys) expect(recovered[key]).toEqual(reference[key]);
      expect(agentTotalsByDay(recovered)).toEqual(dayTotalsFromFacts());
      expect(toolEventCount(recovered, 'agent-tool')).toBe(agentInfo.expectedEvents);
      expect(toolEventCount(recovered, 'opencode')).toBe(IN_WINDOW_COUNTS.events);
      expect(totalEvents(dbPath)).toBe(AGENT_FACT_EVENTS + IN_WINDOW_COUNTS.events);

      const app = createHardenedActivityApp({ dbPath });
      const res = await request(app).get('/activity');
      expect(res.status).toBe(200);
      const body = res.body as {
        metadata: { lastUpdated: string | null };
        rows: Array<{
          day_local: string;
          tool: string;
          input_tokens: number;
          output_tokens: number;
          prompt_count: number;
        }>;
      };
      const latestSuccess = readRunRows(dbPath).filter((row) => row.status === 'success').at(-1);
      expect(body.metadata.lastUpdated).toBe(latestSuccess?.finished_at ?? null);
      // What the API serves equals what the file holds, the recovered day
      // among them.
      expect(servedKeys(body.rows)).toEqual(Object.keys(reference).sort());
      expect(servedSums(body.rows)).toEqual(sumsOnly(reference));
      const missedServedKeys = Object.keys(reference).filter((key) => key.endsWith(`|${missed}`));
      expect(missedServedKeys.length).toBeGreaterThan(0);
      for (const key of missedServedKeys) {
        expect(servedSums(body.rows)[key]).toEqual(sumsOnly(reference)[key]);
      }
    }, RUN_TIMEOUT);
  });
});
