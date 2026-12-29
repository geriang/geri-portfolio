import fs from 'fs';
import os from 'os';
import path from 'path';
import { load } from 'js-yaml';
import Database from 'better-sqlite3';
import request from 'supertest';
import { main } from '../src/import/cli';
import { createHardenedActivityApp } from '../src/hardening/publicActivityApp';
import { writeOpencodeFixture, IN_WINDOW_COUNTS } from './fixtures/opencodeDb';
import {
  writeAgentToolFixture,
  EXPECTED_ROWS,
  type AgentToolFixtureInfo,
} from './fixtures/agentToolDb';

/**
 * US-13 AC-4/AC-5: in-process runs of the very entry point the image uses.
 * The argv is derived from the compose file's own importer.command (with the
 * ${...} filename tokens substituted), staged into a layout mirroring the
 * compose mount contract, and run through main() from src/import/cli.
 * Generated fixtures only; the temp root is redirected to a probe directory
 * to pin copy-before-read cleanup, success or failure alike.
 */

const composePath = path.join(__dirname, '../../deploy/docker-compose.yml');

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

/** Fixed run instant + 4-day window = both fixtures' canonical window. */
const NOW_ISO = '2026-11-28T00:00:00Z';
const WINDOW_DAYS = '4';

const sessionRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'us13-'));
const dataDir = path.join(sessionRoot, 'data'); // the activity-data stand-in
const mountRoot = path.join(sessionRoot, 'staged'); // mirrors / (container root)
const openMountDir = path.join(mountRoot, 'tool-data', 'opencode');
const agentMountDir = path.join(mountRoot, 'tool-data', 'agent');
const agentDbFileName = 'fixture-agent-tool.db'; // stands in for ${AGENT_TOOL_DB_FILENAME}

const envKeys = [
  'ACTIVITY_DB_PATH',
  'TASK_RULES_CONFIG_PATH',
  'TMPDIR',
] as const;
const envBackup: Record<string, string | undefined> = {};

/** Run `body` with the container-equivalent environment pinned per test. */
function withContainerEnv<T>(
  dbPath: string,
  tempRoot: string | undefined,
  body: () => T
): T {
  process.env.ACTIVITY_DB_PATH = dbPath;
  delete process.env.TASK_RULES_CONFIG_PATH; // the image bakes the default
  if (tempRoot === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = tempRoot;
  try {
    return body();
  } finally {
    const restore = (value: string | undefined): void => {
      if (value === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = value;
    };
    restore(envBackup.TMPDIR); // probe dir inspected by the test, removed in afterAll
  }
}

interface IoCapture {
  outLines: string[];
  errLines: string[];
  io: { out: (line: string) => void; err: (line: string) => void };
}

function capture(): IoCapture {
  const outLines: string[] = [];
  const errLines: string[] = [];
  return {
    outLines,
    errLines,
    io: {
      out: (line) => outLines.push(line),
      err: (line) => errLines.push(line),
    },
  };
}

function freshActivityPath(label: string): string {
  fs.mkdirSync(dataDir, { recursive: true });
  return path.join(
    dataDir,
    `${label}-${Math.random().toString(36).slice(2)}.db`
  );
}

function readRunRows(
  dbPath: string
): Array<{ status: string; events_written: number }> {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db
      .prepare('SELECT status, events_written FROM import_run ORDER BY id')
      .all() as Array<{ status: string; events_written: number }>;
  } finally {
    db.close();
  }
}

/** Compose command → in-process argv: flags only, container paths staged. */
function stagedArgv(extraFlags: string[] = []): string[] {
  const substituted = COMPOSE_COMMAND.slice(2).map((arg) =>
    arg
      .replace('${OPENCODE_DB_FILENAME:-opencode.db}', 'opencode.db')
      .replace('${AGENT_TOOL_DB_FILENAME}', agentDbFileName)
      .replace(/^\/tool-data\//, `${mountRoot}/tool-data/`)
  );
  return [...substituted, ...extraFlags];
}

let agentInfo: AgentToolFixtureInfo;

beforeAll(() => {
  for (const key of envKeys) envBackup[key] = process.env[key];
  writeOpencodeFixture({ dir: openMountDir });
  agentInfo = writeAgentToolFixture({
    dir: agentMountDir,
    fileName: agentDbFileName,
  });
});

afterAll(() => {
  for (const key of envKeys) {
    if (envBackup[key] === undefined) delete process.env[key];
    else process.env[key] = envBackup[key];
  }
  fs.rmSync(sessionRoot, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * AC-4: the copy-before-read step leaves nothing behind, or fails.
 * ------------------------------------------------------------------ */

describe('importer entry point: temp lifecycle (AC-4)', () => {
  test('plain run: exit 0, success row, probe temp dir empty afterwards', () => {
    const probeDir = path.join(sessionRoot, 'probe-success');
    fs.mkdirSync(probeDir);
    const dbPath = freshActivityPath('ac4-success');
    const cap = capture();
    const code = withContainerEnv(dbPath, probeDir, () =>
      main(stagedArgv(['--now', NOW_ISO, '--window-days', WINDOW_DAYS]), cap.io)
    );
    expect(code).toBe(0);
    expect(cap.outLines).toHaveLength(1);
    expect(cap.outLines[0]).toMatch(
      /^import:success .* events_written=[1-9]\d* /
    );
    expect(readRunRows(dbPath)).toEqual([
      { status: 'success', events_written: expect.any(Number) },
    ]);
    expect(fs.existsSync(probeDir)).toBe(true); // removed by the test, not the run
    expect(fs.readdirSync(probeDir)).toEqual([]); // no usage-src-* leftovers
  });

  test('injected mid-run failure: exit 1, failed row, probe temp dir empty too', () => {
    const probeDir = path.join(sessionRoot, 'probe-failure');
    fs.mkdirSync(probeDir);
    const dbPath = freshActivityPath('ac4-failure');
    const cap = capture();
    const code = withContainerEnv(dbPath, probeDir, () =>
      main(
        stagedArgv([
          '--now',
          NOW_ISO,
          '--window-days',
          WINDOW_DAYS,
          '--fail-after',
          '3',
        ]),
        cap.io
      )
    );
    expect(code).toBe(1);
    expect(cap.outLines).toHaveLength(1);
    expect(cap.outLines[0]).toMatch(/^import:failed /);
    expect(readRunRows(dbPath)).toEqual([
      { status: 'failed', events_written: 0 },
    ]);
    expect(fs.readdirSync(probeDir)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * AC-5: one run over the compose-staged mount layout merges both tools,
 * and the hardened API handler serves the combined per-day totals.
 * ------------------------------------------------------------------ */

describe('importer entry point: merged import + API read (AC-5)', () => {
  const dbPath = freshActivityPath('ac5');

  beforeAll(() => {
    const cap = capture();
    const code = withContainerEnv(
      dbPath,
      path.join(sessionRoot, 'probe-ac5'),
      () =>
        main(
          stagedArgv(['--now', NOW_ISO, '--window-days', WINDOW_DAYS]),
          cap.io
        )
    );
    expect(code).toBe(0);
    expect(cap.outLines[0]).toMatch(
      /^import:success tools=opencode,agent-tool /
    );
  });

  test('activity.db holds a merged series carrying both tools with fixture row counts', () => {
    const db = new Database(dbPath, { readonly: true });
    try {
      const tools = (
        db
          .prepare('SELECT DISTINCT tool FROM usage_event ORDER BY tool')
          .all() as Array<{
          tool: string;
        }>
      ).map((r) => r.tool);
      expect(new Set(tools)).toEqual(new Set(['agent-tool', 'opencode']));
      const countFor = (tool: string): number =>
        (
          db
            .prepare('SELECT COUNT(*) AS n FROM usage_event WHERE tool = ?')
            .get(tool) as {
            n: number;
          }
        ).n;
      expect(countFor('opencode')).toBe(IN_WINDOW_COUNTS.events);
      expect(countFor('agent-tool')).toBe(agentInfo.expectedEvents);
      // each event keeps its tool value
      expect(
        (
          db
            .prepare(
              'SELECT COUNT(*) AS n FROM usage_event WHERE tool NOT IN (?, ?)'
            )
            .get('opencode', 'agent-tool') as { n: number }
        ).n
      ).toBe(0);
    } finally {
      db.close();
    }
  });

  test('the hardened GET /activity handler serves combined per-day totals from the read-only file', async () => {
    const db = new Database(dbPath, { readonly: true });
    const expectedDays: Record<string, [number, number, number]> = {};
    for (const row of db
      .prepare(
        `SELECT day_local, SUM(input_tokens) AS i, SUM(output_tokens) AS o, SUM(prompt_count) AS p
           FROM usage_event GROUP BY day_local`
      )
      .all() as Array<{ day_local: string; i: number; o: number; p: number }>) {
      expectedDays[row.day_local] = [row.i, row.o, row.p];
    }
    const expectedAgentDays: Record<string, [number, number, number]> = {};
    for (const row of Object.values(EXPECTED_ROWS)) {
      const acc = expectedAgentDays[row.dayLocal] ?? [0, 0, 0];
      acc[0] += row.inputTokens;
      acc[1] += row.outputTokens;
      acc[2] += row.promptCount;
      expectedAgentDays[row.dayLocal] = acc;
    }
    db.close();

    const app = createHardenedActivityApp({ dbPath });
    const res = await request(app).get('/activity');
    expect(res.status).toBe(200);
    const body = res.body as {
      metadata: { tools: string[] };
      rows: Array<{
        day_local: string;
        tool: string;
        input_tokens: number;
        output_tokens: number;
        prompt_count: number;
      }>;
    };
    expect(body.rows.length).toBeGreaterThan(0);
    expect(new Set(body.metadata.tools)).toEqual(
      new Set(['agent-tool', 'opencode'])
    );

    // combined per-day totals (both tools together) equal the file's totals
    const servedDays: Record<string, [number, number, number]> = {};
    for (const row of body.rows) {
      const acc = servedDays[row.day_local] ?? [0, 0, 0];
      acc[0] += row.input_tokens;
      acc[1] += row.output_tokens;
      acc[2] += row.prompt_count;
      servedDays[row.day_local] = acc;
    }
    expect(servedDays).toEqual(expectedDays);

    // and the agent-tool contribution equals the summed fixture values
    const servedAgentDays: Record<string, [number, number, number]> = {};
    for (const row of body.rows.filter((r) => r.tool === 'agent-tool')) {
      const acc = servedAgentDays[row.day_local] ?? [0, 0, 0];
      acc[0] += row.input_tokens;
      acc[1] += row.output_tokens;
      acc[2] += row.prompt_count;
      servedAgentDays[row.day_local] = acc;
    }
    expect(servedAgentDays).toEqual(expectedAgentDays);
  });
});
